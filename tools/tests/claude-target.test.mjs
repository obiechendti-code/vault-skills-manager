import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixture, runVsk } from './helpers/cli-fixture.mjs';

const SKILL = 'demo-skill';

function registerSkill(fixture, name = SKILL) {
  const dir = path.join(fixture.vaultSkills, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: demo\n---\n# ${name}\n`);
  const catalogPath = path.join(fixture.vaultDir, 'catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  catalog.skills[name] = {
    source: `https://github.com/example/${name}.git`,
    sourceType: 'github',
    sourceUrl: `https://github.com/example/${name}`,
    downloadUrl: `https://github.com/example/${name}.git`,
    importedAt: '2026-01-01T00:00:00.000Z'
  };
  fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));
  return dir;
}

function profilePath(fixture) {
  return path.join(fixture.workspace, '.vsk', 'skill-profile.json');
}

function readProfile(fixture) {
  return JSON.parse(fs.readFileSync(profilePath(fixture), 'utf8'));
}

function writeProfile(fixture, extra = {}) {
  fs.mkdirSync(path.dirname(profilePath(fixture)), { recursive: true });
  fs.writeFileSync(profilePath(fixture), JSON.stringify({
    profile: 'custom', skills: [], mode: 'symlink', maxSkills: 12, ...extra
  }, null, 2));
}

function claudeDir(fixture) {
  return path.join(fixture.workspace, '.claude', 'skills');
}

function agentDir(fixture) {
  return path.join(fixture.workspace, '.agent', 'skills');
}

function isLink(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function assertVaultLink(fixture, linkPath, vaultSkillDir) {
  assert.equal(isLink(linkPath), true, `${linkPath} should be a link`);
  assert.equal(fs.realpathSync(linkPath), fs.realpathSync(vaultSkillDir));
}

function withFixture(fn) {
  const fixture = makeFixture('vsk-claude-target-');
  try {
    fn(fixture);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
}

test('init --targets agent,claude writes targets; add links both dirs; remove cleans both', () => withFixture(fixture => {
  const vaultSkill = registerSkill(fixture);
  const init = runVsk(fixture, ['init', '--type', 'x', '--targets', 'agent,claude']);
  assert.equal(init.status, 0, init.stderr);
  assert.deepEqual(readProfile(fixture).targets, ['agent', 'claude']);

  const add = runVsk(fixture, ['add', SKILL]);
  assert.equal(add.status, 0, add.stderr);
  assert.match(add.stdout, /Sync complete\. 1 of 1 selected skills active\./);
  assertVaultLink(fixture, path.join(claudeDir(fixture), SKILL), vaultSkill);
  assertVaultLink(fixture, path.join(agentDir(fixture), SKILL), vaultSkill);

  const state = JSON.parse(fs.readFileSync(path.join(fixture.workspace, '.agent', '.skill-manager-state.json'), 'utf8'));
  assert.deepEqual(state.activeSkills, [SKILL]);
  assert.equal(state.workspaceSkillsDir, '.agent/skills');
  assert.deepEqual(state.targets.claude, { dir: '.claude/skills', activeSkills: [SKILL] });
  assert.deepEqual(state.targets.agent, { dir: '.agent/skills', activeSkills: [SKILL] });

  const status = runVsk(fixture, ['status']);
  assert.match(status.stdout, /Active Skills: demo-skill/);
  assert.match(status.stdout, /\.claude\/skills/);

  const info = runVsk(fixture, ['info', SKILL]);
  assert.match(info.stdout, /ACTIVE/);

  const remove = runVsk(fixture, ['remove', SKILL]);
  assert.equal(remove.status, 0, remove.stderr);
  assert.equal(fs.existsSync(path.join(claudeDir(fixture), SKILL)), false);
  assert.equal(fs.existsSync(path.join(agentDir(fixture), SKILL)), false);
}));

test('init without --targets does not write targets and creates nothing under .claude', () => withFixture(fixture => {
  registerSkill(fixture);
  const init = runVsk(fixture, ['init', '--type', 'x']);
  assert.equal(init.status, 0, init.stderr);
  assert.equal(Object.hasOwn(readProfile(fixture), 'targets'), false);
  const add = runVsk(fixture, ['add', SKILL]);
  assert.equal(add.status, 0, add.stderr);
  assert.equal(isLink(path.join(agentDir(fixture), SKILL)), true);
  assert.equal(fs.existsSync(path.join(fixture.workspace, '.claude')), false);
}));

test('init accepts space-separated list values (PowerShell splits unquoted a,b)', () => withFixture(fixture => {
  const init = runVsk(fixture, [
    'init', '--type', 'x',
    '--targets', 'agent', 'claude',
    '--capabilities', 'testing', 'accessibility'
  ]);
  assert.equal(init.status, 0, init.stderr);
  const profile = readProfile(fixture);
  assert.deepEqual(profile.targets, ['agent', 'claude']);
  assert.deepEqual(profile.capabilities, ['testing', 'accessibility']);
}));

test('init --targets bogus fails and writes no profile', () => withFixture(fixture => {
  const init = runVsk(fixture, ['init', '--type', 'x', '--targets', 'agent,bogus']);
  assert.notEqual(init.status, 0);
  assert.match(init.stderr, /Unknown target 'bogus'/);
  assert.equal(fs.existsSync(profilePath(fixture)), false);
}));

test('prune removes vault links in every target', () => withFixture(fixture => {
  const vaultSkill = registerSkill(fixture);
  writeProfile(fixture, { targets: ['agent', 'claude'], skills: [SKILL] });
  const sync = runVsk(fixture, ['sync']);
  assert.equal(sync.status, 0, sync.stderr);
  assertVaultLink(fixture, path.join(claudeDir(fixture), SKILL), vaultSkill);

  const prune = runVsk(fixture, ['prune']);
  assert.equal(prune.status, 0, prune.stderr);
  assert.match(prune.stdout, /Pruned 2 symlinks/);
  assert.equal(fs.existsSync(path.join(claudeDir(fixture), SKILL)), false);
  assert.equal(fs.existsSync(path.join(agentDir(fixture), SKILL)), false);
  assert.equal(fs.existsSync(vaultSkill), true);
}));

test('dropping claude from targets prunes its links and keeps agent links', () => withFixture(fixture => {
  const vaultSkill = registerSkill(fixture);
  writeProfile(fixture, { targets: ['agent', 'claude'], skills: [SKILL] });
  assert.equal(runVsk(fixture, ['sync']).status, 0);
  assert.equal(isLink(path.join(claudeDir(fixture), SKILL)), true);

  writeProfile(fixture, { targets: ['agent'], skills: [SKILL] });
  const sync = runVsk(fixture, ['sync']);
  assert.equal(sync.status, 0, sync.stderr);
  assert.match(sync.stdout, /Target 'claude' removed from profile/);
  assert.equal(fs.existsSync(path.join(claudeDir(fixture), SKILL)), false);
  assertVaultLink(fixture, path.join(agentDir(fixture), SKILL), vaultSkill);
}));

test('sync and prune preserve foreign links and physical folders in .claude/skills', () => withFixture(fixture => {
  registerSkill(fixture);
  writeProfile(fixture, { targets: ['claude'], skills: [] });

  const outside = path.join(fixture.root, 'outside-skill');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'SKILL.md'), '# outside\n');
  fs.mkdirSync(claudeDir(fixture), { recursive: true });
  const foreignLink = path.join(claudeDir(fixture), 'foreign-link');
  fs.symlinkSync(outside, foreignLink, 'junction');
  const physical = path.join(claudeDir(fixture), 'manual-skill');
  fs.mkdirSync(physical);
  fs.writeFileSync(path.join(physical, 'SKILL.md'), '# manual\n');

  const sync = runVsk(fixture, ['sync']);
  assert.equal(sync.status, 0, sync.stderr);
  assert.equal(isLink(foreignLink), true);
  assert.equal(fs.existsSync(path.join(physical, 'SKILL.md')), true);

  const prune = runVsk(fixture, ['prune']);
  assert.equal(prune.status, 0, prune.stderr);
  assert.match(prune.stdout, /Pruned 0 symlinks/);
  assert.equal(isLink(foreignLink), true);
  assert.equal(fs.existsSync(path.join(outside, 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(physical, 'SKILL.md')), true);
}));

test('profile without targets never touches .claude', () => withFixture(fixture => {
  registerSkill(fixture);
  writeProfile(fixture, { skills: [SKILL] });
  const sync = runVsk(fixture, ['sync']);
  assert.equal(sync.status, 0, sync.stderr);
  assert.equal(isLink(path.join(agentDir(fixture), SKILL)), true);
  assert.equal(fs.existsSync(path.join(fixture.workspace, '.claude')), false);
}));

test('unknown profile targets are skipped with a warning', () => withFixture(fixture => {
  registerSkill(fixture);
  writeProfile(fixture, { targets: ['claude', 'bogus', 'claude'], skills: [SKILL] });
  const sync = runVsk(fixture, ['sync']);
  assert.equal(sync.status, 0, sync.stderr);
  assert.match(sync.stderr, /Unknown target 'bogus'/);
  assert.equal(isLink(path.join(claudeDir(fixture), SKILL)), true);
  assert.equal(fs.existsSync(path.join(agentDir(fixture), SKILL)), false);
}));

test('sync reads an old-shape state file without targets', () => withFixture(fixture => {
  const vaultSkill = registerSkill(fixture);
  writeProfile(fixture, { targets: ['agent', 'claude'], skills: [SKILL] });
  fs.mkdirSync(path.join(fixture.workspace, '.agent'), { recursive: true });
  fs.writeFileSync(path.join(fixture.workspace, '.agent', '.skill-manager-state.json'), JSON.stringify({
    profileHash: 'stale',
    vaultHash: 'stale',
    activeSkills: [],
    workspaceSkillsDir: '.agent/skills',
    lastSyncedAt: '2026-01-01T00:00:00.000Z'
  }));
  const sync = runVsk(fixture, ['sync']);
  assert.equal(sync.status, 0, sync.stderr);
  assertVaultLink(fixture, path.join(claudeDir(fixture), SKILL), vaultSkill);
  assertVaultLink(fixture, path.join(agentDir(fixture), SKILL), vaultSkill);
}));

test('copy mode applies to every target', () => withFixture(fixture => {
  registerSkill(fixture);
  writeProfile(fixture, { targets: ['agent', 'claude'], skills: [SKILL], mode: 'copy' });
  const sync = runVsk(fixture, ['sync']);
  assert.equal(sync.status, 0, sync.stderr);
  for (const dir of [claudeDir(fixture), agentDir(fixture)]) {
    assert.equal(isLink(path.join(dir, SKILL)), false);
    assert.equal(fs.existsSync(path.join(dir, SKILL, 'SKILL.md')), true);
  }
}));

test('inventory lists .claude/skills entries without flagging same-link duplicates', () => withFixture(fixture => {
  registerSkill(fixture);
  writeProfile(fixture, { targets: ['agent', 'claude'], skills: [SKILL] });
  assert.equal(runVsk(fixture, ['sync']).status, 0);
  const inv = runVsk(fixture, ['inventory', '--json']);
  assert.equal(inv.status, 0, inv.stderr);
  const payload = JSON.parse(inv.stdout);
  const entries = payload.skills.filter(s => s.name === SKILL);
  assert.equal(entries.length, 2);
  assert.equal(entries.some(s => s.path.includes('/.claude/skills/')), true);
  assert.equal(entries.some(s => s.riskHints.includes('duplicate-skill-name')), false);
}));
