#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import https from 'https';
import { fileURLToPath } from 'url';
import { locales, getLocale } from './locales/index.mjs';
import { commands } from './commands/index.mjs';

// Helper to validate skill name / profile name to prevent path traversal and special character injection
export function isValidSkillName(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9_-]+$/.test(name);
}

// Simple .env parser to avoid external package dependencies and resolve relative paths correctly
function loadEnv() {
  let currentDir = process.cwd();
  while (true) {
    const envPath = path.join(currentDir, '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      content.split(/\r?\n/).forEach(line => {
        const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
        if (match) {
          const key = match[1];
          let val = (match[2] || '').trim();
          if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
          if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
          if (process.env[key] === undefined) {
            // Resolve relative path if it is a directory or path variable
            if (val.startsWith('.') && (key.endsWith('_DIR') || key.endsWith('_PATH') || key === 'CATALOG_PATH')) {
              val = path.resolve(currentDir, val);
            }
            process.env[key] = val;
          }
        }
      });
      break;
    }
    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) break; // Reached root
    currentDir = parentDir;
  }
}
loadEnv();

// Helper to read and parse JSON files, stripping UTF-8 BOM if present
export function readJsonFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    if (content.charCodeAt(0) === 0xFEFF) {
      content = content.slice(1);
    }
    return JSON.parse(content);
  } catch (e) {
    throw new Error(`Failed to parse JSON file at ${filePath}: ${e.message}`);
  }
}

// Helper to get fallback category based on skill name keywords if original category is missing or 'Others'
export function getSkillCategory(skillName, originalCategory) {
  if (originalCategory && originalCategory !== 'Others' && originalCategory !== 'Others (未分類)') {
    return originalCategory;
  }
  const categories = {
    '前端 (Frontend)': ['react', 'angular', 'vue', 'frontend', 'ui', 'ux', 'tailwind', 'css', 'html', 'javascript', 'typescript', 'nextjs', 'flutter', 'ios', 'mobile'],
    '後端 (Backend)': ['backend', 'api', 'django', 'fastapi', 'nodejs', 'python', 'java', 'go', 'ruby', 'php', 'csharp', 'elixir', 'rust', 'c', 'cpp', 'scala', 'julia', 'haskell'],
    '資料庫 & 資料工程 (Data & DB)': ['database', 'sql', 'postgresql', 'dbt', 'data', 'spark'],
    'DevOps & 雲端 (DevOps & Cloud)': ['devops', 'cloud', 'aws', 'k8s', 'kubernetes', 'docker', 'terraform', 'cicd', 'github', 'gitlab', 'observability', 'grafana', 'prometheus', 'helm', 'istio'],
    '測試 & QA (Testing)': ['test', 'e2e', 'playwright', 'cypress', 'qa', 'tdd', 'bdd'],
    '資安 (Security)': ['security', 'auth', 'threat', 'sast', 'compliance', 'gdpr', 'audit', 'malware', 'forensics', 'incident'],
    'AI & 機器學習 (AI & ML)': ['ai', 'ml', 'gemini', 'claude', 'langchain', 'llm', 'vector', 'rag', 'prompt'],
    '架構設計 (Architecture)': ['architect', 'c4', 'system', 'microservices', 'saga', 'cqrs', 'event-sourcing', 'design'],
    'SEO & 行銷 (SEO & Marketing)': ['seo', 'market', 'startup', 'sales', 'content', 'brand'],
    '核心管理 (Core & Management)': ['conductor', 'skill', 'context', 'debugger', 'error', 'git', 'doc', 'agile', 'scrum', 'team', 'business']
  };
  for (const [cat, keywords] of Object.entries(categories)) {
    if (keywords.some(kw => skillName.toLowerCase().includes(kw))) {
      return cat;
    }
  }
  return '未分類 (Others)';
}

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
  } catch (e) {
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
export const PACKAGE_ROOT = path.dirname(fileURLToPath(import.meta.url));

// Get Workspace Skills Directory
export function getWorkspaceSkillsDir() {
  const agentDir = path.join(WORKSPACE_DIR, '.agent', 'skills');
  const agentsDir = path.join(WORKSPACE_DIR, '.agents', 'skills');
  if (fs.existsSync(agentsDir)) return agentsDir;
  if (fs.existsSync(agentDir)) return agentDir;
  // Default to .agent/skills
  return agentDir;
}

// Get State File Path
export function getStateFile() {
  const skillsDir = getWorkspaceSkillsDir();
  return path.join(path.dirname(skillsDir), '.skill-manager-state.json');
}

// Helper: Hash object
export function hashObject(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

// Helper: Setup Vault
export function setupVault() {
  if (!fs.existsSync(VAULT_DIR)) fs.mkdirSync(VAULT_DIR, { recursive: true });
  if (!fs.existsSync(VAULT_SKILLS_DIR)) fs.mkdirSync(VAULT_SKILLS_DIR, { recursive: true });
  if (!fs.existsSync(VAULT_CATALOG_FILE)) fs.writeFileSync(VAULT_CATALOG_FILE, JSON.stringify({ skills: {} }, null, 2));
}

// Helper: Fetch data from skills.sh API with optional Vercel OIDC Token
export function fetchSkillsApi(endpoint) {
  const token = process.env.VERCEL_OIDC_TOKEN;
  const baseUrl = 'https://skills.sh/api/v1';
  const url = `${baseUrl}/${endpoint}`;

  return new Promise((resolve, reject) => {
    const options = {
      headers: {
        'Accept': 'application/json'
      }
    };
    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const req = https.get(url, options, (res) => {
      if (res.statusCode === 401) {
        return reject(new Error('UNAUTHORIZED_TOKEN'));
      }
      if (res.statusCode === 404) {
        return reject(new Error('NOT_FOUND'));
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`HTTP_${res.statusCode}`));
      }

      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`JSON_PARSE_ERROR: ${e.message}`));
        }
      });
    });

    req.on('error', err => reject(err));
  });
}

// Helper: Print formatted list of all vsk commands and categories
export function printGeneralHelp() {
  const t = locales[getLocale()];
  console.log(t.usage);

  console.log(t.coreCommandsTitle);
  console.log(`  init --type <text>   ${t.commands.init.summary}`);
  console.log(`  sync [--quiet]       ${t.commands.sync.summary}`);
  console.log(`  add <skill>          ${t.commands.add.summary}`);
  console.log(`  remove <skill>       ${t.commands.remove.summary}`);
  console.log(`  import <url> --skill <name>   ${t.commands.import.summary}`);
  console.log(`  update <skill> [--force]   ${t.commands.update.summary}`);
  console.log(`  quarantine <path>   ${t.commands.quarantine.summary}`);
  console.log(`  restore <snapshot>  ${t.commands.restore.summary}`);
  console.log(`  explain <url/path>   ${t.commands.explain.summary}`);

  console.log(`\n${t.statusCommandsTitle}`);
  console.log(`  list                 ${t.commands.list.summary}`);
  console.log(`  info <skill>         ${t.commands.info.summary}`);
  console.log(`  find <keyword>       ${t.commands.find.summary}`);
  console.log(`  search <keyword>     ${t.commands.search.summary}`);
  console.log(`  check <skill>        ${t.commands.check.summary}`);
  console.log(`  status               ${t.commands.status.summary}`);
  console.log(`  inventory [--all]    ${t.commands.inventory.summary}`);
  console.log(`  conflicts [--json]   ${t.commands.conflicts.summary}`);
  console.log(`  prune                ${t.commands.prune.summary}`);
  console.log(`  doctor               ${t.commands.doctor.summary}`);
  console.log(`  validate             ${t.commands.validate.summary}`);
  console.log(`  watch                ${t.commands.watch.summary}`);
  console.log(`  recommend [--json]   ${t.commands.recommend.summary}`);

  console.log(`\n${t.globalSettingsTitle}`);
  console.log(`  global               ${t.commands.global.summary}`);
  console.log(`  global-add <skill>   ${t.commands['global-add'].summary}`);
  console.log(`  global-remove <skill> ${t.commands['global-remove'].summary}`);
  console.log(`  global-list          ${t.commands['global-list'].summary}`);

  console.log(`\n${t.setupTitle}`);
  console.log(`  onboard              ${t.commands.onboard.summary}`);
  console.log(`  packs <subcommand>   ${t.commands.packs.summary}`);
  console.log(`  version              Show the installed vsk version`);

  console.log(`\n${t.helpTip}`);
}

// Commands are loaded dynamically from ./commands/index.mjs

const isMain = process.argv[1] && (
  process.argv[1].endsWith('vsk.mjs') ||
  process.argv[1].endsWith('vsk') ||
  path.basename(process.argv[1]) === 'vsk.mjs' ||
  path.basename(process.argv[1]) === 'vsk'
);

if (isMain) {
  const rawArgs = process.argv.slice(2);
  const args = rawArgs.filter(arg => arg !== '--zh' && arg !== '--en');
  let command = args[0];

  if (command === 'setup') {
    command = 'onboard';
  }

  if (command === '--help' || command === '-h') {
    command = 'help';
  }

  if (command === '--version' || command === '-v' || command === 'version') {
    command = 'version';
  }

  if (!command || !commands[command]) {
    const t = locales[getLocale()];
    const onboardLock = path.join(VAULT_DIR, '.onboarded');
    if (!fs.existsSync(onboardLock) && (!command || command === 'sync' || command === 'status')) {
      console.log(t.welcomeMsg);
    }

    console.log(t.generalUsage);
    process.exit(1);
  }

  const isQuiet = args.includes('--quiet');
  (async () => {
    try {
      if (command === 'explain') {
        await commands.explain(args[1], args.slice(2));
      } else if (command === 'help') {
        commands.help(args[1]);
      } else if (command === 'add' || command === 'remove' || command === 'global-add' || command === 'global-remove' || command === 'info' || command === 'find' || command === 'search' || command === 'version' || command === 'doctor') {
        await commands[command](args[1]);
      } else if (command === 'init') {
        await commands.init(args.slice(1));
      } else if (command === 'import') {
        await commands.import(args[1], args.slice(2));
      } else if (command === 'update') {
        await commands.update(args[1], args.slice(2));
      } else if (command === 'quarantine' || command === 'restore' || command === 'packs') {
        commands[command](args.slice(1));
      } else if (command === 'check') {
        await commands.check(args[1], args.slice(2));
      } else if (command === 'recommend') {
        await commands.recommend(args.slice(1));
      } else if (command === 'inventory') {
        commands.inventory(args.slice(1));
      } else if (command === 'conflicts') {
        commands.conflicts(args.slice(1));
      } else if (command === 'onboard') {
        await commands.onboard(args.slice(1));
      } else {
        commands[command](isQuiet);
      }
    } catch (error) {
      console.error('Unhandled Execution Error:', error);
      process.exit(1);
    }
  })();
}
