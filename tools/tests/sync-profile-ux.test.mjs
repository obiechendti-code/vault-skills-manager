import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeFixture, runVsk, repoRoot } from './helpers/cli-fixture.mjs';

function registerSkill(fixture, name) {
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

function writeProfile(fixture, extra = {}) {
  fs.mkdirSync(path.dirname(profilePath(fixture)), { recursive: true });
  fs.writeFileSync(profilePath(fixture), JSON.stringify({
    profile: 'custom', skills: [], mode: 'symlink', maxSkills: 12, ...extra
  }, null, 2));
}

const agentDir = fixture => path.join(fixture.workspace, '.agent', 'skills');
const stateFile = fixture => path.join(fixture.workspace, '.agent', '.skill-manager-state.json');

function isLink(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function withFixture(fn) {
  const fixture = makeFixture('vsk-sync-ux-');
  try {
    fn(fixture);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
}

// ---- V-04 ----
test('V-04: physical folder blocks a link, sync is incomplete, and rerun after removal completes', () => withFixture(fixture => {
  const vaultSkill = registerSkill(fixture, 'demo-skill');
  writeProfile(fixture, { skills: ['demo-skill'] });
  const blocker = path.join(agentDir(fixture), 'demo-skill');
  fs.mkdirSync(blocker, { recursive: true });
  fs.writeFileSync(path.join(blocker, 'SKILL.md'), '# manual\n');

  const first = runVsk(fixture, ['sync']);
  assert.equal(first.status, 1);
  assert.match(first.stderr, /vsk quarantine/);
  assert.match(first.stderr, /--reason/);
  assert.match(first.stderr, /vsk sync/);

  // Same profile and vault hashes: rerun must not short-circuit while incomplete.
  const second = runVsk(fixture, ['sync']);
  assert.equal(second.status, 1);
  assert.doesNotMatch(second.stdout + second.stderr, /No changes/);

  fs.rmSync(blocker, { recursive: true, force: true });
  const third = runVsk(fixture, ['sync']);
  assert.equal(third.status, 0, third.stderr);
  assert.match(third.stdout, /Sync complete\. 1 of 1/);
  assert.equal(fs.realpathSync(blocker), fs.realpathSync(vaultSkill));
}));

test('V-04: a manually deleted link is restored by rerunning sync; intact state still short-circuits', () => withFixture(fixture => {
  const vaultSkill = registerSkill(fixture, 'demo-skill');
  writeProfile(fixture, { skills: ['demo-skill'] });
  assert.equal(runVsk(fixture, ['sync']).status, 0);

  const again = runVsk(fixture, ['sync']);
  assert.equal(again.status, 0);
  assert.match(again.stdout, /No changes\. Skills already synced\./);

  const link = path.join(agentDir(fixture), 'demo-skill');
  fs.rmSync(link, { recursive: true, force: true });
  assert.equal(fs.existsSync(vaultSkill), true);

  const restored = runVsk(fixture, ['sync']);
  assert.equal(restored.status, 0, restored.stderr);
  assert.doesNotMatch(restored.stdout, /No changes/);
  assert.equal(isLink(link), true);
  assert.equal(fs.realpathSync(link), fs.realpathSync(vaultSkill));
}));

// ---- V-05 ----
test('V-05: add/remove/sync without a profile print the init hint and exit 1', () => withFixture(fixture => {
  registerSkill(fixture, 'demo-skill');
  for (const args of [['add', 'demo-skill'], ['remove', 'demo-skill'], ['sync']]) {
    const result = runVsk(fixture, args);
    assert.equal(result.status, 1, `${args.join(' ')}: ${result.stdout}`);
    assert.match(result.stderr, /No project profile \(\.vsk\/skill-profile\.json\)\. Run: vsk init --type "<project type>" \[--targets agent,claude\]/);
    assert.equal(fs.existsSync(profilePath(fixture)), false);
  }
}));

// ---- V-13 ----
test('V-13: a dangling link is relinked and counted active', () => withFixture(fixture => {
  const vaultSkill = registerSkill(fixture, 'demo-skill');
  writeProfile(fixture, { skills: ['demo-skill'] });
  fs.mkdirSync(agentDir(fixture), { recursive: true });
  const missing = path.join(fixture.vaultSkills, 'gone-skill');
  const link = path.join(agentDir(fixture), 'demo-skill');
  fs.symlinkSync(missing, link, 'junction');
  // A junction to a missing directory may be refused on some platforms; skip then.
  if (!isLink(link)) return;
  assert.equal(fs.existsSync(link), false);

  const result = runVsk(fixture, ['sync']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Relinked skill: demo-skill \[agent\]/);
  assert.equal(fs.realpathSync(link), fs.realpathSync(vaultSkill));
}));

test('V-13: a vault link pointing at a different skill is corrected', () => withFixture(fixture => {
  const wanted = registerSkill(fixture, 'demo-skill');
  registerSkill(fixture, 'other-skill');
  writeProfile(fixture, { skills: ['demo-skill'] });
  fs.mkdirSync(agentDir(fixture), { recursive: true });
  const link = path.join(agentDir(fixture), 'demo-skill');
  fs.symlinkSync(path.join(fixture.vaultSkills, 'other-skill'), link, 'junction');

  const result = runVsk(fixture, ['sync']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Relinked skill: demo-skill \[agent\]/);
  assert.equal(fs.realpathSync(link), fs.realpathSync(wanted));
}));

test('V-13: a link outside the Vault is preserved and sync is incomplete', () => withFixture(fixture => {
  registerSkill(fixture, 'demo-skill');
  writeProfile(fixture, { skills: ['demo-skill'] });
  const outside = path.join(fixture.root, 'outside-skill');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'SKILL.md'), '# outside\n');
  fs.mkdirSync(agentDir(fixture), { recursive: true });
  const link = path.join(agentDir(fixture), 'demo-skill');
  fs.symlinkSync(outside, link, 'junction');

  const result = runVsk(fixture, ['sync']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /is a link outside the Vault\. Skipping to avoid overwrite\./);
  assert.equal(isLink(link), true);
  assert.equal(fs.realpathSync(link), fs.realpathSync(outside));
  assert.equal(fs.existsSync(path.join(outside, 'SKILL.md')), true);
}));

// ---- V-12 ----
test('V-12: subcommand --help / -h prints that command help, exits 0, and has no side effects', () => withFixture(fixture => {
  const cases = [
    [['init', '--help'], /vsk init/],
    [['add', '--help'], /vsk add <skill>/],
    [['sync', '-h'], /vsk sync \[--quiet\] \[--dry-run\]/]
  ];
  for (const [args, pattern] of cases) {
    const result = runVsk(fixture, args);
    assert.equal(result.status, 0, `${args.join(' ')}: ${result.stderr}`);
    assert.match(result.stdout, pattern);
  }
  assert.equal(fs.existsSync(path.join(fixture.workspace, '.vsk')), false);
  assert.equal(fs.existsSync(path.join(fixture.workspace, '.agent')), false);
}));

// ---- V-18 ----
test('V-18: sync --dry-run changes nothing and prints [dry-run] actions', () => withFixture(fixture => {
  registerSkill(fixture, 'demo-skill');
  writeProfile(fixture, { skills: ['demo-skill'] });

  const result = runVsk(fixture, ['sync', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[dry-run\] would link: demo-skill \[agent\]/);
  assert.match(result.stdout, /\[dry-run\] 1 of 1 selected skills would be active\./);
  assert.equal(fs.existsSync(path.join(fixture.workspace, '.agent')), false);
  assert.equal(fs.existsSync(stateFile(fixture)), false);
}));

test('V-18: dry-run on a synced workspace leaves links and state untouched; reports relink/prune', () => withFixture(fixture => {
  registerSkill(fixture, 'demo-skill');
  registerSkill(fixture, 'stale-skill');
  registerSkill(fixture, 'other-skill');
  writeProfile(fixture, { skills: ['demo-skill', 'stale-skill'] });
  assert.equal(runVsk(fixture, ['sync']).status, 0);
  const stateBefore = fs.readFileSync(stateFile(fixture), 'utf8');

  // Drop stale-skill from the profile (would prune) and point demo-skill at the wrong skill (would relink).
  writeProfile(fixture, { skills: ['demo-skill'] });
  const demoLink = path.join(agentDir(fixture), 'demo-skill');
  fs.rmSync(demoLink, { recursive: true, force: true });
  fs.symlinkSync(path.join(fixture.vaultSkills, 'other-skill'), demoLink, 'junction');

  const result = runVsk(fixture, ['sync', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[dry-run\] would relink: demo-skill \[agent\]/);
  assert.match(result.stdout, /\[dry-run\] would prune: .*stale-skill/);
  assert.equal(isLink(path.join(agentDir(fixture), 'stale-skill')), true);
  assert.equal(fs.realpathSync(demoLink), fs.realpathSync(path.join(fixture.vaultSkills, 'other-skill')));
  assert.equal(fs.readFileSync(stateFile(fixture), 'utf8'), stateBefore);
}));

test('V-18: dry-run exit code is 1 when the result would be incomplete', () => withFixture(fixture => {
  registerSkill(fixture, 'demo-skill');
  writeProfile(fixture, { skills: ['demo-skill'] });
  const blocker = path.join(agentDir(fixture), 'demo-skill');
  fs.mkdirSync(blocker, { recursive: true });

  const result = runVsk(fixture, ['sync', '--dry-run']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /\[dry-run\] would skip \(physical folder\): demo-skill \[agent\]/);
  assert.match(result.stdout, /\[dry-run\] 0 of 1 selected skills would be active\./);
  assert.equal(fs.existsSync(stateFile(fixture)), false);
  assert.equal(fs.statSync(blocker).isDirectory() && !isLink(blocker), true);
}));

test('V-18: status warns when both .agent/skills and .agents/skills exist', () => withFixture(fixture => {
  writeProfile(fixture, { skills: [] });
  fs.mkdirSync(path.join(fixture.workspace, '.agent', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(fixture.workspace, '.agents', 'skills'), { recursive: true });
  const status = runVsk(fixture, ['status']);
  assert.match(status.stderr, /vsk manages \.agents\/skills; \.agent\/skills is not managed by vsk/);

  const doctor = runVsk(fixture, ['doctor']);
  assert.match(doctor.stderr, /vsk manages \.agents\/skills; \.agent\/skills is not managed by vsk/);

  fs.rmSync(path.join(fixture.workspace, '.agent'), { recursive: true, force: true });
  const clean = runVsk(fixture, ['status']);
  assert.doesNotMatch(clean.stderr, /not managed by vsk/);
}));

// ---- V-07 ----
function fakeHome(fixture) {
  const home = path.join(fixture.root, 'home');
  fs.mkdirSync(home, { recursive: true });
  return { HOME: home, USERPROFILE: home };
}

test('V-07: antigravity global skills dir is ~/.gemini/config/skills', () => withFixture(fixture => {
  const env = fakeHome(fixture);
  const script = "import('./utils/config.mjs').then(m => console.log(m.getAgentGlobalSkillsDir('antigravity') + '|' + m.LEGACY_ANTIGRAVITY_SKILLS_DIR))";
  // Evaluate config.mjs in a child with the fake home (config reads os.homedir at import time).
  const child = runNode(fixture, script, env);
  assert.equal(child.status, 0, child.stderr);
  const [current, legacy] = child.stdout.trim().split('|');
  assert.equal(current.replace(/\\/g, '/'), path.join(env.HOME, '.gemini', 'config', 'skills').replace(/\\/g, '/'));
  assert.equal(legacy.replace(/\\/g, '/'), path.join(env.HOME, '.gemini', 'antigravity', 'skills').replace(/\\/g, '/'));
}));

function runNode(fixture, script, env) {
  return spawnSync(process.execPath, ['-e', script], {
    cwd: repoRoot,
    env: { ...process.env, VAULT_SKILLS_DIR: fixture.vaultSkills, ...env },
    encoding: 'utf8'
  });
}

test('V-07: inventory --all --json lists legacy Antigravity entries as antigravity-legacy', () => withFixture(fixture => {
  const env = fakeHome(fixture);
  const legacySkill = path.join(env.HOME, '.gemini', 'antigravity', 'skills', 'old-skill');
  fs.mkdirSync(legacySkill, { recursive: true });
  fs.writeFileSync(path.join(legacySkill, 'SKILL.md'), '# old\n');
  const currentSkill = path.join(env.HOME, '.gemini', 'config', 'skills', 'new-skill');
  fs.mkdirSync(currentSkill, { recursive: true });
  fs.writeFileSync(path.join(currentSkill, 'SKILL.md'), '# new\n');

  const result = runVsk(fixture, ['inventory', '--all', '--json'], { env });
  assert.equal(result.status, 0, result.stderr);
  const skills = JSON.parse(result.stdout).skills;
  const legacy = skills.find(s => s.name === 'old-skill');
  assert.equal(legacy?.platform, 'antigravity-legacy');
  const current = skills.find(s => s.name === 'new-skill');
  assert.equal(current?.platform, 'antigravity');
}));

test('V-07: doctor warns when the global skills dir is the legacy Antigravity path', () => withFixture(fixture => {
  const env = fakeHome(fixture);
  const legacyDir = path.join(env.HOME, '.gemini', 'antigravity', 'skills');
  fs.mkdirSync(legacyDir, { recursive: true });
  const result = runVsk(fixture, ['doctor'], { env: { ...env, GLOBAL_SKILLS_DIR: legacyDir } });
  assert.match(result.stderr, /pre-migration Antigravity path/);
  assert.match(result.stderr, /\.gemini[\\/]config[\\/]skills/);
}));
