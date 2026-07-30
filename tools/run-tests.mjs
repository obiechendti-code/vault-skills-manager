import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

function collectTests(targetPath, files = []) {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) return files;

  const stats = fs.statSync(resolved);
  if (stats.isFile()) {
    if (resolved.endsWith('.test.mjs')) files.push(resolved);
    return files;
  }

  for (const entry of fs.readdirSync(resolved, { withFileTypes: true })) {
    collectTests(path.join(resolved, entry.name), files);
  }
  return files;
}

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error('Usage: node tools/run-tests.mjs <directory-or-test-file> [...]');
  process.exit(1);
}

const testFiles = targets
  .reduce((files, target) => collectTests(target, files), [])
  .sort();

if (testFiles.length === 0) {
  console.error(`No .test.mjs files found in: ${targets.join(', ')}`);
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ['--test', ...testFiles],
  { stdio: 'inherit' }
);

if (result.error) {
  console.error(`Could not start the Node test runner: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
