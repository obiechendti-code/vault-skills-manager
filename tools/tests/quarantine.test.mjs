import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixture, runVsk } from './helpers/cli-fixture.mjs';

test('quarantine moves a selected physical skill and writes a manifest', () => {
  const fixture = makeFixture();
  const skillDir = path.join(fixture.workspace, '.agent', 'skills', 'old-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Old Skill\n');

  const result = runVsk(fixture, ['quarantine', skillDir, '--reason', 'manual cleanup', '--json']);

  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(fs.existsSync(skillDir), false);
  assert.equal(fs.existsSync(path.join(payload.storedPath, 'SKILL.md')), true);
  const manifest = JSON.parse(fs.readFileSync(path.join(fixture.vaultDir, 'quarantine', payload.snapshotId, 'manifest.json'), 'utf8'));
  assert.equal(manifest.originalPath.replace(/\\/g, '/'), skillDir.replace(/\\/g, '/'));
  assert.equal(manifest.reason, 'manual cleanup');
  assert.equal(manifest.restoreStatus, 'quarantined');
});

test('restore refuses to overwrite an existing original path', () => {
  const fixture = makeFixture();
  const skillDir = path.join(fixture.workspace, '.agent', 'skills', 'old-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Old Skill\n');
  const quarantined = runVsk(fixture, ['quarantine', skillDir, '--reason', 'manual cleanup', '--json']);
  const payload = JSON.parse(quarantined.stdout);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Replacement\n');

  const result = runVsk(fixture, ['restore', payload.snapshotId]);

  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8'), '# Replacement\n');
  assert.equal(fs.existsSync(path.join(payload.storedPath, 'SKILL.md')), true);
  assert.match(result.stderr, /Refusing to overwrite existing path/);
});

test('restore returns a quarantined skill when the original path is empty', () => {
  const fixture = makeFixture();
  const skillDir = path.join(fixture.workspace, '.agent', 'skills', 'old-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Old Skill\n');
  const quarantined = runVsk(fixture, ['quarantine', skillDir, '--reason', 'manual cleanup', '--json']);
  const payload = JSON.parse(quarantined.stdout);

  const result = runVsk(fixture, ['restore', payload.snapshotId, '--json']);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8'), '# Old Skill\n');
  const manifest = JSON.parse(fs.readFileSync(path.join(fixture.vaultDir, 'quarantine', payload.snapshotId, 'manifest.json'), 'utf8'));
  assert.equal(manifest.restoreStatus, 'restored');
});
