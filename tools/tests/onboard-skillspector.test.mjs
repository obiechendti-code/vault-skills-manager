import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixture, runVsk } from './helpers/cli-fixture.mjs';
import { SKILLSPECTOR_INSTALL_ARGS } from '../../utils/security.mjs';

// Fake uv/git on a PATH that holds nothing else, so no real tool can be found or run.
// POSIX: sh scripts. Windows: spawnSync cannot run .cmd, so hard-link node.exe as uv.exe/git.exe
// and let a --require preload act as the fake (it ignores every other node process).
test('onboard --skillspector install runs uv with pinned python and prints PATH hint', () => {
  const fx = makeFixture('vsk-onboard-spector-');
  const bin = path.join(fx.root, 'bin');
  const log = path.join(fx.root, 'uv-args.json');
  const home = path.join(fx.root, 'home');
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  const env = { HOME: home, USERPROFILE: home, PATH: [bin, path.dirname(process.execPath)].join(path.delimiter) };

  if (process.platform === 'win32') {
    const preload = path.join(fx.root, 'preload.cjs');
    fs.writeFileSync(preload, `
const path = require('path');
const name = path.basename(process.execPath, '.exe').toLowerCase();
if (name === 'uv') {
  require('fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(1).map((a, i) => (i ? a : path.basename(a)))));
  process.exit(0);
}
if (name === 'git') process.exit(0);
`);
    for (const n of ['uv.exe', 'git.exe']) {
      try { fs.linkSync(process.execPath, path.join(bin, n)); } catch { fs.copyFileSync(process.execPath, path.join(bin, n)); }
    }
    env.NODE_OPTIONS = `--require "${preload.replace(/\\/g, '/')}"`;
  } else {
    fs.writeFileSync(path.join(bin, 'uv'), `#!/bin/sh\nprintf '%s\\n' "$@" > "${log}.txt"\nexit 0\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'git'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  }

  const res = runVsk(fx, ['onboard', '--agent', 'project-only', '--skillspector', 'install', '--yes'], { env });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const recorded = process.platform === 'win32'
    ? JSON.parse(fs.readFileSync(log, 'utf8'))
    : fs.readFileSync(`${log}.txt`, 'utf8').trim().split('\n');
  assert.deepEqual(recorded, SKILLSPECTOR_INSTALL_ARGS);
  assert.match(res.stdout, /uv tool update-shell/);
});
