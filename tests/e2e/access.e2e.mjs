import { expect, test } from './fixtures.mjs';

test('assessor signs in through OIDC and signs out in the browser', async ({ context, page }) => {
  await context.clearCookies();
  await page.goto('/courses');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.locator('input[name=login]').fill('demo-assessor');
  await page.locator('input[name=password]').fill('synthetic');
  await page.locator('form button[type=submit]').click();
  const consent = page.getByRole('button', { name: 'Continue', exact: true });
  await consent.click();
  await expect(page.getByRole('link', { name: 'Introduction to Python' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Introduction to Python' })).toHaveCount(0);
  expect((await page.request.get('/api/courses')).status()).toBe(401);
});
