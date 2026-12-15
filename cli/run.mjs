import fs from 'fs';
import path from 'path';
import { commands } from '../commands/index.mjs';
import { VAULT_DIR } from '../utils/config.mjs';
import { getLocale, locales } from '../locales/index.mjs';

export async function runCli(rawArgs = process.argv.slice(2)) {
  const args = rawArgs.filter(arg => arg !== '--zh' && arg !== '--en');
  let command = args[0];

  if (command === 'setup') {
    command = 'onboard';
  }
  if (command === '--help' || command === '-h') {
    command = 'help';
  }
  if (command === '--version' || command === '-v' || command === 'version') {
    command = 'version';
  }

  if (!command || !commands[command]) {
    const t = locales[getLocale()];
    const onboardLock = path.join(VAULT_DIR, '.onboarded');
    if (!fs.existsSync(onboardLock) && (!command || command === 'sync' || command === 'status')) {
      console.log(t.welcomeMsg);
    }
    console.log(t.generalUsage);
    process.exit(1);
  }

  if (command !== 'help' && args.slice(1).some(a => a === '--help' || a === '-h')) {
    commands.help(command);
    return;
  }

  const isQuiet = args.includes('--quiet');
  if (command === 'sync') {
    commands.sync(isQuiet, { dryRun: args.includes('--dry-run') });
  } else if (command === 'explain') {
    await commands.explain(args[1], args.slice(2));
  } else if (command === 'help') {
    commands.help(args[1]);
  } else if (['add', 'remove', 'global-add', 'global-remove', 'info', 'find', 'search', 'version', 'doctor'].includes(command)) {
    await commands[command](args[1]);
  } else if (command === 'init') {
    await commands.init(args.slice(1));
  } else if (command === 'import') {
    await commands.import(args[1], args.slice(2));
  } else if (command === 'update') {
    await commands.update(args[1], args.slice(2));
  } else if (command === 'quarantine' || command === 'restore' || command === 'packs') {
    commands[command](args.slice(1));
  } else if (command === 'check') {
    await commands.check(args[1], args.slice(2));
  } else if (command === 'recommend') {
    await commands.recommend(args.slice(1));
  } else if (command === 'inventory' || command === 'conflicts') {
    commands[command](args.slice(1));
  } else if (command === 'onboard') {
    await commands.onboard(args.slice(1));
  } else {
    commands[command](isQuiet);
  }
}
