import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import fs from 'fs';
import os from 'os';
import https from 'https';
import { EventEmitter } from 'events';

// Setup temporary isolated Vault directories for test execution
const tmpTestDir = path.join(os.tmpdir(), `vsk-api-test-${Date.now()}`);
const originalCwd = process.cwd();
const tmpWorkspaceDir = path.join(tmpTestDir, 'workspace');
fs.mkdirSync(tmpTestDir, { recursive: true });
fs.mkdirSync(tmpWorkspaceDir, { recursive: true });
fs.mkdirSync(path.join(tmpTestDir, 'skills'), { recursive: true });
process.chdir(tmpWorkspaceDir);

process.env.VAULT_SKILLS_DIR = path.join(tmpTestDir, 'skills');
process.env.CATALOG_PATH = path.join(tmpTestDir, 'catalog.json');
fs.writeFileSync(process.env.CATALOG_PATH, JSON.stringify({ skills: {} }, null, 2));

// Load runtime utilities and command scripts dynamically to ensure process.env is set first
const { fetchSkillsApi } = await import('../utils/skills-api.mjs');
const { search } = await import('../commands/query.mjs');
const { importSkill } = await import('../commands/manage.mjs');
const { recommend } = await import('../commands/diagnose.mjs');

function replaceMethod(target, name, implementation, restorers) {
  const original = target[name];
  target[name] = implementation;
  restorers.push(() => {
    target[name] = original;
  });
}

test('skills.sh API integration - search, cloud audit, mock download and update flows', async () => {
  const restorers = [];
  const logs = [];
  const warnings = [];
  const errors = [];
  let exitCode = null;

  try {
  // Mock https.get calls to return preset JSON responses for specific endpoints
  replaceMethod(https, 'get', (url, options, callback) => {
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};

    let responseData = '';
    const urlStr = typeof url === 'string' ? url : url.toString();

    if (urlStr.includes('skills/search?q=test-query')) {
      responseData = JSON.stringify({
        data: [
          {
            id: 'mock-owner/mock-repo/test-skill',
            slug: 'test-skill',
            name: 'test-skill',
            source: 'mock-owner/mock-repo',
            installs: 1234,
            sourceType: 'github',
            installUrl: 'https://github.com/mock-owner/mock-repo',
            url: 'https://skills.sh/mock-owner/mock-repo/test-skill'
          }
        ]
      });
    } else if (urlStr.includes('skills/audit/mock-owner/mock-repo/test-skill')) {
      responseData = JSON.stringify({
        id: 'mock-owner/mock-repo/test-skill',
        audits: [
          {
            provider: 'Snyk',
            slug: 'snyk',
            status: 'pass',
            riskLevel: 'LOW',
            summary: 'Safe to use',
            auditedAt: '2026-07-15T12:00:00.000Z'
          }
        ]
      });
    } else if (urlStr.includes('skills/audit/mock-owner/mock-repo/unsafe-skill')) {
      responseData = JSON.stringify({
        id: 'mock-owner/mock-repo/unsafe-skill',
        audits: [
          {
            provider: 'Socket',
            slug: 'socket',
            status: 'fail',
            riskLevel: 'HIGH',
            summary: 'Malicious dependencies detected',
            auditedAt: '2026-07-15T12:00:00.000Z'
          }
        ]
      });
    } else if (urlStr.includes('skills/mock-owner/mock-repo/test-skill')) {
      responseData = JSON.stringify({
        id: 'mock-owner/mock-repo/test-skill',
        slug: 'test-skill',
        hash: 'hash-v1',
        files: [
          {
            path: 'SKILL.md',
            contents: '---\nname: test-skill\ndescription: Test description\n---\n# Test Skill\n'
          }
        ]
      });
    } else if (urlStr.includes('skills/mock-owner/mock-repo/unsafe-skill')) {
      responseData = JSON.stringify({
        id: 'mock-owner/mock-repo/unsafe-skill',
        slug: 'unsafe-skill',
        hash: 'unsafe-hash',
        files: [
          {
            path: 'SKILL.md',
            contents: '---\nname: unsafe-skill\n---\n'
          }
        ]
      });
    } else {
      res.statusCode = 404;
      responseData = JSON.stringify({ error: 'not_found', message: 'Endpoint not found' });
    }

    const req = new EventEmitter();
    process.nextTick(() => {
      callback(res);
      res.emit('data', responseData);
      res.emit('end');
    });

    return req;
  }, restorers);

  // Test 1: fetchSkillsApi utility resolves expected JSON
  const apiRes = await fetchSkillsApi('skills/search?q=test-query');
  assert.equal(apiRes.data[0].slug, 'test-skill');

  // Capture console prints
  replaceMethod(console, 'log', (...args) => logs.push(args.join(' ')), restorers);
  replaceMethod(console, 'warn', (...args) => warnings.push(args.join(' ')), restorers);

  // Test 2: search command prints matching skills from online API
  await search('test-query');
  assert(logs.some(l => l.includes('mock-owner/mock-repo/test-skill')));
  assert(logs.some(l => l.includes('[Available]')));

  // Test 3: recommend returns normalized, traceable candidates without writing
  logs.length = 0;
  await recommend(['--type', 'test-query', '--json']);
  const recommendPayload = JSON.parse(logs[logs.length - 1]);
  assert.equal(recommendPayload.source, 'skills.sh');
  assert.equal(recommendPayload.candidates[0].vaultStatus, 'available');
  assert.equal(
    recommendPayload.candidates[0].downloadUrl,
    'https://skills.sh/api/v1/skills/mock-owner/mock-repo/test-skill'
  );

  // Test 4: importSkill command successfully installs safe skill via API
  await importSkill('mock-owner/mock-repo/test-skill', ['--skill', 'test-skill']);

  // Verify files are written to Vault
  const skillDir = path.join(process.env.VAULT_SKILLS_DIR, 'test-skill');
  assert(fs.existsSync(skillDir));
  assert(fs.existsSync(path.join(skillDir, 'SKILL.md')));

  // Verify catalog metadata conforms to specifications
  const catalog = JSON.parse(fs.readFileSync(process.env.CATALOG_PATH, 'utf8'));
  const meta = catalog.skills['test-skill'];
  assert.equal(meta.source, 'skills.sh');
  assert.equal(meta.sourceType, 'skills.sh');
  assert.equal(meta.sourceId, 'mock-owner/mock-repo/test-skill');
  assert.equal(meta.sourceUrl, 'https://skills.sh/mock-owner/mock-repo/test-skill');
  assert.equal(
    meta.downloadUrl,
    'https://skills.sh/api/v1/skills/mock-owner/mock-repo/test-skill'
  );
  assert.equal(meta.lastApiHash, 'hash-v1');
  assert.equal(meta.updatePolicy, 'api');

  // Test 5: search command displays [Installed] status for local skill
  logs.length = 0;
  await search('test-query');
  assert(logs.some(l => l.includes('[Installed]')));

  // Test 6: importSkill halts on cloud security audit warnings
  replaceMethod(console, 'error', (...args) => errors.push(args.join(' ')), restorers);
  replaceMethod(process, 'exit', (code) => {
    exitCode = code;
  }, restorers);

  await importSkill('mock-owner/mock-repo/unsafe-skill', ['--skill', 'unsafe-skill']);
  assert.equal(exitCode, 1);
  assert(errors.some(l => l.includes('blocked by cloud security audit')));

  // Test 7: starter packs integration
  const { buildPacksPayload } = await import('../commands/starter-packs.mjs');
  const packsPayload = buildPacksPayload();
  const ecoPack = packsPayload.packs.find(p => p.name === 'skills-sh-ecosystem');

  assert.ok(ecoPack);
  assert.equal(ecoPack.title, 'skills.sh Ecosystem Starter Pack');
  assert.equal(ecoPack.trustLevel, 'community-supported-verified');
  assert(ecoPack.summary.includes('find-skills'));
  assert.equal(warnings.some(l => l.includes('not found in Vault')), false);

  } finally {
    while (restorers.length > 0) restorers.pop()();
    process.chdir(originalCwd);
    fs.rmSync(tmpTestDir, { recursive: true, force: true });
  }
});
