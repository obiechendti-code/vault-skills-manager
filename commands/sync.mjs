import fs from 'fs';
import path from 'path';
import { copyDir, removePath } from '../utils/fs.mjs';
import {
  PROFILE_FILE, VAULT_CATALOG_FILE, VAULT_SKILLS_DIR,
  WORKSPACE_DIR, getWorkspaceSkillsDir, getStateFile,
  resolveTargets, isVaultManagedLink, reportMissingProfile, comparableRealPath
} from '../utils/config.mjs';
import { hashObject, isValidSkillName, readJsonFile } from '../utils/data.mjs';

function relDir(dir) {
  return path.relative(WORKSPACE_DIR, dir).replace(/\\/g, '/');
}

// Remove vault-managed links from `dir`. When `keep` is given, entries named in it are left alone.
// Returns the number of removed links. Foreign links and physical entries are preserved.
// In dryRun mode nothing is removed; the links that would be pruned are counted and reported.
function pruneManagedLinks(dir, { keep = null, quiet = false, announce = null, warnPhysical = true, dryRun = false } = {}) {
  let removed = 0;
  if (!fs.existsSync(dir)) return removed;
  for (const item of fs.readdirSync(dir)) {
    if (keep && keep.includes(item)) continue;
    const itemPath = path.join(dir, item);
    try {
      const stats = fs.lstatSync(itemPath);
      if (stats.isSymbolicLink() && isVaultManagedLink(itemPath)) {
        if (dryRun) {
          console.log(`[dry-run] would prune: ${relDir(itemPath)}`);
        } else {
          removePath(itemPath);
        }
        removed++;
        if (!dryRun && !quiet && announce) console.log(announce(item));
      } else if (!quiet && (warnPhysical || stats.isSymbolicLink())) {
        const kind = stats.isSymbolicLink() ? 'link outside Vault' : (stats.isDirectory() ? 'folder' : 'file');
        console.warn(`Preserved unmanaged skill ${kind}: ${item}`);
      }
    } catch (e) {
      // ignore
    }
  }
  return removed;
}

function readState(stateFile) {
  try {
    const state = readJsonFile(stateFile);
    return state && typeof state === 'object' ? state : {};
  } catch {
    return {};
  }
}

// Compare a link in a target dir against the Vault copy of the skill.
// 'ok' = resolves to the Vault skill; 'dangling' = target missing; 'relink' = vault-managed link
// pointing at a different skill; 'outside' = link to somewhere outside the Vault.
function classifyLink(linkPath, vaultSkillPath) {
  const linkReal = comparableRealPath(linkPath);
  if (linkReal === null) return 'dangling';
  if (linkReal === comparableRealPath(vaultSkillPath)) return 'ok';
  return isVaultManagedLink(linkPath) ? 'relink' : 'outside';
}

// True only when the previous sync is still fully intact on disk.
function isStateIntact(state, profileData) {
  const selectedCount = Array.isArray(profileData.skills)
    ? profileData.skills.filter(isValidSkillName).length
    : 0;
  const activeCount = Array.isArray(state.activeSkills) ? state.activeSkills.length : 0;
  if (activeCount < selectedCount) return false;
  if (!state.targets || typeof state.targets !== 'object') return false;
  const isCopyMode = profileData.mode === 'copy';
  for (const info of Object.values(state.targets)) {
    if (!info || typeof info.dir !== 'string' || !Array.isArray(info.activeSkills)) return false;
    const dir = path.resolve(WORKSPACE_DIR, info.dir);
    for (const skill of info.activeSkills) {
      if (!isValidSkillName(skill)) return false;
      const targetSkillPath = path.join(dir, skill);
      if (isCopyMode) {
        if (!fs.existsSync(targetSkillPath)) return false;
      } else {
        let isLink = false;
        try { isLink = fs.lstatSync(targetSkillPath).isSymbolicLink(); } catch { return false; }
        if (!isLink) return false;
        const linkReal = comparableRealPath(targetSkillPath);
        if (linkReal === null || linkReal !== comparableRealPath(path.join(VAULT_SKILLS_DIR, skill))) return false;
      }
    }
  }
  return true;
}

export function sync(quiet = false, { dryRun = false } = {}) {
  if (!fs.existsSync(PROFILE_FILE)) reportMissingProfile();
  const say = msg => { if (dryRun) console.log(`[dry-run] ${msg}`); };

  const profileData = readJsonFile(PROFILE_FILE);
  const vaultCatalog = readJsonFile(VAULT_CATALOG_FILE);
  const stateFile = getStateFile();

  const profileHash = hashObject(profileData);
  const vaultHash = hashObject(vaultCatalog);

  let state = {};
  if (fs.existsSync(stateFile)) {
    state = readJsonFile(stateFile);
    if (!dryRun && state.profileHash === profileHash && state.vaultHash === vaultHash &&
        isStateIntact(state, profileData)) {
      if (!quiet) console.log('No changes. Skills already synced.');
      return;
    }
  }

  if (!profileData.skills || !Array.isArray(profileData.skills)) {
    profileData.skills = [];
  }

  const targets = resolveTargets(profileData);
  const targetKeys = targets.map(t => t.key);

  // Clean up targets that were synced before but are no longer in the profile.
  const previousTargets = state.targets && typeof state.targets === 'object' ? state.targets : {};
  for (const [key, info] of Object.entries(previousTargets)) {
    if (targetKeys.includes(key) || !info || typeof info.dir !== 'string') continue;
    const oldDir = path.resolve(WORKSPACE_DIR, info.dir);
    const rel = path.relative(WORKSPACE_DIR, oldDir);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) continue;
    const removed = pruneManagedLinks(oldDir, { quiet: true, dryRun });
    if (dryRun) say(`Target '${key}' removed from profile: would prune ${removed} vault link(s) in ${info.dir}`);
    else if (!quiet) console.log(`Target '${key}' removed from profile: pruned ${removed} vault link(s) in ${info.dir}`);
  }

  // Validate selected skills once (warnings are target-independent).
  const isCopyMode = profileData.mode === 'copy';
  const validSkills = [];
  profileData.skills.forEach(skill => {
    if (!isValidSkillName(skill)) {
      console.warn(`Warning: Invalid skill name '${skill}' in profile. Skipping.`);
      return;
    }
    const vaultSkillPath = path.join(VAULT_SKILLS_DIR, skill);
    if (!vaultCatalog.skills?.[skill]) {
      console.warn(`Warning: Skill '${skill}' is not registered in catalog.json. Import it from a reviewed source first.`);
      return;
    }
    if (!fs.existsSync(vaultSkillPath)) {
      console.warn(`Warning: Skill '${skill}' not found in Vault. Please import it first.`);
      return;
    }
    if (!fs.existsSync(path.join(vaultSkillPath, 'SKILL.md'))) {
      console.warn(`Warning: Skill '${skill}' does not have a SKILL.md. Skipping.`);
      return;
    }
    validSkills.push(skill);
  });

  const targetState = {};
  for (const target of targets) {
    const dir = target.dir;
    if (!dryRun && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const targetActive = [];

    // Prune stale vault links; preserve unmanaged folders and foreign links.
    pruneManagedLinks(dir, {
      keep: profileData.skills,
      quiet,
      announce: item => `Pruned old skill symlink: ${item}`,
      dryRun
    });

    validSkills.forEach(skill => {
      const vaultSkillPath = path.join(VAULT_SKILLS_DIR, skill);
      const targetSkillPath = path.join(dir, skill);
      const label = `${skill} [${target.key}]`;

      if (fs.existsSync(targetSkillPath) || isDanglingLink(targetSkillPath)) {
        const stats = fs.lstatSync(targetSkillPath);
        if (isCopyMode) {
          if (dryRun) {
            say(`would copy (update): ${label}`);
            targetActive.push(skill);
            return;
          }
          try {
            if (stats.isSymbolicLink() || stats.isDirectory()) {
              removePath(targetSkillPath);
            }
            copyDir(vaultSkillPath, targetSkillPath);
            targetActive.push(skill);
            if (!quiet) console.log(`Copied skill (updated): ${label}`);
          } catch (e) {
            console.error(`Failed to copy skill ${skill} into ${dir}: ${e.message}`);
          }
        } else if (stats.isSymbolicLink()) {
          const kind = classifyLink(targetSkillPath, vaultSkillPath);
          if (kind === 'ok') {
            targetActive.push(skill);
          } else if (kind === 'outside') {
            if (dryRun) say(`would skip (link outside Vault): ${label}`);
            else console.warn(`Warning: ${targetSkillPath} is a link outside the Vault. Skipping to avoid overwrite.`);
          } else if (dryRun) {
            say(`would relink: ${label}`);
            targetActive.push(skill);
          } else {
            try {
              removePath(targetSkillPath);
              fs.symlinkSync(vaultSkillPath, targetSkillPath, 'junction');
              targetActive.push(skill);
              if (!quiet) console.log(`Relinked skill: ${label}`);
            } catch (e) {
              console.error(`Failed to relink skill ${skill} into ${dir}: ${e.message}`);
            }
          }
        } else if (dryRun) {
          say(`would skip (physical folder): ${label}`);
        } else {
          console.warn(`Warning: Directory ${targetSkillPath} exists and is not a symlink. Skipping to avoid overwrite.`);
          console.warn(`  Move it aside with: vsk quarantine ${targetSkillPath} --reason "<text>"  then rerun: vsk sync`);
        }
      } else if (dryRun) {
        say(`would ${isCopyMode ? 'copy' : 'link'}: ${label}`);
        targetActive.push(skill);
      } else {
        try {
          if (isCopyMode) {
            copyDir(vaultSkillPath, targetSkillPath);
            targetActive.push(skill);
            if (!quiet) console.log(`Copied skill: ${label}`);
          } else {
            fs.symlinkSync(vaultSkillPath, targetSkillPath, 'junction'); // use junction on windows for directories
            targetActive.push(skill);
            if (!quiet) console.log(`Linked skill: ${label}`);
          }
        } catch (e) {
          console.error(`Failed to link skill ${skill} into ${dir}: ${e.message}`);
        }
      }
    });

    targetState[target.key] = { dir: relDir(dir), activeSkills: targetActive };
  }

  // A skill is active only when it is active in every target.
  const activeSkills = validSkills.filter(skill =>
    targets.every(t => targetState[t.key].activeSkills.includes(skill))
  );

  if (dryRun) {
    const selected = profileData.skills.filter(isValidSkillName).length;
    say(`${activeSkills.length} of ${selected} selected skills would be active.`);
    if (activeSkills.length < selected) process.exitCode = 1;
    return;
  }

  const agentTarget = targets.find(t => t.key === 'agent');
  const newState = {
    profileHash,
    vaultHash,
    activeSkills,
    workspaceSkillsDir: relDir(agentTarget ? agentTarget.dir : getWorkspaceSkillsDir()),
    targets: targetState,
    lastSyncedAt: new Date().toISOString()
  };
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(newState, null, 2));
  const selectedCount = profileData.skills.filter(isValidSkillName).length;
  const syncIncomplete = activeSkills.length < selectedCount;
  if (syncIncomplete) process.exitCode = 1;
  if (!quiet) {
    if (profileData.skills.length === 0) {
      console.log('Profile ready. No skills selected; 0 active by choice.');
    } else if (syncIncomplete) {
      console.error(
        `Sync incomplete. ${activeSkills.length} of ${selectedCount} selected skills are active. ` +
        'Review the warnings above.'
      );
    } else {
      console.log(`Sync complete. ${activeSkills.length} of ${selectedCount} selected skills active.`);
    }
  }
}

function isDanglingLink(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

export function prune() {
  // Standalone cleanup: remove vault-managed links from every known target dir.
  const dirs = new Map();
  const addDir = dir => dirs.set(process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir), dir);

  if (fs.existsSync(PROFILE_FILE)) {
    try {
      resolveTargets(readJsonFile(PROFILE_FILE), { quiet: true }).forEach(t => addDir(t.dir));
    } catch {}
  }
  const stateFile = getStateFile();
  if (fs.existsSync(stateFile)) {
    const state = readState(stateFile);
    for (const info of Object.values(state.targets && typeof state.targets === 'object' ? state.targets : {})) {
      if (!info || typeof info.dir !== 'string') continue;
      const dir = path.resolve(WORKSPACE_DIR, info.dir);
      const rel = path.relative(WORKSPACE_DIR, dir);
      if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      addDir(dir);
    }
  }
  addDir(getWorkspaceSkillsDir());

  let removed = 0;
  for (const dir of dirs.values()) {
    removed += pruneManagedLinks(dir, { warnPhysical: false });
  }
  console.log(`Pruned ${removed} symlinks.`);
  if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
}
export function watch() {
  console.log('Watching for profile and vault changes...');
  let timeout;
  const triggerSync = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      console.log('Change detected, syncing...');
      sync();
    }, 500);
  };

  if (fs.existsSync(PROFILE_FILE)) fs.watch(PROFILE_FILE, triggerSync);
  fs.watch(VAULT_CATALOG_FILE, triggerSync);
}
