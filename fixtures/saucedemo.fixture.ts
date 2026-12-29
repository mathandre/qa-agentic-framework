import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import { LoginPage } from '../pages/saucedemo/LoginPage';

export interface SauceDemoEvidence {
  readonly caseId: string;
  readonly matrixCaseId: string;
  capture(description: string): Promise<string>;
  writeMarkdown(testInfo: TestInfo): Promise<void>;
}

interface SauceDemoFixtures {
  loginPage: LoginPage;
  evidence: SauceDemoEvidence;
}

function testCaseIds(testInfo: TestInfo) {
  const caseId = testInfo.title.match(/\b(?:SD|SC)-\d{3}\b/)?.[0];
  if (!caseId) {
    throw new Error(`Sauce Demo test title has no report case ID: ${testInfo.title}`);
  }
  const matrixCaseId = testInfo.title.match(/\[(SD-(?:LOGIN|CHECKOUT)-\d{3})\]/)?.[1];
  if (!matrixCaseId) {
    throw new Error(`Sauce Demo test title has no matrix case ID: ${testInfo.title}`);
  }
  const number = Number(caseId.slice(3));
  return {
    caseId,
    matrixCaseId,
    jiraKey: `SAUCE-${caseId.startsWith('SC-') ? number + 100 : number}`,
  };
}

function fileSlug(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function createEvidenceContext(page: Page, testInfo: TestInfo): Promise<SauceDemoEvidence> {
  const ids = testCaseIds(testInfo);
  const evidenceDirectory = join(process.cwd(), 'evidence', ids.jiraKey);
  const captures: string[] = [];
  let stepNumber = 0;

  return {
    caseId: ids.caseId,
    matrixCaseId: ids.matrixCaseId,
    async capture(description: string) {
      stepNumber += 1;
      await mkdir(evidenceDirectory, { recursive: true });
      const fileName = `${ids.caseId}-${String(stepNumber).padStart(2, '0')}-${fileSlug(description)}.png`;
      const filePath = join(evidenceDirectory, fileName);
      await page.screenshot({ path: filePath, fullPage: true });
      captures.push(fileName);
      return filePath;
    },
    async writeMarkdown(currentTestInfo: TestInfo) {
      await mkdir(evidenceDirectory, { recursive: true });
      const report = [
        `# ${ids.caseId} — ${currentTestInfo.title}`,
        '',
        `- Caso de matriz: ${ids.matrixCaseId}`,
        `- Ticket Jira: ${ids.jiraKey}`,
        `- Resultado: ${currentTestInfo.status ?? 'unknown'}`,
        `- Duración: ${currentTestInfo.duration} ms`,
        `- Capturas: ${captures.length ? captures.join(', ') : 'ninguna'}`,
        currentTestInfo.error ? `- Error: ${currentTestInfo.error.message}` : '',
        '',
      ]
        .filter(Boolean)
        .join('\n');
      await writeFile(join(evidenceDirectory, `${ids.caseId}-report.md`), report, 'utf8');
    },
  };
}

export const test = base.extend<SauceDemoFixtures>({
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  evidence: async ({ page }, use, testInfo) => {
    await use(await createEvidenceContext(page, testInfo));
  },
});

export { expect };
