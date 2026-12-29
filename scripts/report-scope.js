function readScopePrefix(args = process.argv.slice(2)) {
  const index = args.indexOf('--scope');
  if (index !== -1 && (!args[index + 1] || args[index + 1].startsWith('--'))) {
    throw new Error('--scope requires a case ID or Jira key prefix');
  }

  const value = index === -1 ? process.env.SCOPE_PREFIX : args[index + 1];
  if (value === undefined || value === null || value.trim() === '') return null;
  return value.trim().toUpperCase();
}

function matchesScopePrefix(testCase, prefix) {
  if (!prefix) return true;
  return [testCase.caseId, testCase.jiraKey, ...(testCase.evidence || []).map((item) => item.path)]
    .filter((value) => typeof value === 'string')
    .some((value) => value.toUpperCase().startsWith(prefix));
}

function filterManifestByScope(manifest, prefix) {
  if (!prefix) return manifest;
  const cases = manifest.cases.filter((testCase) => matchesScopePrefix(testCase, prefix));
  if (cases.length === 0) {
    throw new Error(`No manifest cases match scope prefix "${prefix}".`);
  }

  const caseIds = new Set(cases.map((testCase) => testCase.caseId));
  return {
    ...manifest,
    cases,
    defects: manifest.defects.filter((defect) => caseIds.has(defect.caseId)),
  };
}

module.exports = { filterManifestByScope, matchesScopePrefix, readScopePrefix };
