export function isLoopbackHttp(url: URL) {
  return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
}

export function usesLoopbackDevelopment(site: URL, issuer: URL, environment?: string) {
  if (site.pathname !== '/') throw new Error('APP_ORIGIN must be an origin');
  if (site.protocol === 'https:' && issuer.protocol === 'https:') return false;
  if (environment === 'development' && [site, issuer].every(isLoopbackHttp)) return true;
  throw new Error('HTTPS is required for the app and issuer outside loopback development');
}

export function permitsRequestOrigin(method: string, origin: string | undefined, site: URL) {
  return ['GET', 'HEAD', 'OPTIONS'].includes(method) || origin === site.origin;
}
