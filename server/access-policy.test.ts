import { describe, expect, it } from 'vitest';
import { permitsRequestOrigin, usesLoopbackDevelopment } from './access-policy.ts';

const site = new URL('https://assessment.example');
const issuer = new URL('https://id.example/realms/assessment');
const local = new URL('http://127.0.0.1:5173');
const localIssuer = new URL('http://127.0.0.1:3002');

describe('assessor transport policy', () => {
  it('uses secure sessions for configured HTTPS origins', () => {
    expect(usesLoopbackDevelopment(site, issuer, 'production')).toBe(false);
  });

  it('allows HTTP only for two loopback URLs in explicit development mode', () => {
    expect(usesLoopbackDevelopment(local, localIssuer, 'development')).toBe(true);
    expect(() => usesLoopbackDevelopment(local, localIssuer, 'production')).toThrow('HTTPS');
    expect(() => usesLoopbackDevelopment(local, localIssuer)).toThrow('HTTPS');
    expect(() => usesLoopbackDevelopment(local, issuer, 'development')).toThrow('HTTPS');
    expect(() => usesLoopbackDevelopment(local, new URL('http://id.example'), 'development')).toThrow('HTTPS');
  });

  it('rejects an application URL containing a path', () => {
    expect(() => usesLoopbackDevelopment(new URL('/some/path', site), issuer)).toThrow('APP_ORIGIN');
  });
});

describe('assessor request origin policy', () => {
  it('keeps safe navigation available for the OIDC callback', () => {
    expect(permitsRequestOrigin('GET', undefined, site)).toBe(true);
  });

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])('requires the exact origin for %s', method => {
    expect(permitsRequestOrigin(method, site.origin, site)).toBe(true);
    expect(permitsRequestOrigin(method, undefined, site)).toBe(false);
    expect(permitsRequestOrigin(method, 'null', site)).toBe(false);
    expect(permitsRequestOrigin(method, 'https://other.assessment.example', site)).toBe(false);
    expect(permitsRequestOrigin(method, 'http://assessment.example', site)).toBe(false);
  });
});
