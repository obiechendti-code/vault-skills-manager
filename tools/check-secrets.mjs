#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RULES = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['openai-key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
  ['anthropic-key', /\bsk-ant-[A-Za-z0-9_-]{20,}\b/],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['gitlab-token', /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{30,}\b/],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['npm-token', /\bnpm_[A-Za-z0-9]{30,}\b/],
  ['stripe-secret', /\b[rs]k_live_[A-Za-z0-9]{16,}\b/],
  ['sendgrid-key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/],
  ['huggingface-token', /\bhf_[A-Za-z0-9]{30,}\b/],
  ['groq-key', /\bgsk_[A-Za-z0-9]{20,}\b/],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ['generic-secret-assignment', /\b[A-Z0-9_.-]*(?:API[_-]?KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Z0-9_.-]*\s*[:=]\s*["']?[A-Za-z0-9+/=_-]{20,}/i],
  ['database-credentials', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s/:]+:[^\s/@]+@/i],
  ['basic-auth-url', /\bhttps?:\/\/[^\s/:]+:[^\s/@]+@/i],
  ['azure-account-key', /\bAccountKey=[A-Za-z0-9+/=]{20,}/i],
  ['discord-webhook', /\bhttps:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/[0-9]+\/[A-Za-z0-9_-]+/]
];

const FALLBACK_IGNORED_DIRECTORIES = new Set([
  '.git',
  '.agent',
  '.agents',
  '.antigravity',
  '.vsk',
  'node_modules',
  'private',
  'scratch',
  'sandbox'
]);

export function scanText(text) {
  const findings = [];
  const lines = text.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    for (const [rule, pattern] of RULES) {
      if (pattern.test(lines[index])) {
        findings.push({ rule, line: index + 1 });
      }
    }
  }

  return findings;
}

function listWithGit(root) {
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'buffer', stdio: ['ignore', 'pipe', 'ignore'] }
  );

  return output
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

function listWithoutGit(root) {
  const files = [];

  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory() && FALLBACK_IGNORED_DIRECTORIES.has(entry.name)) continue;

      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(absolutePath);
      } else if (entry.isFile()) {
        files.push(path.relative(root, absolutePath));
      }
    }
  }

  visit(root);
  return files;
}

function isBinary(buffer) {
  return buffer.subarray(0, 8192).includes(0);
}

export function scanRepository(root = process.cwd()) {
  const resolvedRoot = path.resolve(root);
  let relativePaths;

  try {
    relativePaths = listWithGit(root);
  } catch {
    relativePaths = listWithoutGit(root);
  }

  const findings = [];

  for (const relativePath of relativePaths) {
    const absolutePath = path.resolve(resolvedRoot, relativePath);
    const pathFromRoot = path.relative(resolvedRoot, absolutePath);
    if (pathFromRoot.startsWith('..') || path.isAbsolute(pathFromRoot)) continue;

    let buffer;
    try {
      if (fs.lstatSync(absolutePath).isSymbolicLink()) continue;
      buffer = fs.readFileSync(absolutePath);
    } catch {
      continue;
    }

    if (isBinary(buffer)) continue;

    for (const finding of scanText(buffer.toString('utf8'))) {
      findings.push({
        ...finding,
        path: relativePath.split(path.sep).join('/')
      });
    }
  }

  return findings;
}

function main() {
  const findings = scanRepository();

  if (findings.length === 0) {
    console.log('Secret scan passed: no known credential patterns found.');
    return;
  }

  console.error(`Secret scan failed: ${findings.length} possible credential pattern(s) found.`);
  for (const finding of findings) {
    console.error(`- ${finding.path}:${finding.line} [${finding.rule}]`);
  }
  process.exitCode = 1;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  main();
}
