import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..'
);

const vskBin = path.join(repoRoot, 'bin', 'vsk.mjs');

export function makeFixture(prefix = 'vsk-test-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const workspace = path.join(root, 'workspace');
  const vaultDir = path.join(root, 'vault');
  const vaultSkills = path.join(vaultDir, 'skills');
  const globalSkills = path.join(root, 'global-skills');

  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(vaultSkills, { recursive: true });
  fs.mkdirSync(globalSkills, { recursive: true });
  fs.writeFileSync(
    path.join(vaultDir, 'catalog.json'),
    JSON.stringify({ skills: {} }, null, 2)
  );

  return {
    root,
    workspace,
    vaultDir,
    vaultSkills,
    globalSkills
  };
}

export function runVsk(fixture, args, options = {}) {
  const fixtureEnv = {};
  if (fixture.codexHome) fixtureEnv.CODEX_HOME = fixture.codexHome;

  return spawnSync(process.execPath, [vskBin, ...args], {
    cwd: options.cwd || fixture.workspace,
    env: {
      ...process.env,
      VAULT_SKILLS_DIR: fixture.vaultSkills,
      CATALOG_PATH: path.join(fixture.vaultDir, 'catalog.json'),
      GLOBAL_SKILLS_DIR: fixture.globalSkills,
      ...fixtureEnv,
      ...(options.env || {})
    },
    encoding: 'utf8',
    input: options.input
  });
}
