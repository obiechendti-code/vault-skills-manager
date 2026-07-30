export function canonicalizeGitSource(repoUrl) {
  if (typeof repoUrl !== 'string') return '';
  const clean = repoUrl.trim().replace(/\/$/, '');
  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    const parsed = new URL(clean);
    if (parsed.username || parsed.password) {
      throw new Error('Source URLs must not contain embedded credentials.');
    }
  }
  const githubMatch = clean.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/);
  if (githubMatch) {
    return `https://github.com/${githubMatch[1]}/${githubMatch[2]}.git`;
  }
  return clean;
}

export const SKILLS_SH_ORIGIN = 'https://skills.sh';
export const SKILLS_SH_API_ORIGIN = `${SKILLS_SH_ORIGIN}/api/v1`;

export function getSourceType(repoUrl) {
  return canonicalizeGitSource(repoUrl).startsWith('https://github.com/') ? 'github' : 'git';
}

export function isSkillsShSourceId(value) {
  return typeof value === 'string' &&
    !value.startsWith('http://') &&
    !value.startsWith('https://') &&
    value.split('/').filter(Boolean).length >= 2;
}

export function buildSkillsShUrls(sourceId) {
  const normalizedId = String(sourceId || '').trim().replace(/^\/+|\/+$/g, '');
  return {
    source: 'skills.sh',
    sourceType: 'skills.sh',
    sourceId: normalizedId,
    sourceUrl: `${SKILLS_SH_ORIGIN}/${normalizedId}`,
    downloadUrl: `${SKILLS_SH_API_ORIGIN}/skills/${normalizedId}`
  };
}

export function normalizeImportSource(repoUrlOrId) {
  if (isSkillsShSourceId(repoUrlOrId)) {
    const urls = buildSkillsShUrls(repoUrlOrId);
    return {
      ...urls,
      canonicalKey: `skills.sh:${urls.sourceId}`
    };
  }

  const downloadUrl = canonicalizeGitSource(repoUrlOrId);
  const sourceType = getSourceType(downloadUrl);
  return {
    source: downloadUrl,
    sourceType,
    sourceUrl: sourceType === 'github' ? downloadUrl.replace(/\.git$/, '') : downloadUrl,
    downloadUrl,
    canonicalKey: `${sourceType}:${downloadUrl}`
  };
}

export function sourceMatchesImport(skillMeta, repoUrlOrId) {
  if (!skillMeta) return false;
  const requested = normalizeImportSource(repoUrlOrId);
  if (requested.sourceType === 'skills.sh') {
    return skillMeta.source === 'skills.sh' &&
      skillMeta.sourceId === requested.sourceId;
  }

  const recordedDownload = canonicalizeGitSource(skillMeta.downloadUrl || skillMeta.source);
  return recordedDownload === requested.downloadUrl;
}

export function buildImportMetadata({
  repoUrl,
  commitHash,
  skillSourcePath = '',
  hasUpstreamSkillMd = false,
  now = new Date().toISOString()
}) {
  const source = canonicalizeGitSource(repoUrl);
  const sourceType = getSourceType(repoUrl);
  const confidence = hasUpstreamSkillMd ? 'exact' : 'generated-placeholder';
  const metadata = {
    source,
    sourceType,
    sourceUrl: sourceType === 'github' ? source.replace(/\.git$/, '') : source,
    downloadUrl: source,
    importedAt: now,
    lastCommitHash: commitHash,
    sourceVerifiedAt: now,
    sourceConfidence: sourceType === 'github' ? confidence : 'imported'
  };

  if (sourceType === 'github') {
    const repoWebUrl = source.replace(/\.git$/, '');
    const normalizedPath = skillSourcePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    metadata.sourceEvidence = normalizedPath
      ? `${repoWebUrl}/tree/${commitHash}/${normalizedPath}`
      : `${repoWebUrl}/tree/${commitHash}`;
  } else {
    metadata.sourceEvidence = source;
  }

  return metadata;
}

export function buildSkillsShImportMetadata({
  sourceId,
  hash,
  now = new Date().toISOString()
}) {
  return {
    ...buildSkillsShUrls(sourceId),
    lastApiHash: hash,
    importedAt: now,
    sourceVerifiedAt: now,
    sourceConfidence: 'api',
    updatePolicy: 'api'
  };
}

export function buildUserVerifiedUnmanagedMetadata({
  note = '',
  now = new Date().toISOString(),
  verifiedBy = 'user'
} = {}) {
  const metadata = {
    source: 'user-verified-unmanaged',
    sourceType: 'local',
    sourceStatus: 'user-verified-unmanaged',
    updatePolicy: 'skip',
    userVerifiedAt: now,
    userVerifiedBy: verifiedBy
  };
  if (note) {
    metadata.userVerificationNote = note;
  }
  return metadata;
}

export function shouldSkipRemoteManagement(skillMeta) {
  if (!skillMeta) return false;
  return skillMeta.sourceStatus === 'user-verified-unmanaged' || skillMeta.updatePolicy === 'skip';
}
