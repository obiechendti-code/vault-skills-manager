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
  let issues = [];
  let criticalOrHighFindings = [];
  let hasCriticalOrHigh = false;

  const parseSpectorJson = (stdout) => {
    try {
      const data = JSON.parse(stdout);
      if (data && (data.risk_assessment || data.issues)) {
        if (data.risk_assessment) {
          riskScore = data.risk_assessment.score || 0;
          severity = (data.risk_assessment.severity || 'NONE').toUpperCase();
        }
        issues = data.issues || [];
        if (issues.length > 0 || riskScore > 0) {
          hasFindings = true;
          criticalOrHighFindings = issues.filter(i => {
            const sev = (i.severity || '').toUpperCase();
            return sev === 'CRITICAL' || sev === 'HIGH';
          });
          
          if (severity === 'CRITICAL' || severity === 'HIGH' || criticalOrHighFindings.length > 0) {
            hasCriticalOrHigh = true;
          }

          findingsSummary = issues.map(i => {
            const sev = (i.severity || 'UNKNOWN').toUpperCase();
            const id = i.id || 'Issue';
            const pattern = i.pattern || i.finding || i.message || 'Suspicious pattern';
            const file = i.location ? (i.location.file || 'unknown') : (i.file || 'unknown');
            const line = i.location && i.location.line ? `:${i.location.line}` : '';
            return `[${sev}] ${id}: ${pattern} (File: ${file}${line})`;
          }).join('\n');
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
    hasCriticalOrHigh,
    criticalOrHighFindings,
    findingsSummary,
    issues,
    score: riskScore,
    severity
  };
}

// Helper: Format security risk report for console output and agent logs
export function formatSecurityRiskReport(scanRes) {
  if (!scanRes || !scanRes.scanned) {
    return '⚠️ [Security Notice] SkillSpector security scan skipped or not available.';
  }
  if (scanRes.safe) {
    return '✅ [Security Verified] No security vulnerabilities detected by SkillSpector.';
  }

  const lines = [];
  const sevColor = (scanRes.hasCriticalOrHigh || scanRes.severity === 'CRITICAL' || scanRes.severity === 'HIGH') ? '\x1b[31m' : '\x1b[33m';
  lines.push(`${sevColor}🛡️ [SkillSpector Security Assessment] Severity: ${scanRes.severity} | Score: ${scanRes.score}\x1b[0m`);
  
  if (scanRes.criticalOrHighFindings && scanRes.criticalOrHighFindings.length > 0) {
    lines.push(`\x1b[31m🚨 CRITICAL / HIGH Alerts Detected (${scanRes.criticalOrHighFindings.length} issue(s)):\x1b[0m`);
    scanRes.criticalOrHighFindings.forEach((i, idx) => {
      const file = i.location ? (i.location.file || 'unknown') : (i.file || 'unknown');
      const line = i.location && i.location.line ? `:${i.location.line}` : '';
      lines.push(`  ${idx + 1}. [${(i.severity || 'HIGH').toUpperCase()}] ${i.id || 'Vulnerability'}: ${i.pattern || i.finding || i.message || ''} (File: ${file}${line})`);
    });
  }

  if (scanRes.issues && scanRes.issues.length > 0) {
    const otherIssues = scanRes.issues.filter(i => {
      const sev = (i.severity || '').toUpperCase();
      return sev !== 'CRITICAL' && sev !== 'HIGH';
    });
    if (otherIssues.length > 0) {
      lines.push(`\x1b[33m⚠️ Other Findings (${otherIssues.length} issue(s)):\x1b[0m`);
      otherIssues.forEach((i, idx) => {
        const file = i.location ? (i.location.file || 'unknown') : (i.file || 'unknown');
        const line = i.location && i.location.line ? `:${i.location.line}` : '';
        lines.push(`  ${idx + 1}. [${(i.severity || 'MEDIUM').toUpperCase()}] ${i.id || 'Finding'}: ${i.pattern || i.finding || i.message || ''} (File: ${file}${line})`);
      });
    }
  } else if (scanRes.findingsSummary) {
    lines.push(scanRes.findingsSummary);
  }

  return lines.join('\n');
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
