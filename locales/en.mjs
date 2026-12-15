export default {
  helpTitle: 'Vault Skills Manager (vsk) Help',
  usage: 'Usage: vsk <command> [options]\n',
  coreCommandsTitle: 'Core Commands:',
  statusCommandsTitle: 'Status & Diagnostic Commands:',
  globalSettingsTitle: 'Global Settings:',
  setupTitle: 'Setup:',
  helpTip: 'Run "vsk help <command>" to see detailed options for a specific subcommand.',
  unknownSubcommand: "Unknown subcommand: '{subcommand}'. Showing general help instead:\n",
  welcomeMsg: '\n\x1b[33m[vsk] Welcome! It seems you have not initialized your vault environment yet.\x1b[0m\n\x1b[36mTo get started, please run: vsk onboard\x1b[0m\n',
  generalUsage: 'Usage: vsk <command> [options]\nCommands: init, sync, add, remove, import, update, quarantine, restore, explain, list, info, find, search, check, status, inventory, conflicts, prune, doctor, validate, watch, recommend, global, global-add, global-remove, global-list, onboard, packs, version, help\n\nRun "vsk help" to see a detailed list of available commands and usage guidelines.',
  tokenMissing: '\n\x1b[31m[Error] Authentication token is required to access skills.sh API.\x1b[0m\n\x1b[36mPlease run "vercel env pull" in your project directory to get the latest token,\nor configure the VERCEL_OIDC_TOKEN environment variable.\x1b[0m\n',
  cloudAuditAlert: '\n\x1b[31m[Security Warning] Blocked by cloud security audit!\x1b[0m\nThird-party security partners flagged skill \'{skillName}\' as unsafe (Verdict: {verdict}, Risk Level: {riskLevel}).\n{summary}\nIf you believe this is a false positive, run with the --force flag to bypass.\n',
  onlineSearchHeader: '\nFound the following skills matching keyword \'{keyword}\' on skills.sh:\n',
  commands: {
    init: {
      summary: 'Confirm project needs and create an empty project profile',
      syntax: 'vsk init [--type <description>] [--capabilities <list>] [--targets <agent,claude>]',
      desc: 'Ask for or record the user-confirmed project type and capabilities without selecting, downloading, or activating skills. --targets chooses where skills are linked: agent (.agent/skills or .agents/skills, default) and/or claude (.claude/skills, read by Claude Code).',
      example: 'vsk init --type "React web app" --capabilities "testing,accessibility"'
    },
    sync: {
      summary: 'Symlink configured skills and prune inactive ones',
      syntax: 'vsk sync [--quiet] [--dry-run]',
      desc: 'Create symbolic links or junctions to dynamically load skills from Vault into each target directory of the project: .agent/skills/ (target agent, default) and/or .claude/skills/ (target claude, set via the profile targets field or vsk init --targets). --dry-run prints the planned actions (prefixed [dry-run]) without changing any files or the state file; the exit code mirrors a real sync.'
    },
    add: {
      summary: 'Add a single skill to profile and sync',
      syntax: 'vsk add <skill>',
      desc: 'Add a specific skill to the project configuration and trigger a sync.',
      example: 'vsk add python-pro'
    },
    remove: {
      summary: 'Remove a single skill from profile and sync',
      syntax: 'vsk remove <skill>',
      desc: 'Remove a specific skill from the project configuration and trigger a sync.',
      example: 'vsk remove python-pro'
    },
    import: {
      summary: 'Download a remote skill into Vault',
      syntax: 'vsk import <repo-url-or-skills.sh-id> --skill <name> [--force]',
      desc: 'Download a user-approved skill into Vault and record its source page, download URL, source ID, and revision metadata.',
      note: 'Refuses unmanaged folders and same-name source conflicts. Runs SkillSpector security checks; halts immediately on CRITICAL/HIGH alerts requiring explicit user authorization.'
    },
    update: {
      summary: 'Update an imported skill from its remote source',
      syntax: 'vsk update <skill> [--force]',
      desc: 'Fetch and update an imported skill from its original remote Git source. Runs a security scan using SkillSpector; halts immediately on CRITICAL/HIGH alerts requiring explicit user authorization.'
    },
    quarantine: {
      summary: 'Move a selected skill into recoverable quarantine',
      syntax: 'vsk quarantine <path-or-skill> --reason <text>',
      desc: 'Move an explicitly selected skill path into Vault quarantine and write a restore manifest.'
    },
    restore: {
      summary: 'Restore a quarantined skill snapshot',
      syntax: 'vsk restore <snapshot-id>',
      desc: 'Restore a quarantined skill to its original path, refusing to overwrite existing files by default.'
    },
    info: {
      summary: 'Show detailed source and status of a specific skill',
      syntax: 'vsk info <skill>',
      desc: 'Display the import source, timestamp, local directory path, and link status of a skill in the Vault.'
    },
    find: {
      summary: 'Search Vault skills by keyword',
      syntax: 'vsk find <keyword>',
      desc: 'Search for skills in the Vault whose name or content (SKILL.md) contains the keyword.'
    },
    search: {
      summary: 'Search skills.sh and compare results with Vault',
      syntax: 'vsk search <keyword>',
      desc: 'Search skills.sh and report whether each exact source is installed, available, conflicting, or unmanaged.'
    },
    check: {
      summary: 'Check remote updates and perform secure interactive update',
      syntax: 'vsk check <skill>',
      desc: 'Check if there is a new remote commit for a skill. If updates exist and pass the security scan, prompts the user to perform the update.'
    },
    explain: {
      summary: 'Analyze, explain and audit a remote/local skill',
      syntax: 'vsk explain <url-or-path> [--ai]',
      desc: 'Parse, explain, and audit a remote (GitHub repository or raw markdown URL) or local skill.',
      note: 'Automatically performs structure parsing and security scanning. Only when --ai is passed (requires GEMINI_API_KEY), calls the Gemini API for semantic analysis; the skill content is sent to Gemini.'
    },
    list: {
      summary: 'List all available skills in Vault',
      syntax: 'vsk list',
      desc: 'List all downloaded or created skills stored in the global Vault.'
    },
    status: {
      summary: 'Show active workspace skills and sync state',
      syntax: 'vsk status',
      desc: 'Display currently linked active skills, directories, and last sync timestamp.'
    },
    inventory: {
      summary: 'Analyze skill folders without modifying them',
      syntax: 'vsk inventory [--all] [--json]',
      desc: 'Read-only inventory of candidate skills across workspace and known agent skill folders.'
    },
    conflicts: {
      summary: 'Report duplicate skill names for review',
      syntax: 'vsk conflicts [--json]',
      desc: 'Read-only conflict report for duplicate skill names, content hashes, and risk hints.'
    },
    prune: {
      summary: 'Prune all skill symlinks in workspace',
      syntax: 'vsk prune',
      desc: 'Clean up and remove all skill symlinks/junctions in the workspace.'
    },
    doctor: {
      summary: 'Check Node version, Vault paths, and health',
      syntax: 'vsk doctor',
      desc: 'Diagnose local environment, confirming Node.js version, Vault directory health, and profile validity.'
    },
    validate: {
      summary: 'Verify that all Vault skills have SKILL.md',
      syntax: 'vsk validate',
      desc: 'Verify that all skills stored in the Vault contain a valid SKILL.md file.'
    },
    watch: {
      summary: 'Watch workspace profile and sync on change',
      syntax: 'vsk watch',
      desc: 'Watch the project configuration file and Vault index in the background, automatically triggering a sync on change.'
    },
    recommend: {
      summary: 'Search for skills using confirmed project needs',
      syntax: 'vsk recommend [--type <description>] [--capabilities <list>] [--json]',
      desc: 'Search skills.sh from user-confirmed project needs, compare candidates with Vault source metadata, and fall back to managed local skills when offline.'
    },
    global: {
      summary: 'Open interactive menu to manage global skills',
      syntax: 'vsk global',
      desc: 'Open an interactive CLI menu to easily link or unlink skills globally.'
    },
    'global-add': {
      summary: 'Link a skill globally',
      syntax: 'vsk global-add <skill>',
      desc: 'Link a specific Vault skill globally so it is available across all workspaces.'
    },
    'global-remove': {
      summary: 'Remove a globally linked skill',
      syntax: 'vsk global-remove <skill>',
      desc: 'Remove the global symlink of a skill.'
    },
    'global-list': {
      summary: 'List all globally linked skills',
      syntax: 'vsk global-list',
      desc: 'List all active skill symlinks in the global configuration directory.'
    },
    onboard: {
      summary: 'Run the interactive environment onboarding setup',
      syntax: 'vsk onboard [--agent <agent>] [--install-find-skills] [--skillspector install] [--yes]',
      desc: 'Preview the installation plan, create the Vault, and link the router only for the explicitly selected agent. Third-party find-skills is opt-in.',
      example: 'vsk onboard',
      note: 'For automation use --agent <agent> --yes. Agents: codex, claude-code, gemini, antigravity, project-only.'
    },
    packs: {
      summary: 'List or explain starter-pack recommendations',
      syntax: 'vsk packs list [--json] | vsk packs explain <pack-name>',
      desc: 'Show curated starter-pack recommendations without installing optional skills automatically.'
    },
    help: {
      summary: 'Show help guidelines',
      syntax: 'vsk help [command]',
      desc: 'Display general help instructions or detailed options for a specific subcommand.'
    }
  }
};
