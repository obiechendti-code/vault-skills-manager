import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixture, runVsk } from './helpers/cli-fixture.mjs';

function writeProfile(workspace, skills = []) {
  const vskDir = path.join(workspace, '.vsk');
  fs.mkdirSync(vskDir, { recursive: true });
  fs.writeFileSync(path.join(vskDir, 'skill-profile.json'), JSON.stringify({
    profile: 'custom',
    skills,
    mode: 'symlink',
    maxSkills: 12
  }, null, 2));
}

test('sync preserves unmanaged physical skill folders that are not in the profile', () => {
  const fixture = makeFixture();
  writeProfile(fixture.workspace, []);

  const manualSkill = path.join(fixture.workspace, '.agent', 'skills', 'manual-skill');
  fs.mkdirSync(manualSkill, { recursive: true });
  fs.writeFileSync(path.join(manualSkill, 'SKILL.md'), '# Manual Skill\n');

  const result = runVsk(fixture, ['sync']);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(manualSkill, 'SKILL.md')), true);
  assert.match(`${result.stdout}\n${result.stderr}`, /Preserved unmanaged skill folder: manual-skill/);
});

test('sync prunes stale symlinked skill entries that are not in the profile', () => {
  const fixture = makeFixture();
  writeProfile(fixture.workspace, []);

  const vaultSkill = path.join(fixture.vaultSkills, 'old-skill');
  fs.mkdirSync(vaultSkill, { recursive: true });
  fs.writeFileSync(path.join(vaultSkill, 'SKILL.md'), '# Old Skill\n');

  const skillsDir = path.join(fixture.workspace, '.agent', 'skills');
  fs.mkdirSync(skillsDir, { recursive: true });
  const linkedSkill = path.join(skillsDir, 'old-skill');
  fs.symlinkSync(vaultSkill, linkedSkill, 'junction');

  const result = runVsk(fixture, ['sync']);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(linkedSkill), false);
  assert.match(result.stdout, /Pruned old skill symlink: old-skill/);
});

test('inventory reports multi-agent physical skills as decision-required without modifying them', () => {
  const fixture = makeFixture();
  const codexHome = path.join(fixture.root, 'codex-home');
  const codexSkill = path.join(codexHome, 'skills', 'claude-official');
  fs.mkdirSync(codexSkill, { recursive: true });
  fs.writeFileSync(path.join(codexSkill, 'SKILL.md'), '# Claude Official\n');

  const workspaceSkill = path.join(fixture.workspace, '.agents', 'skills', 'manual-local');
  fs.mkdirSync(workspaceSkill, { recursive: true });
  fs.writeFileSync(path.join(workspaceSkill, 'SKILL.md'), '# Manual Local\n');

  const result = runVsk(fixture, ['inventory', '--all', '--json'], {
    env: { CODEX_HOME: codexHome }
  });

  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  const names = payload.skills.map(skill => skill.name);
  assert.equal(names.includes('claude-official'), true);
  assert.equal(names.includes('manual-local'), true);
  assert.equal(fs.existsSync(path.join(workspaceSkill, 'SKILL.md')), true);
  assert.equal(payload.skills.some(skill => skill.name === 'manual-local' && skill.riskHints.includes('physical-skill-requires-user-decision')), true);
});

test('global-remove preserves physical global skill folders', () => {
  const fixture = makeFixture();
  const physicalSkill = path.join(fixture.globalSkills, 'manual-global');
  fs.mkdirSync(physicalSkill, { recursive: true });
  fs.writeFileSync(path.join(physicalSkill, 'SKILL.md'), '# Manual Global\n');

  const result = runVsk(fixture, ['global-remove', 'manual-global']);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(physicalSkill, 'SKILL.md')), true);
  assert.match(`${result.stdout}\n${result.stderr}`, /physical folder/i);
});
