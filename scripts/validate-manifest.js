const fs = require('node:fs/promises');
const path = require('node:path');

const CHANNELS = new Set(['web-desktop', 'web-mobile', 'mobile-app']);
const STATUSES = new Set(['passed', 'failed', 'skipped', 'timedOut', 'unknown', 'ENV_BLOCK']);
const TICKET_PATTERN = /^[A-Z][A-Z0-9]+-[0-9]+$/;

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function addError(errors, condition, message) {
  if (!condition) errors.push(message);
}

function normalizedEvidencePath(value) {
  return String(value).replace(/\\/g, '/').toLowerCase();
}

function validateManifest(manifest) {
  const errors = [];
  addError(errors, isObject(manifest), 'manifest must be an object');
  if (!isObject(manifest)) return errors;

  addError(errors, manifest.schemaVersion === '1.0', 'schemaVersion must be "1.0"');
  addError(
    errors,
    typeof manifest.generatedAt === 'string' && !Number.isNaN(Date.parse(manifest.generatedAt)),
    'generatedAt must be a valid date-time string',
  );
  addError(errors, isObject(manifest.project), 'project must be an object');
  if (isObject(manifest.project)) {
    for (const field of [
      'projectCode',
      'projectName',
      'packageCode',
      'packageDescription',
      'environment',
    ]) {
      addError(
        errors,
        typeof manifest.project[field] === 'string' && manifest.project[field].length > 0,
        `project.${field} must be a non-empty string`,
      );
    }
  }

  addError(errors, Array.isArray(manifest.cases), 'cases must be an array');
  if (Array.isArray(manifest.cases)) {
    for (const [caseIndex, testCase] of manifest.cases.entries()) {
      const location = `cases[${caseIndex}]`;
      addError(errors, isObject(testCase), `${location} must be an object`);
      if (!isObject(testCase)) continue;

      for (const field of ['caseId', 'jiraKey']) {
        addError(
          errors,
          typeof testCase[field] === 'string' && TICKET_PATTERN.test(testCase[field]),
          `${location}.${field} must be a valid ticket-style key`,
        );
      }
      addError(errors, typeof testCase.title === 'string' && !!testCase.title, `${location}.title is required`);
      addError(errors, CHANNELS.has(testCase.channel), `${location}.channel is invalid`);
      addError(errors, STATUSES.has(testCase.status), `${location}.status is invalid`);
      if (testCase.status === 'ENV_BLOCK') {
        addError(
          errors,
          typeof testCase.environmentBlockReason === 'string' &&
            testCase.environmentBlockReason.length > 0,
          `${location}.environmentBlockReason is required for ENV_BLOCK cases`,
        );
      }
      addError(
        errors,
        testCase.durationMs === null ||
          (Number.isInteger(testCase.durationMs) && testCase.durationMs >= 0),
        `${location}.durationMs must be null or a non-negative integer`,
      );
      addError(
        errors,
        testCase.markdownReport === null || typeof testCase.markdownReport === 'string',
        `${location}.markdownReport must be a string or null`,
      );

      if (testCase.viewport !== undefined && testCase.viewport !== null) {
        addError(
          errors,
          isObject(testCase.viewport) &&
            Number.isInteger(testCase.viewport.width) &&
            testCase.viewport.width > 0 &&
            Number.isInteger(testCase.viewport.height) &&
            testCase.viewport.height > 0,
          `${location}.viewport must include positive width and height`,
        );
      }

      addError(errors, Array.isArray(testCase.evidence), `${location}.evidence must be an array`);
      const evidencePaths = new Set();
      if (Array.isArray(testCase.evidence)) {
        for (const [evidenceIndex, evidence] of testCase.evidence.entries()) {
          const evidenceLocation = `${location}.evidence[${evidenceIndex}]`;
          addError(errors, isObject(evidence), `${evidenceLocation} must be an object`);
          if (!isObject(evidence)) continue;
          addError(errors, typeof evidence.path === 'string' && !!evidence.path, `${evidenceLocation}.path is required`);
          addError(errors, CHANNELS.has(evidence.channel), `${evidenceLocation}.channel is invalid`);
          addError(errors, typeof evidence.exists === 'boolean', `${evidenceLocation}.exists must be boolean`);
          if (typeof evidence.path === 'string' && evidence.path) {
            const key = normalizedEvidencePath(evidence.path);
            addError(errors, !evidencePaths.has(key), `${evidenceLocation}.path duplicates another screenshot`);
            evidencePaths.add(key);
          }
        }
      }

      addError(errors, Array.isArray(testCase.steps), `${location}.steps must be an array`);
      const stepNumbers = new Set();
      const linkedEvidencePaths = new Set();
      if (Array.isArray(testCase.steps)) {
        for (const [stepIndex, step] of testCase.steps.entries()) {
          const stepLocation = `${location}.steps[${stepIndex}]`;
          addError(errors, isObject(step), `${stepLocation} must be an object`);
          if (!isObject(step)) continue;
          addError(
            errors,
            Number.isInteger(step.stepNumber) && step.stepNumber > 0,
            `${stepLocation}.stepNumber must be a positive integer`,
          );
          if (Number.isInteger(step.stepNumber)) {
            addError(
              errors,
              !stepNumbers.has(step.stepNumber),
              `${stepLocation}.stepNumber duplicates another step`,
            );
            stepNumbers.add(step.stepNumber);
          }
          addError(errors, typeof step.description === 'string', `${stepLocation}.description is required`);
          addError(errors, CHANNELS.has(step.channel), `${stepLocation}.channel is invalid`);
          if (typeof step.evidencePath === 'string' && step.evidencePath) {
            const key = normalizedEvidencePath(step.evidencePath);
            addError(
              errors,
              evidencePaths.has(key),
              `${stepLocation}.evidencePath does not match an evidence item`,
            );
            addError(
              errors,
              !linkedEvidencePaths.has(key),
              `${stepLocation}.evidencePath is linked by more than one step`,
            );
            linkedEvidencePaths.add(key);
          }
        }
      }
      for (const evidencePath of evidencePaths) {
        addError(
          errors,
          linkedEvidencePaths.has(evidencePath),
          `${location}.evidence path is not linked to a step`,
        );
      }

      if (testCase.defectType !== undefined && testCase.defectType !== null) {
        addError(
          errors,
          ['KNOWN_BUG', 'OTHER'].includes(testCase.defectType),
          `${location}.defectType is invalid`,
        );
      }
    }
  }

  addError(errors, Array.isArray(manifest.defects), 'defects must be an array');
  if (Array.isArray(manifest.defects)) {
    for (const [index, defect] of manifest.defects.entries()) {
      addError(errors, isObject(defect), `defects[${index}] must be an object`);
      if (!isObject(defect)) continue;
      addError(errors, TICKET_PATTERN.test(defect.jiraKey || ''), `defects[${index}].jiraKey is invalid`);
      addError(
        errors,
        ['KNOWN_BUG', 'OTHER'].includes(defect.type),
        `defects[${index}].type is invalid`,
      );
      addError(errors, typeof defect.description === 'string', `defects[${index}].description is required`);
      addError(errors, typeof defect.caseId === 'string', `defects[${index}].caseId is required`);
    }
  }

  addError(
    errors,
    Array.isArray(manifest.warnings) && manifest.warnings.every((warning) => typeof warning === 'string'),
    'warnings must be an array of strings',
  );

  return errors;
}

async function main() {
  const manifestPath = process.argv[2] || path.join('evidence', 'manifest.example.json');
  const absolutePath = path.resolve(process.cwd(), manifestPath);
  const manifest = JSON.parse(await fs.readFile(absolutePath, 'utf8'));
  const errors = validateManifest(manifest);

  if (errors.length > 0) {
    console.error(`Manifest validation failed (${errors.length} error(s)):`);
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }

  console.log(`Manifest is valid: ${absolutePath}`);
}

module.exports = { validateManifest };

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
