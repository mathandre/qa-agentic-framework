const fs = require('node:fs/promises');
const path = require('node:path');

const evidenceRoot = path.resolve(__dirname, '..', 'evidence');
const allowedExtensions = new Set(['.png', '.jpg', '.jpeg', '.md']);

function getRequiredEnvironment(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function uploadAttachment(baseUrl, authorization, issueKey, filePath) {
  const fileName = path.basename(filePath);
  const form = new FormData();
  form.append('file', new Blob([await fs.readFile(filePath)]), fileName);

  const response = await fetch(
    `${baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`,
    {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'X-Atlassian-Token': 'no-check',
      },
      body: form,
    },
  );

  if (!response.ok) {
    const responseBody = await response.text();
    throw new Error(
      `Jira attachment failed for ${issueKey}/${fileName}: ` +
        `HTTP ${response.status} ${response.statusText}; response: ${responseBody}`,
    );
  }

  console.log(`Attached ${issueKey}/${fileName} to Jira.`);
}

async function main() {
  const baseUrl = getRequiredEnvironment('JIRA_BASE_URL').replace(/\/+$/, '');
  const email = getRequiredEnvironment('JIRA_EMAIL');
  const apiToken = getRequiredEnvironment('JIRA_API_TOKEN');
  const authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;

  let issueDirectories;
  try {
    issueDirectories = await fs.readdir(evidenceRoot, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.warn(`No evidence directory found at ${evidenceRoot}; nothing to upload.`);
      return;
    }
    throw error;
  }

  let uploadedCount = 0;
  const failures = [];

  for (const directory of issueDirectories
    .filter((entry) => entry.isDirectory())
    .sort((left, right) => left.name.localeCompare(right.name))) {
    const issueDirectory = path.join(evidenceRoot, directory.name);
    const files = await fs.readdir(issueDirectory, { withFileTypes: true });
    const attachments = files
      .filter(
        (entry) => entry.isFile() && allowedExtensions.has(path.extname(entry.name).toLowerCase()),
      )
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));

    for (const fileName of attachments) {
      try {
        await uploadAttachment(
          baseUrl,
          authorization,
          directory.name,
          path.join(issueDirectory, fileName),
        );
        uploadedCount += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(message);
        failures.push(message);
      }
    }
  }

  console.log(`Jira evidence upload finished: ${uploadedCount} attachment(s) uploaded.`);
  if (failures.length > 0) {
    throw new Error(`${failures.length} Jira attachment(s) failed.`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
