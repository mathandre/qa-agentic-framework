const fs = require('node:fs/promises');
const path = require('node:path');

function mergeObjects(base, override) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      merged[key] &&
      typeof merged[key] === 'object' &&
      !Array.isArray(merged[key])
    ) {
      merged[key] = mergeObjects(merged[key], value);
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

function parseConfigArgument(args) {
  const index = args.indexOf('--config');
  if (index === -1) {
    return process.env.REPORT_CONFIG_PATH || null;
  }
  if (!args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error('--config requires a file path');
  }
  return args[index + 1];
}

async function loadReportConfig(args = process.argv.slice(2)) {
  const projectRoot = path.resolve(__dirname, '..');
  const requestedPath = parseConfigArgument(args);
  const configPath = requestedPath
    ? path.resolve(projectRoot, requestedPath)
    : path.join(projectRoot, 'config', 'report.config.json');
  let baseConfig;

  try {
    baseConfig = JSON.parse(await fs.readFile(configPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' || requestedPath) {
      throw new Error(`Unable to load report config ${configPath}: ${error.message}`);
    }
    baseConfig = JSON.parse(
      await fs.readFile(path.join(projectRoot, 'config', 'report.config.example.json'), 'utf8'),
    );
  }

  const environment = process.env.TEST_ENV || process.env.REPORT_ENVIRONMENT;
  const ciUrl =
    process.env.REPORT_CI_URL ||
    (process.env.GITHUB_SERVER_URL &&
    process.env.GITHUB_REPOSITORY &&
    process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : undefined);

  const environmentOverrides = {};
  const jsonOverrides = {
    REPORT_APPROVERS: 'approvers',
    REPORT_RELEASE_WINDOW: 'releaseWindow',
    REPORT_LABELS: 'labels',
    REPORT_ENVIRONMENT_RULES: 'environmentRules',
  };
  for (const [variable, key] of Object.entries(jsonOverrides)) {
    if (process.env[variable]) {
      try {
        environmentOverrides[key] = JSON.parse(process.env[variable]);
      } catch (error) {
        throw new Error(`${variable} must contain valid JSON: ${error.message}`);
      }
    }
  }

  const config = mergeObjects(baseConfig, {
    ...baseConfig,
    ...environmentOverrides,
    companyName: process.env.REPORT_COMPANY_NAME || baseConfig.companyName,
    companyShortName:
      process.env.REPORT_COMPANY_SHORT_NAME || baseConfig.companyShortName,
    logoPath: process.env.REPORT_LOGO_PATH || baseConfig.logoPath,
    themeColor: process.env.REPORT_THEME_COLOR || baseConfig.themeColor,
    projectCode: process.env.REPORT_PROJECT_CODE || baseConfig.projectCode,
    projectName: process.env.REPORT_PROJECT_NAME || baseConfig.projectName,
    packageCode: process.env.REPORT_PACKAGE_CODE || baseConfig.packageCode,
    packageDescription:
      process.env.REPORT_PACKAGE_DESCRIPTION || baseConfig.packageDescription,
    environmentMode: environment || baseConfig.environmentMode,
    ciUrl: ciUrl || baseConfig.ciUrl,
    pagesUrl: process.env.REPORT_PAGES_URL || baseConfig.pagesUrl,
    language: process.env.REPORT_LANGUAGE || baseConfig.language,
    footerText: process.env.REPORT_FOOTER_TEXT || baseConfig.footerText,
  });

  if (process.env.REPORT_CONFIG_OVERRIDES) {
    let overrides;
    try {
      overrides = JSON.parse(process.env.REPORT_CONFIG_OVERRIDES);
    } catch (error) {
      throw new Error(`REPORT_CONFIG_OVERRIDES must contain valid JSON: ${error.message}`);
    }
    return mergeObjects(config, overrides);
  }

  return config;
}

module.exports = { loadReportConfig };
