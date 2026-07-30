import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const packsFile = path.resolve(moduleDir, '..', 'data', 'starter-packs.json');

function readPacks() {
  return JSON.parse(fs.readFileSync(packsFile, 'utf8')).packs;
}

export function buildPacksPayload() {
  return {
    packs: readPacks()
  };
}

function printPack(pack) {
  console.log(`${pack.name}: ${pack.title}`);
  console.log(`  Recommended for: ${pack.recommendedFor.join(', ')}`);
  console.log(`  Trust level: ${pack.trustLevel}`);
  console.log(`  Installs automatically: ${pack.installsAutomatically ? 'yes' : 'no'}`);
  console.log(`  Summary: ${pack.summary}`);
  console.log(`  Source: ${pack.sourceHint}`);
  console.log(`  Next action: ${pack.nextAction}`);
}

export function packs(args = []) {
  const subcommand = args[0] || 'list';
  const isJson = args.includes('--json');
  const payload = buildPacksPayload();

  if (subcommand === 'list') {
    if (isJson) {
      console.log(JSON.stringify(payload, null, 2));
      return;
    }
    console.log('Starter Packs:');
    payload.packs.forEach(pack => {
      console.log(`  - ${pack.name}: ${pack.summary}`);
    });
    return;
  }

  if (subcommand === 'explain') {
    const packName = args[1];
    const pack = payload.packs.find(item => item.name === packName);
    if (!pack) {
      console.error(`Error: starter pack '${packName}' not found.`);
      process.exit(1);
    }
    if (isJson) {
      console.log(JSON.stringify(pack, null, 2));
      return;
    }
    printPack(pack);
    if (pack.name === 'claude-code-official') {
      console.log('  Note: official Claude skills are recommended starting points, but you must explicitly install or import them.');
    }
    return;
  }

  console.error(`Error: unknown packs subcommand '${subcommand}'. Use "list" or "explain".`);
  process.exit(1);
}
