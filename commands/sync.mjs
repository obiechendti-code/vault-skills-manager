import fs from 'fs';
import path from 'path';
import { copyDir, removePath } from '../utils/fs.mjs';
import {
  PROFILE_FILE, VAULT_CATALOG_FILE, VAULT_SKILLS_DIR,
  WORKSPACE_DIR, getWorkspaceSkillsDir, getStateFile, hashObject, readJsonFile, isValidSkillName
} from '../vsk.mjs';
import { commands } from './index.mjs';

export function sync(quiet = false) {
  if (!fs.existsSync(PROFILE_FILE)) {
    console.error('Error: No profile found. Run "vsk init" first.');
    process.exit(1);
  }

  const profileData = readJsonFile(PROFILE_FILE);
  const vaultCatalog = readJsonFile(VAULT_CATALOG_FILE);
  const stateFile = getStateFile();

  const profileHash = hashObject(profileData);
  const vaultHash = hashObject(vaultCatalog);

  let state = {};
  if (fs.existsSync(stateFile)) {
    state = readJsonFile(stateFile);
    if (state.profileHash === profileHash && state.vaultHash === vaultHash) {
      const selectedCount = Array.isArray(profileData.skills)
        ? profileData.skills.filter(isValidSkillName).length
        : 0;
      const activeCount = Array.isArray(state.activeSkills) ? state.activeSkills.length : 0;
      if (activeCount < selectedCount) {
        if (!quiet) {
          console.error(`No changes. Sync remains incomplete: ${activeCount} of ${selectedCount} selected skills active.`);
        }
        process.exitCode = 1;
      } else if (!quiet) {
        console.log('No changes. Skills already synced.');
      }
      return;
    }
  }

  const workspaceSkillsDir = getWorkspaceSkillsDir();
  if (!fs.existsSync(workspaceSkillsDir)) {
    fs.mkdirSync(workspaceSkillsDir, { recursive: true });
  }

  // Identify stale links and preserve unmanaged physical folders.
  const activeSkills = [];
  if (!profileData.skills || !Array.isArray(profileData.skills)) {
    profileData.skills = [];
  }

  const previouslyActive = state.activeSkills || [];

  // Ensure we don't delete real folders accidentally if they were placed manually
  const currentItems = fs.readdirSync(workspaceSkillsDir);
  currentItems.forEach(item => {
    const itemPath = path.join(workspaceSkillsDir, item);
    try {
      const stats = fs.lstatSync(itemPath);
      if (!profileData.skills.includes(item)) {
        const isJunctionOrSymlink = stats.isSymbolicLink();
        if (isJunctionOrSymlink) {
          removePath(itemPath);
          if (!quiet) console.log(`Pruned old skill symlink: ${item}`);
        } else if (!quiet) {
          const kind = stats.isDirectory() ? 'folder' : 'file';
          console.warn(`Preserved unmanaged skill ${kind}: ${item}`);
        }
      }
    } catch (e) {
      // ignore
    }
  });

  profileData.skills.forEach(skill => {
    if (!isValidSkillName(skill)) {
      console.warn(`Warning: Invalid skill name '${skill}' in profile. Skipping.`);
      return;
    }

    const vaultSkillPath = path.join(VAULT_SKILLS_DIR, skill);
    const targetSkillPath = path.join(workspaceSkillsDir, skill);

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

    const isCopyMode = profileData.mode === 'copy';

    if (fs.existsSync(targetSkillPath)) {
      const stats = fs.lstatSync(targetSkillPath);
      if (isCopyMode) {
        try {
          if (stats.isSymbolicLink() || stats.isDirectory()) {
            removePath(targetSkillPath);
          }
          copyDir(vaultSkillPath, targetSkillPath);
          activeSkills.push(skill);
          if (!quiet) console.log(`Copied skill (updated): ${skill}`);
        } catch (e) {
          console.error(`Failed to copy skill ${skill}: ${e.message}`);
        }
      } else {
        if (stats.isSymbolicLink()) {
          activeSkills.push(skill); // already linked correctly ideally
        } else {
          console.warn(`Warning: Directory ${targetSkillPath} exists and is not a symlink. Skipping to avoid overwrite.`);
        }
      }
    } else {
      try {
        if (isCopyMode) {
          copyDir(vaultSkillPath, targetSkillPath);
          activeSkills.push(skill);
          if (!quiet) console.log(`Copied skill: ${skill}`);
        } else {
          fs.symlinkSync(vaultSkillPath, targetSkillPath, 'junction'); // use junction on windows for directories
          activeSkills.push(skill);
          if (!quiet) console.log(`Linked skill: ${skill}`);
        }
      } catch (e) {
        console.error(`Failed to link skill ${skill}: ${e.message}`);
      }
    }
  });

  const newState = {
    profileHash,
    vaultHash,
    activeSkills,
    workspaceSkillsDir: path.relative(WORKSPACE_DIR, workspaceSkillsDir).replace(/\\/g, '/'),
    lastSyncedAt: new Date().toISOString()
  };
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

export function prune() {
  // Already handled gracefully inside sync if profile is empty,
  // but standalone could clean ALL symlinks in workspace
  const workspaceSkillsDir = getWorkspaceSkillsDir();
  if (!fs.existsSync(workspaceSkillsDir)) return;
  const currentItems = fs.readdirSync(workspaceSkillsDir);
  let removed = 0;
  currentItems.forEach(item => {
    const itemPath = path.join(workspaceSkillsDir, item);
    try {
      if (fs.lstatSync(itemPath).isSymbolicLink()) {
        fs.unlinkSync(itemPath);
        removed++;
      }
    } catch (e) {}
  });
  console.log(`Pruned ${removed} symlinks.`);
  const stateFile = getStateFile();
  if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
}

export function watch() {
  console.log('Watching for profile and vault changes...');
  let timeout;
  const triggerSync = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      console.log('Change detected, syncing...');
      commands.sync();
    }, 500);
  };

  if (fs.existsSync(PROFILE_FILE)) fs.watch(PROFILE_FILE, triggerSync);
  fs.watch(VAULT_CATALOG_FILE, triggerSync);
}
