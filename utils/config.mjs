import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { readJsonFile } from './data.mjs';

function loadEnv() {
  let currentDir = process.cwd();
  while (true) {
    const envPath = path.join(currentDir, '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      content.split(/\r?\n/).forEach(line => {
        const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
        if (!match) return;

        const key = match[1];
        let value = (match[2] || '').trim();
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
        if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
        if (process.env[key] === undefined) {
          if (value.startsWith('.') && (key.endsWith('_DIR') || key.endsWith('_PATH') || key === 'CATALOG_PATH')) {
            value = path.resolve(currentDir, value);
          }
          process.env[key] = value;
        }
      });
      break;
    }

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) break;
    currentDir = parentDir;
  }
}

loadEnv();

const DEFAULT_VAULT_SKILLS_DIR = path.join(os.homedir(), '.vsk-vault', 'skills');
export const VAULT_SKILLS_DIR = process.env.VAULT_SKILLS_DIR || DEFAULT_VAULT_SKILLS_DIR;
export const VAULT_DIR = path.dirname(VAULT_SKILLS_DIR);
export const VAULT_CATALOG_FILE = process.env.CATALOG_PATH || path.join(VAULT_DIR, 'catalog.json');
export const VSK_CONFIG_FILE = path.join(VAULT_DIR, 'config.json');

// Pre-migration Antigravity skills directory. The current one is ~/.gemini/config/skills.
export const LEGACY_ANTIGRAVITY_SKILLS_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'skills');

export const SUPPORTED_AGENTS = ['codex', 'claude-code', 'gemini', 'antigravity', 'project-only'];

export function getAgentGlobalSkillsDir(agent) {
  switch (agent) {
    case 'codex':
      return path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'skills');
    case 'claude-code':
      return path.join(os.homedir(), '.claude', 'skills');
    case 'gemini':
      return path.join(os.homedir(), '.gemini', 'config', 'skills');
    case 'antigravity':
      return path.join(os.homedir(), '.gemini', 'config', 'skills');
    case 'project-only':
      return null;
    default:
      throw new Error(`Unsupported agent '${agent}'.`);
  }
}

function readExistingConfig() {
  if (!fs.existsSync(VSK_CONFIG_FILE)) return null;
  try {
    return readJsonFile(VSK_CONFIG_FILE);
  } catch {
    return null;
  }
}

const existingConfig = readExistingConfig();
export const CONFIGURED_AGENT = process.env.VSK_AGENT || existingConfig?.agent || null;
export const GLOBAL_SKILLS_DIR = process.env.GLOBAL_SKILLS_DIR ||
  existingConfig?.globalSkillsDir ||
  path.join(VAULT_DIR, 'global-skills');

export const WORKSPACE_DIR = process.cwd();
export const PROJECT_VSK_DIR = path.join(WORKSPACE_DIR, '.vsk');
export const PROFILE_FILE = path.join(PROJECT_VSK_DIR, 'skill-profile.json');
export const PACKAGE_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function getWorkspaceSkillsDir() {
  const agentDir = path.join(WORKSPACE_DIR, '.agent', 'skills');
  const agentsDir = path.join(WORKSPACE_DIR, '.agents', 'skills');
  if (fs.existsSync(agentsDir)) return agentsDir;
  if (fs.existsSync(agentDir)) return agentDir;
  return agentDir;
}

// True when both .agent/skills and .agents/skills exist in the workspace.
export function hasBothAgentDirs() {
  return fs.existsSync(path.join(WORKSPACE_DIR, '.agent', 'skills')) &&
    fs.existsSync(path.join(WORKSPACE_DIR, '.agents', 'skills'));
}

export const BOTH_AGENT_DIRS_WARNING =
  'Warning: Both .agent/skills and .agents/skills exist. vsk manages .agents/skills; .agent/skills is not managed by vsk.';

export function reportMissingProfile() {
  console.error('No project profile (.vsk/skill-profile.json). Run: vsk init --type "<project type>" [--targets agent,claude]');
  process.exit(1);
}

// Compare-ready real path of a link/dir: realpath, \\?\ stripped, lower-cased on win32. Null if unresolvable.
export function comparableRealPath(p) {
  try {
    let real = fs.realpathSync.native(p);
    if (real.startsWith('\\\\?\\')) real = real.slice(4);
    real = path.resolve(real);
    return process.platform === 'win32' ? real.toLowerCase() : real;
  } catch {
    return null;
  }
}

export const KNOWN_TARGETS = ['agent', 'claude'];
export const DEFAULT_TARGETS = ['agent'];

export function getTargetDir(key) {
  switch (key) {
    case 'agent':
      return getWorkspaceSkillsDir();
    case 'claude':
      return path.join(WORKSPACE_DIR, '.claude', 'skills');
    default:
      throw new Error(`Unknown target '${key}'. Supported targets: ${KNOWN_TARGETS.join(', ')}.`);
  }
}

// Parse a comma-separated --targets value. Returns { keys, unknown } (deduped, lower-cased).
export function parseTargetList(value) {
  const keys = [];
  const unknown = [];
  String(value || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean).forEach(key => {
    if (KNOWN_TARGETS.includes(key)) {
      if (!keys.includes(key)) keys.push(key);
    } else if (!unknown.includes(key)) {
      unknown.push(key);
    }
  });
  return { keys, unknown };
}

// Resolve profile.targets into [{ key, dir }]. Missing/empty/non-array => ['agent'].
// Unknown keys are skipped with a warning; duplicates are removed.
export function resolveTargets(profile, { quiet = false } = {}) {
  const raw = Array.isArray(profile?.targets) ? profile.targets : [];
  const keys = [];
  for (const item of raw) {
    const key = typeof item === 'string' ? item.trim().toLowerCase() : '';
    if (KNOWN_TARGETS.includes(key)) {
      if (!keys.includes(key)) keys.push(key);
    } else if (!quiet) {
      console.warn(`Warning: Unknown target '${item}' in profile. Skipping. Supported targets: ${KNOWN_TARGETS.join(', ')}.`);
    }
  }
  if (keys.length === 0) keys.push(...DEFAULT_TARGETS);
  return keys.map(key => ({ key, dir: getTargetDir(key) }));
}

function stripExtendedPrefix(p) {
  return p.startsWith('\\\\?\\') ? p.slice(4) : p;
}

function normalizeForCompare(p) {
  const resolved = path.resolve(stripExtendedPrefix(p));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInside(parent, child) {
  const rel = path.relative(normalizeForCompare(parent), normalizeForCompare(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function realOrResolved(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

// True only if `p` is a symlink/junction whose target resolves inside VAULT_SKILLS_DIR.
// Physical folders/files and links pointing elsewhere are never "vault managed".
export function isVaultManagedLink(p) {
  try {
    if (!fs.lstatSync(p).isSymbolicLink()) return false;
  } catch {
    return false;
  }
  const vaultReal = realOrResolved(VAULT_SKILLS_DIR);
  // One-hop target (also covers vault skills that are themselves links, and broken links).
  let hop = null;
  try {
    hop = path.resolve(path.dirname(p), stripExtendedPrefix(fs.readlinkSync(p)));
  } catch {
    hop = null;
  }
  if (hop && (isInside(VAULT_SKILLS_DIR, hop) || isInside(vaultReal, hop))) return true;
  try {
    return isInside(vaultReal, fs.realpathSync.native(p));
  } catch {
    return false;
  }
}

export function getStateFile() {
  const skillsDir = getWorkspaceSkillsDir();
  return path.join(path.dirname(skillsDir), '.skill-manager-state.json');
}

export function setupVault() {
  if (!fs.existsSync(VAULT_DIR)) fs.mkdirSync(VAULT_DIR, { recursive: true });
  if (!fs.existsSync(VAULT_SKILLS_DIR)) fs.mkdirSync(VAULT_SKILLS_DIR, { recursive: true });
  if (!fs.existsSync(VAULT_CATALOG_FILE)) {
    fs.writeFileSync(VAULT_CATALOG_FILE, JSON.stringify({ skills: {} }, null, 2));
  }
}
