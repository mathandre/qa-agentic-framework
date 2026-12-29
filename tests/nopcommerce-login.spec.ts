import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect, type Page, type TestInfo } from '@playwright/test';

const HOME_URL = 'https://demo.nopcommerce.com/';
const LOGIN_URL = new URL('login', HOME_URL).toString();

async function ensureDemoAvailable(page: Page) {
  const challenge = page.getByRole('heading', {
    name: 'Performing security verification',
    exact: true,
  });
  if (await challenge.isVisible()) {
    throw new Error('nopCommerce demo is blocked by its Cloudflare security verification.');
  }
}

async function writeCaseReport(
  caseId: string,
  title: string,
  testInfo: TestInfo,
) {
  const evidenceDirectory = join(process.cwd(), 'evidence', caseId);
  await mkdir(evidenceDirectory, { recursive: true });

  const report = [
    `# ${caseId} — ${title}`,
    '',
    `- Resultado: ${testInfo.status ?? 'unknown'}`,
    `- Duración: ${testInfo.duration} ms`,
    `- Test: ${testInfo.title}`,
    testInfo.error ? `- Error: ${testInfo.error.message}` : '',
    '',
  ]
    .filter(Boolean)
    .join('\n');

  await writeFile(join(evidenceDirectory, `${caseId}-report.md`), report, 'utf8');
}

test.describe('nopCommerce — Log in', () => {
  test.afterEach(async ({}, testInfo) => {
    const reportDetails: Record<string, string> = {
      'NOP-001': 'Visualización del formulario de Log in',
      'NOP-002': 'Validación de credenciales inválidas',
    };
    const caseId = testInfo.title.match(/\bNOP-\d+\b/)?.[0];
    if (!caseId) return;
    await writeCaseReport(caseId, reportDetails[caseId] ?? testInfo.title, testInfo);
  });

  test(
    'NOP-001: Visualización del formulario de Log in',
    { tag: '@nop-login' },
    async ({ page }) => {
      const evidenceDirectory = join(process.cwd(), 'evidence', 'NOP-001');
      await mkdir(evidenceDirectory, { recursive: true });

      await page.goto(HOME_URL);
      await expect(page).toHaveURL(HOME_URL);
      await ensureDemoAvailable(page);
      await page.screenshot({
        path: join(evidenceDirectory, 'NOP-001-01-entry-home.png'),
        fullPage: true,
      });

      await page.getByRole('link', { name: 'Log in', exact: true }).click();
      await expect(page).toHaveURL(/\/login/);

      await expect(page.getByLabel('Email:', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Password:', { exact: true })).toBeVisible();
      await expect(page.getByLabel(/Remember me/)).toBeVisible();
      await expect(page.getByRole('link', { name: 'Forgot password?', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();

      await page.screenshot({
        path: join(evidenceDirectory, 'NOP-001-02-login-form.png'),
        fullPage: true,
      });
    },
  );

  test(
    'NOP-002: Validación de credenciales inválidas',
    { tag: '@nop-login' },
    async ({ page }) => {
      const evidenceDirectory = join(process.cwd(), 'evidence', 'NOP-002');
      await mkdir(evidenceDirectory, { recursive: true });

      await page.goto(LOGIN_URL);
      await ensureDemoAvailable(page);
      await expect(page).toHaveURL(/\/login/);

      await page.getByLabel('Email:', { exact: true }).fill('qa.invalid@example.com');
      await page.getByLabel('Password:', { exact: true }).fill('WrongPass123!');
      await page.getByRole('button', { name: 'Log in', exact: true }).click();
      await expect(page.getByText('Login was unsuccessful.', { exact: false })).toBeVisible();

      await page.screenshot({
        path: join(evidenceDirectory, 'NOP-002-01-invalid-credentials-submit.png'),
        fullPage: true,
      });

      await expect(page.getByRole('link', { name: 'Log in', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Log out', exact: true })).toHaveCount(0);
      await page.screenshot({
        path: join(evidenceDirectory, 'NOP-002-02-login-error-message.png'),
        fullPage: true,
      });
    },
  );
});
