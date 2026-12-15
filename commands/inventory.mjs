import fs from 'fs';
import path from 'path';
import os from 'os';
import { normalizePath } from '../utils/fs.mjs';
import { readJsonFile } from '../utils/data.mjs';
import {
  GLOBAL_SKILLS_DIR, CONFIGURED_AGENT, WORKSPACE_DIR, getWorkspaceSkillsDir, resolveTargets, PROFILE_FILE,
  getAgentGlobalSkillsDir, LEGACY_ANTIGRAVITY_SKILLS_DIR
} from '../utils/config.mjs';

function getEntryType(stats) {
  if (stats.isSymbolicLink()) return 'link';
  if (stats.isDirectory()) return 'physical';
  if (stats.isFile()) return 'file';
  return 'other';
}

function inspectSkillEntry({ platform, locationKind, dir, name }) {
  const fullPath = path.join(dir, name);
  const stats = fs.lstatSync(fullPath);
  const entryType = getEntryType(stats);
  const hasSkillMd = fs.existsSync(path.join(fullPath, 'SKILL.md'));
  const riskHints = [];

  if (entryType === 'physical') {
    riskHints.push('physical-skill-requires-user-decision');
  }
  if (!hasSkillMd) {
    riskHints.push('missing-skill-md');
  }
  if (locationKind === 'workspace') {
    riskHints.push('workspace-local-skill');
  }

  return {
    name,
    platform,
    locationKind,
    path: normalizePath(fullPath),
    entryType,
    hasSkillMd,
    riskHints
  };
}

function collectFromDirectory({ platform, locationKind, dir }) {
  if (!fs.existsSync(dir)) return [];
  const entries = [];
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.') || ['UPSTREAM-CREDITS.md', 'AGENTS.md'].includes(name)) continue;
    const fullPath = path.join(dir, name);
    try {
      const stats = fs.lstatSync(fullPath);
      if (stats.isDirectory() || stats.isSymbolicLink()) {
        entries.push(inspectSkillEntry({ platform, locationKind, dir, name }));
      }
    } catch (e) {
      entries.push({
        name,
        platform,
        locationKind,
        path: normalizePath(fullPath),
        entryType: 'unreadable',
        hasSkillMd: false,
        riskHints: ['unreadable-entry']
      });
    }
  }
  return entries;
}

export function buildInventory(options = {}) {
  const all = options.all !== false;
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const candidates = [
    { platform: 'antigravity', locationKind: 'global', dir: getAgentGlobalSkillsDir('antigravity') },
    { platform: 'antigravity-legacy', locationKind: 'global', dir: LEGACY_ANTIGRAVITY_SKILLS_DIR },
    { platform: 'codex', locationKind: 'global', dir: path.join(codexHome, 'skills') },
    { platform: 'workspace', locationKind: 'workspace', dir: path.join(WORKSPACE_DIR, '.agent', 'skills') },
    { platform: 'workspace', locationKind: 'workspace', dir: path.join(WORKSPACE_DIR, '.agents', 'skills') },
    { platform: 'workspace', locationKind: 'workspace', dir: path.join(WORKSPACE_DIR, '.claude', 'skills') }
  ];
  if (process.env.GLOBAL_SKILLS_DIR || (CONFIGURED_AGENT && CONFIGURED_AGENT !== 'project-only')) {
    candidates.unshift({
      platform: CONFIGURED_AGENT || 'configured-agent',
      locationKind: 'global',
      dir: GLOBAL_SKILLS_DIR
    });
  }

  if (!all) {
    let workspaceTargets = [{ key: 'agent', dir: getWorkspaceSkillsDir() }];
    if (fs.existsSync(PROFILE_FILE)) {
      try { workspaceTargets = resolveTargets(readJsonFile(PROFILE_FILE), { quiet: true }); } catch {}
    }
    candidates.splice(0, candidates.length, ...workspaceTargets.map(t => ({
      platform: 'workspace',
      locationKind: 'workspace',
      dir: t.dir
    })));
  }

  const seenDirs = new Set();
  const skills = [];
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate.dir);
    if (seenDirs.has(resolved)) continue;
    seenDirs.add(resolved);
    skills.push(...collectFromDirectory(candidate));
  }

  const nameCounts = new Map();
  for (const skill of skills) {
    nameCounts.set(skill.name, (nameCounts.get(skill.name) || 0) + 1);
  }
  // The same Vault skill linked into several workspace targets is not a conflict.
  const sameLinkedSkill = name => {
    const group = skills.filter(s => s.name === name);
    if (!group.every(s => s.entryType === 'link')) return false;
    try {
      return new Set(group.map(s => fs.realpathSync.native(s.path))).size === 1;
    } catch {
      return false;
    }
  };
  for (const skill of skills) {
    if (nameCounts.get(skill.name) > 1 && !sameLinkedSkill(skill.name)) {
      skill.riskHints.push('duplicate-skill-name');
    }
  }

  return {
    scannedAt: new Date().toISOString(),
    workspace: normalizePath(WORKSPACE_DIR),
    skills
  };
}

export function inventory(args = []) {
  const isJson = args.includes('--json');
  const payload = buildInventory({ all: args.includes('--all') });

  if (isJson) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log('Skill Inventory:');
  if (payload.skills.length === 0) {
    console.log('  No candidate skills found.');
    return;
  }
  payload.skills.forEach(skill => {
    const hints = skill.riskHints.length ? ` [${skill.riskHints.join(', ')}]` : '';
    console.log(`  - ${skill.name} (${skill.platform}, ${skill.entryType})${hints}`);
    console.log(`    ${skill.path}`);
  });
}
