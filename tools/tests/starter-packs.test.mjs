import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeFixture, runVsk } from './helpers/cli-fixture.mjs';

test('packs list includes claude-code-official without installing optional skills', () => {
  const fixture = makeFixture();

  const result = runVsk(fixture, ['packs', 'list', '--json']);

  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  const pack = payload.packs.find(item => item.name === 'claude-code-official');
  assert.equal(pack.recommendedFor.includes('claude-code'), true);
  assert.equal(pack.installsAutomatically, false);
  assert.deepEqual(fs.readdirSync(fixture.vaultSkills), []);
});

test('packs explain tells users official Claude skills require explicit install', () => {
  const fixture = makeFixture();

  const result = runVsk(fixture, ['packs', 'explain', 'claude-code-official']);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /official Claude skills/i);
  assert.match(result.stdout, /explicitly install or import/i);
});
