# Vault Skills Manager (vsk)

<p align="center">
  <a href="README.md"><b>English</b></a> • <a href="README_ZH.md"><b>繁體中文</b></a>
</p>

Vault Skills Manager (`vsk`) keeps AI agent skills organized per project. Instead of loading every skill globally, it stores skills in a local Vault and links only the skills a workspace needs.


This helps reduce prompt bloat, avoid unrelated skill rules, and keep agent workspaces predictable.

## What vsk Does

- Creates a local skill Vault at `~/.vsk-vault/`.
- Links selected skills into a project at `.agent/skills/` (or `.agents/skills/`), and optionally `.claude/skills/` for Claude Code via the profile `targets` option.
- Records the project type and capabilities confirmed by the user.
- Discovers candidates through `find-skills` or skills.sh, then compares their exact sources with Vault metadata.
- Imports third-party skills with source page, download URL, source ID, revision metadata, and security scanning.
- Supports multiple agents through setup guides for Claude Code, Codex, Antigravity, and Gemini.

## Ecosystem Credits

`vsk` started as a local Vault and project-level skill routing tool. During development, it became clear that two existing ecosystem tools fit naturally into the workflow:

- [`vercel-labs/skills/find-skills`](https://github.com/vercel-labs/skills) provides community skill discovery. `vsk` complements it after discovery by managing local Vault storage, project-level links, and workspace profiles.
- [NVIDIA SkillSpector](https://github.com/NVIDIA/skillspector) provides local security scanning for agent skills. `vsk` integrates with SkillSpector for optional pre-install scans when importing third-party skills.

These projects are independent tools. `vsk` credits them and integrates with them where useful; it does not replace them or claim ownership of their roles.

## Prerequisites

- Node.js 16 or newer.
- npm for installing the CLI.
- Permission to write to your home directory and the current project workspace.

`vsk` has no runtime npm package dependencies beyond Node's built-in modules.

Feature-specific dependencies:

| Feature | Additional dependency |
| :--- | :--- |
| Install the CLI globally | npm global install permission, or a user-writable npm prefix. |
| Import or update GitHub skills | Git and network access. |
| Import or search skills through `skills.sh` | Network access; `VERCEL_OIDC_TOKEN` may be required if the API asks for authentication. |
| Pre-install security scans | NVIDIA SkillSpector, or `uv`/`uvx` so `vsk` can run it on demand. |
| `vsk explain --ai` | `GEMINI_API_KEY`; optionally `GEMINI_MODEL`. Only runs when `--ai` is passed; the skill content is sent to the Gemini API. |

SkillSpector is recommended before importing third-party skills. You can still complete basic onboarding without it.

## Quick Start

### 1. Install the CLI

```bash
npm install -g vault-skills-manager
vsk --help
```

From the root of a local checkout:

```bash
npm install -g .
```

### 2. Set Up the Vault

Use the interactive onboarding flow:

```bash
vsk onboard
```

Before writing files, the wizard asks you to select Codex, Claude Code, Gemini, Antigravity, or project-only mode, opt in to the scanner and third-party `find-skills`, and review the installation plan.

For non-interactive environments, explicitly select an agent and confirm the plan:

```bash
vsk onboard --agent codex --yes
```

Supported values: `codex`, `claude-code`, `gemini`, `antigravity`, and `project-only`.

To install SkillSpector through `uv` and import `find-skills` only when security scanning is available:

```bash
vsk onboard --agent codex --skillspector install --install-find-skills --yes
```

### 3. Verify Setup

```bash
vsk doctor
```

`doctor` is read-only and never creates the Vault. Unless you selected `project-only`, run `vsk global-list` to inspect the selected agent's global links.

### 4. Initialize a Project

Confirm the project type and required capabilities inside each workspace:

```bash
vsk init --type "React web application" --capabilities "testing,accessibility"
vsk recommend
```

In an interactive terminal, run `vsk init` without flags to answer the questions. When an agent operates vsk, it should ask the user first and then pass the confirmed answer to `vsk init --type`.

`init` creates an empty profile. Workspace scanning may provide evidence, but it never decides the project type or selects, downloads, or activates a skill.

### 5. Review Candidates and Add Them

Candidates may come from `find-skills` or skills.sh. Compare every candidate with the Vault catalog before writing:

- Same skill and exact source already managed: after approval, run `vsk add <skill>`.
- Not in Vault: show the source and download URL, then after approval run `vsk import <source> --skill <name>`; only add it after the security scan succeeds.
- Same name but different source: stop without reusing or overwriting it.
- Folder exists without catalog metadata: treat it as unmanaged and do not link it.

Finish with:

```bash
vsk sync
vsk status
```

## Daily Workflow

Use `vsk recommend` to see skill suggestions for the current workspace:

```bash
vsk recommend
```

Add or remove skills from the project profile:

```bash
vsk add python-pro
vsk remove python-pro
```

Sync links after profile changes:

```bash
vsk sync
```

Check the current workspace state:

```bash
vsk status
```

## Common Commands

| Command | Purpose |
| :--- | :--- |
| `vsk onboard` | Set up the Vault and first-time environment. |
| `vsk doctor` | Check Node version, Vault paths, and workspace profile state. |
| `vsk init [--type <description>] [--capabilities <list>]` | Record user-confirmed project needs and create an empty profile. |
| `vsk recommend [--json]` | Search from confirmed needs and show exact Vault source status. |
| `vsk sync [--quiet]` | Link configured Vault skills into the workspace. |
| `vsk add <skill>` | Add a catalog-managed Vault skill to the project profile and sync. |
| `vsk remove <skill>` | Remove a skill from the project profile and sync. |
| `vsk list` | List skills available in the Vault. |
| `vsk status` | Show active workspace skills and link state. |
| `vsk import <repo-url-or-skills.sh-id> --skill <name>` | Import an approved skill and preserve traceable source metadata. |
| `vsk update <skill>` | Update an imported skill from its source. |
| `vsk inventory --all` | Inspect known skill folders without modifying files. |
| `vsk conflicts --json` | Report duplicate skill names for review. |
| `vsk global-list` | List globally linked skills. |
| `vsk global-add <skill>` | Link a Vault skill globally. |
| `vsk global-remove <skill>` | Remove a global skill link. |

Language flags:

```bash
vsk --zh help
vsk --en help
```

## Agent Setup Guides

- [Claude Code setup](./docs/agents/claude-code.md)
- [Codex setup](./docs/agents/codex.md)
- [Antigravity setup](./docs/agents/antigravity.md)
- [Gemini setup](./docs/agents/gemini.md)

## Security

When importing external skills, `vsk` records the source type, source page, actual download URL, source ID, import time, and revision hash in `catalog.json`, and can run NVIDIA SkillSpector before installation.

If a same-name skill already exists, `vsk import` compares the exact recorded source. It avoids a duplicate download when the source matches, and stops on source conflicts, missing files, or folders without catalog metadata.

Never embed tokens, usernames, or passwords in a source URL. `vsk import` rejects HTTP(S) URLs with URL credentials so authentication data is not written to the catalog.

To explicitly install the scanner and opt in to `find-skills` during onboarding:

```bash
vsk onboard --agent codex --skillspector install --install-find-skills --yes
```

Manual SkillSpector install:

```bash
uv tool install git+https://github.com/NVIDIA/skillspector.git
```

Onboarding no longer downloads `find-skills` automatically. It is imported only after explicit opt-in and when a security scan can run.

If a scan reports findings, `vsk import` blocks installation by default. Use `--force` only after you have reviewed the skill and accepted the risk.

```bash
vsk import <repo-url> --skill <name> --force
```

## How It Works

```mermaid
graph TD
    subgraph Global Environment
        V[~/.vsk-vault/]
        G[Global agent skills]
    end
    subgraph Workspace
        C[.vsk/skill-profile.json]
        A[".agent/skills/ and/or .claude/skills/"]
    end
    R[find-skills or skills.sh] -->|Candidates and sources| V
    V -->|Approved add / sync| A
    C -->|Confirmed needs and approved skills| V
    G -->|Router skill| C
```

The Vault stores each managed skill once. Each project keeps confirmed needs and approved skills in `.vsk/skill-profile.json`. Recommendation only produces candidates; `import` safely stores external content, `add` updates the project profile, and `sync` creates workspace links under each target in the profile `targets` list (default `["agent"]` = `.agent/skills/` or `.agents/skills/`; add `"claude"` for `.claude/skills/`, e.g. `vsk init --type "<type>" --targets agent,claude`).

## Roadmap

- Web-based visual skill management.
- Isolated sandbox evaluation for risky imported skills.

## License

MIT License. See [LICENSE](./LICENSE).
