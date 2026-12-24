import { monitor } from './usage.ts';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { RequestHandler } from 'express';
import { requestFailure } from './http-errors.ts';

const serviceSeverities = {
  idle_database_client_error: 'error',
  rate_limit_warning: 'warn',
  rate_limit_error: 'error',
} as const;

export function logServiceEvent(event: keyof typeof serviceSeverities) {
  const severity = serviceSeverities[event];
  console[severity](JSON.stringify({ severity, event }));
}

export const routes = {
  health: '/api/health',
  courses: '/api/courses',
  topics: '/api/courses/:courseId/topics',
  exercises: '/api/courses/:courseId/exercises',
  usage: '/api/monitoring/assistant',
  assistant: '/api/assistant',
  attempts: '/api/attempts',
  decision: '/api/recommendations/:recommendationId/decision',
  login: '/api/auth/login',
  callback: '/api/auth/callback',
  logout: '/api/auth/logout',
  session: '/api/auth/session',
  assets: '/assets',
  frontend: '/{*path}',
} as const;

const apiRoutes = [
  ['GET', routes.usage],
  ['GET', routes.health],
  ['GET', routes.courses],
  ['GET', routes.topics],
  ['GET', routes.exercises],
  ['POST', routes.assistant],
  ['PATCH', routes.assistant],
  ['POST', routes.attempts],
  ['PATCH', routes.decision],
  ['GET', routes.login],
  ['GET', routes.callback],
  ['POST', routes.logout],
  ['GET', routes.session],
].map(([method, template]) => ({
  method, template, pattern: new RegExp('^' + template.replace(/:\w+/g, '[^/]+') + '/?$', 'i'),
}));

export const observeRequest: RequestHandler = (req, res, next) => {
  const started = performance.now();
  const requestId = randomUUID();
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  const path = req.path;
  // Resolve API templates even when a guard or the parser ends the request.
  const apiTemplate = apiRoutes.find(route => route.method === method && route.pattern.test(path))?.template;
  res.setHeader('X-Request-ID', requestId);

  const trace = apiTemplate === routes.assistant && method === 'POST' ? { dispatches: 0 } : null;
  if (trace) res.locals.trace = trace;
  res.once('close', () => {
    const status = res.headersSent ? res.statusCode : null;
    const failure = requestFailure(res);
    const aborted = !res.writableFinished;
    const severity = failure === 'request_failed' || (status !== null && status >= 500) ? 'error'
      : aborted || (status !== null && status >= 400) ? 'warn' : 'info';
    const event = failure ?? (aborted ? 'request_aborted' : severity === 'info' ? 'request_completed' : 'request_rejected');
    const route = apiTemplate ?? (req.route?.path === routes.frontend ? routes.frontend
      : process.argv.includes('--serve-frontend') && /^\/assets(?:\/|$)/i.test(path) ? routes.assets
      : null);
    const duration_ms = Math.round(performance.now() - started);
    if (trace) monitor.record(trace, requestId, status, failure ?? (aborted ? 'request_aborted' : null), duration_ms);
    const line = JSON.stringify({
      severity,
      event,
      request_id: requestId,
      route,
      status,
      duration_ms,
    });
    if (severity === 'error') console.error(line);
    else if (severity === 'warn') console.warn(line);
    else console.log(line);
  });
  next();
};
