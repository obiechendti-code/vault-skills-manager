import fs from 'fs';
import path from 'path';

export function normalizePath(p) {
  return p.replace(/\\/g, '/');
}

// Helper: Remove file, symlink/junction, or directory recursively and safely
export function removePath(p) {
  try {
    const stats = fs.lstatSync(p);
    if (stats.isSymbolicLink()) {
      fs.unlinkSync(p);
    } else if (stats.isDirectory()) {
      const entries = fs.readdirSync(p, { withFileTypes: true });
      for (const entry of entries) {
        const curPath = path.join(p, entry.name);
        if (entry.isDirectory()) {
          removePath(curPath);
        } else {
          fs.unlinkSync(curPath);
        }
      }
      fs.rmdirSync(p);
    } else {
      fs.unlinkSync(p);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}

// Helper: Copy directory recursively and safely (avoiding native fs.cpSync issues on virtual filesystems)
export function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}
