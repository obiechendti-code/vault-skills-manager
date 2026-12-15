import fs from 'fs';
import path from 'path';
import os from 'os';
import readline from 'readline';
import { execSync } from 'child_process';
import { removePath } from '../utils/fs.mjs';
import { scanSkillSafe } from '../utils/security.mjs';
import { shouldSkipRemoteManagement } from '../utils/source-metadata.mjs';
import { normalizeSkillsShCandidate } from '../utils/recommendations.mjs';
import { locales, getLocale } from '../locales/index.mjs';
import {
  VAULT_SKILLS_DIR, VAULT_CATALOG_FILE, PROFILE_FILE,
  getWorkspaceSkillsDir, getStateFile, resolveTargets, hasBothAgentDirs, BOTH_AGENT_DIRS_WARNING
} from '../utils/config.mjs';
import { isValidSkillName, readJsonFile } from '../utils/data.mjs';
import { fetchSkillsApi } from '../utils/skills-api.mjs';
import { update } from './manage.mjs';

export function list() {
  console.log('Vault Skills:');
  const skills = fs.readdirSync(VAULT_SKILLS_DIR);
  skills.forEach(s => console.log(`  - ${s}`));
}

export function status() {
  console.log('Status:');
  if (hasBothAgentDirs()) console.warn(BOTH_AGENT_DIRS_WARNING);
  const stateFile = getStateFile();
  if (fs.existsSync(stateFile)) {
    const state = readJsonFile(stateFile);
    console.log(`  Workspace Skills Dir: ${state.workspaceSkillsDir}`);
    console.log(`  Last Synced: ${state.lastSyncedAt}`);
    console.log(`  Active Skills: ${state.activeSkills.length > 0 ? state.activeSkills.join(', ') : 'None'}`);
    if (state.targets && typeof state.targets === 'object') {
      for (const [key, info] of Object.entries(state.targets)) {
        const skills = Array.isArray(info?.activeSkills) ? info.activeSkills : [];
        console.log(`  Target ${key}: ${info?.dir} (${skills.length > 0 ? skills.join(', ') : 'None'})`);
      }
    }
  } else {
    console.log('  Not synced yet.');
  }
}

export function info(skillName) {
  if (!skillName) {
    console.error('Usage: vsk info <skill-name>');
    process.exit(1);
  }
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name.');
    process.exit(1);
  }

  const targetDir = path.join(VAULT_SKILLS_DIR, skillName);
  if (!fs.existsSync(targetDir)) {
    console.error(`Error: Skill '${skillName}' does not exist in Vault.`);
    process.exit(1);
  }

  const catalog = readJsonFile(VAULT_CATALOG_FILE);
  const skillMeta = catalog.skills ? catalog.skills[skillName] : null;
  const source = skillMeta ? skillMeta.source : 'unknown';
  const sourceUrl = skillMeta ? (skillMeta.sourceUrl || skillMeta.source) : 'unknown';
  const downloadUrl = skillMeta ? (skillMeta.downloadUrl || skillMeta.source) : 'unknown';
  const importedAt = skillMeta ? skillMeta.importedAt : 'unknown';

  // Check sync status in workspace
  let isLinked = false;
  let linkPath = '';
  const linkedTargets = [];
  let infoTargets = [{ key: 'agent', dir: getWorkspaceSkillsDir() }];
  if (fs.existsSync(PROFILE_FILE)) {
    try { infoTargets = resolveTargets(readJsonFile(PROFILE_FILE), { quiet: true }); } catch (e) {}
  }
  for (const target of infoTargets) {
    const wsSkillPath = path.join(target.dir, skillName);
    try {
      const stats = fs.lstatSync(wsSkillPath);
      if (stats.isSymbolicLink()) {
        isLinked = true;
        linkPath = fs.readlinkSync(wsSkillPath);
        linkedTargets.push(target.key);
      }
    } catch (e) {}
  }

  // Try to parse SKILL.md for description
  let description = 'No description available.';
  const skillMdPath = path.join(targetDir, 'SKILL.md');
  if (fs.existsSync(skillMdPath)) {
    const content = fs.readFileSync(skillMdPath, 'utf8');
    const match = content.match(/---\r?\n([\s\S]*?)\r?\n---/);
    if (match) {
      const yaml = match[1];
      const descMatch = yaml.match(/description:\s*(.*)/);
      if (descMatch) {
        description = descMatch[1].trim();
      }
    }
  }

  console.log(`\nSkill Information: ${skillName}`);
  console.log(`=================================`);
  console.log(`Description : ${description}`);
  console.log(`Source      : ${source}`);
  console.log(`Source URL  : ${sourceUrl}`);
  console.log(`Download URL: ${downloadUrl}`);
  console.log(`Imported At : ${importedAt}`);
  console.log(`Path        : ${targetDir.replace(/\\/g, '/')}`);
  console.log(`Linked Status: ${isLinked ? 'ACTIVE (linked to ' + linkPath.replace(/\\/g, '/') + '; targets: ' + linkedTargets.join(', ') + ')' : 'INACTIVE (not linked to workspace)'}`);
  console.log(`=================================\n`);
}

export function find(keyword) {
  if (!keyword) {
    console.error('Usage: vsk find <keyword>');
    process.exit(1);
  }
  const target = keyword.toLowerCase();
  const skills = fs.readdirSync(VAULT_SKILLS_DIR);
  const matched = [];

  skills.forEach(s => {
    if (s.startsWith('.')) return;
    const targetDir = path.join(VAULT_SKILLS_DIR, s);
    const skillMd = path.join(targetDir, 'SKILL.md');
    if (fs.existsSync(skillMd)) {
      try {
        const content = fs.readFileSync(skillMd, 'utf8');
        if (s.toLowerCase().includes(target) || content.toLowerCase().includes(target)) {
          // Try to extract short description
          let description = 'No description available.';
          const match = content.match(/---\r?\n([\s\S]*?)\r?\n---/);
          if (match) {
            const yaml = match[1];
            const descMatch = yaml.match(/description:\s*(.*)/);
            if (descMatch) {
              description = descMatch[1].trim();
            }
          }
          matched.push({ name: s, desc: description });
        }
      } catch (e) {}
    }
  });

  if (matched.length === 0) {
    console.log(`No skills found matching keyword: '${keyword}'`);
  } else {
    console.log(`\nSkills matching '${keyword}' in Vault (${matched.length}):`);
    matched.forEach(s => {
      console.log(`  - \x1b[36m${s.name}\x1b[0m: ${s.desc}`);
    });
    console.log();
  }
}

export async function search(keyword) {
  if (!keyword) {
    console.error('Usage: vsk search <keyword>');
    process.exit(1);
  }

  const t = locales[getLocale()];
  console.log(`🔍 ${t.onlineSearchHeader.replace('{keyword}', keyword)}`);

  try {
    const res = await fetchSkillsApi(`skills/search?q=${encodeURIComponent(keyword)}`);
    if (!res.data || res.data.length === 0) {
      console.log(`No online skills found matching keyword: '${keyword}'`);
      return;
    }

    const catalog = fs.existsSync(VAULT_CATALOG_FILE)
      ? readJsonFile(VAULT_CATALOG_FILE)
      : { skills: {} };
    const candidates = res.data.map(item => normalizeSkillsShCandidate(item, {
      catalog,
      vaultSkillsDir: VAULT_SKILLS_DIR,
      reason: `Matches search query "${keyword}".`
    }));

    // Print table of search results
    console.log(`--------------------------------------------------------------------------------`);
    console.log(` ${'Skill ID'.padEnd(40)} | ${'Slug'.padEnd(20)} | ${'Installs'.padEnd(10)} | ${'Status'}`);
    console.log(`--------------------------------------------------------------------------------`);

    candidates.forEach(item => {
      const statusLabel = item.vaultStatus === 'installed'
        ? '\x1b[32m[Installed]\x1b[0m'
        : item.vaultStatus === 'available'
          ? '\x1b[33m[Available]\x1b[0m'
          : `\x1b[31m[${item.vaultStatus}]\x1b[0m`;
      const installs = item.installs === null ? '-' : String(item.installs);
      console.log(` ${item.sourceId.padEnd(40)} | ${item.slug.padEnd(20)} | ${installs.padEnd(10)} | ${statusLabel}`);
      console.log(`   Source: ${item.sourceUrl}`);
      console.log(`   Download: ${item.downloadUrl}`);
    });
    console.log(`--------------------------------------------------------------------------------`);
    console.log(`To install, run: \x1b[36mvsk import <Skill ID> --skill <Slug>\x1b[0m`);
    console.log();
  } catch (error) {
    if (error.message === 'UNAUTHORIZED_TOKEN') {
      console.error(t.tokenMissing);
    } else {
      console.error(`Error: Online search failed. (${error.message})`);
      console.log('Falling back to local Vault search...');
      find(keyword);
    }
  }
}

export async function check(skillName) {
  if (!skillName) {
    console.error('Usage: vsk check <skill>');
    process.exit(1);
  }
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name.');
    process.exit(1);
  }

  const targetDir = path.join(VAULT_SKILLS_DIR, skillName);
  if (!fs.existsSync(targetDir)) {
    console.error(`Error: Skill '${skillName}' does not exist in Vault.`);
    process.exit(1);
  }

  if (!fs.existsSync(VAULT_CATALOG_FILE)) {
    console.error('Error: catalog.json not found. Run vsk onboard first.');
    process.exit(1);
  }

  let catalog = readJsonFile(VAULT_CATALOG_FILE);
  let isSkillsNested = false;
  let skills = catalog;
  if (catalog.skills) {
    skills = catalog.skills;
    isSkillsNested = true;
  }

  const item = skills[skillName];
  if (!item) {
    console.error(`Error: Skill '${skillName}' is not registered in catalog.json.`);
    process.exit(1);
  }

  let sourceUrl = item.source;
  if (shouldSkipRemoteManagement(item)) {
    console.log(`Skill '${skillName}' is user-verified but unmanaged. Skipping remote update check.`);
    return;
  }

  if (sourceUrl === 'skills.sh') {
    const sourceId = item.sourceId;
    console.log(`Checking updates for '${skillName}' from skills.sh API (${sourceId})...`);
    try {
      const apiRes = await fetchSkillsApi(`skills/${sourceId}`);
      const remoteHash = apiRes.hash;
      const localHash = item.lastApiHash || item.lastCommitHash;

      if (!remoteHash) {
        console.error('Error: Could not retrieve remote hash from API.');
        process.exit(1);
      }

      if (localHash === remoteHash) {
        console.log(`\x1b[32m[Up-to-date]\x1b[0m Skill '${skillName}' is already at the latest version.`);
        return;
      }

      console.log(`\n\x1b[33m[Update Available]\x1b[0m Local version hash: ${localHash ? localHash.substring(0, 12) : 'None'} -> Remote version hash: ${remoteHash.substring(0, 12)}`);

      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
      });

      rl.question(`\nDo you want to update '${skillName}' now via API? (y/N): `, (answer) => {
        rl.close();
        if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
          console.log(`Updating skill '${skillName}' via API...`);
          update(skillName, []);
        } else {
          console.log('Update cancelled by user.');
        }
      });
      return;
    } catch (e) {
      if (e.message === 'UNAUTHORIZED_TOKEN') {
        const t = locales[getLocale()];
        console.error(t.tokenMissing);
      } else {
        console.error(`Failed to check remote version via API: ${e.message}`);
      }
      process.exit(1);
    }
  }

  if (sourceUrl === 'local-development') {
    console.log(`Skill '${skillName}' is for local development. Skipping update check.`);
    return;
  }

  if (!sourceUrl) {
    console.error(`Error: Skill '${skillName}' has unresolved source metadata.`);
    console.error('Please re-import the skill from its GitHub source or manually repair catalog.json.');
    process.exit(1);
  }

  if (!sourceUrl.startsWith('http')) {
    console.error(`Error: Invalid source URL for skill '${skillName}': ${sourceUrl}`);
    process.exit(1);
  }

  console.log(`Checking updates for '${skillName}' from ${sourceUrl}...`);
  let remoteHash = '';
  try {
    const lsRemote = execSync(`git ls-remote ${sourceUrl} HEAD`, { stdio: 'pipe' }).toString();
    const match = lsRemote.match(/^([a-f0-9]+)/);
    if (match) {
      remoteHash = match[1];
    }
  } catch (e) {
    console.error(`Failed to check remote version: ${e.message}`);
    process.exit(1);
  }

  if (!remoteHash) {
    console.error('Error: Could not retrieve remote commit hash.');
    process.exit(1);
  }

  const localHash = item.lastCommitHash;
  if (localHash === remoteHash) {
    console.log(`\x1b[32m[Up-to-date]\x1b[0m Skill '${skillName}' is already at the latest version (${remoteHash.substring(0, 7)}).`);
    return;
  }

  console.log(`\n\x1b[33m[Update Available]\x1b[0m Local version: ${localHash ? localHash.substring(0, 7) : 'None'} -> Remote version: ${remoteHash.substring(0, 7)}`);
  console.log('Fetching new updates to perform security scan...');

  // Clone to temp directory
  const tmpDir = path.join(os.tmpdir(), `vsk-update-${skillName}-${Date.now()}`);
  try {
    execSync(`git clone --depth 1 ${sourceUrl} "${tmpDir}"`, { stdio: 'ignore' });

    // Resolve the actual skill directory inside the cloned repo
    let skillSrcDir = null;
    const findSkillDir = (currentDir) => {
      try {
        const files = fs.readdirSync(currentDir);
        if (path.basename(currentDir) === skillName && files.includes('SKILL.md')) {
          return currentDir;
        }
        for (const file of files) {
          const fullPath = path.join(currentDir, file);
          if (fs.statSync(fullPath).isDirectory() && !file.startsWith('.')) {
            if (file === skillName && fs.existsSync(path.join(fullPath, 'SKILL.md'))) {
              return fullPath;
            }
            const found = findSkillDir(fullPath);
            if (found) return found;
          }
        }
      } catch (e) {}
      return null;
    };

    skillSrcDir = findSkillDir(tmpDir);
    if (!skillSrcDir) {
      skillSrcDir = tmpDir; // Fallback to root if not found
    }

    // Perform security scan
    console.log('Scanning updated skill with SkillSpector before prompt...');
    const scanRes = scanSkillSafe(skillSrcDir);

    if (scanRes.scanned && !scanRes.safe) {
      console.error(`\x1b[31m[Security Blocked]\x1b[0m Updated skill '${skillName}' failed security scan (Score: ${scanRes.score}). Update aborted.`);
      removePath(tmpDir);
      process.exit(1);
    }

    // Readline interactive prompt
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question(`\nSkillSpector scan passed (\x1b[32mSafe\x1b[0m). Do you want to update '${skillName}' now? (y/N): `, (answer) => {
      rl.close();
      removePath(tmpDir);
      if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
        console.log(`Updating skill '${skillName}'...`);
        // Directly call the update implementation
        update(skillName, []);
        // Save the latest commit hash to catalog
        item.lastCommitHash = remoteHash;
        if (isSkillsNested) {
          catalog.skills = skills;
        } else {
          catalog = skills;
        }
        fs.writeFileSync(VAULT_CATALOG_FILE, JSON.stringify(catalog, null, 2));
        console.log(`\x1b[32m[Success]\x1b[0m Successfully updated '${skillName}' and recorded commit hash ${remoteHash.substring(0, 7)}.`);
      } else {
        console.log('Update cancelled by user.');
      }
    });

  } catch (e) {
    console.error(`Update verification failed: ${e.message}`);
    if (fs.existsSync(tmpDir)) removePath(tmpDir);
    process.exit(1);
  }
}
