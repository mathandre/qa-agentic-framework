# White-label QA closure reporting

Use the report generator with a client-specific configuration file. Client data, branding, labels, environment rules, approvers, and report links are not embedded in the renderer.

## Set up a client in under five minutes

1. Copy `config/report.config.example.json` to `config/report.config.json`. The destination is ignored by Git.
2. Set `companyName`, `companyShortName`, `projectCode`, `projectName`, `packageCode`, and `packageDescription`.
3. Set `themeColor` to a six-digit RGB value. Optionally add a logo file to the client repository and set `logoPath` to its repository-relative path.
4. Replace the sample `approvers`, `releaseWindow`, `footerText`, `language`, and `labels` with the client's values.
5. Set `environmentMode` and adjust `environmentRules`. Use `excludeDefectTypesFromPassRate` to keep known defects such as `KNOWN_BUG` out of the release approval calculation.
6. Map each manifest case to a Jira issue, channel (`web-desktop`, `web-mobile`, or `mobile-app`), viewport, and optional evidence descriptions in `evidence/manifest.example.json`.

The sample configuration and manifest use generic placeholder values. Do not commit `config/report.config.json` or client evidence.

## Generate and validate locally

Install Node.js LTS and LibreOffice Writer, then run:

```sh
npm ci
npm run report:manifest
npm run report:docx
npm run report:pdf
```

Outputs are `evidence/manifest.json`, `artifacts/reporte-cierre.docx`, and `artifacts/reporte-cierre.pdf`. The manifest builder validates its output against the repository contract and reports missing optional evidence. The PDF command verifies non-empty DOCX/PDF outputs and embedded images, and prints report warnings.

Use another config or output location without editing source files:

```sh
node scripts/build-manifest.js --config path/to/client-report.json --out evidence/manifest.json
node scripts/generate-test-report.js --config path/to/client-report.json --manifest evidence/manifest.json --out artifacts/client-closeout.docx
```

Environment values override the selected config. Individual overrides use `REPORT_COMPANY_NAME`, `REPORT_THEME_COLOR`, `REPORT_PROJECT_CODE`, `REPORT_PACKAGE_CODE`, `REPORT_ENVIRONMENT`, `REPORT_CI_URL`, `REPORT_PAGES_URL`, `REPORT_LANGUAGE`, and `REPORT_FOOTER_TEXT`. Nested values can be supplied as JSON in `REPORT_APPROVERS`, `REPORT_RELEASE_WINDOW`, `REPORT_LABELS`, `REPORT_ENVIRONMENT_RULES`, or the general `REPORT_CONFIG_OVERRIDES`.

## Configure GitHub Actions

For CI, store the complete client JSON configuration in the repository or environment secret `REPORT_CONFIG_JSON`. The workflow writes it to the ignored `config/report.config.json` only for the job. Set `REPORT_PAGES_URL` as a GitHub Actions variable when the report should link to a published report. The generated manifest also uses the current Actions run URL when the runner provides it.

Jira evidence upload remains separate and uses `JIRA_BASE_URL`, `JIRA_EMAIL`, and `JIRA_API_TOKEN` as GitHub Actions secrets. Jira upload idempotent deduplication is not implemented yet; repeated workflow runs may attach duplicate evidence.

## Evidence channels and layout

Each case and image declares one of `web-desktop`, `web-mobile`, or `mobile-app`. PNG dimensions are read directly from the IHDR header: landscape captures render one per full-width row; portrait captures render in two-column rows. Missing optional images are listed as report warnings instead of aborting the report.
