import { createHash } from 'node:crypto';
import { readdir, readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MATRIX_ROOT = path.join(ROOT, 'docs', 'matrices');
const DEFAULT_OUTPUT = path.join(ROOT, 'test-results', 'agent-drafts', 'scope-plan.json');
const DEFAULT_DRAFT_DIRECTORY = path.join(ROOT, 'test-results', 'agent-drafts');
const PRIORITIES = ['P1', 'P2', 'P3'];

function isWithin(directory, target) {
  const relative = path.relative(directory, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function readOptionValue(args, index, option) {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${option} requires a value.`);
  }
  return value;
}

function parseOptions(args) {
  const options = {
    matrixTargets: ['docs/matrices'],
    priorities: null,
    selectedOnly: false,
    outputPath: DEFAULT_OUTPUT,
    generateDrafts: false,
    draftDirectory: DEFAULT_DRAFT_DIRECTORY,
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--matrices') {
      options.matrixTargets = readOptionValue(args, index, argument)
        .split(',')
        .map((target) => target.trim())
        .filter(Boolean);
      index += 1;
    } else if (argument === '--priorities') {
      const requested = readOptionValue(args, index, argument)
        .split(',')
        .map((priority) => priority.trim().toUpperCase())
        .filter(Boolean);
      const invalid = requested.filter((priority) => !PRIORITIES.includes(priority));
      if (invalid.length > 0) {
        throw new Error(`Unsupported priority value(s): ${invalid.join(', ')}.`);
      }
      options.priorities = [...new Set(requested)];
      index += 1;
    } else if (argument === '--selected-only') {
      options.selectedOnly = true;
    } else if (argument === '--out') {
      options.outputPath = path.resolve(ROOT, readOptionValue(args, index, argument));
      index += 1;
    } else if (argument === '--generate-drafts') {
      options.generateDrafts = true;
    } else if (argument === '--draft-dir') {
      options.draftDirectory = path.resolve(ROOT, readOptionValue(args, index, argument));
      index += 1;
    } else {
      throw new Error(`Unknown option: ${argument}`);
    }
  }

  if (options.matrixTargets.length === 0) {
    throw new Error('--matrices must include at least one path.');
  }
  if (options.priorities?.length === 0) {
    throw new Error('--priorities must include at least one of P1, P2, or P3.');
  }
  return options;
}

function globToRegExp(pattern) {
  let source = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === '*' && pattern[index + 1] === '*') {
      if (pattern[index + 2] === '/') {
        source += '(?:.*/)?';
        index += 2;
      } else {
        source += '.*';
        index += 1;
      }
    } else if (character === '*') {
      source += '[^/]*';
    } else if (character === '?') {
      source += '[^/]';
    } else {
      source += character.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
    }
  }
  return new RegExp(`${source}$`);
}

async function walkJsonFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkJsonFiles(target)));
    } else if (
      entry.isFile() &&
      path.extname(entry.name).toLowerCase() === '.json' &&
      entry.name !== 'schema.matrix.json'
    ) {
      files.push(target);
    }
  }
  return files;
}

async function expandMatrixTargets(targets) {
  const allMatrices = await walkJsonFiles(MATRIX_ROOT);
  const selected = new Set();
  for (const target of targets) {
    const absoluteTarget = path.resolve(ROOT, target);
    if (!isWithin(MATRIX_ROOT, absoluteTarget)) {
      throw new Error(`Matrix path must stay under docs/matrices: ${target}`);
    }

    if (/[*?]/.test(absoluteTarget)) {
      const relativePattern = path.relative(ROOT, absoluteTarget).split(path.sep).join('/');
      const matcher = globToRegExp(relativePattern);
      for (const file of allMatrices) {
        const relativeFile = path.relative(ROOT, file).split(path.sep).join('/');
        if (matcher.test(relativeFile)) selected.add(file);
      }
      continue;
    }

    let fileStat;
    try {
      fileStat = await stat(absoluteTarget);
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(`Matrix path does not exist: ${target}`);
      }
      throw error;
    }
    if (fileStat.isDirectory()) {
      for (const file of allMatrices) {
        if (isWithin(absoluteTarget, file)) selected.add(file);
      }
    } else if (fileStat.isFile() && path.basename(absoluteTarget) !== 'schema.matrix.json') {
      selected.add(absoluteTarget);
    } else {
      throw new Error(`Matrix path is not a matrix JSON file: ${target}`);
    }
  }

  if (selected.size === 0) {
    throw new Error('No matrix JSON files matched the supplied paths.');
  }
  return [...selected].sort((left, right) => left.localeCompare(right));
}

function resolveReference(rootSchema, reference) {
  if (!reference.startsWith('#/')) {
    throw new Error(`Unsupported schema reference: ${reference}`);
  }
  return reference
    .slice(2)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((current, part) => current?.[part], rootSchema);
}

function matchesType(value, expectedType) {
  if (expectedType === 'object') {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
  if (expectedType === 'array') return Array.isArray(value);
  if (expectedType === 'integer') return Number.isInteger(value);
  if (expectedType === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expectedType === 'null') return value === null;
  return typeof value === expectedType;
}

function validateValue(value, schema, rootSchema, instancePath = '$') {
  if (!schema || typeof schema !== 'object') {
    throw new Error(`Invalid schema node at ${instancePath}.`);
  }
  if (schema.$ref) {
    return validateValue(value, resolveReference(rootSchema, schema.$ref), rootSchema, instancePath);
  }

  const errors = [];
  if (schema.type && !matchesType(value, schema.type)) {
    return [`${instancePath} must be ${schema.type}.`];
  }
  if (Object.hasOwn(schema, 'const') && value !== schema.const) {
    errors.push(`${instancePath} must equal ${JSON.stringify(schema.const)}.`);
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${instancePath} must be one of ${schema.enum.join(', ')}.`);
  }
  if (schema.type === 'string') {
    if (schema.minLength && value.length < schema.minLength) {
      errors.push(`${instancePath} must contain at least ${schema.minLength} character(s).`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${instancePath} does not match ${schema.pattern}.`);
    }
    if (schema.format === 'uri') {
      try {
        new URL(value);
      } catch {
        errors.push(`${instancePath} must be an absolute URI.`);
      }
    }
  }
  if (schema.type === 'array') {
    if (schema.minItems && value.length < schema.minItems) {
      errors.push(`${instancePath} must contain at least ${schema.minItems} item(s).`);
    }
    if (schema.items) {
      value.forEach((item, index) => {
        errors.push(...validateValue(item, schema.items, rootSchema, `${instancePath}[${index}]`));
      });
    }
  }
  if (
    schema.type === 'object' ||
    (value !== null && typeof value === 'object' && !Array.isArray(value) &&
      (schema.properties || schema.required || Object.hasOwn(schema, 'additionalProperties')))
  ) {
    for (const requiredProperty of schema.required || []) {
      if (!Object.hasOwn(value, requiredProperty)) {
        errors.push(`${instancePath}.${requiredProperty} is required.`);
      }
    }
    for (const [property, propertySchema] of Object.entries(schema.properties || {})) {
      if (Object.hasOwn(value, property)) {
        errors.push(...validateValue(value[property], propertySchema, rootSchema, `${instancePath}.${property}`));
      }
    }
    if (schema.additionalProperties === false) {
      for (const property of Object.keys(value)) {
        if (!Object.hasOwn(schema.properties || {}, property)) {
          errors.push(`${instancePath}.${property} is not allowed.`);
        }
      }
    }
  }
  for (const childSchema of schema.allOf || []) {
    errors.push(...validateValue(value, childSchema, rootSchema, instancePath));
  }
  if (schema.if) {
    const conditionErrors = validateValue(value, schema.if, rootSchema, instancePath);
    if (conditionErrors.length === 0 && schema.then) {
      errors.push(...validateValue(value, schema.then, rootSchema, instancePath));
    }
  }
  return errors;
}

function countsBy(values, key) {
  return Object.fromEntries(
    values.reduce((counts, value) => {
      counts.set(value[key], (counts.get(value[key]) || 0) + 1);
      return counts;
    }, new Map()),
  );
}

function priorityBreakdown(evaluated, candidates, draftCases) {
  return Object.fromEntries(
    PRIORITIES.map((priority) => [
      priority,
      {
        evaluated: evaluated.filter((item) => item.priority === priority).length,
        matchingFilters: candidates.filter((item) => item.priority === priority).length,
        selectedForDraft: draftCases.filter((item) => item.priority === priority).length,
      },
    ]),
  );
}

function slugify(value) {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) throw new Error(`Cannot derive a draft slug from "${value}".`);
  return slug;
}

function classNameFromSlug(slug) {
  const className = slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  return `${/^[A-Z]/.test(className) ? '' : 'Module'}${className}Page`;
}

function groupDraftCases(cases) {
  const groups = new Map();
  for (const testCase of cases) {
    const key = JSON.stringify([
      testCase.product,
      testCase.module,
      testCase.sourceUrl,
    ]);
    if (!groups.has(key)) {
      groups.set(key, {
        product: testCase.product,
        module: testCase.module,
        sourceUrl: testCase.sourceUrl,
        cases: [],
      });
    }
    groups.get(key).cases.push(testCase);
  }
  return [...groups.values()];
}

function renderPageObjectDraft(className, sourceUrl, cases) {
  return `import type { Locator, Page } from '@playwright/test';

export class ${className} {
  static readonly matrixCaseIds = ${JSON.stringify(cases.map((testCase) => testCase.caseId))} as const;

  constructor(private readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto(${JSON.stringify(sourceUrl)});
  }

  textbox(name: string): Locator {
    return this.page.getByRole('textbox', { name, exact: true });
  }

  button(name: string): Locator {
    return this.page.getByRole('button', { name, exact: true });
  }

  link(name: string): Locator {
    return this.page.getByRole('link', { name, exact: true });
  }

  text(name: string): Locator {
    return this.page.getByText(name, { exact: true });
  }
}
`;
}

function renderSpecDraft(group, folderName, draftDirectory) {
  const caseDefinitions = group.cases.map((testCase) => ({
    caseId: testCase.caseId,
    title: testCase.title,
    priority: testCase.priority,
    technique: testCase.technique,
    testData: testCase.testData || {},
    expectedResult: testCase.expectedResult,
    steps: testCase.steps,
  }));
  const moduleSlug = slugify(group.module);
  const productSlug = slugify(group.product);
  const className = classNameFromSlug(moduleSlug);
  const evidenceDirectory = path
    .relative(ROOT, path.join(draftDirectory, folderName, 'evidence'))
    .split(path.sep)
    .join('/');
  return `import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { ${className} } from './${className}.draft';

const selectedCases = ${JSON.stringify(caseDefinitions, null, 2)};

test.describe(${JSON.stringify(`${group.product} — ${group.module} (agent draft)`)}, () => {
  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === 'skipped') return;
    const caseId = testInfo.title.match(/^[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)*-\\d{3}/)?.[0];
    if (!caseId) return;

    const evidencePath = join(process.cwd(), ${JSON.stringify(evidenceDirectory)});
    await mkdir(evidencePath, { recursive: true });
    await page.screenshot({
      path: join(evidencePath, \`\${caseId}.png\`),
      fullPage: true,
    });
  });

  for (const matrixCase of selectedCases) {
    test(
      \`\${matrixCase.caseId}: \${matrixCase.title}\`,
      {
        tag: [
          ${JSON.stringify(`@${productSlug}`)},
          ${JSON.stringify(`@${moduleSlug}`)},
          \`@\${matrixCase.caseId}\`,
          \`@\${matrixCase.priority}\`,
        ],
      },
      async ({ page }) => {
        test.fixme(true, 'Draft only: review matrix actions, selectors, and assertions before promotion.');
        const pageObject = new ${className}(page);
        await pageObject.open();
        for (const step of matrixCase.steps) {
          await test.step(\`Paso \${step.stepNumber}: \${step.action}\`, async () => {
            // TODO: implement the action and assert step.expectedResult.
          });
        }
      },
    );
  }
});
`;
}

async function writeDrafts(draftCases, draftDirectory) {
  const allowedDraftRoot = path.join(ROOT, 'test-results', 'agent-drafts');
  if (!isWithin(allowedDraftRoot, draftDirectory)) {
    throw new Error('Draft output must stay under test-results/agent-drafts/.');
  }
  if (draftCases.length === 0) {
    throw new Error('--generate-drafts requires at least one selected case.');
  }

  const generatedFiles = [];
  const groups = groupDraftCases(draftCases);
  const moduleNames = groups.map(
    (group) => `${slugify(group.product)}-${slugify(group.module)}`,
  );
  for (const group of groups) {
    const productSlug = slugify(group.product);
    const moduleSlug = slugify(group.module);
    const baseFolderName = `${productSlug}-${moduleSlug}`;
    const folderName = moduleNames.filter((name) => name === baseFolderName).length > 1
      ? `${baseFolderName}-${createHash('sha256')
        .update(group.sourceUrl)
        .digest('hex')
        .slice(0, 8)}`
      : baseFolderName;
    const moduleDirectory = path.join(draftDirectory, folderName);
    const className = classNameFromSlug(moduleSlug);
    const pageDraftPath = path.join(moduleDirectory, `${className}.draft.ts`);
    const specDraftPath = path.join(moduleDirectory, `${moduleSlug}.draft.spec.ts`);
    await mkdir(moduleDirectory, { recursive: true });
    await writeFile(
      pageDraftPath,
      renderPageObjectDraft(className, group.sourceUrl, group.cases),
      'utf8',
    );
    await writeFile(
      specDraftPath,
      renderSpecDraft(group, folderName, draftDirectory),
      'utf8',
    );
    generatedFiles.push(pageDraftPath, specDraftPath);
  }
  return generatedFiles;
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const schemaPath = path.join(MATRIX_ROOT, 'schema.matrix.json');
  const schema = JSON.parse(await readFile(schemaPath, 'utf8'));
  const matrixFiles = await expandMatrixTargets(options.matrixTargets);
  const evaluated = [];
  const seenCaseIds = new Set();

  for (const matrixFile of matrixFiles) {
    const matrix = JSON.parse(await readFile(matrixFile, 'utf8'));
    const errors = validateValue(matrix, schema, schema);
    if (errors.length > 0) {
      throw new Error(
        `Matrix validation failed for ${path.relative(ROOT, matrixFile)}:\\n- ${errors.join('\\n- ')}`,
      );
    }
    for (const testCase of matrix.cases) {
      if (seenCaseIds.has(testCase.caseId)) {
        throw new Error(`Duplicate caseId across selected matrices: ${testCase.caseId}`);
      }
      seenCaseIds.add(testCase.caseId);
      evaluated.push({
        matrixPath: path.relative(ROOT, matrixFile).split(path.sep).join('/'),
        product: matrix.product,
        module: matrix.module,
        sourceUrl: matrix.sourceUrl,
        ...testCase,
      });
    }
  }

  const candidates = evaluated.filter(
    (testCase) =>
      (!options.priorities || options.priorities.includes(testCase.priority)) &&
      (!options.selectedOnly || testCase.selectionStatus === 'selected'),
  );
  const draftCases = candidates.filter((testCase) => testCase.selectionStatus === 'selected');
  const candidateIds = new Set(candidates.map((testCase) => testCase.caseId));
  const excludedCases = evaluated
    .filter((testCase) => !candidateIds.has(testCase.caseId))
    .map((testCase) => ({
      caseId: testCase.caseId,
      priority: testCase.priority,
      selectionStatus: testCase.selectionStatus,
      rationale: testCase.rationale,
      exclusionRationale: testCase.exclusionRationale || null,
      reason: [
        options.priorities && !options.priorities.includes(testCase.priority)
          ? 'priority-filter'
          : null,
        options.selectedOnly && testCase.selectionStatus !== 'selected'
          ? 'selection-status-filter'
          : null,
      ].filter(Boolean),
    }));

  const plan = {
    schemaVersion: '1.0',
    generatedAt: new Date().toISOString(),
    sourceMatrixFiles: matrixFiles.map((file) =>
      path.relative(ROOT, file).split(path.sep).join('/'),
    ),
    filters: {
      priorities: options.priorities,
      selectedOnly: options.selectedOnly,
    },
    summary: {
      totalCasesEvaluated: evaluated.length,
      matchingFilters: candidates.length,
      selectedForDraft: draftCases.length,
      selectionStatusCounts: countsBy(evaluated, 'selectionStatus'),
      priorityBreakdown: priorityBreakdown(evaluated, candidates, draftCases),
    },
    cases: candidates,
    selectedCases: draftCases,
    excludedCases,
  };

  await mkdir(path.dirname(options.outputPath), { recursive: true });
  await writeFile(options.outputPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  console.log(`Scope plan written: ${path.relative(ROOT, options.outputPath)}`);
  console.log(
    `Cases evaluated: ${evaluated.length}; matching filters: ${candidates.length}; selected for draft: ${draftCases.length}.`,
  );
  for (const priority of PRIORITIES) {
    const counts = plan.summary.priorityBreakdown[priority];
    console.log(
      `${priority}: ${counts.evaluated} evaluated, ${counts.selectedForDraft} selected for draft.`,
    );
  }

  if (options.generateDrafts) {
    const generated = await writeDrafts(draftCases, options.draftDirectory);
    for (const file of generated) {
      console.log(`Draft written: ${path.relative(ROOT, file)}`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
