import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeFixture, runVsk } from './helpers/cli-fixture.mjs';

// PATH without skillspector/uvx/git: an empty temp dir plus node's own dir
function isolatedEnv(extra = {}) {
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vsk-emptybin-'));
  return { PATH: `${emptyDir}${path.delimiter}${path.dirname(process.execPath)}`, ...extra };
}

function writeSkill(root, rel, name) {
  const dir = path.join(root, rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Test skill ${name}\n---\n\n# ${name}\n\nDoes things.\n`);
}

test('explain: one nested skill is found, named from frontmatter, exit 0', () => {
  const fixture = makeFixture();
  const target = path.join(fixture.root, 'repo');
  writeSkill(target, 'skills/alpha', 'alpha-skill');
  const res = runVsk(fixture, ['explain', target], { env: isolatedEnv() });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /alpha-skill/);
  assert.match(res.stdout, /SkillSpector is not installed/);
  assert.doesNotMatch(res.stdout, /vsk-explain-/);
});

test('explain: name falls back to skill directory basename', () => {
  const fixture = makeFixture();
  const target = path.join(fixture.root, 'repo');
  const dir = path.join(target, 'skills', 'folder-name');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '# no frontmatter\n');
  const res = runVsk(fixture, ['explain', target], { env: isolatedEnv() });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /Skill Name: .*folder-name/);
});

test('explain: multiple skills are listed and exit code is 1', () => {
  const fixture = makeFixture();
  const target = path.join(fixture.root, 'repo');
  writeSkill(target, 'skills/alpha', 'alpha');
  writeSkill(target, 'skills/beta', 'beta');
  const res = runVsk(fixture, ['explain', target], { env: isolatedEnv() });
  assert.equal(res.status, 1, res.stdout + res.stderr);
  const out = res.stdout + res.stderr;
  assert.match(out, /skills\/alpha/);
  assert.match(out, /skills\/beta/);
  assert.match(out, /sub-path/);
});

test('explain: nonexistent path exits non-zero', () => {
  const fixture = makeFixture();
  const res = runVsk(fixture, ['explain', path.join(fixture.root, 'nope')], { env: isolatedEnv() });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /does not exist/);
});

test('explain: directory without SKILL.md is labelled and not scanned', () => {
  const fixture = makeFixture();
  const target = path.join(fixture.root, 'plain');
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'README.md'), '# Readme\n');
  const res = runVsk(fixture, ['explain', target], { env: isolatedEnv() });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /No SKILL\.md found/);
  assert.doesNotMatch(res.stdout, /SkillSpector is not installed/);
});

test('explain: GEMINI_API_KEY alone does not trigger the AI call', () => {
  const fixture = makeFixture();
  const target = path.join(fixture.root, 'repo');
  writeSkill(target, 'skills/alpha', 'alpha');
  const res = runVsk(fixture, ['explain', target], { env: isolatedEnv({ GEMINI_API_KEY: 'dummy' }) });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.doesNotMatch(res.stdout, /Querying AI/);
  assert.match(res.stdout, /--ai/);
});

test('explain: --ai without GEMINI_API_KEY errors clearly and falls back', () => {
  const fixture = makeFixture();
  const target = path.join(fixture.root, 'repo');
  writeSkill(target, 'skills/alpha', 'alpha');
  const env = isolatedEnv();
  env.GEMINI_API_KEY = '';
  const res = runVsk(fixture, ['explain', target, '--ai'], { env });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.doesNotMatch(res.stdout, /Querying AI/);
  assert.match(res.stderr, /GEMINI_API_KEY/);
});
