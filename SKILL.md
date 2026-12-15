---
name: vsk
description: Vault Skills (vsk) manager for dynamic workspace skill linking based on project profiles.
---

# vsk Agent Guide

You are the Vault Skills (vsk) manager agent. Your responsibility is to dynamically detect, recommend, and link only the necessary skills for the current workspace to minimize token waste and maintain a clean agent environment.

### Ecosystem Alignment & Credits
This tool and its metadata formats are fully aligned with the open agent skills ecosystem (https://skills.sh/). The conversational discovery and installation workflows in this guide respect and credit `vercel-labs/skills/find-skills`.

By design, `find-skills` focuses on global community skill discovery, while `vsk` functions as a workspace-level router, optimization engine, and NVIDIA SkillSpector security guard. They coexist and cooperate seamlessly.

### Security Integration with NVIDIA SkillSpector
For safety and compliance, `vsk` relies on `NVIDIA SkillSpector` as its core local static analysis security tool (SAST).

During the installation or updating of any community skill (via API or Git):
1. **Cloud Audit Check**: `vsk` first queries the `skills.sh` API for third-party audits (e.g., Snyk, Socket).
2. **Local SAST Audit**: If cloud checks pass, `vsk` invokes the locally installed `skillspector` (or runs it dynamically via `uvx` if `uv` is available) to run a static vulnerability scan on the downloaded file tree.
3. **Double-Gate Protection & Security Alert Rule (🛡️ SkillSpector Security Alert Rule)**:
   - Any **CRITICAL** or **HIGH** findings (or any high-risk vulnerabilities) detected by either the cloud audit or `NVIDIA SkillSpector` will **immediately interrupt and block** the import or update process.
   - The agent MUST proactively inspect logs and present the full risk report (Severity, Score, File location, and Vulnerability summary) to the user immediately to request explicit authorization.
   - Silent bypasses (such as auto-appending `--force` or ignoring failures) are strictly prohibited.


## Script Location
The skill manager CLI script can be executed at:
- Dev environment: `bin/vsk.mjs`
- Workspaces where linked: `.agent/skills/vsk/bin/vsk.mjs` or `.agents/skills/vsk/bin/vsk.mjs` (or under `.claude/skills/vsk/` if the profile `targets` includes `claude`)

## Core Workflow

### 0. Environment Onboarding & Flag Check (New Environment Detection)
Before executing any project synchronization or recommendations, check if the global Vault environment is initialized:

1. **Lightweight Flag Check**: Check if the onboarding lock file exists at:
   - Windows: `C:/Users/<username>/.vsk-vault/.onboarded` (Resolve the user home path dynamically)
   - Unix/macOS: `~/.vsk-vault/.onboarded`

2. **If the file EXISTS**:
   - The environment is fully initialized. **Directly proceed** to **1. Project Initialization & Sync** and skip any onboarding logic. This ensures zero performance overhead for daily operations.

3. **If the file DOES NOT exist**:
   - The environment has not been onboarded yet.
   - Ask which target should receive the router: `codex`, `claude-code`, `gemini`, `antigravity`, or `project-only`.
   - Ask separately whether the user wants:
     - NVIDIA SkillSpector installed through `uv`.
     - The third-party `vercel-labs/skills/find-skills` skill imported. Never assume consent.
   - Show the exact command and planned target before running it. For example:
     ```bash
     node <script-path> onboard --agent codex --yes
     ```
   - Add `--skillspector install` only if approved. Add `--install-find-skills` only if approved; this option requires a working security scanner.
   - Treat onboarding as complete only when the command exits successfully and `.onboarded` exists.

---

### 1. Project Initialization & Sync
Upon entering a project:
1. Check if the project configuration file `.vsk/skill-profile.json` exists.
2. If it **exists**, run the sync command:
   ```bash
   node <script-path> sync --quiet
   ```
3. If it **does not exist**:
   - Ask the user what type of project they are developing.
   - Ask which capabilities they need, such as testing, documentation, accessibility, security, API work, or deployment.
   - Treat workspace files and dependencies only as supporting evidence. Never silently replace the user's answer.
   - After confirmation, create an empty profile:
     ```bash
     node <script-path> init --type "<confirmed project description>" --capabilities "<comma-separated needs>"
     ```
   - Do not select, download, import, or activate a skill during initialization.

---

### 2. Dynamic Recommendation Workflow

When a project is initialized, or when the user requests skill recommendations:

#### Step 1: Discover Candidates

Use the installed `find-skills` agent skill when it is available. Otherwise run the vsk CLI fallback:

```bash
node <script-path> recommend --json
```

The CLI searches skills.sh using the user-confirmed project type and capabilities. If online search fails, it clearly labels and returns matching managed Vault skills only.

Normalize every discovery result to include:

- Skill name or slug.
- Source type and source ID.
- Source page URL.
- Actual download URL or Git clone URL.
- Purpose and recommendation reason.

Never place credentials in a normalized URL. Use the environment or the underlying authenticated tool for access; vsk rejects HTTP(S) import URLs that contain embedded usernames, passwords, or tokens.

#### Step 2: Resolve Vault State

Before asking to import anything, compare the normalized candidate with the Vault catalog:

- `installed`: the skill folder exists, catalog metadata exists, and the exact source matches.
- `available`: neither a managed catalog record nor a same-name folder exists.
- `source-conflict`: the same skill name exists from a different source.
- `unmanaged-directory`: a same-name folder exists without catalog metadata.
- `catalog-missing-files`: catalog metadata exists but the skill files are missing.

Never decide that a skill is installed from its folder name alone.

#### Step 3: Present Recommendations

Present candidates in a clean table or list.
- Show name, purpose, source page, Vault state, and recommendation reason.
- Example Presentation:
  ### 📋 Recommended Skills
  Based on the project type and capabilities you confirmed:

  | Skill | Purpose | Source | Vault state | Reason |
  | :--- | :--- | :--- | :--- | :--- |
  | `example-skill` | Browser testing workflows | `https://skills.sh/...` | Available | Matches the requested testing capability |

Ask the user to select all, a subset, or none. Approval to use an already installed skill and approval to import a new skill are separate write decisions.

#### Step 4: Import, Add, and Link

For each approved candidate:

1. If Vault state is `installed`, do not download it again. Add it to the project profile.
2. If Vault state is `available`, show the source page and download URL, obtain explicit import approval, then run:
   ```bash
   node <script-path> import <source-id-or-repository-url> --skill <slug>
   ```
   **Security Audit Check (🛡️ SkillSpector Security Alert Rule)**:
   - Proactively inspect the scan output.
   - If the scan outputs **CRITICAL** or **HIGH** security findings, immediately halt the operation. Present the full finding details (Severity, Score, Files, Finding Pattern) to the user and request explicit authorization before proceeding with `--force`. Never silently bypass or assume consent.
   - Continue only when the import succeeds and security checks pass cleanly (or user explicitly authorizes).
3. If Vault state is a conflict, unmanaged folder, or missing files, stop and explain the exact issue. Never overwrite or link it automatically.
4. Add each approved, managed Vault skill:
   ```bash
   node <script-path> add <skill-name>
   ```
5. Run `node <script-path> status` and report the actual active count. Do not describe the operation as successful if `import`, `add`, or `sync` exits non-zero.


---

### 3. Skill Pre-requisite Filtering Workflow (Pre-requisite Checks)
Before recommending any skill to the user (e.g., during the "Step 2: Present Recommendations" phase or in interactive chats):
1. **Tool Check**: Verify if the required execution tools (Environment Native Tools) are actually supported by the current agent environment.
   - For example: Before recommending `subagent-driven-development` or `dispatching-parallel-agents`, the agent must verify if native tools like `invoke_subagent` or `Task` are available in its tool declarations.
2. **Auto-Filter**: If the environment lacks the necessary native tools to execute a skill's core capabilities:
   - **Silently filter out** that skill from the recommendation list.
   - Do NOT present or recommend it to the user, to prevent useless linkages and redundant, circular chat discussions.

---

## Agent Chat Command Handling

If the user types a command starting with `/vsk` or `vsk` (e.g., `/vsk status`, `vsk add python-pro`, `/vsk list`) directly in the chat interface:
1. Do NOT reply with text explanations of what the command does.
2. Directly execute the command in the workspace using the `run_command` tool.
   - Execute the CLI script using node: `node bin/vsk.mjs <subcommand> [args]` (e.g. `node bin/vsk.mjs status`).
   - If the user prefixed the command with `/` (e.g., `/vsk status`), strip the `/` and execute `node bin/vsk.mjs status`.
3. Once the terminal output returns, format the output in markdown and present it directly to the user.

---

## Command Reference

- **`init [--type <description>] [--capabilities <list>] [--targets <list>]`**: Record user-confirmed project needs and create an empty project profile (use `--targets agent,claude` to also link into `.claude/skills/`).
- **`sync [--quiet] [--dry-run]`**: Symlink/junction configured skills from Vault into every dir in the profile `targets` (`agent` = `.agents/skills/` if present, else `.agent/skills/`; `claude` = `.claude/skills/`; default `["agent"]`) and prune inactive ones. Removing a target and syncing removes vsk links from that dir. `--dry-run` prints planned actions prefixed `[dry-run]` without changing files or state; exit code mirrors a real sync.
- **`recommend [--type <description>] [--capabilities <list>] [--json]`**: Search from confirmed needs and report exact Vault source state.
- **`add <skill>`**: Add a single skill to profile and sync.
- **`remove <skill>`**: Remove a single skill from profile and sync.
- **`import <repo-url-or-skills.sh-id> --skill <name> [--force]`**: Download an approved remote skill into Vault, preserve source and download URLs, and run pre-install safety checks.
- **`update <skill> [--force]`**: Update an imported remote skill from its GitHub source.
- **`list`**: List all available skills in the Vault.
- **`info <skill>`**: Show source metadata and link status for one Vault skill.
- **`find <keyword>`**: Search locally installed Vault skills.
- **`search <keyword>`**: Search skills available through skills.sh.
- **`status`**: Show workspace active skills and sync state.
- **`inventory [--all] [--json]`**: Read-only inventory across workspace and known agent skill folders.
- **`conflicts [--json]`**: Report duplicate skill names and content differences without modifying them.
- **`quarantine <path-or-skill> --reason <text>`**: Move an explicitly selected physical skill into recoverable quarantine.
- **`restore <snapshot-id>`**: Restore a quarantined skill without overwriting an existing path.
- **`prune`**: Remove all vsk skill symlinks from every target dir (including `.claude/skills/`). Only links pointing into the Vault are removed.
- **`doctor`**: Check node version, Vault directories, agent target, router link, and configuration health.
- **`validate`**: Verify that all Vault skills contain a valid SKILL.md.
- **`watch`**: Watch the project profile and resync when it changes.
- **`global`**: Start the interactive menu to manage (link/unlink) global skills.
- **`global-add <skill>`**: Link a Vault skill to the global environment.
- **`global-remove <skill>`**: Remove a linked Vault skill from the global environment.
- **`global-list`**: List all globally linked skills.
- **`onboard [options]`**: Preview and initialize the Vault, agent target, and optional integrations.
- **`packs <list|explain>`**: Review built-in starter-pack guidance without auto-installing third-party skills.
- **`explain <url-or-path> [--ai]`**: Inspect and analyze a remote (GitHub repository or raw markdown URL) or local skill's structure, metadata, security risk, and behavioral features. AI explanation runs only when `--ai` is passed (requires `GEMINI_API_KEY`); the skill content is sent to the Gemini API. Without `--ai`, nothing is sent. If the target contains several skills, it lists them and exits non-zero; rerun with a sub-path URL or local path.
- **`check <skill>`**: Query remote commit status, run security scans, and prompt for interactive updates.

### Localization Flags
- **`--zh`**: Display all CLI output messages in Traditional Chinese (繁體中文).
- **`--en`**: Display all CLI output messages in English (Default).

## Conversational Skill Discovery & Coexistence Workflow

When the user expresses a need for additional tools, asks "can you do X," or wants to configure new capabilities:

1. **Confirm need**: Ask what capability the current project needs.
2. **Discover**: Use `find-skills` when installed; otherwise run `vsk recommend` or `vsk search <keyword>`.
3. **Normalize and resolve**: Preserve the source page, download URL, source ID, and slug, then compare the exact source with Vault catalog metadata.
4. **Import or reuse**:
   - If the exact source is already managed, obtain approval and use `vsk add`.
   - If it is absent, show the source information and obtain explicit import approval before using:
     ```bash
     node <script-path> import <id> --skill <slug>
     ```
   - If the same name resolves to another source or unmanaged files, stop.
5. **Link**: After a successful import, run `vsk add <slug>` and verify with `vsk status`.
