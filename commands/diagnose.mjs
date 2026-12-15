import fs from 'fs';
import path from 'path';
import os from 'os';
import readline from 'readline';
import https from 'https';
import { spawnSync } from 'child_process';
import { removePath } from '../utils/fs.mjs';
import {
  scanSkillSafe, scanDirectory, findSkillRoots, describeScanStatus,
  detectScanner, describeScannerAvailability, spectorInstallPrereqError, SKILLSPECTOR_INSTALL_ARGS
} from '../utils/security.mjs';
import { gitCloneError } from '../utils/git.mjs';
import {
  buildRecommendationQuery,
  findLocalVaultCandidates,
  normalizeSkillsShCandidate,
  parseCapabilityList
} from '../utils/recommendations.mjs';
import { locales, getLocale } from '../locales/index.mjs';
import {
  VAULT_SKILLS_DIR, VAULT_DIR, VAULT_CATALOG_FILE, VSK_CONFIG_FILE,
  GLOBAL_SKILLS_DIR, CONFIGURED_AGENT, SUPPORTED_AGENTS, PACKAGE_ROOT,
  WORKSPACE_DIR, PROJECT_VSK_DIR, PROFILE_FILE,
  setupVault, getWorkspaceSkillsDir, getAgentGlobalSkillsDir, parseTargetList, resolveTargets,
  hasBothAgentDirs, BOTH_AGENT_DIRS_WARNING, LEGACY_ANTIGRAVITY_SKILLS_DIR
} from '../utils/config.mjs';
import { isValidSkillName, readJsonFile } from '../utils/data.mjs';
import { fetchSkillsApi } from '../utils/skills-api.mjs';
import { printGeneralHelp } from '../cli/help.mjs';
import { sync } from './sync.mjs';

// Helper: Fetch content from URL using native https module (redirect-aware)
function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    const get = (targetUrl) => {
      https.get(targetUrl, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const redirectUrl = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, targetUrl).toString();
          return get(redirectUrl);
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`HTTP Status Code: ${res.statusCode}`));
        }
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve(data));
      }).on('error', err => reject(err));
    };
    get(url);
  });
}

// Helper: Parse GitHub URL to extract git repo URL and sub-folder path
function parseRepoUrl(url) {
  const githubRegex = /https:\/\/github\.com\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-]+)(?:\/tree\/([a-zA-Z0-9_.-]+)\/(.+))?/;
  const match = url.match(githubRegex);
  if (match) {
    const owner = match[1];
    const repo = match[2];
    const branch = match[3] || 'main';
    const subPath = match[4] || '';
    return {
      repoUrl: `https://github.com/${owner}/${repo}.git`,
      subPath: subPath,
      isGithub: true
    };
  }
  return {
    repoUrl: url,
    subPath: '',
    isGithub: false
  };
}

// Helper: Parse SKILL.md frontmatter and body
function parseSkillMdContent(content) {
  if (content.charCodeAt(0) === 0xFEFF) {
    content = content.slice(1);
  }
  const frontmatter = {};
  let body = content;
  const match = content.match(/^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (match) {
    const yamlText = match[1];
    body = match[2];
    yamlText.split(/\r?\n/).forEach(line => {
      const colonIdx = line.indexOf(':');
      if (colonIdx !== -1) {
        const key = line.slice(0, colonIdx).trim();
        let val = line.slice(colonIdx + 1).trim();
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
        frontmatter[key] = val;
      }
    });
  }
  return { frontmatter, body };
}

// Helper: Call Gemini API using native https module
function queryAiExplain(name, desc, frontmatter, body) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return Promise.reject(new Error('GEMINI_API_KEY environment variable is not set.'));

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const prompt = `You are a Senior AI Agent Developer. Explain the following Agent Skill in detail, focusing on:
1. What it does (core functionality).
2. The key instructions and behaviors it configures.
3. Any scripts or tools it implements or requires.
4. Target scenarios (when to use it).
5. Potential security risks or dependencies to note.

Please output the explanation in Traditional Chinese (繁體中文) with台灣用語 (e.g. 專案, 資料夾, 捷徑, 遷移).

Skill Name: ${name}
Description: ${desc}
Metadata: ${JSON.stringify(frontmatter, null, 2)}

Skill Content (Body):
${body.slice(0, 15000)}
`;

  const postData = JSON.stringify({
    contents: [{
      parts: [{ text: prompt }]
    }]
  });

  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (res) => {
      let responseBody = '';
      res.on('data', chunk => responseBody += chunk);
      res.on('end', () => {
        try {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`API Error ${res.statusCode}: ${responseBody}`));
          }
          const json = JSON.parse(responseBody);
          const answer = json.candidates?.[0]?.content?.parts?.[0]?.text;
          if (answer) {
            resolve(answer);
          } else {
            reject(new Error('Invalid API response structure.'));
          }
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', err => reject(err));
    req.write(postData);
    req.end();
  });
}

// Helper: Print a clean static summary/table of contents for SKILL.md
function printStaticSummary(bodyText) {
  console.log('📖 Skill Outline & Key Sections:');
  const lines = bodyText.split(/\r?\n/);
  const headers = [];
  lines.forEach(line => {
    if (line.startsWith('#')) {
      headers.push(line);
    }
  });
  if (headers.length > 0) {
    headers.forEach(h => console.log(`  ${h}`));
  } else {
    const contentLines = lines.filter(l => l.trim().length > 0).slice(0, 8);
    console.log('  (No explicit headers found. Previewing top lines:)');
    contentLines.forEach(l => console.log(`    ${l}`));
  }
}

// Extract JS dependencies
function getJsDeps() {
  const deps = new Set();
  const pkgPath = path.join(WORKSPACE_DIR, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
        ...(pkg.peerDependencies || {})
      };
      Object.keys(allDeps).forEach(d => deps.add(d));
    } catch (e) {}
  }
  return deps;
}

// Extract Python dependencies
function getPythonDeps() {
  const deps = new Set();
  const reqPath = path.join(WORKSPACE_DIR, 'requirements.txt');
  if (fs.existsSync(reqPath)) {
    try {
      const content = fs.readFileSync(reqPath, 'utf8');
      const lines = content.split('\n');
      lines.forEach(line => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#')) {
          const name = trimmed.split(/[=><html><;\[]/)[0].trim();
          if (name) deps.add(name.toLowerCase());
        }
      });
    } catch (e) {}
  }

  const pyprojPath = path.join(WORKSPACE_DIR, 'pyproject.toml');
  if (fs.existsSync(pyprojPath)) {
    try {
      const content = fs.readFileSync(pyprojPath, 'utf8');
      const matches = content.matchAll(/[a-zA-Z0-9_-]+\s*=\s*["'{}]/g);
      for (const match of matches) {
        const name = match[0].split('=')[0].trim();
        deps.add(name.toLowerCase());
      }
    } catch (e) {}
  }
  return deps;
}

// Diagnostic commands

export function help(subcommand) {
  const locale = getLocale();
  const t = locales[locale];

  console.log('\n======================================');
  console.log(`   ${t.helpTitle}`);
  console.log('======================================');

  if (subcommand) {
    const sub = subcommand.toLowerCase();
    const cmdInfo = t.commands[sub];
    if (cmdInfo) {
      console.log(`Command: ${cmdInfo.syntax}`);
      console.log(`Description: ${cmdInfo.desc}`);
      if (cmdInfo.example) {
        console.log(`Example: ${cmdInfo.example}`);
      }
      if (cmdInfo.note) {
        console.log(`Note: ${cmdInfo.note}`);
      }
    } else {
      const errorMsg = t.unknownSubcommand.replace('{subcommand}', subcommand);
      console.log(errorMsg);
      printGeneralHelp();
    }
  } else {
    printGeneralHelp();
  }
  console.log('======================================\n');
}

function parseProjectOptions(args = []) {
  const supported = new Set(['--type', '--capabilities', '--targets']);
  const result = { projectType: '', capabilities: [], targets: null };
  for (let index = 0; index < args.length; index++) {
    const option = args[index];
    if (!supported.has(option)) {
      throw new Error(`Unknown option '${option}'.`);
    }
    let value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`${option} requires a value.`);
    }
    // List options also accept space-separated values. PowerShell splits an unquoted
    // `agent,claude` into separate arguments, so gather them back into one list.
    if (option === '--capabilities' || option === '--targets') {
      while (args[index + 2] !== undefined && !args[index + 2].startsWith('--')) {
        value = `${value},${args[index + 2]}`;
        index++;
      }
    }
    if (option === '--type') result.projectType = value.trim();
    if (option === '--capabilities') result.capabilities = parseCapabilityList(value);
    if (option === '--targets') {
      const { keys, unknown } = parseTargetList(value);
      if (unknown.length > 0) {
        throw new Error(`Unknown target '${unknown.join(', ')}'. Supported targets: agent, claude.`);
      }
      if (keys.length === 0) throw new Error('--targets requires at least one target (agent, claude).');
      result.targets = keys;
    }
    index++;
  }
  return result;
}

function askProjectQuestions() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = question => new Promise(resolve => rl.question(question, resolve));
  return (async () => {
    try {
      const projectType = (await ask('What type of project are you developing? ')).trim();
      const capabilities = parseCapabilityList(
        await ask('Which capabilities do you need? Use commas, or leave blank: ')
      );
      return { projectType, capabilities };
    } finally {
      rl.close();
    }
  })();
}

export async function init(initArgs = []) {
  if (fs.existsSync(PROFILE_FILE)) {
    console.error(`Error: Project profile already exists at ${PROFILE_FILE}.`);
    console.error('Edit the confirmed project requirements or run "vsk recommend" to search again.');
    process.exitCode = 1;
    return false;
  }

  let options;
  try {
    options = parseProjectOptions(initArgs);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    console.error('Usage: vsk init --type "<project type>" [--capabilities "testing,accessibility"] [--targets agent,claude]');
    process.exitCode = 1;
    return false;
  }

  if (!options.projectType) {
    if (!process.stdin.isTTY) {
      console.error('Error: --type is required in non-interactive mode.');
      console.error('Usage: vsk init --type "<project type>" [--capabilities "testing,accessibility"] [--targets agent,claude]');
      process.exitCode = 1;
      return false;
    }
    options = { ...(await askProjectQuestions()), targets: options.targets };
  }

  if (!options.projectType) {
    console.error('Error: Project type cannot be empty. No profile was created.');
    process.exitCode = 1;
    return false;
  }

  const profile = {
    schemaVersion: 1,
    projectType: options.projectType,
    capabilities: options.capabilities,
    skills: [],
    mode: 'symlink',
    maxSkills: 12
  };
  if (options.targets) profile.targets = options.targets;
  fs.mkdirSync(PROJECT_VSK_DIR, { recursive: true });
  fs.writeFileSync(PROFILE_FILE, JSON.stringify(profile, null, 2));
  console.log(`Initialized project profile at ${PROFILE_FILE}`);
  console.log(`Project type: ${profile.projectType}`);
  console.log(`Capabilities: ${profile.capabilities.length > 0 ? profile.capabilities.join(', ') : 'None specified'}`);
  console.log('No skills were selected, downloaded, or activated.');
  sync();
  console.log('Next: run "vsk recommend" to search for candidates.');
  return true;
}

export function version() {
  try {
    const srcPath = path.resolve(path.dirname(process.argv[1]));
    const rootDir = path.dirname(srcPath);
    const pkgPath = path.join(rootDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = readJsonFile(pkgPath);
      console.log(`vsk version ${pkg.version}`);
      return;
    }
    const localPkgPath = path.join(srcPath, 'package.json');
    if (fs.existsSync(localPkgPath)) {
      const pkg = readJsonFile(localPkgPath);
      console.log(`vsk version ${pkg.version}`);
      return;
    }
  } catch (e) {}
  console.log('vsk version 1.0.0 (fallback)');
}

export function doctor() {
  const vaultExists = fs.existsSync(VAULT_DIR);
  const catalogExists = fs.existsSync(VAULT_CATALOG_FILE);
  const onboarded = fs.existsSync(path.join(VAULT_DIR, '.onboarded'));
  const configExists = fs.existsSync(VSK_CONFIG_FILE);
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
  const nodeSupported = nodeMajor >= 16;
  const gitAvailable = spawnSync('git', ['--version'], { stdio: 'ignore' }).status === 0;
  const scannerKind = detectScanner();
  const routerRequired = Boolean(CONFIGURED_AGENT && CONFIGURED_AGENT !== 'project-only');
  let routerReady = !routerRequired;
  if (routerRequired) {
    const routerPath = path.join(GLOBAL_SKILLS_DIR, 'vsk');
    try {
      routerReady = fs.existsSync(routerPath) && fs.lstatSync(routerPath).isSymbolicLink();
    } catch (e) {
      routerReady = false;
    }
  }

  console.log('Diagnostic Check:');
  console.log(`Node version: ${process.version} (${nodeSupported ? 'Supported' : 'Unsupported'})`);
  console.log(`Platform: ${process.platform}`);
  console.log(`Vault Dir: ${vaultExists ? 'OK' : 'Missing'}`);
  console.log(`Catalog: ${catalogExists ? 'OK' : 'Missing'}`);
  console.log(`Onboarding: ${onboarded ? 'Complete' : 'Incomplete'}`);
  console.log(`Configuration: ${configExists ? 'OK' : 'Missing'}`);
  console.log(`Configured Agent: ${CONFIGURED_AGENT || 'Not configured'}`);
  console.log(`Global Skills Target: ${CONFIGURED_AGENT === 'project-only' ? 'Project-only' : GLOBAL_SKILLS_DIR}`);
  console.log(`Router Link: ${routerRequired ? (routerReady ? 'OK' : 'Missing') : 'Not required'}`);
  console.log(`Git: ${gitAvailable ? 'Available' : 'Unavailable'}`);
  console.log(`Security Scanner: ${scannerKind ? describeScannerAvailability(scannerKind) : 'Optional / not available'}`);
  console.log(`Profile Valid: ${fs.existsSync(PROFILE_FILE) ? 'Yes' : 'No'}`);
  let doctorTargets = [{ key: 'agent', dir: getWorkspaceSkillsDir() }];
  if (fs.existsSync(PROFILE_FILE)) {
    try { doctorTargets = resolveTargets(readJsonFile(PROFILE_FILE), { quiet: true }); } catch {}
  }
  doctorTargets.forEach(t => console.log(`Workspace Skills (${t.key}): ${t.dir}`));
  if (hasBothAgentDirs()) console.warn(BOTH_AGENT_DIRS_WARNING);
  const samePath = (a, b) => process.platform === 'win32'
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b);
  if (CONFIGURED_AGENT !== 'project-only' && samePath(GLOBAL_SKILLS_DIR, LEGACY_ANTIGRAVITY_SKILLS_DIR)) {
    console.warn(`Warning: Global Skills Target is ${GLOBAL_SKILLS_DIR}, the pre-migration Antigravity path. The current path is ${path.join(os.homedir(), '.gemini', 'config', 'skills')}. Update the globalSkillsDir setting in ${VSK_CONFIG_FILE} manually.`);
  }

  if (!nodeSupported || !vaultExists || !catalogExists || !onboarded || !configExists || !routerReady) {
    console.error('Setup is incomplete. Run "vsk onboard" to finish installation.');
    process.exitCode = 1;
  }
}

export function validate() {
  console.log('Validating Vault skills...');
  const skills = fs.readdirSync(VAULT_SKILLS_DIR);
  let ok = true;
  skills.forEach(s => {
    if(s.startsWith('.')) return;
    const full = path.join(VAULT_SKILLS_DIR, s);
    if (fs.statSync(full).isDirectory()) {
       if(!fs.existsSync(path.join(full, 'SKILL.md'))) {
          console.error(`Error: Skill '${s}' is missing SKILL.md!`);
          ok = false;
       }
    }
  });
  if(ok) console.log('Vault validation passed.');
}

function parseRecommendOptions(args = []) {
  const result = { isJson: false, projectType: '', capabilities: [] };
  for (let index = 0; index < args.length; index++) {
    const option = args[index];
    if (option === '--json') {
      result.isJson = true;
      continue;
    }
    if (option !== '--type' && option !== '--capabilities') {
      throw new Error(`Unknown option '${option}'.`);
    }
    const value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`${option} requires a value.`);
    }
    if (option === '--type') result.projectType = value.trim();
    if (option === '--capabilities') result.capabilities = parseCapabilityList(value);
    index++;
  }
  return result;
}

function printRecommendationCandidate(candidate) {
  console.log(`* ${candidate.name} [${candidate.vaultStatus}]`);
  console.log(`  Purpose: ${candidate.description}`);
  console.log(`  Source: ${candidate.sourceUrl}`);
  console.log(`  Download: ${candidate.downloadUrl}`);
  console.log(`  Reason: ${candidate.reason}`);
  if (candidate.vaultStatus === 'installed') {
    console.log(`  Next: approve, then run "vsk add ${candidate.name}".`);
  } else if (candidate.vaultStatus === 'available') {
    console.log(`  Next: approve import, then run "vsk import ${candidate.sourceId} --skill ${candidate.slug}".`);
  } else if (candidate.vaultStatus === 'source-conflict') {
    console.log('  Next: review the same-name source conflict; vsk will not reuse or overwrite it.');
  } else if (candidate.vaultStatus === 'unmanaged-directory') {
    console.log('  Next: review the unmanaged Vault folder before importing or linking.');
  } else if (candidate.vaultStatus === 'catalog-missing-files') {
    console.log('  Next: repair or remove the stale catalog entry before importing.');
  }
  console.log();
}

export async function recommend(recommendArgs = []) {
  let options;
  try {
    options = parseRecommendOptions(recommendArgs);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    console.error('Usage: vsk recommend [--type "<project type>"] [--capabilities "testing,accessibility"] [--json]');
    process.exitCode = 1;
    return;
  }

  let profile = null;
  if (fs.existsSync(PROFILE_FILE)) {
    profile = readJsonFile(PROFILE_FILE);
  }
  const projectType = options.projectType || profile?.projectType || '';
  const capabilities = options.capabilities.length > 0
    ? options.capabilities
    : (Array.isArray(profile?.capabilities) ? profile.capabilities : []);

  if (!projectType) {
    console.error('Error: Project type is not confirmed.');
    console.error('Run "vsk init --type <description>" first, or pass --type for a read-only search.');
    process.exitCode = 1;
    return;
  }

  const query = buildRecommendationQuery(projectType, capabilities);
  const scanResult = scanDirectory(WORKSPACE_DIR, 0, 3);
  const allDeps = Array.from(new Set([...getJsDeps(), ...getPythonDeps()]));
  const evidence = {
    files: scanResult.files.slice(0, 50),
    dependencies: allDeps
  };
  const reason = capabilities.length > 0
    ? `Matches confirmed project type "${projectType}" and requested capabilities: ${capabilities.join(', ')}.`
    : `Matches confirmed project type "${projectType}".`;

  const catalog = fs.existsSync(VAULT_CATALOG_FILE)
    ? readJsonFile(VAULT_CATALOG_FILE)
    : { skills: {} };
  let mode = 'skills.sh';
  let warning = null;
  let candidates = [];

  try {
    const response = await fetchSkillsApi(`skills/search?q=${encodeURIComponent(query)}`);
    candidates = (response.data || []).slice(0, 10).map(item =>
      normalizeSkillsShCandidate(item, {
        catalog,
        vaultSkillsDir: VAULT_SKILLS_DIR,
        reason
      })
    );
  } catch (error) {
    mode = 'local-vault';
    warning = `Online recommendation is unavailable (${error.message}). Showing matching managed Vault skills only.`;
    candidates = findLocalVaultCandidates({
      query,
      catalog,
      vaultSkillsDir: VAULT_SKILLS_DIR,
      reason
    }).slice(0, 10);
  }

  const payload = {
    projectType,
    capabilities,
    query,
    source: mode,
    warning,
    evidence,
    candidates
  };

  if (options.isJson) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log(`\n=== Skill candidates for ${path.basename(WORKSPACE_DIR)} ===\n`);
  console.log(`Confirmed project type: ${projectType}`);
  console.log(`Requested capabilities: ${capabilities.length > 0 ? capabilities.join(', ') : 'None specified'}`);
  console.log(`Recommendation source: ${mode}`);
  if (warning) console.warn(warning);
  console.log();

  if (candidates.length === 0) {
    console.log('No matching candidates found.');
    console.log('Refine the project type or capabilities and run recommend again.');
    return;
  }
  candidates.forEach(printRecommendationCandidate);
  console.log('No candidate was downloaded, added, or activated.');
}

export function globalMenu() {
  if (!process.env.GLOBAL_SKILLS_DIR && (!CONFIGURED_AGENT || CONFIGURED_AGENT === 'project-only')) {
    console.error('No global agent target is configured. Rerun "vsk onboard" and select an agent.');
    process.exitCode = 1;
    return;
  }
  if (!fs.existsSync(VAULT_SKILLS_DIR)) {
    console.log('Vault skills directory does not exist.');
    return;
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

  const readlineInterface = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  let currentCategory = null;

  const vaultSkills = fs.readdirSync(VAULT_SKILLS_DIR).filter(s => {
    const full = path.join(VAULT_SKILLS_DIR, s);
    return fs.statSync(full).isDirectory() && !s.startsWith('.');
  }).sort();

  const grouped = {};
  Object.keys(categories).forEach(cat => grouped[cat] = []);
  grouped['未分類 (Others)'] = [];

  vaultSkills.forEach(skill => {
    let matched = false;
    for (const [cat, keywords] of Object.entries(categories)) {
      if (keywords.some(kw => skill.toLowerCase().includes(kw))) {
        grouped[cat].push(skill);
        matched = true;
        break;
      }
    }
    if (!matched) grouped['未分類 (Others)'].push(skill);
  });

  const activeCategories = Object.keys(grouped).filter(cat => grouped[cat].length > 0);

  function showMenu() {
    const globalSkills = new Set();
    if (fs.existsSync(GLOBAL_SKILLS_DIR)) {
      fs.readdirSync(GLOBAL_SKILLS_DIR).forEach(item => {
        if (item === 'UPSTREAM-CREDITS.md' || item === 'AGENTS.md') return;
        globalSkills.add(item);
      });
    }

    console.clear();
    console.log('\n======================================');
    console.log('   Vault Skills Manager - Global (vsk)');
    console.log('======================================');

    if (currentCategory === null) {
      console.log('Select a category to manage global skills:');
      console.log('--------------------------------------');
      activeCategories.forEach((cat, index) => {
        const linkedCount = grouped[cat].filter(s => globalSkills.has(s)).length;
        const statusText = linkedCount > 0 ? `(${linkedCount} linked)` : '';
        console.log(`  ${(index + 1).toString().padStart(2)}: ${cat.padEnd(35)} ${statusText}`);
      });
      console.log('--------------------------------------');
      console.log(" - Enter a category number to enter.");
      console.log(" - Enter 'q' or 'exit' to quit.");
      console.log('--------------------------------------');

      readlineInterface.question('Choose a category: ', (input) => {
        const cleanInput = input.trim();
        if (cleanInput.toLowerCase() === 'q' || cleanInput.toLowerCase() === 'exit') {
          readlineInterface.close();
          console.log('Goodbye!');
          return;
        }

        const choice = parseInt(cleanInput, 10);
        if (!isNaN(choice) && choice >= 1 && choice <= activeCategories.length) {
          currentCategory = activeCategories[choice - 1];
          showMenu();
        } else {
          console.log('Invalid category choice, please try again.');
          setTimeout(showMenu, 1000);
        }
      });
    } else {
      const skillsInCat = grouped[currentCategory];
      console.log(`Category: ${currentCategory}`);
      console.log('Toggle skills in this category:');
      console.log('--------------------------------------');

      skillsInCat.forEach((skill, index) => {
        const isLinked = globalSkills.has(skill);
        const statusChar = isLinked ? '●' : '○';
        const statusText = isLinked ? '(Linked)' : '';
        console.log(`  [${statusChar}]  ${(index + 1).toString().padStart(2)}: ${skill.padEnd(35)} ${statusText}`);
      });

      console.log('--------------------------------------');
      console.log(" - Enter a skill number to toggle (link/unlink).");
      console.log(" - Enter 'b' or 'back' to return to categories.");
      console.log(" - Enter 'q' or 'exit' to quit.");
      console.log('--------------------------------------');

      readlineInterface.question('Choose an option: ', (input) => {
        const cleanInput = input.trim().toLowerCase();
        if (cleanInput === 'q' || cleanInput === 'exit') {
          readlineInterface.close();
          console.log('Goodbye!');
          return;
        }
        if (cleanInput === 'b' || cleanInput === 'back') {
          currentCategory = null;
          showMenu();
          return;
        }

        const choice = parseInt(cleanInput, 10);
        if (!isNaN(choice) && choice >= 1 && choice <= skillsInCat.length) {
          const selectedSkill = skillsInCat[choice - 1];
          const isLinked = globalSkills.has(selectedSkill);

          if (isLinked) {
            const targetPath = path.join(GLOBAL_SKILLS_DIR, selectedSkill);
            try {
              removePath(targetPath);
              console.log(`Removed global link for '${selectedSkill}'`);
            } catch (e) {
              console.error(`Failed to remove global link: ${e.message}`);
            }
          } else {
            if (!fs.existsSync(GLOBAL_SKILLS_DIR)) {
              fs.mkdirSync(GLOBAL_SKILLS_DIR, { recursive: true });
            }
            const vaultSkillPath = path.join(VAULT_SKILLS_DIR, selectedSkill);
            const targetPath = path.join(GLOBAL_SKILLS_DIR, selectedSkill);
            try {
              fs.symlinkSync(vaultSkillPath, targetPath, 'junction');
              console.log(`Linked '${selectedSkill}' globally.`);
            } catch (e) {
              console.error(`Failed to link globally: ${e.message}`);
            }
          }
          setTimeout(showMenu, 800);
        } else {
          console.log('Invalid option, please try again.');
          setTimeout(showMenu, 1200);
        }
      });
    }
  }

  showMenu();
}

export function globalAdd(skillName) {
  if (!process.env.GLOBAL_SKILLS_DIR && (!CONFIGURED_AGENT || CONFIGURED_AGENT === 'project-only')) {
    console.error('No global agent target is configured. Rerun "vsk onboard" and select an agent.');
    process.exitCode = 1;
    return;
  }
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name.');
    process.exit(1);
  }
  const vaultSkillPath = path.join(VAULT_SKILLS_DIR, skillName);
  if (!fs.existsSync(vaultSkillPath)) {
    console.error('Error: Skill not found in Vault.');
    process.exit(1);
  }
  if (!fs.existsSync(GLOBAL_SKILLS_DIR)) {
    fs.mkdirSync(GLOBAL_SKILLS_DIR, { recursive: true });
  }
  const targetPath = path.join(GLOBAL_SKILLS_DIR, skillName);
  if (fs.existsSync(targetPath)) {
    const stats = fs.lstatSync(targetPath);
    if (stats.isSymbolicLink()) {
      console.log(`Global link for '${skillName}' already exists.`);
      return;
    }
    console.error(`Error: Refusing to replace unmanaged path '${targetPath}'.`);
    process.exitCode = 1;
    return;
  }
  try {
    fs.symlinkSync(vaultSkillPath, targetPath, 'junction');
    console.log(`Successfully linked '${skillName}' globally.`);
  } catch (e) {
    console.error(`Failed to link globally: ${e.message}`);
    process.exitCode = 1;
  }
}

export function globalRemove(skillName) {
  if (!process.env.GLOBAL_SKILLS_DIR && (!CONFIGURED_AGENT || CONFIGURED_AGENT === 'project-only')) {
    console.error('No global agent target is configured. Rerun "vsk onboard" and select an agent.');
    process.exitCode = 1;
    return;
  }
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name.');
    process.exit(1);
  }
  const targetPath = path.join(GLOBAL_SKILLS_DIR, skillName);
  if (!fs.existsSync(targetPath)) {
    console.log(`Global link/folder for '${skillName}' does not exist.`);
    return;
  }
  try {
    const stats = fs.lstatSync(targetPath);
    if (stats.isSymbolicLink()) {
      removePath(targetPath);
      console.log(`Successfully removed global link for '${skillName}'.`);
    } else if (stats.isDirectory()) {
      console.warn(`Warning: '${targetPath}' is a physical folder. Skipping remove to avoid deleting unmanaged skill content.`);
    } else {
      console.warn(`Warning: '${targetPath}' is a physical file. Skipping remove.`);
    }
  } catch (e) {
    console.error(`Failed to remove global link: ${e.message}`);
  }
}

export function globalList() {
  console.log('Global Active Skills:');
  if (!process.env.GLOBAL_SKILLS_DIR && (!CONFIGURED_AGENT || CONFIGURED_AGENT === 'project-only')) {
    console.log('  Disabled (project-only mode).');
    return;
  }
  if (!fs.existsSync(GLOBAL_SKILLS_DIR)) {
    console.log('  None (Global directory does not exist).');
    return;
  }
  const items = fs.readdirSync(GLOBAL_SKILLS_DIR);
  let count = 0;
  items.forEach(item => {
    if (item === 'UPSTREAM-CREDITS.md' || item === 'AGENTS.md') return;
    const itemPath = path.join(GLOBAL_SKILLS_DIR, item);
    try {
      const stats = fs.lstatSync(itemPath);
      const isLink = stats.isSymbolicLink();
      console.log(`  - ${item} ${isLink ? '(Linked)' : '(Physical)'}`);
      count++;
    } catch (e) {}
  });
  if (count === 0) {
    console.log('  None.');
  }
}

export async function onboard(onboardArgs) {
  const getOption = (name) => {
    const index = onboardArgs.indexOf(name);
    return index === -1 ? null : onboardArgs[index + 1];
  };
  const valueOptions = new Set(['--agent', '--skillspector']);
  const booleanOptions = new Set(['--yes', '--install-find-skills']);
  for (let index = 0; index < onboardArgs.length; index++) {
    const option = onboardArgs[index];
    if (valueOptions.has(option)) {
      if (!onboardArgs[index + 1] || onboardArgs[index + 1].startsWith('--')) {
        console.error(`Error: ${option} requires a value.`);
        process.exitCode = 1;
        return false;
      }
      index++;
    } else if (!booleanOptions.has(option)) {
      console.error(`Error: Unknown onboarding option '${option}'.`);
      process.exitCode = 1;
      return false;
    }
  }

  const confirmed = onboardArgs.includes('--yes');
  const installFindSkills = onboardArgs.includes('--install-find-skills');
  const skillspectorOption = getOption('--skillspector');
  const installSpector = skillspectorOption === 'install';
  const requestedAgent = getOption('--agent');
  const onboardLock = path.join(VAULT_DIR, '.onboarded');

  if (skillspectorOption && skillspectorOption !== 'install') {
    console.error('Error: --skillspector currently accepts only the value "install".');
    process.exitCode = 1;
    return false;
  }
  if (requestedAgent && !SUPPORTED_AGENTS.includes(requestedAgent)) {
    console.error(`Error: Unsupported agent '${requestedAgent}'. Choose: ${SUPPORTED_AGENTS.join(', ')}.`);
    process.exitCode = 1;
    return false;
  }

  const selectedAgent = requestedAgent || CONFIGURED_AGENT;
  const globalDirForAgent = (agent) => {
    if (agent === 'project-only') return null;
    return process.env.GLOBAL_SKILLS_DIR || getAgentGlobalSkillsDir(agent);
  };
  const selectedGlobalDir = selectedAgent ? globalDirForAgent(selectedAgent) : null;

  const scannerAvailable = () => detectScanner() !== null;

  const printPlan = ({ agent, globalDir, shouldInstallSpector, shouldInstallFindSkills }) => {
    console.log('\nInstallation plan:');
    console.log(`  Vault: ${VAULT_DIR}`);
    console.log(`  Agent: ${agent}`);
    console.log(`  Global router link: ${globalDir || 'Skipped (project-only)'}`);
    console.log(`  Security scanner now: ${describeScannerAvailability(detectScanner())}`);
    console.log(`  Install SkillSpector: ${shouldInstallSpector ? 'Yes' : 'No'}`);
    console.log(`  Import third-party find-skills: ${shouldInstallFindSkills ? 'Yes' : 'No'}`);
    if (shouldInstallFindSkills) {
      console.log('  Source: https://github.com/vercel-labs/skills (find-skills)');
      console.log('  Purpose: community skill discovery');
      console.log('  Revision: exact cloned commit will be recorded in catalog.json');
    }
  };

  const writeCompletionState = ({ agent, globalDir, findSkillsInstalled }) => {
    const completedAt = new Date().toISOString();
    const config = {
      agent,
      globalSkillsDir: globalDir,
      updatedAt: completedAt
    };
    fs.writeFileSync(VSK_CONFIG_FILE, JSON.stringify(config, null, 2));
    fs.writeFileSync(onboardLock, JSON.stringify({
      onboardedAt: completedAt,
      agent,
      globalSkillsDir: globalDir,
      findSkillsInstalled
    }, null, 2));
  };

  const runNewSetup = ({
    agent,
    globalDir,
    shouldInstallSpector = false,
    shouldInstallFindSkills = false,
    quiet = false
  }) => {
    let createdRouterPath = null;
    try {
      if (!quiet) console.log('\n[Onboarding] Creating Vault files...');
      setupVault();

      if (shouldInstallSpector && !scannerAvailable()) {
        if (!quiet) console.log('[Onboarding] Installing NVIDIA SkillSpector...');
        const prereqError = spectorInstallPrereqError();
        if (prereqError) throw new Error(`${prereqError} Install them, or rerun without --skillspector install.`);
        const installCmd = spawnSync(
          'uv',
          SKILLSPECTOR_INSTALL_ARGS,
          { stdio: 'inherit' }
        );
        if (installCmd.status !== 0) {
          throw new Error('SkillSpector installation failed (see uv output above). Rerun without --skillspector install to skip.');
        }
        if (detectScanner() !== 'skillspector' && !quiet) {
          console.log('[Onboarding] skillspector is installed but not on PATH yet. Run `uv tool update-shell`, then open a new terminal.');
        }
      }

      if (shouldInstallFindSkills && !scannerAvailable()) {
        throw new Error(
          'find-skills was not downloaded because no security scanner is available. ' +
          'Install SkillSpector or uvx, then retry.'
        );
      }

      if (globalDir) {
        if (!quiet) console.log(`[Onboarding] Linking vsk for ${agent}...`);
        fs.mkdirSync(globalDir, { recursive: true });
        const vskDestPath = path.join(globalDir, 'vsk');
        if (fs.existsSync(vskDestPath)) {
          const stats = fs.lstatSync(vskDestPath);
          if (!stats.isSymbolicLink()) {
            throw new Error(`Cannot link vsk because an unmanaged path already exists at ${vskDestPath}.`);
          }
        } else {
          fs.symlinkSync(PACKAGE_ROOT, vskDestPath, 'junction');
          createdRouterPath = vskDestPath;
        }
        if (!quiet) console.log(`  ✓ Router linked at ${vskDestPath}`);
      }

      if (shouldInstallFindSkills) {
        if (!quiet) console.log('[Onboarding] Importing the approved find-skills source...');
        const childEnv = {
          ...process.env,
          ...(globalDir ? { GLOBAL_SKILLS_DIR: globalDir } : {})
        };
        const importCmd = spawnSync(
          process.execPath,
          [
            path.join(PACKAGE_ROOT, 'bin', 'vsk.mjs'),
            'import',
            'https://github.com/vercel-labs/skills',
            '--skill',
            'find-skills',
            '--require-scan'
          ],
          { stdio: 'inherit', env: childEnv }
        );
        if (importCmd.status !== 0) {
          throw new Error('find-skills import failed. Review the error above and rerun onboarding.');
        }
        if (globalDir) {
          const globalAddCmd = spawnSync(
            process.execPath,
            [path.join(PACKAGE_ROOT, 'bin', 'vsk.mjs'), 'global-add', 'find-skills'],
            { stdio: 'inherit', env: childEnv }
          );
          if (globalAddCmd.status !== 0) {
            throw new Error('find-skills was imported but could not be linked to the selected agent.');
          }
        }
      }

      writeCompletionState({
        agent,
        globalDir,
        findSkillsInstalled: shouldInstallFindSkills
      });

      if (!quiet) {
        console.log('\n\x1b[32m=== Onboarding Complete ===\x1b[0m');
        console.log(`  ✓ Vault ready: ${VAULT_DIR}`);
        console.log(`  ✓ Agent mode: ${agent}`);
        console.log(`  ✓ Router link: ${globalDir || 'project-only; no global link created'}`);
        console.log(`  ${shouldInstallFindSkills ? '✓' : '−'} find-skills: ${shouldInstallFindSkills ? 'installed' : 'not requested'}`);
        console.log('\nNext: open a project and run "vsk init" to confirm its type and skill needs.\n');
      }
      return true;
    } catch (error) {
      if (createdRouterPath && fs.existsSync(createdRouterPath)) {
        try {
          removePath(createdRouterPath);
          console.error(`Rolled back router link: ${createdRouterPath}`);
        } catch (rollbackError) {
          console.error(`Could not roll back router link: ${rollbackError.message}`);
        }
      }
      console.error(`\n[Onboarding Failed] ${error.message}`);
      console.error('Setup remains incomplete. Fix the issue and rerun "vsk onboard".');
      process.exitCode = 1;
      return false;
    }
  };

  if (onboardArgs.length > 0) {
    if (!selectedAgent) {
      console.error(`Error: --agent is required. Choose: ${SUPPORTED_AGENTS.join(', ')}.`);
      process.exitCode = 1;
      return false;
    }
    printPlan({
      agent: selectedAgent,
      globalDir: selectedGlobalDir,
      shouldInstallSpector: installSpector,
      shouldInstallFindSkills: installFindSkills
    });
    if (!confirmed) {
      console.error('\nNo changes made. Review the plan, then rerun with --yes.');
      process.exitCode = 1;
      return false;
    }
    return runNewSetup({
      agent: selectedAgent,
      globalDir: selectedGlobalDir,
      shouldInstallSpector: installSpector,
      shouldInstallFindSkills: installFindSkills
    });
  }

  const readlineInterface = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  const queuedAnswers = [];
  const pendingQuestions = [];
  let inputClosed = false;
  readlineInterface.on('line', (line) => {
    const resolve = pendingQuestions.shift();
    if (resolve) resolve(line);
    else queuedAnswers.push(line);
  });
  readlineInterface.on('close', () => {
    inputClosed = true;
    while (pendingQuestions.length > 0) {
      pendingQuestions.shift()('');
    }
  });
  const ask = (question) => {
    process.stdout.write(question);
    if (queuedAnswers.length > 0) return Promise.resolve(queuedAnswers.shift());
    if (inputClosed) return Promise.resolve('');
    return new Promise(resolve => pendingQuestions.push(resolve));
  };

  try {
    console.log('\n======================================================');
    console.log('   vsk Onboarding');
    console.log('======================================================');
    console.log('Select the agent that should receive the global vsk router:');
    console.log('  [1] Codex');
    console.log('  [2] Claude Code');
    console.log('  [3] Gemini');
    console.log('  [4] Antigravity');
    console.log('  [5] Project-only (no global link)');
    const agentChoice = (await ask('Choose [1/2/3/4/5]: ')).trim();
    const agentByChoice = {
      '1': 'codex',
      '2': 'claude-code',
      '3': 'gemini',
      '4': 'antigravity',
      '5': 'project-only'
    };
    const agent = agentByChoice[agentChoice];
    if (!agent) {
      console.error('Invalid agent choice. No changes were made.');
      process.exitCode = 1;
      return false;
    }
    const globalDir = globalDirForAgent(agent);

    const hasScanner = scannerAvailable();
    let shouldInstallSpector = false;
    if (!hasScanner) {
      shouldInstallSpector = (await ask('SkillSpector is unavailable. Install it with uv? [y/N]: '))
        .trim().toLowerCase() === 'y';
    }
    const shouldInstallFindSkills = (await ask(
      'Import third-party find-skills from vercel-labs/skills? [y/N]: '
    )).trim().toLowerCase() === 'y';

    printPlan({ agent, globalDir, shouldInstallSpector, shouldInstallFindSkills });
    const proceed = (await ask('\nProceed with this plan? [y/N]: ')).trim().toLowerCase() === 'y';
    if (!proceed) {
      console.log('Onboarding cancelled. No changes were made.');
      return false;
    }
    return runNewSetup({
      agent,
      globalDir,
      shouldInstallSpector,
      shouldInstallFindSkills
    });
  } finally {
    if (!inputClosed) readlineInterface.close();
  }
}

export async function explain(target, args = []) {
  if (!target) {
    console.error('Error: Please provide a URL (GitHub repository or raw SKILL.md) or a local path.');
    console.error('Usage: vsk explain <url-or-path> [--ai]');
    process.exit(1);
  }

  let skillDir = target;
  let isTemp = false;
  let tempDir = '';
  let isRawMdFile = false;
  let rawMdContent = '';
  let tempRootName = '';

  const isUrl = target.startsWith('http://') || target.startsWith('https://');

  try {
    if (isUrl) {
      if (target.includes('raw.githubusercontent.com') || target.endsWith('.md')) {
        console.log(`Downloading raw file: ${target}...`);
        try {
          rawMdContent = await fetchUrl(target);
          isRawMdFile = true;
        } catch (e) {
          console.error(`Failed to download file: ${e.message}`);
          process.exitCode = 1;
          return;
        }
      } else {
        const parsedUrl = parseRepoUrl(target);
        tempDir = path.join(os.tmpdir(), `vsk-explain-${Date.now()}`);
        isTemp = true;
        tempRootName = path.basename(parsedUrl.repoUrl.replace(/[\\/]+$/, '')).replace(/\.git$/, '') || 'unknown-repo';
        console.log(`Cloning repository ${parsedUrl.repoUrl} for inspection...`);
        const gitClone = spawnSync('git', ['clone', '--depth', '1', parsedUrl.repoUrl, tempDir], { stdio: 'pipe' });
        if (gitClone.status !== 0) {
          console.error(`Failed to clone repository: ${gitCloneError(gitClone)}`);
          process.exitCode = 1;
          return;
        }
        if (parsedUrl.subPath) {
          skillDir = path.join(tempDir, parsedUrl.subPath);
          if (!fs.existsSync(skillDir)) {
            console.error(`Failed to clone repository: Sub-path '${parsedUrl.subPath}' not found in cloned repository.`);
            process.exitCode = 1;
            return;
          }
        } else {
          skillDir = tempDir;
        }
      }
    } else {
      skillDir = path.resolve(target);
      if (!fs.existsSync(skillDir)) {
        console.error(`Error: Local path '${skillDir}' does not exist.`);
        process.exitCode = 1;
        return;
      }
    }

    let skillName = 'Unknown';
    let description = 'No description provided';
    let frontmatter = {};
    let bodyText = '';
    let inspectDir = null; // directory shown in the structure listing / scanned
    let scanSkip = ''; // reason the scan is skipped (empty = scan inspectDir)
    let noSkillMd = false;

    const displayNameFor = (dir) =>
      (isTemp && path.resolve(dir) === path.resolve(tempDir)) ? tempRootName : path.basename(dir);

    if (isRawMdFile) {
      const parsed = parseSkillMdContent(rawMdContent);
      skillName = parsed.frontmatter.name || 'Unknown';
      description = parsed.frontmatter.description || 'No description';
      frontmatter = parsed.frontmatter;
      bodyText = parsed.body;
    } else {
      const stat = fs.statSync(skillDir);
      if (stat.isFile() && skillDir.endsWith('.md')) {
        const content = fs.readFileSync(skillDir, 'utf8');
        const parsed = parseSkillMdContent(content);
        skillName = parsed.frontmatter.name || path.basename(skillDir, '.md');
        description = parsed.frontmatter.description || 'No description';
        frontmatter = parsed.frontmatter;
        bodyText = parsed.body;
        scanSkip = 'single markdown file (not a skill directory)';
      } else if (stat.isDirectory()) {
        const roots = findSkillRoots(skillDir);
        if (roots.length > 1) {
          console.error(`Found ${roots.length} skills in ${target}:`);
          for (const r of roots) {
            console.error(`  - ${path.relative(skillDir, r).replace(/\\/g, '/')}`);
          }
          console.error('Please rerun vsk explain with the sub-path URL (e.g. https://github.com/<owner>/<repo>/tree/<branch>/<path>) or a local path to one skill.');
          process.exitCode = 1;
          return;
        }
        if (roots.length === 1) {
          inspectDir = roots[0];
          const content = fs.readFileSync(path.join(inspectDir, 'SKILL.md'), 'utf8');
          const parsed = parseSkillMdContent(content);
          skillName = parsed.frontmatter.name || displayNameFor(inspectDir);
          description = parsed.frontmatter.description || 'No description';
          frontmatter = parsed.frontmatter;
          bodyText = parsed.body;
        } else {
          noSkillMd = true;
          inspectDir = skillDir;
          skillName = displayNameFor(skillDir);
          scanSkip = 'No SKILL.md found';
          for (const p of ['skill.md', 'README.md', 'readme.md']) {
            const fp = path.join(skillDir, p);
            if (fs.existsSync(fp)) {
              const parsed = parseSkillMdContent(fs.readFileSync(fp, 'utf8'));
              description = parsed.frontmatter.description || 'No description';
              frontmatter = parsed.frontmatter;
              bodyText = parsed.body;
              console.log(`Note: No SKILL.md found; falling back to ${p} for the summary.`);
              break;
            }
          }
        }
      }
    }

    console.log('\n======================================================');
    console.log('   Agent Skill Inspection Report (技能理解與解釋報告)');
    console.log('======================================================');
    console.log(`📂 Source: ${target}`);
    if (inspectDir && !noSkillMd && path.resolve(inspectDir) !== path.resolve(skillDir)) {
      console.log(`📍 Skill Path: ${path.relative(skillDir, inspectDir).replace(/\\/g, '/')}`);
    }
    console.log(`🏷️  Skill Name: \x1b[36m${skillName}\x1b[0m${noSkillMd ? ' (No SKILL.md found)' : ''}`);
    console.log(`📝 Description: ${description}`);
    console.log('------------------------------------------------------');

    if (inspectDir) {
      const files = fs.readdirSync(inspectDir);
      console.log('📁 Skill Directory Structure:');
      files.forEach(f => {
        if (f.startsWith('.')) return;
        const fp = path.join(inspectDir, f);
        const fstat = fs.statSync(fp);
        if (fstat.isDirectory()) {
          const subfiles = fs.readdirSync(fp).slice(0, 5);
          const count = fs.readdirSync(fp).length;
          const extra = count > 5 ? ' ...' : '';
          console.log(`  - ${f}/ (${subfiles.join(', ')}${extra})`);
        } else {
          console.log(`  - ${f}`);
        }
      });
      console.log('------------------------------------------------------');
    }

    if (Object.keys(frontmatter).length > 0) {
      console.log('⚙️  Metadata (Frontmatter):');
      for (const [k, v] of Object.entries(frontmatter)) {
        if (k !== 'name' && k !== 'description') {
          console.log(`  - ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
        }
      }
      console.log('------------------------------------------------------');
    }

    if (!isRawMdFile) {
      console.log('🛡️  Security Risk Assessment (SkillSpector):');
      if (scanSkip || !inspectDir) {
        console.log(`  Status: \x1b[33mNot scanned: ${scanSkip || 'nothing to scan'}\x1b[0m`);
      } else {
        const scanRes = scanSkillSafe(inspectDir);
        if (scanRes.scanned) {
          if (scanRes.safe) {
            console.log('  Status: \x1b[32mPASS (No issues found)\x1b[0m');
          } else {
            console.log(`  Status: \x1b[31mFAIL (Risk Score: ${scanRes.score}, Severity: ${scanRes.severity})\x1b[0m`);
            console.log(`  Findings:\n${scanRes.findingsSummary.split('\n').map(l => '    ' + l).join('\n')}`);
          }
        } else {
          console.log(`  Status: \x1b[33m${describeScanStatus(scanRes)}\x1b[0m`);
        }
      }
      console.log('------------------------------------------------------');
    }

    if (args.includes('--ai')) {
      if (!process.env.GEMINI_API_KEY) {
        console.error('Error: --ai requires the GEMINI_API_KEY environment variable, which is not set. Falling back to static summary.');
        printStaticSummary(bodyText);
      } else {
        console.log('🧠 Querying AI to analyze skill behavior and instructions...');
        try {
          const aiExplanation = await queryAiExplain(skillName, description, frontmatter, bodyText);
          console.log('\n🤖 AI Explanation:');
          console.log(aiExplanation);
        } catch (err) {
          console.error(`AI Analysis failed: ${err.message}`);
          console.log('Falling back to static summary.');
          printStaticSummary(bodyText);
        }
      }
    } else {
      printStaticSummary(bodyText);
      console.log('\n💡 Tip: Run with --ai (requires GEMINI_API_KEY) to get a smart AI explanation of this skill. Note: the content of the skill is sent to the Gemini API.');
    }

    console.log('======================================================');
    if (isUrl) {
      console.log(`To import this skill to your Vault, run:`);
      console.log(`  \x1b[36mvsk import ${target} --skill ${skillName}\x1b[0m`);
    }
    console.log('======================================================\n');

  } catch (e) {
    console.error(`Analysis failed: ${e.message}`);
    process.exitCode = 1;
  } finally {
    if (isTemp && tempDir && fs.existsSync(tempDir)) {
      removePath(tempDir);
    }
  }
}