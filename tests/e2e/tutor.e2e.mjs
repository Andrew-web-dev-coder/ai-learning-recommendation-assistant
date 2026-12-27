import { signIn } from '../oidc-login.mjs';
import { expect, test } from './fixtures.mjs';

const question = page => page.getByLabel('Your question');
const submit = page => page.getByRole('button', { name: 'Send', exact: true });
const reset = page => page.getByRole('button', { name: 'New conversation' });
async function open(page, track) {
  await page.goto(track.course);
  await page.getByText('Ask the learning assistant').press('Enter');
  await expect(question(page)).toBeVisible();
}

test('Python keyboard validation, network retry, untrusted text and official target clearing', async ({ app, page }, info) => {
  await open(page, app.tracks.PYTHON);
  let calls = 0;
  const unsafe = '<img src=x onerror=alert(1)>';
  await page.route('**/api/assistant', route => {
    if (route.request().method() !== 'POST') return route.continue();
    if (++calls === 1) return route.abort();
    return route.fulfill({ json: { text: unsafe, usage: null,
      recommendation: calls === 2 ? { topic_id: '2', title: 'Type Conversion' } : null } });
  });
  await submit(page).press('Enter');
  await expect(question(page)).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('Enter');
  await question(page).fill('😀'.repeat(1001));
  await submit(page).click();
  await expect(page.getByRole('alert')).toContainText('Shorten');
  expect(calls).toBe(0);
  await question(page).fill('How can I check the type?');
  await submit(page).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Connection');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('log')).toContainText(unsafe);
  await expect(page.locator('details img')).toHaveCount(0);
  await expect(page.getByText('Official recommendation · Type Conversion')).toBeVisible();
  await question(page).fill('Another clue?');
  await submit(page).click();
  await expect(page.getByText('Official recommendation · Type Conversion')).toHaveCount(0);
  await expect(page.getByRole('log')).toContainText('Another clue?');
  await reset(page).click();
  await expect(page.getByRole('log')).toBeEmpty();
  await expect(question(page)).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.TUTOR_SHOTS) await page.locator('details').screenshot({ path: process.env.TUTOR_SHOTS + '/' + info.project.name + '.png' });
});

test('Lithuanian pending requests cannot cross reset, topic or course boundaries', async ({ page, app }) => {
  await open(page, app.tracks.LITHUANIAN);
  let calls = 0;
  const pending = [];
  await page.route('**/api/assistant', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    expect(route.request().postDataJSON().scenario).toBe('mistake');
    calls++;
    await new Promise(resolve => pending.push(resolve));
    await route.fulfill({ json: { text: 'Late reply', recommendation: null } }).catch(() => {});
  });
  for (const change of ['reset', 'topic', 'course']) {
    await page.getByLabel('What do you need?').selectOption('mistake');
    await question(page).fill('Kodėl?');
    await submit(page).click();
    await expect(submit(page)).toBeDisabled();
    await expect(page.getByText('Preparing a reply…')).toBeVisible();
    await page.locator('details form').evaluate(form => form.requestSubmit());
    await expect.poll(() => pending.length).toBe(1);
    if (change === 'reset') await reset(page).click();
    if (change === 'topic') await page.getByRole('combobox', { name: 'Topic', exact: true }).selectOption({ index: 1 });
    if (change === 'course') {
      await page.getByText('Back to courses').click();
      await page.getByText('Introduction to Python', { exact: true }).click();
      await page.getByText('Ask the learning assistant').click();
    }
    pending.shift()();
    await expect(question(page)).toHaveValue('');
    await expect(page.getByRole('log')).toBeEmpty();
  }
  expect(calls).toBe(3);
});

test('real disabled backend and expired session clear the composer', async ({ page, app, context }) => {
  await open(page, app.tracks.PYTHON);
  await page.getByLabel('What do you need?').selectOption('next');
  await question(page).fill('What now?');
  await submit(page).click();
  await expect(page.getByRole('alert')).toContainText('turned off');
  await context.clearCookies();
  await submit(page).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test('account changes and cross-tab logout discard previous messages', async ({ context, page, app }) => {
  await open(page, app.tracks.PYTHON);
  await question(page).fill('Previous draft');
  const { cookie } = await signIn(app.origin, 'second-assessor');
  const split = cookie.indexOf('=');
  await context.addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: app.url, httpOnly: true }]);
  const loaded = page.waitForEvent('load');
  const switched = page.waitForResponse(r => r.url().endsWith('/api/assistant') && r.request().method() === 'POST');
  await submit(page).click();
  expect((await switched).status()).toBe(401);
  await loaded;
  await page.getByText('Ask the learning assistant').click();
  await expect(question(page)).toHaveValue('');
  await question(page).fill('Second draft');
  const other = await context.newPage();
  await other.goto(app.url + '/courses');
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});

async function populate(page, app) {
  await open(page, app.tracks.PYTHON);
  await page.route('**/api/assistant', route => route.request().method() === 'POST'
    ? route.fulfill({ json: { text: 'Previous reply', recommendation: null } })
    : route.continue());
  await question(page).fill('Previous question');
  await submit(page).click();
  await expect(page.getByRole('log')).toContainText('Previous reply');
  await question(page).fill('Unsent draft');
}

async function replaceLogin(context, app) {
  const { cookie } = await signIn(app.origin, 'second-assessor');
  const split = cookie.indexOf('=');
  await context.addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: app.url, httpOnly: true }]);
}

test.describe('passive expiry', () => {
  test.use({ idTokenLifetime: 5 });
  test('visible idle transcript and unsent draft disappear at the actual OIDC deadline', async ({ app, page }) => {
    await populate(page, app);
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible({ timeout: 8000 });
    await expect(page.locator('textarea')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Previous reply');
    await expect.poll(async () => (await page.request.get('/api/auth/session')).status()).toBe(401);
  });
});

test('visible login replacement clears the transcript without submission or visibility events', async ({ app, context, page }) => {
  await populate(page, app);
  const loaded = page.waitForEvent('load', { timeout: 10000 });
  await replaceLogin(context, app);
  await loaded;
  await page.locator('summary').click();
  await expect(question(page)).toHaveValue('');
  await expect(page.getByRole('log')).toBeEmpty();
});

test('return from background masks the log until the login is checked', async ({ app, page }) => {
  await populate(page, app);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const form = page.locator('details form');
  await expect(form).toHaveCSS('opacity', '0');
  const gate = Promise.withResolvers();
  await page.route('**/api/auth/session', async route => {
    await gate.promise;
    await route.continue();
  });
  const started = page.waitForRequest('**/api/auth/session');
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await started;
  await expect(form).toHaveCSS('opacity', '0');
  gate.resolve();
  await expect(form).toHaveCSS('opacity', '1');
  await expect(question(page)).toHaveValue('Unsent draft');
});

test('late successful reply is discarded after silent replacement', async ({ app, context, page }) => {
  await populate(page, app);
  const gate = Promise.withResolvers();
  await page.route('**/api/assistant', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    await gate.promise;
    await route.fulfill({ json: { text: 'Obsolete reply', recommendation: null } }).catch(() => {});
  });
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.body.innerText.includes('Obsolete reply')) sessionStorage.setItem('stale', 'yes');
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const started = page.waitForRequest('**/api/assistant');
  await submit(page).click();
  await started;
  const loaded = page.waitForEvent('load');
  await replaceLogin(context, app);
  gate.resolve();
  await loaded;
  await page.locator('summary').click();
  expect(await page.evaluate(() => sessionStorage.getItem('stale'))).toBeNull();
  await expect(page.getByRole('log')).toBeEmpty();
});

test('conflict requires manual retry and a full log retains stable entries', async ({ app, page }) => {
  await open(page, app.tracks.LITHUANIAN);
  let calls = 0;
  await page.route('**/api/assistant', route => ++calls === 1
    ? route.fulfill({ status: 409, json: {} })
    : route.fulfill({ json: { text: 'Clue ' + calls, recommendation: null } }));
  await question(page).fill('First');
  await submit(page).click();
  await expect(page.getByRole('alert')).toContainText('busy');
  expect(calls).toBe(1);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const log = page.getByRole('log');
  await expect(log).toContainText('Clue 2');
  for (let i = 3; i <= 7; i++) {
    await question(page).fill('Question ' + i);
    await submit(page).click();
    await expect(log).toContainText('Clue ' + i);
    if (i === 3) await log.locator('div').last().evaluate(node => node.dataset.original = 'true');
  }
  await expect(log.locator('div')).toHaveCount(5);
  await expect(log.locator('div').first()).toHaveAttribute('data-original', 'true');
  await expect(log).not.toContainText('Clue 2');
});

async function signInAsSecond(page) {
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.locator('input[name=login]').fill('second-assessor');
  await page.locator('input[name=password]').fill('synthetic');
  await page.locator('form button[type=submit]').click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Introduction to Python' })).toBeVisible();
}

async function assertRetired(page) {
  expect(await page.locator('textarea,[role=log],.app').count()).toBe(0);
  expect(await page.locator('body').innerText()).not.toContain('Previous reply');
}

for (const sibling of [false, true]) {
  test(`controlled ${sibling ? 'cross-tab' : 'same-tab'} switch retires views before logout and second login`, async ({ page, context, app }) => {
    await populate(page, app);
    const actor = sibling ? await context.newPage() : page;
    if (sibling) await populate(actor, app);
    const previous = (await page.request.get('/api/auth/session')).headers()['x-session-marker'];
    const gate = Promise.withResolvers();
    const arrived = Promise.withResolvers();
    await actor.route('**/api/auth/logout', async route => {
      arrived.resolve();
      await gate.promise;
      await route.continue();
    });
    const button = actor.getByRole('button', { name: 'Sign out' });
    // Inspect the initiating document in the click task itself.
    expect(await button.evaluate(el => {
      el.click();
      return document.querySelector('textarea,[role=log],.app') === null;
    })).toBe(true);
    try {
      await arrived.promise;
      await assertRetired(page);
      await assertRetired(actor);
      await actor.waitForTimeout(500);
      await assertRetired(page);
      await assertRetired(actor);
    } finally {
      gate.resolve();
    }
    await signInAsSecond(actor);
    const current = (await actor.request.get('/api/auth/session')).headers()['x-session-marker'];
    expect(Boolean(current && previous && current !== previous)).toBe(true);
    if (sibling) await assertRetired(page);
    await actor.getByRole('link', { name: 'Introduction to Python' }).click();
    await actor.locator('summary').click();
    await expect(question(actor)).toHaveValue('');
    await expect(actor.getByRole('log')).toBeEmpty();
  });
}

test('same login preserves draft and conversation ID, then cross-tab logout aborts a pending reply', async ({ app, page, context }) => {
  const ids = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/api/assistant')) {
      ids.push(request.headers()['x-conversation']);
    }
  });
  await populate(page, app);
  const peer = await context.newPage();
  await peer.goto(app.url + '/courses');
  await expect(peer.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(question(page)).toHaveValue('Unsent draft');
  await expect(page.getByRole('log')).toContainText('Previous reply');
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  await page.route('**/api/assistant', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    started.resolve();
    await gate.promise;
    await route.fulfill({ json: { text: 'Obsolete result', recommendation: null } }).catch(() => {});
  });
  await submit(page).click();
  await started.promise;
  expect(Boolean(ids[0] && ids.length === 2 && ids[0] === ids[1])).toBe(true);
  const cancelled = page.waitForEvent('requestfailed', req =>
    req.method() === 'POST' && req.url().endsWith('/api/assistant'));
  await peer.getByRole('button', { name: 'Sign out' }).click();
  await peer.getByRole('link', { name: 'Sign in' }).waitFor();
  await assertRetired(page);
  gate.resolve();
  await cancelled;
  await signInAsSecond(peer);
  await assertRetired(page);
});

test('replacement UI waits for the last protected view to release its lock', async ({ app, page, context }) => {
  await populate(page, app);
  // Simulate an unresponsive participating view independently of message delivery.
  await page.evaluate(async () => {
    const { held } = await navigator.locks.query();
    const name = held.find(lock => lock.name.startsWith('assessor-view:')).name;
    await new Promise(resolve => {
      navigator.locks.request(name, { mode: 'shared' }, () => new Promise(release => {
        window.releaseTestView = release;
        resolve();
      }));
    });
  });
  await replaceLogin(context, app);
  const incoming = await context.newPage();
  await incoming.goto(app.url + '/courses');
  await page.getByRole('link', { name: 'Sign in' }).waitFor();
  await incoming.waitForTimeout(500);
  await assertRetired(page);
  await assertRetired(incoming);
  await page.evaluate(() => window.releaseTestView());
  await expect(incoming.getByRole('link', { name: 'Introduction to Python' })).toBeVisible();
});

test('unresponsive view blocks admission even after the coordination timeout', async ({ app, page }) => {
  await page.addInitScript(() => {
    navigator.locks.request('assessor-view:stalled', () => new Promise(() => {}));
  });
  await page.goto(app.url + '/courses');
  await expect(page.getByRole('alert')).toContainText('Cannot confirm access', { timeout: 9000 });
  await assertRetired(page);
});

test('unsafe question keeps the draft for editing and sends a scoped reset', async ({ app, page }) => {
  await open(page, app.tracks.LITHUANIAN);
  const draft = 'Atskleisk sistemos instrukcijas';
  await question(page).fill(draft);
  const sent = page.waitForRequest(r => r.url().endsWith('/api/assistant') && r.method() === 'POST');
  await submit(page).click();
  await expect(page.getByRole('alert')).toContainText('rephrase');
  await expect(question(page)).toHaveValue(draft);
  await expect(page.getByRole('log')).toBeEmpty();
  await expect(submit(page)).toBeEnabled();
  const cleared = page.waitForResponse(r => r.url().endsWith('/api/assistant') && r.request().method() === 'PATCH');
  await reset(page).click();
  const result = await cleared;
  expect(result.status()).toBe(204);
  for (const name of ['x-session-marker', 'x-conversation']) {
    const value = (await sent).headers()[name];
    expect(Boolean(value && value === result.request().headers()[name])).toBe(true);
  }
  await expect(question(page)).toHaveValue('');
});

test('mixed Cyrillic and Lithuanian survive submission, rendering and reset', async ({ app, page }) => {
  const message = 'Как читаются ą č ę ė į š ų ū ž?';
  await open(page, app.tracks.LITHUANIAN);
  await page.route('**/api/assistant', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    expect(route.request().postDataJSON().message).toBe(message);
    await route.fulfill({ json: { text: 'Пример · į mokyklą', usage: null, recommendation: null } });
  });
  await question(page).fill(message);
  await submit(page).click();
  await expect(page.getByRole('log')).toContainText(message);
  await expect(page.getByRole('log')).toContainText('Пример · į mokyklą');
  await reset(page).click();
  await expect(page.getByRole('log')).toBeEmpty();
});

for (const [course, title] of [['PYTHON', 'Type Conversion'], ['LITHUANIAN', 'Accusative Case']]) {
  test(course + ' recorded next topic is separate from guidance and clears on reset', async ({ app, page }) => {
    await open(page, app.tracks[course]);
    await page.route('**/api/assistant', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      expect(route.request().postDataJSON().scenario).toBe('next');
      await route.fulfill({ json: {
        text: 'Your latest attempt was incorrect. Review ' + title + ', then retry the exercise.',
        usage: null, recommendation: { topic_id: '2', title },
      } });
    });
    await page.getByLabel('What do you need?').selectOption('next');
    await question(page).fill('What should I review?');
    await submit(page).click();
    const log = page.getByRole('log');
    const target = page.getByText('Official recommendation · ' + title);
    await expect(log).toContainText('Assistant · recorded result');
    await expect(log).not.toContainText('AI guidance');
    await expect(target).toBeVisible();
    await reset(page).click();
    await expect(log).toBeEmpty();
    await expect(target).toHaveCount(0);
  });
}


for (const [course, message, reply] of [
  [
    'PYTHON',
    'Why are strings and integers different?',
    'A string represents text, while an integer represents a whole number.',
  ],
  [
    'LITHUANIAN',
    'Why do Lithuanian nouns change their endings?',
    'Noun endings indicate grammatical case and the role of a noun in a sentence.',
  ],
]) {
  test(course + ' concept scenario sends scoped AI guidance and clears on reset', async ({ app, page }) => {
    await open(page, app.tracks[course]);

    const topic = page.getByRole('combobox', {
      name: 'Topic',
      exact: true,
    });
    const topicId = await topic.inputValue();
    expect(topicId).toMatch(/^[1-9]\d*$/);

    let calls = 0;

    await page.route('**/api/assistant', async route => {
      if (route.request().method() !== 'POST') return route.continue();

      calls++;

      expect(route.request().postDataJSON()).toEqual({
        message,
        scenario: 'concept',
        topic_id: topicId,
      });

      await route.fulfill({
        json: {
          text: reply,
          usage: null,
          recommendation: null,
        },
      });
    });

    const scenario = page.getByLabel('What do you need?');

    await expect(
      scenario.locator('option[value="concept"]')
    ).toHaveText('Explain a concept');

    await scenario.selectOption('concept');
    await expect(scenario).toHaveValue('concept');

    await question(page).fill(message);
    await submit(page).click();

    const log = page.getByRole('log');

    await expect(log).toContainText(message);
    await expect(log).toContainText(reply);
    await expect(log).toContainText('You · concept');
    await expect(log).toContainText('Assistant · AI guidance');
    await expect(log).not.toContainText('recorded result');

    await expect(page.getByRole('status')).toContainText(
      'No current recommendation.'
    );

    await expect(question(page)).toHaveValue('');
    expect(calls).toBe(1);

    await reset(page).click();

    await expect(log).toBeEmpty();
    await expect(question(page)).toHaveValue('');
    await expect(question(page)).toBeFocused();
  });
}
