import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixture, runVsk } from './helpers/cli-fixture.mjs';

function writeSkill(dir, name, body) {
  const skillDir = path.join(dir, name);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), body);
}

test('conflicts reports duplicate skills with identical content as same-content', () => {
  const fixture = makeFixture();
  const codexHome = path.join(fixture.root, 'codex-home');
  writeSkill(fixture.globalSkills, 'frontend-design', '# Same\n');
  writeSkill(path.join(codexHome, 'skills'), 'frontend-design', '# Same\n');

  const result = runVsk(fixture, ['conflicts', '--json'], {
    env: { CODEX_HOME: codexHome }
  });

  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  const conflict = payload.conflicts.find(item => item.name === 'frontend-design');
  assert.equal(conflict.category, 'same-content');
  assert.equal(conflict.variants.length, 2);
});

test('conflicts reports duplicate skills with different content as different-content', () => {
  const fixture = makeFixture();
  const codexHome = path.join(fixture.root, 'codex-home');
  writeSkill(fixture.globalSkills, 'frontend-design', '# Global\n');
  writeSkill(path.join(codexHome, 'skills'), 'frontend-design', '# Codex\n');

  const result = runVsk(fixture, ['conflicts', '--json'], {
    env: { CODEX_HOME: codexHome }
  });

  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  const conflict = payload.conflicts.find(item => item.name === 'frontend-design');
  assert.equal(conflict.category, 'different-content');
  assert.equal(conflict.recommendation, 'review-before-change');
  assert.equal(conflict.variants.some(variant => variant.riskHints.includes('physical-skill-requires-user-decision')), true);
});
