import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { formatSecurityRiskReport } from '../utils/security.mjs';

const agentsMdUrl = new URL('../../.agents/AGENTS.md', import.meta.url);
const skillMdUrl = new URL('../SKILL.md', import.meta.url);

test('formatSecurityRiskReport formats CRITICAL and HIGH alerts prominently', () => {
  const mockScanResult = {
    scanned: true,
    safe: false,
    hasCriticalOrHigh: true,
    severity: 'HIGH',
    score: 85,
    criticalOrHighFindings: [
      {
        severity: 'HIGH',
        id: 'SEC-001',
        pattern: 'Hardcoded sensitive token detected',
        location: { file: 'scripts/run.sh', line: 12 }
      }
    ],
    issues: [
      {
        severity: 'HIGH',
        id: 'SEC-001',
        pattern: 'Hardcoded sensitive token detected',
        location: { file: 'scripts/run.sh', line: 12 }
      },
      {
        severity: 'LOW',
        id: 'SEC-002',
        pattern: 'Verbose logging enabled',
        location: { file: 'index.js', line: 5 }
      }
    ]
  };

  const report = formatSecurityRiskReport(mockScanResult);
  assert.match(report, /CRITICAL \/ HIGH Alerts Detected/);
  assert.match(report, /\[HIGH\] SEC-001: Hardcoded sensitive token detected \(File: scripts\/run\.sh:12\)/);
  assert.match(report, /Other Findings/);
  assert.match(report, /\[LOW\] SEC-002/);
});

test('formatSecurityRiskReport returns safe notice when scan is clean', () => {
  const mockCleanResult = {
    scanned: true,
    safe: true,
    severity: 'NONE',
    score: 0,
    issues: []
  };

  const report = formatSecurityRiskReport(mockCleanResult);
  assert.match(report, /No security vulnerabilities detected/);
});

// AGENTS.md lives in the parent workspace, outside this repo. Skip in clean checkouts (CI, npm publish).
const agentsMdSkip = fs.existsSync(agentsMdUrl)
  ? false
  : 'parent workspace .agents/AGENTS.md not present (clean checkout)';

test('AGENTS.md includes the SkillSpector Security Alert Rule', { skip: agentsMdSkip }, () => {
  const agentsContent = fs.readFileSync(agentsMdUrl, 'utf8');
  assert.match(agentsContent, /SkillSpector Security Alert Rule/);
  assert.match(agentsContent, /CRITICAL/);
  assert.match(agentsContent, /HIGH/);
  assert.match(agentsContent, /Zero Silent Bypass/);
});

test('vsk/SKILL.md includes the SkillSpector Security Alert Rule in workflow steps', () => {
  const skillContent = fs.readFileSync(skillMdUrl, 'utf8');
  assert.match(skillContent, /SkillSpector Security Alert Rule/);
  assert.match(skillContent, /CRITICAL/);
  assert.match(skillContent, /HIGH/);
});
