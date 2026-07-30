import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { copyDir, normalizePath, removePath } from '../utils/fs.mjs';
import { VAULT_DIR, WORKSPACE_DIR } from '../utils/config.mjs';

function quarantineDir() {
  return path.join(VAULT_DIR, 'quarantine');
}

function parseOption(args, name) {
  const idx = args.indexOf(name);
  if (idx === -1) return null;
  return args[idx + 1] || null;
}

function hashPath(targetPath) {
  const hash = crypto.createHash('sha256');
  if (!fs.existsSync(targetPath)) return null;
  const stats = fs.lstatSync(targetPath);
  if (stats.isDirectory()) {
    const skillMd = path.join(targetPath, 'SKILL.md');
    if (fs.existsSync(skillMd)) {
      hash.update(fs.readFileSync(skillMd));
      return hash.digest('hex');
    }
    hash.update(path.basename(targetPath));
    return hash.digest('hex');
  }
  hash.update(fs.readFileSync(targetPath));
  return hash.digest('hex');
}

function copyAny(src, dest) {
  const stats = fs.lstatSync(src);
  if (stats.isDirectory()) {
    copyDir(src, dest);
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function resolveTarget(input) {
  if (!input) return null;
  if (path.isAbsolute(input)) return input;
  return path.resolve(WORKSPACE_DIR, input);
}

function loadManifest(snapshotId) {
  const manifestPath = path.join(quarantineDir(), snapshotId, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  return {
    path: manifestPath,
    data: JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  };
}

export function quarantine(args = []) {
  const target = resolveTarget(args[0]);
  const reason = parseOption(args, '--reason') || 'unspecified';
  const isJson = args.includes('--json');

  if (!target || !fs.existsSync(target)) {
    console.error('Error: quarantine target does not exist.');
    process.exit(1);
  }

  const skillName = path.basename(target);
  const snapshotId = `${Date.now()}-${skillName}`;
  const snapshotDir = path.join(quarantineDir(), snapshotId);
  const storedPath = path.join(snapshotDir, skillName);
  fs.mkdirSync(snapshotDir, { recursive: true });

  const stats = fs.lstatSync(target);
  const entryType = stats.isSymbolicLink() ? 'link' : stats.isDirectory() ? 'physical' : 'file';
  const contentHash = hashPath(target);
  copyAny(target, storedPath);
  removePath(target);

  const manifest = {
    snapshotId,
    createdAt: new Date().toISOString(),
    originalPath: normalizePath(target),
    storedPath: normalizePath(storedPath),
    skillName,
    reason,
    entryType,
    contentHash,
    restoreStatus: 'quarantined'
  };
  fs.writeFileSync(path.join(snapshotDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  if (isJson) {
    console.log(JSON.stringify(manifest, null, 2));
    return;
  }
  console.log(`Quarantined '${skillName}' as ${snapshotId}`);
}

export function restore(args = []) {
  const snapshotId = args[0];
  const isJson = args.includes('--json');
  const loaded = loadManifest(snapshotId);
  if (!loaded) {
    console.error(`Error: quarantine snapshot '${snapshotId}' not found.`);
    process.exit(1);
  }

  const manifest = loaded.data;
  const originalPath = manifest.originalPath;
  const storedPath = manifest.storedPath;

  if (fs.existsSync(originalPath)) {
    console.error(`Refusing to overwrite existing path: ${originalPath}`);
    process.exit(1);
  }

  copyAny(storedPath, originalPath);
  removePath(storedPath);
  manifest.restoreStatus = 'restored';
  manifest.restoredAt = new Date().toISOString();
  fs.writeFileSync(loaded.path, JSON.stringify(manifest, null, 2));

  if (isJson) {
    console.log(JSON.stringify(manifest, null, 2));
    return;
  }
  console.log(`Restored '${manifest.skillName}' to ${originalPath}`);
}
