import { getLocale, locales } from '../locales/index.mjs';

export function printGeneralHelp() {
  const t = locales[getLocale()];
  console.log(t.usage);

  console.log(t.coreCommandsTitle);
  console.log(`  init --type <text> [--targets agent,claude]   ${t.commands.init.summary}`);
  console.log(`  sync [--quiet]       ${t.commands.sync.summary}`);
  console.log(`  add <skill>          ${t.commands.add.summary}`);
  console.log(`  remove <skill>       ${t.commands.remove.summary}`);
  console.log(`  import <url> --skill <name>   ${t.commands.import.summary}`);
  console.log(`  update <skill> [--force]   ${t.commands.update.summary}`);
  console.log(`  quarantine <path>   ${t.commands.quarantine.summary}`);
  console.log(`  restore <snapshot>  ${t.commands.restore.summary}`);
  console.log(`  explain <url/path>   ${t.commands.explain.summary}`);

  console.log(`\n${t.statusCommandsTitle}`);
  console.log(`  list                 ${t.commands.list.summary}`);
  console.log(`  info <skill>         ${t.commands.info.summary}`);
  console.log(`  find <keyword>       ${t.commands.find.summary}`);
  console.log(`  search <keyword>     ${t.commands.search.summary}`);
  console.log(`  check <skill>        ${t.commands.check.summary}`);
  console.log(`  status               ${t.commands.status.summary}`);
  console.log(`  inventory [--all]    ${t.commands.inventory.summary}`);
  console.log(`  conflicts [--json]   ${t.commands.conflicts.summary}`);
  console.log(`  prune                ${t.commands.prune.summary}`);
  console.log(`  doctor               ${t.commands.doctor.summary}`);
  console.log(`  validate             ${t.commands.validate.summary}`);
  console.log(`  watch                ${t.commands.watch.summary}`);
  console.log(`  recommend [--json]   ${t.commands.recommend.summary}`);

  console.log(`\n${t.globalSettingsTitle}`);
  console.log(`  global               ${t.commands.global.summary}`);
  console.log(`  global-add <skill>   ${t.commands['global-add'].summary}`);
  console.log(`  global-remove <skill> ${t.commands['global-remove'].summary}`);
  console.log(`  global-list          ${t.commands['global-list'].summary}`);

  console.log(`\n${t.setupTitle}`);
  console.log(`  onboard              ${t.commands.onboard.summary}`);
  console.log(`  packs <subcommand>   ${t.commands.packs.summary}`);
  console.log('  version              Show the installed vsk version');

  console.log(`\n${t.helpTip}`);
}
