import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getVaultCandidateStatus,
  normalizeSkillsShCandidate
} from '../utils/recommendations.mjs';

function makeVault() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vsk-recommendations-'));
  const skills = path.join(root, 'skills');
  fs.mkdirSync(skills, { recursive: true });
  return { root, skills };
}

test('Vault candidate state requires both managed files and an exact source', () => {
  const vault = makeVault();
  try {
    fs.mkdirSync(path.join(vault.skills, 'example-skill'));
    const catalog = {
      skills: {
        'example-skill': {
          source: 'skills.sh',
          sourceId: 'owner/repo/example-skill'
        }
      }
    };

    assert.equal(getVaultCandidateStatus({
      skillName: 'example-skill',
      sourceReference: 'owner/repo/example-skill',
      catalog,
      vaultSkillsDir: vault.skills
    }).state, 'installed');

    assert.equal(getVaultCandidateStatus({
      skillName: 'example-skill',
      sourceReference: 'other/repo/example-skill',
      catalog,
      vaultSkillsDir: vault.skills
    }).state, 'source-conflict');
  } finally {
    fs.rmSync(vault.root, { recursive: true, force: true });
  }
});

test('Vault candidate state distinguishes unmanaged folders and missing files', () => {
  const vault = makeVault();
  try {
    fs.mkdirSync(path.join(vault.skills, 'unmanaged'));
    assert.equal(getVaultCandidateStatus({
      skillName: 'unmanaged',
      sourceReference: 'owner/repo/unmanaged',
      catalog: { skills: {} },
      vaultSkillsDir: vault.skills
    }).state, 'unmanaged-directory');

    assert.equal(getVaultCandidateStatus({
      skillName: 'missing',
      sourceReference: 'owner/repo/missing',
      catalog: {
        skills: {
          missing: { source: 'skills.sh', sourceId: 'owner/repo/missing' }
        }
      },
      vaultSkillsDir: vault.skills
    }).state, 'catalog-missing-files');
  } finally {
    fs.rmSync(vault.root, { recursive: true, force: true });
  }
});

test('skills.sh candidates preserve source and download URLs', () => {
  const vault = makeVault();
  try {
    const candidate = normalizeSkillsShCandidate({
      id: 'owner/repo/example-skill',
      slug: 'example-skill',
      description: 'Example',
      installs: 12
    }, {
      catalog: { skills: {} },
      vaultSkillsDir: vault.skills,
      reason: 'Matches confirmed needs.'
    });

    assert.equal(candidate.source, 'skills.sh');
    assert.equal(candidate.sourceUrl, 'https://skills.sh/owner/repo/example-skill');
    assert.equal(
      candidate.downloadUrl,
      'https://skills.sh/api/v1/skills/owner/repo/example-skill'
    );
    assert.equal(candidate.vaultStatus, 'available');
  } finally {
    fs.rmSync(vault.root, { recursive: true, force: true });
  }
});
