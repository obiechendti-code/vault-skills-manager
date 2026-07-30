import fs from 'fs';
import path from 'path';
import {
  buildSkillsShUrls,
  sourceMatchesImport
} from './source-metadata.mjs';

export function parseCapabilityList(value) {
  if (!value) return [];
  return String(value)
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
    .filter((item, index, items) => items.indexOf(item) === index);
}

export function buildRecommendationQuery(projectType, capabilities = []) {
  return [String(projectType || '').trim(), ...capabilities]
    .filter(Boolean)
    .join(' ')
    .trim();
}

export function getVaultCandidateStatus({
  skillName,
  sourceReference,
  catalog,
  vaultSkillsDir
}) {
  const entry = catalog?.skills?.[skillName] || null;
  const directoryExists = fs.existsSync(path.join(vaultSkillsDir, skillName));

  if (entry && directoryExists) {
    return sourceMatchesImport(entry, sourceReference)
      ? { state: 'installed', catalogEntry: entry }
      : { state: 'source-conflict', catalogEntry: entry };
  }
  if (entry && !directoryExists) {
    return { state: 'catalog-missing-files', catalogEntry: entry };
  }
  if (!entry && directoryExists) {
    return { state: 'unmanaged-directory', catalogEntry: null };
  }
  return { state: 'available', catalogEntry: null };
}

export function normalizeSkillsShCandidate(item, context) {
  const sourceId = item.id;
  const sourceParts = sourceId.split('/').filter(Boolean);
  const slug = item.slug || sourceParts[sourceParts.length - 1];
  const urls = buildSkillsShUrls(sourceId);
  const vault = getVaultCandidateStatus({
    skillName: slug,
    sourceReference: sourceId,
    catalog: context.catalog,
    vaultSkillsDir: context.vaultSkillsDir
  });

  return {
    name: slug,
    slug,
    source: urls.source,
    sourceType: urls.sourceType,
    sourceId,
    sourceUrl: urls.sourceUrl,
    downloadUrl: urls.downloadUrl,
    description: item.description || item.summary || 'No description provided by source.',
    installs: item.installs ?? null,
    vaultStatus: vault.state,
    reason: context.reason
  };
}

export function findLocalVaultCandidates({
  query,
  catalog,
  vaultSkillsDir,
  reason
}) {
  if (!fs.existsSync(vaultSkillsDir)) return [];
  const terms = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(term => term.length >= 2);
  if (terms.length === 0) return [];

  const candidates = [];
  for (const skillName of fs.readdirSync(vaultSkillsDir)) {
    if (skillName.startsWith('.')) continue;
    const skillDir = path.join(vaultSkillsDir, skillName);
    const skillFile = path.join(skillDir, 'SKILL.md');
    if (!fs.statSync(skillDir).isDirectory() || !fs.existsSync(skillFile)) continue;

    let content = '';
    try {
      content = fs.readFileSync(skillFile, 'utf8');
    } catch {
      continue;
    }
    const haystack = `${skillName}\n${content}`.toLowerCase();
    if (!terms.some(term => haystack.includes(term))) continue;

    const metadata = catalog?.skills?.[skillName];
    if (!metadata) continue;
    const descriptionMatch = content.match(/description:\s*(.+)/);
    candidates.push({
      name: skillName,
      slug: skillName,
      source: metadata.source,
      sourceType: metadata.sourceType || 'unknown',
      sourceId: metadata.sourceId || null,
      sourceUrl: metadata.sourceUrl || metadata.source,
      downloadUrl: metadata.downloadUrl || metadata.source,
      description: descriptionMatch?.[1]?.trim() || 'Installed Vault skill.',
      installs: null,
      vaultStatus: 'installed',
      reason
    });
  }
  return candidates;
}
