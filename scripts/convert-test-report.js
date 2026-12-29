const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MEDIA_DIRECTORY = 'word/media/';

function optionPath(args, name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return path.resolve(ROOT, fallback);
  if (!args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`${name} requires a file path`);
  }
  return path.resolve(ROOT, args[index + 1]);
}

function optionValue(args, name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  if (!args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`${name} requires a value`);
  }
  return args[index + 1];
}

async function findSoffice() {
  if (process.env.SOFFICE_PATH) return process.env.SOFFICE_PATH;
  for (const candidate of [
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  ]) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Check the next supported installation path.
    }
  }
  return process.platform === 'win32' ? 'soffice.exe' : 'soffice';
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
  });
  if (result.error) {
    throw new Error(`Unable to run ${command}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `${command} failed with status ${result.status}.\n${result.stdout || ''}\n${result.stderr || ''}`,
    );
  }
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result;
}

async function listZipEntries(filePath) {
  const buffer = await fs.readFile(filePath);
  const eocdSignature = 0x06054b50;
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === eocdSignature) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('DOCX is not a valid ZIP package');

  const entries = buffer.readUInt16LE(eocdOffset + 10);
  let cursor = buffer.readUInt32LE(eocdOffset + 16);
  const names = [];
  for (let index = 0; index < entries; index += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('DOCX ZIP central directory is invalid');
    }
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    names.push(buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

async function validateOutputs(docxPath, pdfPath, manifestPath, rendererOutput) {
  for (const filePath of [docxPath, pdfPath]) {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(`Report output is empty or missing: ${filePath}`);
    }
    console.log(`Verified output: ${path.relative(ROOT, filePath)} (${stat.size} bytes).`);
  }

  const entries = await listZipEntries(docxPath);
  const mediaEntries = entries.filter((entry) => entry.startsWith(MEDIA_DIRECTORY));
  if (mediaEntries.length === 0) {
    throw new Error('DOCX has no embedded images in word/media/');
  }
  console.log(`Verified embedded images: ${mediaEntries.length}.`);

  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const warnings = [...(manifest.warnings || [])];
  for (const testCase of manifest.cases || []) {
    for (const item of testCase.evidence || []) {
      if (!item.exists) warnings.push(`Missing optional evidence: ${item.path}`);
    }
  }
  const rendererWarnings = rendererOutput
    .split(/\r?\n/)
    .filter((line) => line.startsWith('Report warning: '));
  for (const warning of rendererWarnings) warnings.push(warning.slice('Report warning: '.length));

  if (warnings.length === 0) {
    console.log('Report warnings: none.');
  } else {
    for (const warning of [...new Set(warnings)]) console.warn(`Report warning: ${warning}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const pdfPath = optionPath(args, '--out', 'artifacts/reporte-cierre.pdf');
  const docxPath = path.join(path.dirname(pdfPath), `${path.parse(pdfPath).name}.docx`);
  const manifestPath = optionPath(args, '--manifest', 'evidence/manifest.json');
  const configArg = optionValue(args, '--config');
  const manifestArg = optionValue(args, '--manifest');
  const scopeArg = optionValue(args, '--scope');

  try {
    await fs.access(manifestPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    run(process.execPath, [
      path.join(ROOT, 'scripts', 'build-manifest.js'),
      ...(configArg ? ['--config', configArg] : []),
      ...(scopeArg ? ['--scope', scopeArg] : []),
    ]);
  }

  const rendererArgs = [
    path.join(ROOT, 'scripts', 'generate-test-report.js'),
    ...(configArg ? ['--config', configArg] : []),
    ...(manifestArg ? ['--manifest', manifestArg] : []),
    ...(scopeArg ? ['--scope', scopeArg] : []),
    '--out',
    path.relative(ROOT, docxPath),
  ];
  const renderer = run(process.execPath, rendererArgs);
  const soffice = await findSoffice();
  const profileDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-report-office-'));

  try {
    run(soffice, [
      '--headless',
      '--nologo',
      '--nodefault',
      '--nolockcheck',
      '--norestore',
      `-env:UserInstallation=${pathToFileURL(profileDirectory).href}`,
      '--convert-to',
      'pdf',
      '--outdir',
      path.dirname(pdfPath),
      docxPath,
    ]);
  } finally {
    await fs.rm(profileDirectory, { recursive: true, force: true });
  }

  await validateOutputs(docxPath, pdfPath, manifestPath, renderer.stdout || '');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
