const fs = require('node:fs/promises');
const path = require('node:path');
const { loadReportConfig } = require('./report-config');
const { validateManifest } = require('./validate-manifest');
const { matchesScopePrefix, readScopePrefix } = require('./report-scope');

const ENVIRONMENT_BLOCK_PATTERN =
  /\b(?:cloudflare|cloud\s*flare|waf|web application firewall|security verification|security challenge|verify you are human|checking your browser)\b/i;

function environmentBlockReason(diagnostic) {
  return ENVIRONMENT_BLOCK_PATTERN.test(diagnostic)
    ? 'WAF/Cloudflare security verification'
    : null;
}

function resultDiagnostic(result) {
  const errors = Array.isArray(result?.errors) ? result.errors : [];
  return [
    result?.error?.message,
    ...errors.map((error) => error?.message),
  ].filter(Boolean).join('\n');
}

function readOption(args, option, fallback) {
  const index = args.indexOf(option);
  if (index === -1) return fallback;
  if (!args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`${option} requires a path`);
  }
  return args[index + 1];
}

function relativeEvidencePath(ticketDirectory, fileName) {
  return path.posix.join(ticketDirectory, fileName);
}

function evidenceKey(value) {
  return path.posix.basename(String(value).replace(/\\/g, '/')).toLowerCase();
}

function caseIdFromText(value) {
  return value.match(/\b[A-Z][A-Z0-9]+-\d+\b/)?.[0] || null;
}

function normalizeStatus(status, diagnostic = '') {
  let normalizedStatus = 'unknown';
  if (status === 'passed') normalizedStatus = 'passed';
  else if (status === 'skipped' || status === 'interrupted') normalizedStatus = 'skipped';
  else if (status === 'timedOut') normalizedStatus = 'timedOut';
  else if (status === 'failed' || status === 'unexpected') normalizedStatus = 'failed';

  if (
    ['failed', 'timedOut', 'unknown'].includes(normalizedStatus) &&
    ENVIRONMENT_BLOCK_PATTERN.test(diagnostic)
  ) {
    return 'ENV_BLOCK';
  }
  return normalizedStatus;
}

function collectPlaywrightCases(report) {
  const records = new Map();
  const visit = (suites = []) => {
    for (const suite of suites) {
      for (const spec of suite.specs || []) {
        const caseId = caseIdFromText(`${spec.title || ''} ${spec.file || ''}`);
        if (caseId) {
          const testResults = (spec.tests || []).flatMap((test) => test.results || []);
          const lastResult = testResults[testResults.length - 1];
          const diagnostic = resultDiagnostic(lastResult);
          records.set(caseId, {
            title: spec.title || caseId,
            status: normalizeStatus(lastResult?.status, diagnostic),
            durationMs: Number.isInteger(lastResult?.duration) ? lastResult.duration : null,
            diagnostic,
            hasResult: Boolean(lastResult),
          });
        }
      }
      visit(suite.suites || []);
    }
  };
  visit(report.suites || []);
  return records;
}

async function readJsonIfPresent(filePath, warnings, label) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      warnings.push(`${label} is missing: ${path.relative(process.cwd(), filePath)}`);
      return null;
    }
    throw new Error(`Unable to read ${label} ${filePath}: ${error.message}`);
  }
}

async function readPngDimensions(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const header = Buffer.alloc(24);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (bytesRead < 24 || !header.subarray(0, 8).equals(signature) || header.toString('ascii', 12, 16) !== 'IHDR') {
      return null;
    }
    return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
  } finally {
    await handle.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const root = path.resolve(__dirname, '..');
  const config = await loadReportConfig(args);
  const scopePrefix = readScopePrefix(args);
  const outputPath = path.resolve(root, readOption(args, '--out', 'evidence/manifest.json'));
  const playwrightReportPath = path.resolve(
    root,
    readOption(args, '--playwright-report', 'test-results/report.json'),
  );
  const seedPath = path.resolve(root, readOption(args, '--seed', 'evidence/manifest.example.json'));
  const evidenceRoot = path.join(root, 'evidence');
  const warnings = [];
  const seed = await readJsonIfPresent(seedPath, warnings, 'manifest seed');
  const playwrightReport = await readJsonIfPresent(
    playwrightReportPath,
    warnings,
    'Playwright JSON report',
  );
  const playwrightCases = playwrightReport ? collectPlaywrightCases(playwrightReport) : new Map();
  const templateCases = new Map((seed?.cases || []).map((testCase) => [testCase.caseId, testCase]));
  const discoveredFiles = new Map();

  let ticketDirectories = [];
  try {
    ticketDirectories = await fs.readdir(evidenceRoot, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    warnings.push(`Evidence directory is missing: ${path.relative(root, evidenceRoot)}`);
  }

  for (const ticketDirectory of ticketDirectories
    .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
    .sort((left, right) => left.name.localeCompare(right.name))) {
    const ticketPath = path.join(evidenceRoot, ticketDirectory.name);
    const entries = await fs.readdir(ticketPath, { withFileTypes: true });
    for (const entry of entries.filter((item) => item.isFile()).sort((a, b) => a.name.localeCompare(b.name))) {
      const caseId = caseIdFromText(entry.name);
      if (!caseId) continue;
      if (!discoveredFiles.has(caseId)) discoveredFiles.set(caseId, []);
      const caseFiles = discoveredFiles.get(caseId);
      if (caseFiles.some((file) => evidenceKey(file.fileName) === evidenceKey(entry.name))) {
        continue;
      }
      caseFiles.push({
        ticketKey: ticketDirectory.name,
        fileName: entry.name,
        fullPath: path.join(ticketPath, entry.name),
      });
    }
  }

  const knownDefectCaseIds = [...templateCases.values()]
    .filter((testCase) => testCase.defectType && matchesScopePrefix(testCase, scopePrefix))
    .map((testCase) => testCase.caseId);
  const candidateCaseIds = new Set([
    ...playwrightCases.keys(),
    ...discoveredFiles.keys(),
    ...knownDefectCaseIds,
  ]);
  const caseIds = new Set([...candidateCaseIds].filter((caseId) => {
    if (!scopePrefix) return true;
    const template = templateCases.get(caseId) || {};
    const files = discoveredFiles.get(caseId) || [];
    return matchesScopePrefix({
      caseId,
      jiraKey: files[0]?.ticketKey || template.jiraKey,
      evidence: files.map((file) => ({ path: file.fileName })),
    }, scopePrefix);
  }));
  if (scopePrefix && caseIds.size === 0) {
    throw new Error(`No manifest cases match scope prefix "${scopePrefix}".`);
  }
  const cases = [];
  const defects = [];

  for (const caseId of [...caseIds].sort()) {
    const template = templateCases.get(caseId) || {};
    const execution = playwrightCases.get(caseId) || {};
    const files = discoveredFiles.get(caseId) || [];
    const jiraKey = files[0]?.ticketKey || template.jiraKey;
    if (!jiraKey) {
      warnings.push(`${caseId} has no Jira key in the seed manifest or evidence directory.`);
      continue;
    }

    const channel = template.channel || 'web-desktop';
    const evidenceTemplates = new Map();
    for (const item of template.evidence || []) {
      const key = evidenceKey(item.path);
      if (!evidenceTemplates.has(key)) evidenceTemplates.set(key, item);
    }
    const evidenceByScreenshot = new Map();
    for (const file of files.filter((item) =>
      ['.png', '.jpg', '.jpeg'].includes(path.extname(item.fileName).toLowerCase()),
    )) {
      const relativePath = relativeEvidencePath(file.ticketKey, file.fileName);
      const key = evidenceKey(file.fileName);
      if (evidenceByScreenshot.has(key)) continue;
      const evidenceTemplate = evidenceTemplates.get(key) || {};
      const item = {
        path: relativePath,
        channel: evidenceTemplate.channel || channel,
        description: evidenceTemplate.description || path.parse(file.fileName).name,
        exists: true,
      };
      if (path.extname(file.fileName).toLowerCase() === '.png') {
        const dimensions = await readPngDimensions(file.fullPath);
        if (dimensions) item.dimensions = dimensions;
      }
      evidenceByScreenshot.set(key, item);
    }

    for (const evidenceTemplate of template.evidence || []) {
      const key = evidenceKey(evidenceTemplate.path);
      if (evidenceByScreenshot.has(key)) continue;
      evidenceByScreenshot.set(key, { ...evidenceTemplate, exists: false });
      if (path.extname(evidenceTemplate.path).toLowerCase() === '.png') {
        warnings.push(`Optional evidence is missing: ${evidenceTemplate.path}`);
      }
    }
    const evidence = [...evidenceByScreenshot.values()];

    const reportFile = files.find(
      (file) => path.extname(file.fileName).toLowerCase() === '.md',
    );
    const markdownReport = reportFile
      ? relativeEvidencePath(reportFile.ticketKey, reportFile.fileName)
      : template.markdownReport || null;
    const reportText = reportFile
      ? await fs.readFile(reportFile.fullPath, 'utf8')
      : '';
    const canClassifyEnvironmentBlock =
      !execution.hasResult ||
      ['failed', 'timedOut', 'unknown', 'ENV_BLOCK'].includes(execution.status);
    const blockReason = canClassifyEnvironmentBlock
      ? environmentBlockReason(`${execution.diagnostic}\n${reportText}`)
      : null;
    if (markdownReport && !reportFile) {
      warnings.push(`Markdown report is missing: ${markdownReport}`);
    }

    let viewport = template.viewport || null;
    if (!viewport) {
      const pngEvidence = evidence.find(
        (item) => item.exists && path.extname(item.path).toLowerCase() === '.png' && item.dimensions,
      );
      if (pngEvidence) {
        viewport = { width: pngEvidence.dimensions.width, height: pngEvidence.dimensions.height };
      }
    }

    const testCase = {
      caseId,
      jiraKey,
      title: execution.title || template.title || caseId,
      channel,
      viewport,
      status: blockReason ? 'ENV_BLOCK' : execution.status || template.status || 'unknown',
      durationMs: execution.durationMs ?? template.durationMs ?? null,
      markdownReport,
      evidence,
      steps: evidence.map((item, index) => ({
        stepNumber: index + 1,
        description: item.description || path.basename(item.path),
        channel: item.channel,
        evidencePath: item.path,
      })).filter((step, index, steps) =>
        steps.findIndex((candidate) =>
          candidate.stepNumber === step.stepNumber ||
          (candidate.evidencePath && candidate.evidencePath === step.evidencePath),
        ) === index,
      ),
      defectType: template.defectType || null,
      defectDescription: template.defectDescription || '',
      ...(blockReason ? { environmentBlockReason: blockReason } : {}),
    };
    cases.push(testCase);

    if (testCase.defectType) {
      defects.push({
        jiraKey: testCase.jiraKey,
        type: testCase.defectType,
        description: testCase.defectDescription,
        caseId: testCase.caseId,
      });
    }
  }

  const manifest = {
    schemaVersion: '1.0',
    generatedAt: new Date().toISOString(),
    project: {
      projectCode: config.projectCode,
      projectName: config.projectName,
      packageCode: config.packageCode,
      packageDescription: config.packageDescription,
      environment: config.environmentMode,
      ciUrl: config.ciUrl || '',
      pagesUrl: config.pagesUrl || '',
    },
    cases,
    defects,
    warnings,
  };

  const validationErrors = validateManifest(manifest);
  if (validationErrors.length > 0) {
    throw new Error(`Generated manifest is invalid:\n- ${validationErrors.join('\n- ')}`);
  }

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`Manifest written: ${path.relative(root, outputPath)} (${cases.length} case(s)).`);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
