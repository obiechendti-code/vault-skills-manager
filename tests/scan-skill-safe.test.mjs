import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanSkillSafe, findSkillRoots, describeScanStatus, spectorInstallPrereqError } from '../utils/security.mjs';
import { gitCloneError } from '../utils/git.mjs';

const enoent = () => ({ error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }), status: null });
const validJson = JSON.stringify({
  risk_assessment: { score: 80, severity: 'high' },
  issues: [{ id: 'X1', severity: 'HIGH', pattern: 'eval', location: { file: 'a.js', line: 3 } }]
});

test('scanSkillSafe: neither scanner installed => not-installed', () => {
  const calls = [];
  const res = scanSkillSafe('/tmp/x', { runner: (cmd) => { calls.push(cmd); return enoent(); } });
  assert.deepEqual(calls, ['skillspector', 'uvx']);
  assert.equal(res.status, 'not-installed');
  assert.equal(res.scanned, false);
  assert.equal(res.scanner, null);
  assert.match(describeScanStatus(res), /SkillSpector is not installed/);
});

test('scanSkillSafe: uvx fallback pins --python 3.12', () => {
  const uvxArgs = [];
  scanSkillSafe('/tmp/x', { runner: (cmd, a) => { if (cmd === 'uvx') uvxArgs.push(...a); return enoent(); } });
  assert.deepEqual(uvxArgs.slice(0, 2), ['--python', '3.12']);
});

test('spectorInstallPrereqError: names missing tools per platform, null when present', () => {
  const only = (have) => (cmd) => (cmd === have ? { status: 0 } : enoent());
  const none = spectorInstallPrereqError(enoent, 'win32');
  assert.match(none, /uv \(winget install --id=astral-sh\.uv -e\)/);
  assert.match(none, /git \(winget install --id Git\.Git -e --source winget\)/);
  const noGit = spectorInstallPrereqError(only('uv'), 'linux');
  assert.doesNotMatch(noGit, /uv \(/);
  assert.match(noGit, /system package manager/);
  const noUv = spectorInstallPrereqError(only('git'), 'linux');
  assert.match(noUv, /docs\.astral\.sh\/uv\/getting-started\/installation/);
  assert.equal(spectorInstallPrereqError(() => ({ status: 0 }), 'linux'), null);
});

test('scanSkillSafe: ETIMEDOUT => timeout', () => {
  const res = scanSkillSafe('/tmp/x', {
    timeoutMs: 5000,
    runner: () => ({ error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }), signal: 'SIGTERM', status: null })
  });
  assert.equal(res.status, 'timeout');
  assert.equal(res.scanned, false);
  assert.equal(res.scanner, 'skillspector');
  assert.match(describeScanStatus(res), /timed out after 5 s.*VSK_SCAN_TIMEOUT_MS/);
});

test('scanSkillSafe: non-zero exit with junk stdout => failed with reason', () => {
  const res = scanSkillSafe('/tmp/x', {
    runner: () => ({ status: 1, stdout: 'not json at all', stderr: 'Traceback: boom' })
  });
  assert.equal(res.status, 'failed');
  assert.equal(res.scanned, false);
  assert.match(res.reason, /boom/);
  assert.match(describeScanStatus(res), /SkillSpector failed:/);
});

test('scanSkillSafe: non-zero exit with empty stdout includes stderr tail', () => {
  const res = scanSkillSafe('/tmp/x', {
    runner: () => ({ status: 2, stdout: '', stderr: 'x'.repeat(1000) + 'END' })
  });
  assert.equal(res.status, 'failed');
  assert.ok(res.reason.endsWith('END'));
  assert.ok(res.reason.length < 400);
});

test('scanSkillSafe: valid JSON => ok with parsed findings', () => {
  const res = scanSkillSafe('/tmp/x', { runner: () => ({ status: 1, stdout: Buffer.from(validJson), stderr: '' }) });
  assert.equal(res.status, 'ok');
  assert.equal(res.scanned, true);
  assert.equal(res.safe, false);
  assert.equal(res.hasCriticalOrHigh, true);
  assert.equal(res.severity, 'HIGH');
  assert.equal(res.score, 80);
  assert.equal(res.criticalOrHighFindings.length, 1);
  assert.match(res.findingsSummary, /X1/);
  assert.equal(describeScanStatus(res), null);
});

test('scanSkillSafe: local present but failing does not fall back to uvx', () => {
  const calls = [];
  const res = scanSkillSafe('/tmp/x', {
    runner: (cmd) => { calls.push(cmd); return { status: 1, stdout: '', stderr: 'bad' }; }
  });
  assert.deepEqual(calls, ['skillspector']);
  assert.equal(res.status, 'failed');
  assert.equal(res.scanner, 'skillspector');
});

test('scanSkillSafe: local missing falls back to uvx', () => {
  const res = scanSkillSafe('/tmp/x', {
    runner: (cmd) => (cmd === 'skillspector' ? enoent() : { status: 0, stdout: JSON.stringify({ issues: [] }) })
  });
  assert.equal(res.status, 'ok');
  assert.equal(res.scanner, 'uvx');
  assert.equal(res.safe, true);
});

test('scanSkillSafe: timeout comes from option, env, or default', () => {
  const seen = [];
  const runner = (cmd, a, opts) => { seen.push(opts.timeout); return enoent(); };
  const original = process.env.VSK_SCAN_TIMEOUT_MS;
  try {
    delete process.env.VSK_SCAN_TIMEOUT_MS;
    scanSkillSafe('/tmp/x', { runner });
    process.env.VSK_SCAN_TIMEOUT_MS = '4321';
    scanSkillSafe('/tmp/x', { runner });
    process.env.VSK_SCAN_TIMEOUT_MS = 'abc';
    scanSkillSafe('/tmp/x', { runner });
    process.env.VSK_SCAN_TIMEOUT_MS = '4321';
    scanSkillSafe('/tmp/x', { runner, timeoutMs: 777 });
  } finally {
    if (original === undefined) delete process.env.VSK_SCAN_TIMEOUT_MS;
    else process.env.VSK_SCAN_TIMEOUT_MS = original;
  }
  // each scan with ENOENT calls runner twice (skillspector, uvx)
  assert.deepEqual(seen, [120000, 120000, 4321, 4321, 120000, 120000, 777, 777]);
});

function makeTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vsk-roots-'));
  for (const f of files) {
    const full = path.join(root, f);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '# x\n');
  }
  return root;
}

test('findSkillRoots: root SKILL.md is the only root', () => {
  const root = makeTree(['SKILL.md', 'skills/a/SKILL.md']);
  assert.deepEqual(findSkillRoots(root), [root]);
});

test('findSkillRoots: nested skills are found and sorted', () => {
  const root = makeTree(['skills/b/SKILL.md', 'skills/a/SKILL.md']);
  assert.deepEqual(findSkillRoots(root), [path.join(root, 'skills', 'a'), path.join(root, 'skills', 'b')]);
});

test('findSkillRoots: ignores node_modules and .git', () => {
  const root = makeTree(['node_modules/pkg/SKILL.md', '.git/x/SKILL.md', 'skills/a/SKILL.md']);
  assert.deepEqual(findSkillRoots(root), [path.join(root, 'skills', 'a')]);
});

test('findSkillRoots: respects maxDepth', () => {
  const root = makeTree(['a/b/c/d/SKILL.md']);
  assert.deepEqual(findSkillRoots(root, { maxDepth: 3 }), []);
  assert.deepEqual(findSkillRoots(root, { maxDepth: 4 }), [path.join(root, 'a', 'b', 'c', 'd')]);
});

test('findSkillRoots: none => []', () => {
  const root = makeTree(['README.md', 'docs/guide.md']);
  assert.deepEqual(findSkillRoots(root), []);
});

test('gitCloneError: ENOENT, stderr, fallback', () => {
  assert.match(gitCloneError({ error: { code: 'ENOENT' } }), /git is not installed or not on PATH/);
  assert.equal(gitCloneError({ status: 128, stderr: Buffer.from('fatal: repo not found\n') }), 'fatal: repo not found');
  assert.equal(gitCloneError({ status: 1 }), 'Git clone failed');
});
