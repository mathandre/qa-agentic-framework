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

function responseError(action, issueKey, fileName, response, responseBody = '') {
  const context = fileName ? ` ${issueKey}/${fileName}` : ` for ${issueKey}`;
  const permissionHint =
    response.status === 401 || response.status === 403
      ? ' Check that the Jira account has permission to delete attachments.'
      : '';
  const details = responseBody ? `; response: ${responseBody.slice(0, 500)}` : '';
  return new Error(
    `Unable to ${action}${context}: HTTP ${response.status} ${response.statusText}` +
      `${permissionHint}${details}`,
  );
}

async function listIssueAttachments(baseUrl, authorization, issueKey) {
  const response = await fetch(
    `${baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=attachment`,
    {
      headers: { Authorization: authorization, Accept: 'application/json' },
    },
  );
  if (!response.ok) {
    throw responseError('list existing Jira attachments', issueKey, null, response, await response.text());
  }

  const issue = await response.json();
  const attachments = issue?.fields?.attachment;
  if (!Array.isArray(attachments)) {
    throw new Error(`Jira response did not include an attachment list for ${issueKey}.`);
  }
  return attachments;
}

async function deletePreviousAttachments(baseUrl, authorization, issueKey, fileNames) {
  const currentFileNames = new Set(fileNames);
  const attachments = await listIssueAttachments(baseUrl, authorization, issueKey);
  const previous = attachments.filter(
    (attachment) =>
      typeof attachment?.filename === 'string' &&
      currentFileNames.has(attachment.filename),
  );

  for (const attachment of previous) {
    if (!attachment.id) {
      console.warn(
        `Skipping prior framework attachment ${issueKey}/${attachment.filename}: Jira response has no attachment ID.`,
      );
      continue;
    }

    const response = await fetch(
      `${baseUrl}/rest/api/3/attachment/${encodeURIComponent(attachment.id)}`,
      {
        method: 'DELETE',
        headers: { Authorization: authorization, Accept: 'application/json' },
      },
    );
    if (!response.ok) {
      throw responseError(
        'delete prior framework attachment',
        issueKey,
        attachment.filename,
        response,
        await response.text(),
      );
    }
    console.log(`Removed prior framework attachment ${issueKey}/${attachment.filename}.`);
  }

  console.log(
    `Jira attachment cleanup for ${issueKey}: ${previous.length} matching prior attachment(s).`,
  );
}

async function main() {
  const baseUrl = getRequiredEnvironment('JIRA_BASE_URL').replace(/\/+$/, '');
  const email = getRequiredEnvironment('JIRA_EMAIL');
  const apiToken = getRequiredEnvironment('JIRA_API_TOKEN');
  const authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;
  const cleanPrevious = process.env.JIRA_CLEAN_PREVIOUS?.trim().toLowerCase() === 'true';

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

    if (cleanPrevious && attachments.length > 0) {
      try {
        await deletePreviousAttachments(baseUrl, authorization, directory.name, attachments);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`Jira cleanup warning: ${message} Continuing with evidence upload.`);
      }
    }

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

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

module.exports = { deletePreviousAttachments, listIssueAttachments };
