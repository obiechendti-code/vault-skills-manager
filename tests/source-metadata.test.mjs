import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImportMetadata,
  buildSkillsShImportMetadata,
  buildUserVerifiedUnmanagedMetadata,
  canonicalizeGitSource,
  normalizeImportSource,
  sourceMatchesImport,
  shouldSkipRemoteManagement
} from '../utils/source-metadata.mjs';

test('canonicalizes GitHub repository URLs to clone URLs', () => {
  assert.equal(
    canonicalizeGitSource('https://github.com/Fission-AI/openspec'),
    'https://github.com/Fission-AI/openspec.git'
  );
  assert.equal(
    canonicalizeGitSource('https://github.com/Fission-AI/openspec.git'),
    'https://github.com/Fission-AI/openspec.git'
  );
  assert.throws(
    () => canonicalizeGitSource('https://token@example.com/private/repo.git'),
    /must not contain embedded credentials/
  );
});

test('builds exact GitHub import metadata with source and commit hash', () => {
  const metadata = buildImportMetadata({
    repoUrl: 'https://github.com/Fission-AI/openspec',
    commitHash: 'abcdef1234567890',
    skillSourcePath: 'skills/openspec',
    hasUpstreamSkillMd: true,
    now: '2026-07-03T08:00:00.000Z'
  });

  assert.equal(metadata.source, 'https://github.com/Fission-AI/openspec.git');
  assert.equal(metadata.sourceType, 'github');
  assert.equal(metadata.sourceUrl, 'https://github.com/Fission-AI/openspec');
  assert.equal(metadata.downloadUrl, 'https://github.com/Fission-AI/openspec.git');
  assert.equal(metadata.lastCommitHash, 'abcdef1234567890');
  assert.equal(metadata.sourceVerifiedAt, '2026-07-03T08:00:00.000Z');
  assert.equal(metadata.sourceConfidence, 'exact');
  assert.equal(metadata.sourceEvidence, 'https://github.com/Fission-AI/openspec/tree/abcdef1234567890/skills/openspec');
});

test('builds traceable skills.sh import metadata', () => {
  const metadata = buildSkillsShImportMetadata({
    sourceId: 'owner/repo/example-skill',
    hash: 'api-hash',
    now: '2026-07-03T08:00:00.000Z'
  });

  assert.equal(metadata.source, 'skills.sh');
  assert.equal(metadata.sourceType, 'skills.sh');
  assert.equal(metadata.sourceId, 'owner/repo/example-skill');
  assert.equal(metadata.sourceUrl, 'https://skills.sh/owner/repo/example-skill');
  assert.equal(
    metadata.downloadUrl,
    'https://skills.sh/api/v1/skills/owner/repo/example-skill'
  );
  assert.equal(metadata.lastApiHash, 'api-hash');
});

test('normalizes and compares exact import sources', () => {
  const source = normalizeImportSource('owner/repo/example-skill');
  assert.equal(source.canonicalKey, 'skills.sh:owner/repo/example-skill');
  assert.equal(
    sourceMatchesImport(
      { source: 'skills.sh', sourceId: 'owner/repo/example-skill' },
      'owner/repo/example-skill'
    ),
    true
  );
  assert.equal(
    sourceMatchesImport(
      { source: 'skills.sh', sourceId: 'another/repo/example-skill' },
      'owner/repo/example-skill'
    ),
    false
  );
  assert.equal(
    sourceMatchesImport(
      { source: 'https://github.com/example/repo.git' },
      'https://github.com/example/repo'
    ),
    true
  );
});

test('marks generated placeholder imports as not exact', () => {
  const metadata = buildImportMetadata({
    repoUrl: 'https://github.com/example/no-skill-md.git',
    commitHash: '1234567890abcdef',
    skillSourcePath: '',
    hasUpstreamSkillMd: false,
    now: '2026-07-03T08:00:00.000Z'
  });

  assert.equal(metadata.sourceConfidence, 'generated-placeholder');
  assert.equal(metadata.sourceEvidence, 'https://github.com/example/no-skill-md/tree/1234567890abcdef');
});

test('builds user-verified unmanaged metadata for local skills', () => {
  const metadata = buildUserVerifiedUnmanagedMetadata({
    note: 'Reviewed local skill content',
    now: '2026-07-03T08:00:00.000Z'
  });

  assert.equal(metadata.source, 'user-verified-unmanaged');
  assert.equal(metadata.sourceType, 'local');
  assert.equal(metadata.sourceStatus, 'user-verified-unmanaged');
  assert.equal(metadata.updatePolicy, 'skip');
  assert.equal(metadata.userVerifiedAt, '2026-07-03T08:00:00.000Z');
  assert.equal(metadata.userVerifiedBy, 'user');
  assert.equal(metadata.userVerificationNote, 'Reviewed local skill content');
});

test('skips remote management for user-verified unmanaged skills', () => {
  assert.equal(
    shouldSkipRemoteManagement({ sourceStatus: 'user-verified-unmanaged' }),
    true
  );
  assert.equal(
    shouldSkipRemoteManagement({ updatePolicy: 'skip' }),
    true
  );
  assert.equal(
    shouldSkipRemoteManagement({ source: 'https://github.com/Fission-AI/openspec.git' }),
    false
  );
});
