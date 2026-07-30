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
      return path.join(os.homedir(), '.gemini', 'antigravity', 'skills');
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
