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
