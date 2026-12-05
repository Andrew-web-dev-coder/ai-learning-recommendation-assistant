import assert from 'node:assert/strict';

// Follow the provider's development interaction forms and the real callback.
// Each test caller gets its own cookie jar.
export async function signIn(origin, login = 'demo-assessor', changeCallback = url => url, changeAuthorization = url => url) {
  const cookies = new Map();
  let url = new URL('/api/auth/login', origin);
  let method = 'GET';
  let body;
  for (let hop = 0; hop < 15; hop++) {
    const response = await fetch(url, {
      method,
      body,
      headers: { Cookie: [...cookies.values()].join('; ') },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(';')[0];
      cookies.set(pair.split('=')[0], pair);
    }
    const location = response.headers.get('location');
    const page = await response.text();
    if (location) {
      url = new URL(location, url);
      if (url.pathname === '/courses') return { status: 303, cookie: cookies.get('assessor.dev') };
      if (url.pathname === '/api/auth/callback') url = changeCallback(url);
      if (url.searchParams.get('response_type') === 'code') url = changeAuthorization(url);
      method = 'GET';
      body = undefined;
    } else if (response.ok) {
      const action = page.match(/<form[^>]+action="([^"]+)"/)?.[1];
      const prompt = page.match(/name="prompt" value="([^"]+)"/)?.[1];
      assert(action && prompt, 'Expected provider interaction form');
      url = new URL(action, url);
      method = 'POST';
      body = new URLSearchParams({ prompt, ...(prompt === 'login' && { login, password: '' }) });
    } else {
      return { status: response.status };
    }
  }
  throw new Error('Too many OIDC redirects');
}
