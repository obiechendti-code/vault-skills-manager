import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const WORKSPACE_DIR = process.cwd();

// Helper: Scan a directory using SkillSpector and return security findings
export function scanSkillSafe(dirPath) {
  // Convert Windows backslashes to forward slashes to prevent Python argparse escape issues (e.g. \Users as \U)
  const safeDirPath = path.resolve(dirPath).replace(/\\/g, '/');

  let scanned = false;
  let hasFindings = false;
  let findingsSummary = '';
  let riskScore = 0;
  let severity = 'NONE';

  const parseSpectorJson = (stdout) => {
    try {
      const data = JSON.parse(stdout);
      if (data && data.risk_assessment) {
        riskScore = data.risk_assessment.score || 0;
        severity = data.risk_assessment.severity || 'NONE';
        const issues = data.issues || [];
        if (issues.length > 0 || riskScore > 0) {
          hasFindings = true;
          findingsSummary = issues.map(i => `[${i.severity}] ${i.id || 'Issue'}: ${i.pattern || i.finding} (File: ${i.location ? i.location.file : 'unknown'})`).join('\n');
        }
      }
      scanned = true;
    } catch (e) {
      // Failed to parse JSON
    }
  };

  // 1. Try global CLI command with JSON output
  try {
    const scanCmd = spawnSync('skillspector', ['scan', '--no-llm', '--format', 'json', safeDirPath], {
      stdio: 'pipe',
      maxBuffer: 1024 * 1024 * 50 // 50MB to prevent ENOBUFS for large skills
    });
    if (scanCmd.stdout && scanCmd.stdout.toString().trim()) {
      parseSpectorJson(scanCmd.stdout.toString());
    }
  } catch (e) {}

  // 2. Fallback to uvx (if uv is installed)
  if (!scanned) {
    try {
      const scanCmd = spawnSync('uvx', ['--from', 'git+https://github.com/NVIDIA/skillspector.git', 'skillspector', 'scan', '--no-llm', '--format', 'json', safeDirPath], {
        stdio: 'pipe',
        timeout: 20000,
        maxBuffer: 1024 * 1024 * 50 // 50MB to prevent ENOBUFS for large skills
      });
      if (scanCmd.stdout && scanCmd.stdout.toString().trim()) {
        parseSpectorJson(scanCmd.stdout.toString());
      }
    } catch (e) {}
  }

  return {
    scanned,
    safe: !hasFindings,
    findingsSummary,
    score: riskScore,
    severity
  };
}

// Scan workspace directory recursively up to maxDepth
export function scanDirectory(dir, depth = 0, maxDepth = 2) {
  const found = { files: [], dirs: [] };
  if (depth > maxDepth) return found;

  let items = [];
  try {
    items = fs.readdirSync(dir);
  } catch (e) {
    return found;
  }

  for (const item of items) {
    if (['node_modules', '.git', '.antigravity', '.vsk', 'dist', 'build', '.gradle', '.venv', 'venv', '.next', 'out', 'target', '.cargo', '.idea', 'vendor', 'bower_components', '.svelte-kit', '.nuxt'].includes(item)) {
      continue;
    }
    const fullPath = path.join(dir, item);
    const relPath = path.relative(WORKSPACE_DIR, fullPath).replace(/\\/g, '/');
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        found.dirs.push(relPath + '/');
        const sub = scanDirectory(fullPath, depth + 1, maxDepth);
        found.files.push(...sub.files);
        found.dirs.push(...sub.dirs);
      } else {
        found.files.push(relPath);
      }
    } catch (e) {}
  }
  return found;
}
