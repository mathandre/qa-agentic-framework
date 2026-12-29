import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { LoginPage } from '../../pages/nopcommerce/LoginPage';

type ReportCaseId = 'NC-001' | 'NC-002';

const CASES: Record<ReportCaseId, {
  matrixCaseId: string;
  ticket: string;
  title: string;
}> = {
  'NC-001': {
    matrixCaseId: 'NOP-LOGIN-001',
    ticket: 'NOP-101',
    title: 'Visualizar el formulario de Log in',
  },
  'NC-002': {
    matrixCaseId: 'NOP-LOGIN-002',
    ticket: 'NOP-102',
    title: 'Rechazar credenciales inválidas',
  },
} as const;

async function capture(page: Page, caseId: ReportCaseId, step: number, name: string) {
  const { ticket } = CASES[caseId];
  const directory = join(process.cwd(), 'evidence', ticket);
  await mkdir(directory, { recursive: true });
  await page.screenshot({
    path: join(directory, `${caseId}-${String(step).padStart(2, '0')}-${name}.png`),
    fullPage: true,
  });
}

async function writeCaseReport(testInfo: TestInfo): Promise<void> {
  const caseId = testInfo.title.match(/\bNC-\d{3}\b/)?.[0];
  if (caseId !== 'NC-001' && caseId !== 'NC-002') return;

  const details = CASES[caseId];
  const directory = join(process.cwd(), 'evidence', details.ticket);
  await mkdir(directory, { recursive: true });
  const report = [
    `# ${caseId} — ${details.title}`,
    '',
    `- Caso de matriz: ${details.matrixCaseId}`,
    `- Ticket Jira: ${details.ticket}`,
    `- Resultado: ${testInfo.status ?? 'unknown'}`,
    `- Duración: ${testInfo.duration} ms`,
    `- Test: ${testInfo.title}`,
    testInfo.error ? `- Error: ${testInfo.error.message}` : '',
    '',
  ]
    .filter(Boolean)
    .join('\n');
  await writeFile(join(directory, `${caseId}-report.md`), report, 'utf8');
}

test.describe('nopCommerce — Log in (isolated)', () => {
  test.afterEach(async ({}, testInfo) => {
    await writeCaseReport(testInfo);
  });

  test(
    'NC-001 [NOP-LOGIN-001]: Visualizar el formulario de Log in',
    { tag: ['@nop-login', '@NOP-LOGIN-001', '@P1'] },
    async ({ page }) => {
      const loginPage = new LoginPage(page);
      await loginPage.openHome();
      await capture(page, 'NC-001', 1, 'home');
      await loginPage.openLoginFromHeader();

      await expect(loginPage.email).toBeVisible();
      await expect(loginPage.password).toBeVisible();
      await expect(loginPage.rememberMe).toBeVisible();
      await expect(loginPage.forgotPasswordLink).toBeVisible();
      await expect(loginPage.loginButton).toBeVisible();
      await capture(page, 'NC-001', 2, 'login-form');
    },
  );

  test(
    'NC-002 [NOP-LOGIN-002]: Rechazar credenciales inválidas',
    { tag: ['@nop-login', '@NOP-LOGIN-002', '@P1'] },
    async ({ page }) => {
      const loginPage = new LoginPage(page);
      await loginPage.openLogin();
      await loginPage.enterCredentials('qa.invalid@example.com', 'WrongPass123!');
      await loginPage.submit();
      await expect(loginPage.loginError).toBeVisible();
      await capture(page, 'NC-002', 1, 'invalid-credentials-result');
      await expect(loginPage.loginLink).toBeVisible();
      await expect(page.getByRole('link', { name: 'Log out', exact: true })).toHaveCount(0);
      await capture(page, 'NC-002', 2, 'login-error-message');
    },
  );
});
