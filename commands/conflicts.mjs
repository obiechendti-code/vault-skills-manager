import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { normalizePath } from '../utils/fs.mjs';
import { buildInventory } from './inventory.mjs';

function readSkillHash(skillPath) {
  const skillMdPath = path.join(skillPath, 'SKILL.md');
  if (!fs.existsSync(skillMdPath)) return null;
  const content = fs.readFileSync(skillMdPath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

function categorizeConflict(variants) {
  if (variants.some(variant => variant.riskHints.includes('missing-skill-md'))) {
    return 'missing-skill-md';
  }
  const hashes = new Set(variants.map(variant => variant.contentHash).filter(Boolean));
  if (hashes.size === 1) return 'same-content';
  return 'different-content';
}

export function buildConflictReport(inventoryPayload) {
  const groups = new Map();
  for (const skill of inventoryPayload.skills || []) {
    if (!groups.has(skill.name)) groups.set(skill.name, []);
    groups.get(skill.name).push({
      ...skill,
      path: normalizePath(skill.path),
      contentHash: readSkillHash(skill.path)
    });
  }

  const conflicts = [];
  for (const [name, variants] of groups.entries()) {
    if (variants.length < 2) continue;
    const category = categorizeConflict(variants);
    conflicts.push({
      name,
      category,
      recommendation: category === 'same-content' ? 'review-duplicates' : 'review-before-change',
      variants
    });
  }

  conflicts.sort((a, b) => a.name.localeCompare(b.name));
  return {
    scannedAt: new Date().toISOString(),
    conflicts
  };
}

export function conflicts(args = []) {
  const isJson = args.includes('--json');
  const report = buildConflictReport(buildInventory({ all: true }));

  if (isJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log('Skill Conflicts:');
  if (report.conflicts.length === 0) {
    console.log('  No duplicate skill names found.');
    return;
  }
  for (const conflict of report.conflicts) {
    console.log(`  - ${conflict.name}: ${conflict.category} (${conflict.recommendation})`);
    for (const variant of conflict.variants) {
      console.log(`    ${variant.platform}/${variant.entryType}: ${variant.path}`);
    }
  }
}
