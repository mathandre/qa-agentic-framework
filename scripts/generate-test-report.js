const fs = require('node:fs/promises');
const path = require('node:path');
const {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} = require('docx');
const { loadReportConfig } = require('./report-config');
const { validateManifest } = require('./validate-manifest');
const { filterManifestByScope, readScopePrefix } = require('./report-scope');

const ROOT = path.resolve(__dirname, '..');
const CONTENT_WIDTH_TWIPS = 10440;
const STEP_TABLE_WIDTH_TWIPS = 8860;
const STEP_COLUMN_WIDTHS = [760, 4200, 3900];
const CENTIMETERS_TO_PIXELS = 96 / 2.54;
const EVIDENCE_IMAGE_BOUNDS_CM = {
  landscape: { width: 6, height: 5 },
  portrait: { width: 5, height: 6 },
};
const TABLE_BORDER = {
  color: 'D8E0E7',
  style: BorderStyle.SINGLE,
  size: 1,
};
const TABLE_BORDERS = {
  top: TABLE_BORDER,
  bottom: TABLE_BORDER,
  left: TABLE_BORDER,
  right: TABLE_BORDER,
  insideHorizontal: TABLE_BORDER,
  insideVertical: TABLE_BORDER,
};

function optionPath(args, name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return path.resolve(ROOT, fallback);
  if (!args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`${name} requires a file path`);
  }
  return path.resolve(ROOT, args[index + 1]);
}

function label(config, key, fallback) {
  const value = config.labels?.[key];
  if ((typeof value !== 'string' || value.length === 0) && fallback !== undefined) {
    return fallback;
  }
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Report configuration is missing labels.${key}`);
  }
  return value;
}

function text(value, { run = {}, ...paragraphOptions } = {}) {
  return new Paragraph({
    spacing: { after: 120 },
    ...paragraphOptions,
    children: [new TextRun({ text: String(value ?? ''), ...run })],
  });
}

function heading(value, level = HeadingLevel.HEADING_1, color, options = {}) {
  return new Paragraph({
    heading: level,
    keepNext: true,
    spacing: { before: 240, after: 140 },
    ...options,
    children: [new TextRun({ text: value, color, bold: true })],
  });
}

function cell(content, width, options = {}) {
  const children = Array.isArray(content)
    ? content
    : content instanceof Paragraph
      ? [content]
      : [text(content)];
  return new TableCell({
    width: { size: Math.round(width), type: WidthType.DXA },
    margins: { top: 90, bottom: 90, left: 110, right: 110 },
    verticalAlign: VerticalAlign.CENTER,
    ...options,
    children,
  });
}

function table(rows, widths, { width = CONTENT_WIDTH_TWIPS, alignment } = {}) {
  return new Table({
    rows,
    width: { size: width, type: WidthType.DXA },
    columnWidths: widths.map(Math.round),
    layout: TableLayoutType.FIXED,
    alignment,
    borders: TABLE_BORDERS,
  });
}

function tableRow(contents, widths, options = {}) {
  const { cellOptions, ...rowOptions } = options;
  return new TableRow({
    cantSplit: true,
    ...rowOptions,
    children: contents.map((content, index) => {
      if (content instanceof TableCell) return content;
      return cell(content, widths[index], cellOptions);
    }),
  });
}

function headerCell(value, width, color, options = {}) {
  return cell(text(value, { run: { bold: true, color: 'FFFFFF' } }), width, {
    shading: { fill: color },
    ...options,
  });
}

function buildTable(headers, rows, widths, color, { compact = false } = {}) {
  const cellOptions = compact
    ? { margins: { top: 55, bottom: 55, left: 55, right: 55 } }
    : undefined;
  return table(
    [
      tableRow(
        headers.map((item, index) => headerCell(item, widths[index], color, cellOptions)),
        widths,
      ),
      ...rows.map((row) => tableRow(row, widths, { cellOptions })),
    ],
    widths,
  );
}

function formatViewport(viewport, config) {
  if (!viewport) return label(config, 'notAvailable');
  return `${viewport.width} × ${viewport.height}`;
}

function formatReleaseWindow(config) {
  const start = config.releaseWindow?.start || label(config, 'notAvailable');
  const end = config.releaseWindow?.end || label(config, 'notAvailable');
  return `${start} \u2014 ${end}`;
}

function statusLabel(status, config) {
  if (status === 'passed') return label(config, 'passed');
  if (status === 'failed' || status === 'timedOut') return label(config, 'failed');
  if (status === 'skipped') return label(config, 'skipped');
  if (status === 'ENV_BLOCK') return label(config, 'environmentBlock', 'Bloqueo de entorno');
  return label(config, 'notAvailable');
}

function caseStatusLabel(testCase, config, excludedDefectTypes) {
  if (
    testCase.defectType === 'KNOWN_BUG' &&
    excludedDefectTypes.has(testCase.defectType)
  ) {
    return label(config, 'knownBugExcluded');
  }
  if (excludedDefectTypes.has(testCase.defectType)) {
    return label(config, 'excludedFromPassRate');
  }
  return statusLabel(testCase.status, config);
}

function stepDescription(step, caseId, config) {
  const description = typeof step.description === 'string' ? step.description.trim() : '';
  if (!description) return label(config, 'notAvailable');

  const slugPrefix = new RegExp(`^${caseId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d+-`);
  if (!slugPrefix.test(description)) return description;

  return description
    .replace(slugPrefix, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\bapi\b/gi, 'API')
    .replace(/^\w/, (firstCharacter) => firstCharacter.toUpperCase());
}

function countStatuses(cases) {
  return {
    passed: cases.filter((testCase) => testCase.status === 'passed').length,
    failed: cases.filter((testCase) =>
      ['failed', 'timedOut'].includes(testCase.status),
    ).length,
    skipped: cases.filter((testCase) => testCase.status === 'skipped').length,
  };
}

function safeEvidencePath(relativePath) {
  const absolutePath = path.resolve(ROOT, 'evidence', relativePath);
  const evidenceRoot = path.resolve(ROOT, 'evidence') + path.sep;
  if (!absolutePath.startsWith(evidenceRoot)) {
    throw new Error(`Evidence path escapes the evidence directory: ${relativePath}`);
  }
  return absolutePath;
}

async function pngDimensions(bytes) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (
    bytes.length < 24 ||
    !bytes.subarray(0, 8).equals(signature) ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    return null;
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function imageTransformation(dimensions, maxWidthPixels, maxHeightPixels) {
  const ratio = Math.min(
    1,
    maxWidthPixels / dimensions.width,
    maxHeightPixels / dimensions.height,
  );
  return {
    width: Math.max(1, Math.floor(dimensions.width * ratio)),
    height: Math.max(1, Math.floor(dimensions.height * ratio)),
  };
}

async function loadEvidence(item, warnings, config) {
  if (!item.exists) {
    warnings.push(`${label(config, 'missingEvidence')}: ${item.path}`);
    return null;
  }

  const absolutePath = safeEvidencePath(item.path);
  try {
    const data = await fs.readFile(absolutePath);
    if (data.length === 0) throw new Error('file is empty');
    let dimensions = null;
    if (path.extname(item.path).toLowerCase() === '.png') {
      dimensions = await pngDimensions(data);
      if (!dimensions) {
        warnings.push(`PNG header could not be read: ${item.path}`);
        dimensions = item.dimensions || null;
      }
    } else {
      dimensions = item.dimensions || null;
    }
    return { data, dimensions, path: item.path, channel: item.channel, description: item.description };
  } catch (error) {
    if (error.code === 'ENOENT') {
      warnings.push(`${label(config, 'missingEvidence')}: ${item.path}`);
      return null;
    }
    throw new Error(`Unable to load evidence ${item.path}: ${error.message}`);
  }
}

function evidenceCaption(item, caseId, config) {
  const fileName = path.basename(item.path);
  const shortFileName = fileName.startsWith(`${caseId}-`)
    ? fileName.slice(caseId.length + 1)
    : fileName;
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 35, after: 35 },
    children: [
      new TextRun({
        text: `${shortFileName} · ${item.channel}`,
        size: 16,
        color: '475569',
      }),
    ],
  });
}

function evidencePathKey(value) {
  return String(value || '').replace(/\\/g, '/').toLowerCase();
}

function compactStepDescription(step, caseId, config) {
  const description = stepDescription(step, caseId, config).replace(/\s+/g, ' ');
  if (description.length <= 88) return description;
  const shortened = description.slice(0, 85);
  const lastSpace = shortened.lastIndexOf(' ');
  return `${shortened.slice(0, lastSpace > 45 ? lastSpace : 85).trimEnd()}...`;
}

function evidenceStepCell(testCase, step, evidence, config) {
  const content = [];
  if (evidence) {
    const bounds = ['web-mobile', 'mobile-app'].includes(evidence.channel)
      ? EVIDENCE_IMAGE_BOUNDS_CM.portrait
      : EVIDENCE_IMAGE_BOUNDS_CM.landscape;
    const transformation = imageTransformation(
      evidence.dimensions || { width: 1200, height: 800 },
      bounds.width * CENTIMETERS_TO_PIXELS,
      bounds.height * CENTIMETERS_TO_PIXELS,
    );
    content.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        keepNext: true,
        spacing: { before: 20, after: 20 },
        children: [
          new ImageRun({
            data: evidence.data,
            transformation,
            altText: {
              title: path.basename(evidence.path),
              description: evidence.description || path.basename(evidence.path),
              name: path.basename(evidence.path),
            },
          }),
        ],
      }),
      evidenceCaption(evidence, testCase.caseId, config),
    );
  } else {
    content.push(text(label(config, 'notAvailable'), { alignment: AlignmentType.CENTER }));
  }
  return cell(content, STEP_COLUMN_WIDTHS[2], {
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 55, bottom: 55, left: 65, right: 65 },
  });
}

function evidenceStepTable(testCase, loadedEvidence, config, color) {
  const evidenceByPath = new Map(
    testCase.evidence.map((item, index) => [
      evidencePathKey(item.path),
      loadedEvidence[index],
    ]),
  );
  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      label(config, 'step'),
      label(config, 'description'),
      label(config, 'evidence'),
    ].map((value, index) =>
      headerCell(value, STEP_COLUMN_WIDTHS[index], color, {
        margins: { top: 55, bottom: 55, left: 40, right: 40 },
      }),
    ),
  });
  const steps = testCase.steps.length
    ? testCase.steps
    : [{ stepNumber: '-', description: label(config, 'notAvailable') }];
  const rows = steps.map((step) => {
    const evidence = step.evidencePath
      ? evidenceByPath.get(evidencePathKey(step.evidencePath))
      : null;
    return new TableRow({
      cantSplit: true,
      children: [
        cell(String(step.stepNumber), STEP_COLUMN_WIDTHS[0], {
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: 55, bottom: 55, left: 40, right: 40 },
        }),
        cell(compactStepDescription(step, testCase.caseId, config), STEP_COLUMN_WIDTHS[1], {
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: 55, bottom: 55, left: 65, right: 65 },
        }),
        evidenceStepCell(testCase, step, evidence, config),
      ],
    });
  });
  return table(
    [header, ...rows],
    STEP_COLUMN_WIDTHS,
    { width: STEP_TABLE_WIDTH_TWIPS, alignment: AlignmentType.CENTER },
  );
}

async function makeReport(config, manifest, outputPath) {
  const warnings = [...manifest.warnings];
  const color = (config.themeColor || '').replace(/^#/, '');
  if (!/^[\da-fA-F]{6}$/.test(color)) {
    throw new Error('themeColor must be a six-character hexadecimal RGB value');
  }

  const approvalRules = config.environmentRules || {};
  const excludedDefectTypes = new Set(approvalRules.excludeDefectTypesFromPassRate || []);
  const approvalCases = manifest.cases.filter(
    (testCase) =>
      !excludedDefectTypes.has(testCase.defectType) && testCase.status !== 'ENV_BLOCK',
  );
  const excludedCases = manifest.cases.filter(
    (testCase) => excludedDefectTypes.has(testCase.defectType),
  );
  const counts = countStatuses(approvalCases);
  const environmentBlockedCases = manifest.cases.filter(
    (testCase) => testCase.status === 'ENV_BLOCK',
  );
  const passRate =
    approvalCases.length > 0
      ? Math.round((counts.passed / approvalCases.length) * 10000) / 100
      : null;
  const allowedEnvironments = approvalRules.approvalEnvironments || [];
  const minimumPassRate = Number.isFinite(approvalRules.minimumPassRate)
    ? approvalRules.minimumPassRate
    : 100;
  let verdict = label(config, 'pending');
  if (approvalCases.length > 0) {
    verdict =
      allowedEnvironments.includes(manifest.project.environment) &&
      counts.failed === 0 &&
      passRate >= minimumPassRate
        ? label(config, 'approved')
        : label(config, 'rejected');
  }

  const content = [];
  content.push(heading(label(config, 'reportTitle'), HeadingLevel.TITLE, color));
  if (config.logoPath) {
    const logoPath = path.resolve(ROOT, config.logoPath);
    try {
      const logoData = await fs.readFile(logoPath);
      content.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new ImageRun({
              data: logoData,
              transformation: { width: 160, height: 70 },
              altText: { title: config.companyName, description: config.companyName, name: config.companyName },
            }),
          ],
        }),
      );
    } catch (error) {
      if (error.code === 'ENOENT') {
        warnings.push(`${label(config, 'missingEvidence')}: logo ${config.logoPath}`);
      } else {
        throw error;
      }
    }
  }
  content.push(
    text(config.companyName, { alignment: AlignmentType.CENTER, run: { bold: true, size: 32, color } }),
    text(config.projectName, { alignment: AlignmentType.CENTER, run: { size: 26 } }),
    text(`${label(config, 'projectCode')}: ${manifest.project.projectCode}`, {
      alignment: AlignmentType.CENTER,
    }),
    text(`${label(config, 'packageCode')}: ${manifest.project.packageCode} — ${manifest.project.packageDescription}`, {
      alignment: AlignmentType.CENTER,
    }),
    text(`${label(config, 'environment')}: ${manifest.project.environment}`, {
      alignment: AlignmentType.CENTER,
    }),
    text(`${label(config, 'generatedAt')}: ${manifest.generatedAt}`, {
      alignment: AlignmentType.CENTER,
    }),
    heading(label(config, 'versionControl'), HeadingLevel.HEADING_2, color),
    buildTable(
      [label(config, 'version'), label(config, 'date')],
      [[manifest.project.packageCode, manifest.generatedAt]],
      [CONTENT_WIDTH_TWIPS / 2, CONTENT_WIDTH_TWIPS / 2],
      color,
    ),
    heading(label(config, 'participants'), HeadingLevel.HEADING_2, color),
  );

  const approvers = Array.isArray(config.approvers) ? config.approvers : [];
  content.push(
    buildTable(
      [label(config, 'approver'), label(config, 'role')],
      approvers.length
        ? approvers.map((approver) => [approver.name || '', approver.role || ''])
        : [[label(config, 'noApprovers'), label(config, 'notAvailable')]],
      [CONTENT_WIDTH_TWIPS / 2, CONTENT_WIDTH_TWIPS / 2],
      color,
    ),
    text('', { pageBreakBefore: true, spacing: { before: 0, after: 0 } }),
    heading(label(config, 'executiveSummary'), HeadingLevel.HEADING_1, color),
    buildTable(
      [label(config, 'description'), label(config, 'result')],
      [
        [label(config, 'testCount'), String(approvalCases.length)],
        [label(config, 'excludedFromPassRate'), String(excludedCases.length)],
        [label(config, 'environmentBlockCount', 'Bloqueos de entorno (fuera del Pass Rate)'), String(environmentBlockedCases.length)],
        [label(config, 'passedCount'), String(counts.passed)],
        [label(config, 'failedCount'), String(counts.failed)],
        [label(config, 'skippedCount'), String(counts.skipped)],
        [label(config, 'passRate'), passRate === null ? label(config, 'notAvailable') : `${passRate}%`],
        [label(config, 'verdict'), verdict],
      ],
      [CONTENT_WIDTH_TWIPS * 0.62, CONTENT_WIDTH_TWIPS * 0.38],
      color,
    ),
    text(
      `${label(config, 'releaseWindow')}: ${formatReleaseWindow(config)}`,
    ),
    heading(label(config, 'traceability'), HeadingLevel.HEADING_1, color),
  );

  const traceabilityRows = manifest.cases.map((testCase) => [
    `${testCase.caseId} — ${testCase.title}`,
    testCase.jiraKey,
    testCase.channel,
    caseStatusLabel(testCase, config, excludedDefectTypes),
    testCase.evidence.length
      ? `${testCase.evidence.length} ${label(config, testCase.evidence.length === 1 ? 'captureSingular' : 'capturePlural')}`
      : label(config, 'notAvailable'),
    testCase.markdownReport || label(config, 'notAvailable'),
  ]);
  content.push(
    buildTable(
      [
        label(config, 'case'),
        label(config, 'jiraTicket'),
        label(config, 'channel'),
        label(config, 'status'),
        label(config, 'evidence'),
        label(config, 'markdownReport'),
      ],
      traceabilityRows.length
        ? traceabilityRows
        : [[label(config, 'notAvailable'), '', '', '', '', '']],
      [2500, 1200, 1400, 1750, 1400, 2190],
      color,
      { compact: true },
    ),
    heading(label(config, 'testCases'), HeadingLevel.HEADING_1, color),
  );

  for (const testCase of manifest.cases) {
    content.push(
      heading(`${testCase.caseId} — ${testCase.title}`, HeadingLevel.HEADING_2, color, {
        pageBreakBefore: true,
      }),
      text(
        `${label(config, 'jiraTicket')}: ${testCase.jiraKey} · ${label(config, 'channel')}: ${testCase.channel} · ${label(config, 'status')}: ${caseStatusLabel(testCase, config, excludedDefectTypes)}`,
        { keepNext: true, run: { color: '475569', size: 18 } },
      ),
      buildTable(
        [label(config, 'description'), label(config, 'result')],
        [
          [label(config, 'jiraTicket'), testCase.jiraKey],
          [label(config, 'channel'), testCase.channel],
          [label(config, 'viewport'), formatViewport(testCase.viewport, config)],
          [label(config, 'status'), caseStatusLabel(testCase, config, excludedDefectTypes)],
          [
            label(config, 'duration'),
            testCase.durationMs === null ? label(config, 'notAvailable') : `${testCase.durationMs} ms`,
          ],
          [label(config, 'markdownReport'), testCase.markdownReport || label(config, 'notAvailable')],
        ],
        [CONTENT_WIDTH_TWIPS * 0.35, CONTENT_WIDTH_TWIPS * 0.65],
        color,
      ),
    );

    const loadedEvidence = [];
    for (const item of testCase.evidence) {
      loadedEvidence.push(await loadEvidence(item, warnings, config));
    }
    content.push(
      heading(label(config, 'evidenceSteps'), HeadingLevel.HEADING_3, color, {
        keepNext: true,
      }),
      evidenceStepTable(testCase, loadedEvidence, config, color),
    );
  }

  content.push(heading(label(config, 'knownDefects'), HeadingLevel.HEADING_1, color));
  const knownDefects = new Map();
  for (const defect of manifest.defects.filter((item) => item.type === 'KNOWN_BUG')) {
    knownDefects.set(defect.caseId, {
      jiraKey: defect.jiraKey,
      caseId: defect.caseId,
      type: defect.type,
      description: defect.description,
    });
  }
  for (const testCase of manifest.cases.filter((item) => item.defectType)) {
    knownDefects.set(testCase.caseId, {
      jiraKey: testCase.jiraKey,
      caseId: testCase.caseId,
      type: testCase.defectType,
      description: testCase.defectDescription,
    });
  }
  const knownDefectLines = [...knownDefects.values()].map(
    (defect) => `${defect.jiraKey} · ${defect.caseId} · ${defect.type} · ${defect.description}`,
  );
  content.push(
    ...knownDefectLines.map((defect) => text(defect)),
    ...(knownDefectLines.length ? [] : [text(label(config, 'notAvailable'))]),
    heading(label(config, 'discrepancies'), HeadingLevel.HEADING_2, color),
    ...(warnings.length
      ? warnings.map((warning) => text(`• ${warning}`))
      : [text(label(config, 'notAvailable'))]),
    heading(label(config, 'agreements'), HeadingLevel.HEADING_2, color),
  );
  const agreements = Array.isArray(config.agreements) ? config.agreements : [];
  content.push(
    ...(agreements.length ? agreements.map((agreement) => text(`• ${agreement}`)) : [text(label(config, 'notAvailable'))]),
    heading(label(config, 'technicalAppendix'), HeadingLevel.HEADING_1, color),
    buildTable(
      [label(config, 'description'), label(config, 'result')],
      [
        [label(config, 'environment'), manifest.project.environment],
        [label(config, 'ciRun'), manifest.project.ciUrl || label(config, 'notAvailable')],
        [label(config, 'pagesReport'), manifest.project.pagesUrl || label(config, 'notAvailable')],
        [
          label(config, 'releaseWindow'),
          formatReleaseWindow(config),
        ],
        [label(config, 'warnings'), warnings.length ? String(warnings.length) : '0'],
      ],
      [CONTENT_WIDTH_TWIPS * 0.35, CONTENT_WIDTH_TWIPS * 0.65],
      color,
    ),
  );

  for (const warning of warnings) {
    console.warn(`Report warning: ${warning}`);
  }

  const document = new Document({
    creator: config.companyName,
    title: `${label(config, 'reportTitle')} — ${config.projectName}`,
    subject: config.packageDescription,
    styles: {
      default: {
        document: {
          run: { font: config.fontFamily || 'Liberation Sans', size: 20 },
          paragraph: { spacing: { after: 100 } },
        },
        heading1: { run: { font: config.fontFamily || 'Liberation Sans', size: 30, color } },
        heading2: { run: { font: config.fontFamily || 'Liberation Sans', size: 24, color } },
        heading3: { run: { font: config.fontFamily || 'Liberation Sans', size: 21, color } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 12240, height: 15840 },
            margin: { top: 850, right: 900, bottom: 850, left: 900 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `${config.footerText || config.companyShortName} · ${manifest.project.projectCode}`,
                    size: 16,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        children: content,
      },
    ],
  });

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const buffer = await Packer.toBuffer(document);
  if (buffer.length === 0) throw new Error('Generated DOCX is empty');
  await fs.writeFile(outputPath, buffer);
  console.log(`DOCX written: ${path.relative(ROOT, outputPath)} (${buffer.length} bytes).`);
  console.log(`Closing verdict: ${verdict}; pass rate: ${passRate === null ? label(config, 'notAvailable') : `${passRate}%`}.`);
  console.log(`Report warnings: ${warnings.length}.`);
}

async function main() {
  const args = process.argv.slice(2);
  const config = await loadReportConfig(args);
  const manifestPath = optionPath(args, '--manifest', 'evidence/manifest.json');
  const outputPath = optionPath(args, '--out', 'artifacts/reporte-cierre.docx');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const errors = validateManifest(manifest);
  if (errors.length > 0) {
    throw new Error(`Manifest validation failed:\n- ${errors.join('\n- ')}`);
  }
  await makeReport(config, filterManifestByScope(manifest, readScopePrefix(args)), outputPath);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
