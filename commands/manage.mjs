import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync, spawnSync } from 'child_process';
import { copyDir, removePath } from '../utils/fs.mjs';
import { scanSkillSafe, formatSecurityRiskReport, describeScanStatus } from '../utils/security.mjs';
import { gitCloneError } from '../utils/git.mjs';
import {
  buildImportMetadata,
  buildSkillsShImportMetadata,
  isSkillsShSourceId,
  normalizeImportSource,
  shouldSkipRemoteManagement,
  sourceMatchesImport
} from '../utils/source-metadata.mjs';
import { locales, getLocale } from '../locales/index.mjs';
import {
  PROFILE_FILE, VAULT_SKILLS_DIR, VAULT_CATALOG_FILE, reportMissingProfile
} from '../utils/config.mjs';
import { isValidSkillName, readJsonFile } from '../utils/data.mjs';
import { fetchSkillsApi } from '../utils/skills-api.mjs';
import { sync } from './sync.mjs';

export function add(skillName) {
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name.');
    process.exit(1);
  }
  if (!fs.existsSync(PROFILE_FILE)) reportMissingProfile();
  if (!fs.existsSync(path.join(VAULT_SKILLS_DIR, skillName))) {
    console.error(`Skill '${skillName}' not found in vault. Try importing it first.`);
    process.exit(1);
  }
  const catalog = readJsonFile(VAULT_CATALOG_FILE);
  const metadata = catalog.skills?.[skillName];
  if (!metadata) {
    console.error(`Skill '${skillName}' exists as a folder but is not registered in catalog.json.`);
    console.error('Import it from a reviewed source before adding it to a project.');
    process.exit(1);
  }
  if (!metadata.source || (!metadata.downloadUrl && metadata.source !== 'user-verified-unmanaged')) {
    console.error(`Skill '${skillName}' has incomplete source metadata and cannot be added.`);
    process.exit(1);
  }
  const profileData = readJsonFile(PROFILE_FILE);
  if (!profileData.skills.includes(skillName)) {
    profileData.skills.push(skillName);
    fs.writeFileSync(PROFILE_FILE, JSON.stringify(profileData, null, 2));
    console.log(`Added '${skillName}' to profile.`);
  }
  sync();
}

export function remove(skillName) {
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name.');
    process.exit(1);
  }
  if (!fs.existsSync(PROFILE_FILE)) reportMissingProfile();
  const profileData = readJsonFile(PROFILE_FILE);
  profileData.skills = profileData.skills.filter(s => s !== skillName);
  fs.writeFileSync(PROFILE_FILE, JSON.stringify(profileData, null, 2));
  console.log(`Removed '${skillName}' from profile.`);
  sync();
}

export async function importSkill(repoUrlOrId, args) {
  if (!repoUrlOrId) {
    console.error('Usage: vsk import <repo-url-or-id> --skill <skill-name>');
    process.exit(1);
  }
  const skillNameIdx = args.indexOf('--skill');
  if (skillNameIdx === -1 || !args[skillNameIdx + 1]) {
    console.error('Usage: vsk import <repo-url-or-id> --skill <skill-name>');
    process.exit(1);
  }
  const skillName = args[skillNameIdx + 1];
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name. Only alphanumeric characters, dashes, and underscores are allowed.');
    process.exit(1);
  }
  const targetDir = path.join(VAULT_SKILLS_DIR, skillName);
  let requestedSource;
  try {
    requestedSource = normalizeImportSource(repoUrlOrId);
  } catch (error) {
    console.error(`Import blocked: ${error.message}`);
    process.exit(1);
  }

  const existingCatalog = readJsonFile(VAULT_CATALOG_FILE);
  const existingMetadata = existingCatalog.skills?.[skillName] || null;
  const targetExists = fs.existsSync(targetDir);
  if (targetExists && existingMetadata && sourceMatchesImport(existingMetadata, repoUrlOrId)) {
    console.log(`Skill '${skillName}' already exists in Vault from the same source.`);
    console.log(`Source: ${requestedSource.sourceUrl}`);
    console.log(`Download URL: ${requestedSource.downloadUrl}`);
    return;
  }
  if (targetExists && !existingMetadata) {
    console.error(`Import blocked: '${skillName}' exists as an unmanaged Vault folder without catalog metadata.`);
    console.error('Review or quarantine the folder before importing a managed skill with this name.');
    process.exit(1);
  }
  if (existingMetadata) {
    const sameSource = sourceMatchesImport(existingMetadata, repoUrlOrId);
    if (!targetExists && sameSource) {
      console.error(`Import blocked: catalog.json records '${skillName}', but its Vault files are missing.`);
      console.error('Repair or remove the stale catalog entry before importing again.');
      process.exit(1);
    }
    console.error(`Import blocked: Vault already records '${skillName}' from a different source.`);
    console.error(`Recorded source: ${existingMetadata.sourceUrl || existingMetadata.source || 'unknown'}`);
    console.error(`Requested source: ${requestedSource.sourceUrl}`);
    process.exit(1);
  }

  const t = locales[getLocale()];

  // Check if it is a skills.sh API ID (does not start with http/https, and contains /)
  const isApiId = isSkillsShSourceId(repoUrlOrId);

  if (isApiId) {
    const sourceId = repoUrlOrId;
    console.log(`Importing skill '${skillName}' from skills.sh API (${sourceId})...`);

    // Step 1: Cloud Audit check
    try {
      console.log('[Security] Fetching cloud security audits...');
      const auditRes = await fetchSkillsApi(`skills/audit/${sourceId}`);
      if (auditRes && auditRes.audits) {
        let failedAudit = null;
        for (const audit of auditRes.audits) {
          if (audit.status === 'fail' || audit.riskLevel === 'HIGH' || audit.riskLevel === 'CRITICAL') {
            failedAudit = audit;
            break;
          }
        }

        if (failedAudit) {
          const alertMsg = t.cloudAuditAlert
            .replace('{skillName}', skillName)
            .replace('{verdict}', failedAudit.status)
            .replace('{riskLevel}', failedAudit.riskLevel || 'UNKNOWN')
            .replace('{summary}', failedAudit.summary || '');
          console.log(alertMsg);

          const hasForce = args.includes('--force');
          if (!hasForce) {
            console.error(`\x1b[31m[Security Aborted] Import blocked by cloud security audit!\x1b[0m`);
            process.exit(1);
          } else {
            console.log('\x1b[33m[Security Warning] Bypassing cloud security block due to --force flag.\x1b[0m');
          }
        } else {
          console.log('\x1b[32m[Security] Cloud audits passed.\x1b[0m');
        }
      }
    } catch (e) {
      if (e.message === 'NOT_FOUND') {
        console.log('[Security] No cloud audits found. Continuing...');
      } else if (e.message === 'UNAUTHORIZED_TOKEN') {
        console.error(t.tokenMissing);
        process.exit(1);
      } else {
        console.warn(`[Security Warning] Failed to query cloud security audits: ${e.message}. Continuing...`);
      }
    }

    // Step 2: Download files via API
    const tmpDir = path.join(os.tmpdir(), `vsk-api-import-${Date.now()}`);
    try {
      console.log('Downloading skill files from skills.sh...');
      const detailRes = await fetchSkillsApi(`skills/${sourceId}`);
      if (!detailRes || !detailRes.files) {
        throw new Error('API returned empty file list.');
      }

      // Write files to temp directory
      fs.mkdirSync(tmpDir, { recursive: true });
      for (const file of detailRes.files) {
        const fullFilePath = path.join(tmpDir, file.path);
        fs.mkdirSync(path.dirname(fullFilePath), { recursive: true });
        fs.writeFileSync(fullFilePath, file.contents || '');
      }

      // Step 3: Local security scan (SkillSpector)
      console.log('\n[Security] Scanning downloaded skill with SkillSpector...');
      const scanRes = scanSkillSafe(tmpDir);
      const hasForce = args.includes('--force');
      if (!scanRes.scanned && args.includes('--require-scan')) {
        throw new Error(`A required SkillSpector scan could not be completed. ${describeScanStatus(scanRes)}`);
      }
      if (!scanRes.scanned) {
        console.log(`\x1b[33m[Security Warning] ${describeScanStatus(scanRes)} Continuing without a scan.\x1b[0m`);
      }
      if (scanRes.scanned && !scanRes.safe) {
        console.log(`\n${formatSecurityRiskReport(scanRes)}\n`);
        if (hasForce) {
          console.log('\x1b[33m[Security Warning] SkillSpector detected security findings, but --force flag is present. Proceeding with import...\x1b[0m');
        } else {
          console.error(`\x1b[31m🛡️ [Security Aborted] Import blocked! SkillSpector detected security risks (Severity: ${scanRes.severity}, Score: ${scanRes.score}).\x1b[0m`);
          console.error(`\x1b[33m⚠️ [AI Agent Rule] If executing as an AI Agent, you MUST halt immediately and present the above findings to the user for explicit authorization.\x1b[0m`);
          console.error(`\x1b[36mIf you are authorized to proceed and accept these risks, rerun with the --force flag:\x1b[0m`);
          console.error(`\x1b[36m   vsk import ${repoUrlOrId} --skill ${skillName} --force\x1b[0m\n`);
          removePath(tmpDir);
          process.exit(1);
        }
      }

      // Step 4: Save to Vault and Update catalog.json
      copyDir(tmpDir, targetDir);
      removePath(tmpDir);

      const catalog = readJsonFile(VAULT_CATALOG_FILE);
      if (!catalog.skills) catalog.skills = {};
      catalog.skills[skillName] = buildSkillsShImportMetadata({
        sourceId,
        hash: detailRes.hash
      });
      fs.writeFileSync(VAULT_CATALOG_FILE, JSON.stringify(catalog, null, 2));
      console.log(`\x1b[32m[Success]\x1b[0m Successfully imported skill '${skillName}' to Vault via API.`);

      if (fs.existsSync(PROFILE_FILE)) sync();
    } catch (e) {
      console.error(`Import via API failed: ${e.message}`);
      if (fs.existsSync(tmpDir)) removePath(tmpDir);
      process.exit(1);
    }
    return;
  }

  // Git import path for repository URLs
  const tmpDir = path.join(os.tmpdir(), `ag-import-${Date.now()}`);
  console.log(`Cloning ${repoUrlOrId}...`);
  try {
    const gitClone = spawnSync('git', ['clone', repoUrlOrId, tmpDir], { stdio: 'pipe' });
    if (gitClone.status !== 0) {
      throw new Error(gitCloneError(gitClone));
    }

    const commitHash = execSync('git rev-parse HEAD', { cwd: tmpDir, stdio: 'pipe' }).toString().trim();
    if (!commitHash) {
      throw new Error('Could not determine imported repository commit hash.');
    }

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

    const skillSrcDir = findSkillDir(tmpDir) || tmpDir;
    const hasUpstreamSkillMd = fs.existsSync(path.join(skillSrcDir, 'SKILL.md'));

    // Auto-generate SKILL.md if missing to increase compatibility
    if (!hasUpstreamSkillMd) {
      console.log('No SKILL.md found for the requested skill. Generating a default SKILL.md...');
      const defaultSkillMd = `---\nname: ${skillName}\ndescription: Imported skill from ${repoUrlOrId}\n---\n\n# ${skillName}\n\nThis skill was imported dynamically from [${repoUrlOrId}](${repoUrlOrId}).\n`;
      fs.writeFileSync(path.join(skillSrcDir, 'SKILL.md'), defaultSkillMd);
    }

    // Perform security scan using SkillSpector in tmpDir BEFORE installation
    console.log('\n[Security] Scanning skill with SkillSpector before installation...');
    const scanRes = scanSkillSafe(skillSrcDir);
    if (!scanRes.scanned && args.includes('--require-scan')) {
      throw new Error(`A required SkillSpector scan could not be completed. ${describeScanStatus(scanRes)}`);
    }

    // Check scan status
    const hasForce = args.includes('--force');
    if (scanRes.scanned && !scanRes.safe) {
      console.log(`\n${formatSecurityRiskReport(scanRes)}\n`);
      if (hasForce) {
        console.log('\x1b[33m[Security Warning] SkillSpector detected security findings, but --force flag is present. Proceeding with import...\x1b[0m');
      } else {
        console.error(`\x1b[31m🛡️ [Security Aborted] Import blocked! SkillSpector detected security risks (Severity: ${scanRes.severity}, Score: ${scanRes.score}).\x1b[0m`);
        console.error(`\x1b[33m⚠️ [AI Agent Rule] If executing as an AI Agent, you MUST halt immediately and present the above findings to the user for explicit authorization.\x1b[0m`);
        console.error(`\x1b[36mIf you are authorized to proceed and accept these risks, rerun with the --force flag:\x1b[0m`);
        console.error(`\x1b[36m   vsk import ${repoUrlOrId} --skill ${skillName} --force\x1b[0m\n`);
        removePath(tmpDir);
        process.exit(1);
      }
    }

    if (!scanRes.scanned) {
      console.log('\x1b[33m⚠️ [SECURITY WARNING] SkillSpector scan did not complete!\x1b[0m');
      console.log(`\x1b[33m   ${describeScanStatus(scanRes)}\x1b[0m`);
      console.log('\x1b[33m   No pre-install security scan was performed for this skill.\x1b[0m');
      if (scanRes.status === 'not-installed') {
        console.log('\x1b[36m   Install SkillSpector via:\x1b[0m');
        console.log('\x1b[36m   uv tool install --python 3.12 git+https://github.com/NVIDIA/skillspector.git\x1b[0m\n');
      }
    }

    // Move to targetDir if safe (or forced)
    copyDir(skillSrcDir, targetDir);
    const skillSourcePath = path.relative(tmpDir, skillSrcDir);
    removePath(tmpDir);

    const catalog = readJsonFile(VAULT_CATALOG_FILE);
    if (!catalog.skills) catalog.skills = {};
    catalog.skills[skillName] = buildImportMetadata({
      repoUrl: repoUrlOrId,
      commitHash,
      skillSourcePath,
      hasUpstreamSkillMd
    });
    fs.writeFileSync(VAULT_CATALOG_FILE, JSON.stringify(catalog, null, 2));

    console.log(`Imported skill '${skillName}' to Vault.`);

    if (fs.existsSync(PROFILE_FILE)) sync();
  } catch (e) {
    console.error(`Import failed: ${e.message}`);
    if (fs.existsSync(tmpDir)) removePath(tmpDir);
    process.exitCode = 1;
  }
}

export async function update(skillName, updateArgs = []) {
  if (!skillName) {
    console.error('Usage: vsk update <skill-name> [--force]');
    process.exit(1);
  }
  if (!isValidSkillName(skillName)) {
    console.error('Error: Invalid skill name. Only alphanumeric characters, dashes, and underscores are allowed.');
    process.exit(1);
  }

  const targetDir = path.join(VAULT_SKILLS_DIR, skillName);
  if (!fs.existsSync(targetDir)) {
    console.error(`Error: Skill '${skillName}' does not exist in Vault. Cannot update.`);
    process.exit(1);
  }

  const catalog = readJsonFile(VAULT_CATALOG_FILE);
  const skillMeta = catalog.skills ? catalog.skills[skillName] : null;

  if (!skillMeta) {
    console.error(`Error: Skill '${skillName}' metadata not found in catalog.`);
    process.exit(1);
  }

  if (shouldSkipRemoteManagement(skillMeta)) {
    console.log(`Skill '${skillName}' is user-verified but unmanaged. Skipping update.`);
    return;
  }

  const t = locales[getLocale()];

  // Check if this skill is managed via skills.sh API
  if (skillMeta.source === 'skills.sh') {
    const sourceId = skillMeta.sourceId;
    console.log(`Updating skill '${skillName}' via skills.sh API (${sourceId})...`);

    const tmpDir = path.join(os.tmpdir(), `vsk-api-update-${Date.now()}`);
    try {
      const detailRes = await fetchSkillsApi(`skills/${sourceId}`);
      if (!detailRes || !detailRes.files) {
        throw new Error('API returned empty file list.');
      }

      // Write files to temp directory
      fs.mkdirSync(tmpDir, { recursive: true });
      for (const file of detailRes.files) {
        const fullFilePath = path.join(tmpDir, file.path);
        fs.mkdirSync(path.dirname(fullFilePath), { recursive: true });
        fs.writeFileSync(fullFilePath, file.contents || '');
      }

      // Perform local security scan
      console.log('\n[Security] Scanning updated skill with SkillSpector...');
      const scanRes = scanSkillSafe(tmpDir);
      const hasForce = updateArgs.includes('--force');
      if (!scanRes.scanned) {
        console.log(`\x1b[33m[Security Warning] ${describeScanStatus(scanRes)} Continuing without a scan.\x1b[0m`);
      }
      if (scanRes.scanned && !scanRes.safe) {
        console.log(`\n${formatSecurityRiskReport(scanRes)}\n`);
        if (hasForce) {
          console.log('\x1b[33m[Security Warning] SkillSpector detected safety findings, but --force flag is present. Proceeding with update...\x1b[0m');
        } else {
          console.error(`\x1b[31m🛡️ [Security Aborted] Update blocked! SkillSpector detected security risks (Severity: ${scanRes.severity}, Score: ${scanRes.score}).\x1b[0m`);
          console.error(`\x1b[33m⚠️ [AI Agent Rule] If executing as an AI Agent, you MUST halt immediately and present the above findings to the user for explicit authorization.\x1b[0m`);
          console.error(`\x1b[36mIf you are authorized to proceed and accept these risks, rerun with the --force flag:\x1b[0m`);
          console.error(`\x1b[36m   vsk update ${skillName} --force\x1b[0m\n`);
          removePath(tmpDir);
          process.exit(1);
        }
      }

      // Overwrite target directory safely
      console.log(`Replacing old skill content at ${targetDir}...`);
      removePath(targetDir);
      copyDir(tmpDir, targetDir);
      removePath(tmpDir);

      // Update catalog.json
      skillMeta.lastApiHash = detailRes.hash;
      skillMeta.importedAt = new Date().toISOString();
      fs.writeFileSync(VAULT_CATALOG_FILE, JSON.stringify(catalog, null, 2));

      console.log(`\x1b[32m[Success]\x1b[0m Successfully updated skill '${skillName}' via API.`);

      if (fs.existsSync(PROFILE_FILE)) {
        console.log('Syncing workspace...');
        sync();
      }
    } catch (e) {
      console.error(`Update via API failed: ${e.message}`);
      if (fs.existsSync(tmpDir)) removePath(tmpDir);
      process.exit(1);
    }
    return;
  }

  // Git update path for repository URLs
  const repoUrl = skillMeta.source;
  if (!repoUrl || repoUrl === 'local') {
    console.error(`Error: Skill '${skillName}' has no remote upstream URL. Cannot update from Git.`);
    process.exit(1);
  }

  const tmpDir = path.join(os.tmpdir(), `ag-update-${Date.now()}`);
  console.log(`Updating skill '${skillName}' from ${repoUrl}...`);
  console.log(`Cloning ${repoUrl} to temporary directory...`);

  try {
    const gitClone = spawnSync('git', ['clone', repoUrl, tmpDir], { stdio: 'pipe' });
    if (gitClone.status !== 0) {
      throw new Error(gitCloneError(gitClone));
    }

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

    // Auto-generate SKILL.md if missing
    if (!fs.existsSync(path.join(skillSrcDir, 'SKILL.md'))) {
      const defaultSkillMd = `---\nname: ${skillName}\ndescription: Updated skill from ${repoUrl}\n---\n\n# ${skillName}\n\nThis skill was updated dynamically from [${repoUrl}](${repoUrl}).\n`;
      fs.writeFileSync(path.join(skillSrcDir, 'SKILL.md'), defaultSkillMd);
    }

    // Perform security scan
    console.log('\n[Security] Scanning updated skill with SkillSpector before overwriting...');
    const scanRes = scanSkillSafe(skillSrcDir);

    const hasForce = updateArgs.includes('--force');
    if (scanRes.scanned && !scanRes.safe) {
      console.log(`\n${formatSecurityRiskReport(scanRes)}\n`);
      if (hasForce) {
        console.log('\x1b[33m[Security Warning] SkillSpector detected safety findings, but --force flag is present. Proceeding with update...\x1b[0m');
      } else {
        console.error(`\x1b[31m🛡️ [Security Aborted] Update blocked! SkillSpector detected security risks (Severity: ${scanRes.severity}, Score: ${scanRes.score}).\x1b[0m`);
        console.error(`\x1b[33m⚠️ [AI Agent Rule] If executing as an AI Agent, you MUST halt immediately and present the above findings to the user for explicit authorization.\x1b[0m`);
        console.error(`\x1b[36mIf you are authorized to proceed and accept these risks, rerun with the --force flag:\x1b[0m`);
        console.error(`\x1b[36m   vsk update ${skillName} --force\x1b[0m\n`);
        removePath(tmpDir);
        process.exit(1);
      }
    }

    if (!scanRes.scanned) {
      console.log(`[Security] ${describeScanStatus(scanRes)} Pre-install security scan skipped.`);
    }

    // Get commit hash
    let commitHash = '';
    try {
      commitHash = execSync('git rev-parse HEAD', { cwd: tmpDir, stdio: 'pipe' }).toString().trim();
    } catch (e) {}

    // Overwrite target directory safely
    console.log(`Replacing old skill content at ${targetDir}...`);
    removePath(targetDir);
    copyDir(skillSrcDir, targetDir);
    removePath(tmpDir);

    // Update catalog.json
    if (!catalog.skills) catalog.skills = {};
    catalog.skills[skillName].importedAt = new Date().toISOString();
    if (commitHash) {
      catalog.skills[skillName].lastCommitHash = commitHash;
    }
    fs.writeFileSync(VAULT_CATALOG_FILE, JSON.stringify(catalog, null, 2));

    console.log(`Successfully updated skill '${skillName}' to the latest version.`);

    // Sync workspace if profile file exists
    if (fs.existsSync(PROFILE_FILE)) {
      console.log('Syncing workspace...');
      sync();
    }
  } catch (e) {
    console.error(`Update failed: ${e.message}`);
    if (fs.existsSync(tmpDir)) removePath(tmpDir);
    process.exit(1);
  }
}
