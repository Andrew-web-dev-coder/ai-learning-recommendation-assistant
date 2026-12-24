import { isIP } from 'node:net';
import { BoundedStore } from './limit-store.ts';
import { forget } from './conversations.ts';
import type { Express, Request, Response } from 'express';
import session from 'express-session';
import createMemoryStore from 'memorystore';
import { rateLimit } from 'express-rate-limit';
import * as oidc from 'openid-client';
import { pool } from './db.ts';
import { sendHttpError } from './http-errors.ts';
import { logServiceEvent, routes } from './request-events.ts';
import { isLoopbackHttp, permitsRequestOrigin, usesLoopbackDevelopment } from './access-policy.ts';

declare module 'express-session' {
  interface SessionData {
    login?: { verifier: string; state: string; nonce: string; expires: number };
    assessor?: { subject: string; marker: string; expires: number };
  }
}

const sessionLifetime = 30 * 60_000;
const MemoryStore = createMemoryStore(session);

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function configuredUrl(name: string) {
  const url = URL.parse(required(name));
  if (!url || url.username || url.password || url.search || url.hash) {
    throw new Error(`Invalid ${name}`);
  }
  return url;
}

function limiter(limit: number, keyGenerator?: (req: Request, res: Response) => string) {
  return rateLimit({
    store: new BoundedStore(),
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    logger: {
      warn: () => logServiceEvent('rate_limit_warning'),
      error: () => logServiceEvent('rate_limit_error'),
    },
    ...(keyGenerator && { keyGenerator }),
    handler: (_req, res) => {
      sendHttpError(res, 'rate_limited');
    },
  });
}

function rateLimitSetting(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER) throw new Error(`Invalid ${name}`);
  return value;
}

export async function configureAccess(app: Express) {
  const site = configuredUrl('APP_ORIGIN');
  const issuer = configuredUrl('OIDC_ISSUER');
  const local = usesLoopbackDevelopment(site, issuer, process.env.NODE_ENV);
  const secret = required('SESSION_SECRET');
  if (Buffer.from(secret, 'base64url').length < 32) throw new Error('SESSION_SECRET must contain 32 random bytes');
  const trustedProxy = process.env.TRUSTED_PROXY_IP;
  if (trustedProxy) {
    if (!/^(?:127\.0\.0\.1|::1)$/.test(trustedProxy)) throw new Error('Use a loopback TLS proxy');
    app.set('trust proxy', (peer: string, hop: number) => hop === 0 && peer === trustedProxy);
    app.use('/api', (req, res, next) => {
      if (!isIP(req.ip ?? '')) return sendHttpError(res, 'malformed_request');
      next();
    });
  }
  // HTTP is enabled on the client only after both configured endpoints are verified as loopback.
  const options: oidc.DiscoveryRequestOptions = {
    timeout: 5,
    execute: local ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks] : [oidc.enableNonRepudiationChecks],
  };
  if (local) {
    options[oidc.customFetch] = (url, init) => {
      if (!isLoopbackHttp(new URL(url))) throw new Error('Local OIDC requests must stay on loopback');
      return fetch(url, init);
    };
  }
  const clientId = required('OIDC_CLIENT_ID');
  const clientSecret = required('OIDC_CLIENT_SECRET');
  const config = await oidc.discovery(issuer, clientId, clientSecret, undefined, options)
    .catch(() => { throw new Error('OIDC discovery failed'); });
  const authorizationEndpoint = config.serverMetadata().authorization_endpoint;
  if (!authorizationEndpoint || (local && !isLoopbackHttp(new URL(authorizationEndpoint))) ||
      (!local && new URL(authorizationEndpoint).protocol !== 'https:')) {
    throw new Error('Invalid OIDC authorization endpoint');
  }
  const issuerId = config.serverMetadata().issuer;
  const callback = new URL(routes.callback, site);
  const cookie = local ? 'assessor.dev' : '__Host-assessor';
  const cookieOptions = { httpOnly: true, secure: !local, sameSite: 'lax' as const, path: '/' };
  const writes = limiter(rateLimitSetting('API_WRITE_LIMIT', 30), req => req.session.assessor!.subject);

  async function learnerFor(subject: string): Promise<string | undefined> {
    const { rows } = await pool.query(
      'SELECT learner_id FROM assessor_identities WHERE issuer = $1 AND subject = $2 AND revoked_at IS NULL',
      [issuerId, subject],
    );
    return rows[0]?.learner_id;
  }

  async function sessionLearner(req: Request) {
    const assessor = req.session.assessor;
    if (assessor && assessor.expires > Date.now()) return learnerFor(assessor.subject);
  }

  function rotateSession(req: Request) {
    return new Promise<void>((resolve, reject) => {
      req.session.regenerate(error => error ? reject(error) : resolve());
    });
  }

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', limiter(rateLimitSetting('API_IP_LIMIT', 120)), (req, res, next) => {
    if (!permitsRequestOrigin(req.method, req.get('Origin'), site)) {
      sendHttpError(res, 'invalid_origin');
      return;
    }
    next();
  });

  app.use('/api', session({
    name: cookie,
    secret,
    store: new MemoryStore({ max: 2000, checkPeriod: 60_000 }),
    resave: false,
    saveUninitialized: false,
    cookie: { ...cookieOptions, maxAge: sessionLifetime },
  }));

  app.get(routes.login, async (req, res) => {
    res.set('Referrer-Policy', 'no-referrer');
    if (await sessionLearner(req)) {
      res.redirect(303, '/courses');
      return;
    }
    // Never write login state onto a copy of an existing authenticated session.
    await rotateSession(req);
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    req.session.login = { verifier, state, nonce, expires: Date.now() + 5 * 60_000 };
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: callback.href,
      scope: 'openid',
      code_challenge_method: 'S256',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      state,
      nonce,
      prompt: 'login',
    });
    res.redirect(url.href);
  });

  app.get(routes.callback, async (req, res) => {
    res.set('Referrer-Policy', 'no-referrer');
    const login = req.session.login;
    if (req.session.assessor || !login || login.expires <= Date.now()) {
      sendHttpError(res, 'sign_in_failed');
      return;
    }
    const current = new URL(callback);
    current.search = new URL(req.originalUrl, site).search;
    let subject: string | undefined;
    let expiry: number | undefined;
    try {
      const tokens = await oidc.authorizationCodeGrant(config, current, {
        pkceCodeVerifier: login.verifier,
        expectedState: login.state,
        expectedNonce: login.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      subject = claims?.sub;
      expiry = claims?.exp;
    } catch {
      sendHttpError(res, 'oidc_callback_rejected');
      return;
    }
    if (!subject || !expiry || !(await learnerFor(subject))) {
      sendHttpError(res, 'sign_in_failed');
      return;
    }
    const expires = Math.min(Date.now() + sessionLifetime, expiry * 1000);
    // A logout, new sign-in, or store eviction may have destroyed this login
    // transaction during the provider exchange. Check before creating a session.
    const stillCurrent = await new Promise<boolean>(resolve => {
      req.session.reload(error => resolve(!error && req.session.login?.state === login.state));
    });
    if (!stillCurrent || expires <= Date.now()) {
      sendHttpError(res, 'sign_in_failed');
      return;
    }
    await rotateSession(req);
    req.session.assessor = { subject, expires, marker: crypto.randomUUID() };
    res.redirect(303, '/courses');
  });

  app.post(routes.logout, async (req, res) => {
    forget(req.session.assessor?.marker ?? '');
    await new Promise<void>((resolve, reject) => {
      req.session.destroy(error => error ? reject(error) : resolve());
    });
    res.clearCookie(cookie, cookieOptions).redirect(303, '/signed-out');
  });

  app.use('/api', async (req, res, next) => {
    if (req.path === '/health' && ['GET', 'HEAD'].includes(req.method)) return next();
    const learner = await sessionLearner(req);
    if (!learner) {
      sendHttpError(res, 'sign_in_required');
      return;
    }
    res.locals.learnerId = learner;
    if (['POST', 'PATCH'].includes(req.method)) return writes(req, res, next);
    next();
  });

  // The shared API limits still apply. Keep resets available at the tutor POST limit.
  app.post(routes.assistant,
    limiter(rateLimitSetting('AI_IP_LIMIT', 40)),
    limiter(rateLimitSetting('AI_USER_LIMIT', 12), (_req, res) => res.locals.learnerId));

  app.get(routes.usage, (req, res, next) => {
    if (issuerId !== process.env.AI_MONITOR_ISSUER ||
        req.session.assessor!.subject !== process.env.AI_MONITOR_SUBJECT) {
      return sendHttpError(res, 'monitoring_forbidden');
    }
    next();
  });

  app.all([routes.assistant, routes.usage], (req, res, next) => {
    const { subject, marker, expires } = req.session.assessor!;
    const supplied = req.get('X-Session-Marker');
    if ((supplied !== undefined || (req.method === 'POST' && req.get('X-Conversation') !== undefined)) &&
        supplied !== marker) return sendHttpError(res, 'sign_in_required');

    // Body parsing and catalog reads can overlap logout, expiry or revocation.
    res.locals.stillAuthorized = async () => {
      if (await learnerFor(subject) !== res.locals.learnerId) return false;
      return new Promise<boolean>(resolve => {
        req.sessionStore.get(req.sessionID, (error, stored) => {
          resolve(!error && stored?.assessor?.marker === marker && expires > Date.now());
        });
      });
    };
    next();
  });

  app.get(routes.session, (req, res) => res
    .set('X-Session-Marker', req.session.assessor!.marker)
    .set('X-Session-Remaining-Ms', String(Math.max(0, req.session.assessor!.expires - Date.now())))
    .json({ status: 'ok' }));
}
