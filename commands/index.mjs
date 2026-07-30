import * as syncCmds from './sync.mjs';
import * as manageCmds from './manage.mjs';
import * as queryCmds from './query.mjs';
import * as diagnoseCmds from './diagnose.mjs';
import * as inventoryCmds from './inventory.mjs';
import * as conflictCmds from './conflicts.mjs';
import * as quarantineCmds from './quarantine.mjs';
import * as starterPackCmds from './starter-packs.mjs';

export const commands = {
  // Sync
  sync: syncCmds.sync,
  prune: syncCmds.prune,
  watch: syncCmds.watch,

  // Manage
  add: manageCmds.add,
  remove: manageCmds.remove,
  import: manageCmds.importSkill,
  update: manageCmds.update,
  quarantine: quarantineCmds.quarantine,
  restore: quarantineCmds.restore,
  packs: starterPackCmds.packs,

  // Query
  list: queryCmds.list,
  status: queryCmds.status,
  inventory: inventoryCmds.inventory,
  conflicts: conflictCmds.conflicts,
  info: queryCmds.info,
  find: queryCmds.find,
  search: queryCmds.search,
  check: queryCmds.check,

  // Diagnose
  help: diagnoseCmds.help,
  init: diagnoseCmds.init,
  version: diagnoseCmds.version,
  doctor: diagnoseCmds.doctor,
  validate: diagnoseCmds.validate,
  recommend: diagnoseCmds.recommend,
  global: diagnoseCmds.globalMenu,
  'global-add': diagnoseCmds.globalAdd,
  'global-remove': diagnoseCmds.globalRemove,
  'global-list': diagnoseCmds.globalList,
  onboard: diagnoseCmds.onboard,
  explain: diagnoseCmds.explain
};
