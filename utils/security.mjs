import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const WORKSPACE_DIR = process.cwd();

export const DEFAULT_SCAN_TIMEOUT_MS = 120000;

const SCAN_IGNORE_DIRS = ['node_modules', '.git', '.antigravity', '.vsk', 'dist', 'build', '.gradle', '.venv', 'venv', '.next', 'out', 'target', '.cargo', '.idea', 'vendor', 'bower_components', '.svelte-kit', '.nuxt'];

function resolveTimeoutMs(optionValue) {
  const asPositiveInt = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  return asPositiveInt(optionValue)
    ?? asPositiveInt(process.env.VSK_SCAN_TIMEOUT_MS)
    ?? DEFAULT_SCAN_TIMEOUT_MS;
}

// Find skill roots (directories containing SKILL.md) under dir.
// If dir itself has SKILL.md, it is the only root. Otherwise breadth-first up to maxDepth.
export function findSkillRoots(dir, { maxDepth = 3 } = {}) {
  const root = path.resolve(dir);
  if (fs.existsSync(path.join(root, 'SKILL.md'))) return [root];

  const roots = [];
  let level = [root];
  for (let depth = 1; depth <= maxDepth && level.length > 0; depth++) {
    const next = [];
    for (const current of level) {
      let entries = [];
      try {
        entries = fs.readdirSync(current, { withFileTypes: true });
      } catch (e) {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || SCAN_IGNORE_DIRS.includes(entry.name)) continue;
        const full = path.join(current, entry.name);
        if (fs.existsSync(path.join(full, 'SKILL.md'))) {
          roots.push(full);
        } else {
          next.push(full);
        }
      }
    }
    level = next;
  }
  return roots.sort();
}

const tailText = (value, max = 300) => {
  const s = value == null ? '' : String(value).trim();
  return s.length > max ? s.slice(-max) : s;
};

// Helper: Scan a directory using SkillSpector and return security findings.
// status: 'ok' | 'not-installed' | 'timeout' | 'failed'
export function scanSkillSafe(dirPath, { timeoutMs, runner = spawnSync } = {}) {
  // Convert Windows backslashes to forward slashes to prevent Python argparse escape issues (e.g. \Users as \U)
  const safeDirPath = path.resolve(dirPath).replace(/\\/g, '/');
  const effectiveTimeoutMs = resolveTimeoutMs(timeoutMs);

  const out = {
    scanned: false,
    safe: true,
    hasCriticalOrHigh: false,
    criticalOrHighFindings: [],
    findingsSummary: '',
    issues: [],
    score: 0,
    severity: 'NONE',
    status: 'failed',
    reason: '',
    scanner: null,
    timeoutMs: effectiveTimeoutMs
  };

  const parseSpectorJson = (stdout) => {
    let data;
    try {
      data = JSON.parse(stdout);
    } catch (e) {
      return `could not parse scanner output as JSON (${e.message})`;
    }
    let riskScore = 0;
    let severity = 'NONE';
    let issues = [];
    if (data && (data.risk_assessment || data.issues)) {
      if (data.risk_assessment) {
        riskScore = data.risk_assessment.score || 0;
        severity = (data.risk_assessment.severity || 'NONE').toUpperCase();
      }
      issues = data.issues || [];
      if (issues.length > 0 || riskScore > 0) {
        out.safe = false;
        out.criticalOrHighFindings = issues.filter(i => {
          const sev = (i.severity || '').toUpperCase();
          return sev === 'CRITICAL' || sev === 'HIGH';
        });
        if (severity === 'CRITICAL' || severity === 'HIGH' || out.criticalOrHighFindings.length > 0) {
          out.hasCriticalOrHigh = true;
        }
        out.findingsSummary = issues.map(i => {
          const sev = (i.severity || 'UNKNOWN').toUpperCase();
          const id = i.id || 'Issue';
          const pattern = i.pattern || i.finding || i.message || 'Suspicious pattern';
          const file = i.location ? (i.location.file || 'unknown') : (i.file || 'unknown');
          const line = i.location && i.location.line ? `:${i.location.line}` : '';
          return `[${sev}] ${id}: ${pattern} (File: ${file}${line})`;
        }).join('\n');
      }
    }
    out.score = riskScore;
    out.severity = severity;
    out.issues = issues;
    return null;
  };

  // Returns 'ok' | 'not-installed' | 'timeout' | 'failed' and fills out.reason
  const attempt = (cmd, cmdArgs, scannerName) => {
    let result;
    try {
      result = runner(cmd, cmdArgs, {
        stdio: 'pipe',
        timeout: effectiveTimeoutMs,
        maxBuffer: 1024 * 1024 * 50 // 50MB to prevent ENOBUFS for large skills
      }) || {};
    } catch (e) {
      out.reason = e.message;
      return e.code === 'ENOENT' ? 'not-installed' : 'failed';
    }
    const code = result.error && result.error.code;
    if (code === 'ENOENT') {
      out.reason = `${cmd} not found on PATH`;
      return 'not-installed';
    }
    if (code === 'ETIMEDOUT' || (!result.error && result.signal === 'SIGTERM')) {
      out.reason = `${scannerName} timed out after ${formatDuration(effectiveTimeoutMs)}`;
      return 'timeout';
    }
    const stdout = result.stdout ? String(result.stdout) : '';
    if (stdout.trim()) {
      const parseError = parseSpectorJson(stdout);
      if (!parseError) return 'ok';
      out.reason = `${parseError}${result.stderr ? `; stderr: ${tailText(result.stderr)}` : ''}`;
      return 'failed';
    }
    if (result.error) {
      out.reason = result.error.message || String(code || 'unknown error');
      return 'failed';
    }
    const stderrTail = tailText(result.stderr);
    out.reason = `exit code ${result.status}${stderrTail ? `: ${stderrTail}` : ' with no output'}`;
    return 'failed';
  };

  const localStatus = attempt('skillspector', ['scan', '--no-llm', '--format', 'json', safeDirPath], 'skillspector');
  let status = localStatus;
  let scanner = 'skillspector';
  if (localStatus === 'not-installed') {
    // Fall back to uvx only when the local binary is absent
    scanner = 'uvx';
    status = attempt(
      'uvx',
      ['--python', '3.12', '--from', 'git+https://github.com/NVIDIA/skillspector.git', 'skillspector', 'scan', '--no-llm', '--format', 'json', safeDirPath],
      'uvx'
    );
    if (status === 'not-installed') {
      out.reason = 'neither skillspector nor uvx found on PATH';
      scanner = null;
    }
  }

  out.status = status;
  out.scanner = scanner;
  out.scanned = status === 'ok';
  if (status === 'ok') out.reason = '';
  return out;
}

// Check which scanner is available without running a scan: 'skillspector' | 'uvx' | null
export function detectScanner(runner = spawnSync) {
  if (runner('skillspector', ['--version'], { stdio: 'ignore' }).status === 0) return 'skillspector';
  if (runner('uvx', ['--version'], { stdio: 'ignore' }).status === 0) return 'uvx';
  return null;
}

export const SKILLSPECTOR_INSTALL_ARGS = ['tool', 'install', '--python', '3.12', 'git+https://github.com/NVIDIA/skillspector.git'];

// Returns an error message naming missing uv/git and how to install them, or null if both exist.
export function spectorInstallPrereqError(runner = spawnSync, platform = process.platform) {
  const has = (cmd) => runner(cmd, ['--version'], { stdio: 'ignore' }).status === 0;
  const win = platform === 'win32';
  const missing = [];
  if (!has('uv')) missing.push(`uv (${win ? 'winget install --id=astral-sh.uv -e' : 'see https://docs.astral.sh/uv/getting-started/installation/'})`);
  if (!has('git')) missing.push(`git (${win ? 'winget install --id Git.Git -e --source winget' : 'install git with your system package manager'})`);
  return missing.length ? `Cannot install SkillSpector, missing: ${missing.join('; ')}.` : null;
}

export function describeScannerAvailability(scanner) {
  if (scanner === 'skillspector') return 'skillspector: installed';
  if (scanner === 'uvx') return 'uvx available (SkillSpector runs via uvx on first scan; not verified)';
  return 'not available';
}

function formatDuration(ms) {
  return ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`;
}

// Human-readable explanation for a scan result that did not complete (null when status is ok)
export function describeScanStatus(scanRes) {
  if (!scanRes || scanRes.status === 'ok' || (!scanRes.status && scanRes.scanned)) return null;
  switch (scanRes.status) {
    case 'not-installed':
      return 'Not scanned: SkillSpector is not installed. Run `vsk doctor` for setup.';
    case 'timeout': {
      return `Not scanned: scan timed out after ${formatDuration(scanRes.timeoutMs || DEFAULT_SCAN_TIMEOUT_MS)}. Set VSK_SCAN_TIMEOUT_MS to allow longer.`;
    }
    case 'failed':
      return `Not scanned: SkillSpector failed: ${scanRes.reason || 'unknown error'}`;
    default:
      return 'Not scanned: SkillSpector security scan skipped or not available.';
  }
}
// Helper: Format security risk report for console output and agent logs
export function formatSecurityRiskReport(scanRes) {
  if (!scanRes || !scanRes.scanned) {
    return `⚠️ [Security Notice] ${describeScanStatus(scanRes) || 'Not scanned: SkillSpector security scan skipped or not available.'}`;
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
    if (SCAN_IGNORE_DIRS.includes(item)) {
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
