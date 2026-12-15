# Claude Code vsk Setup

## Install

Claude Code users should keep `vsk` as the router skill and place optional skills in the Vault rather than enabling every skill globally.

Claude Code personal (global) skills live in `~/.claude/skills/<skill-name>/SKILL.md`; project skills live in `.claude/skills/<skill-name>/SKILL.md`. See the official doc: https://code.claude.com/docs/en/skills . Paths can change by product version, so confirm against that doc before copying or linking `vsk/SKILL.md`.

Recommended first steps:

```bash
vsk onboard
# Non-interactive alternative:
vsk onboard --agent claude-code --yes
vsk packs list
```

Review the displayed target path before confirming. `find-skills` is optional and is not installed by default.

## Project Link

Claude Code loads project skills from `.claude/skills/<skill-name>/SKILL.md`, and also from `.claude/skills/` in parent directories up to the repo root. Changes are picked up live; run `/reload-skills` if they are not.

vsk chooses link directories with the `targets` field in `.vsk/skill-profile.json`:

| Target | Directory |
|---|---|
| `agent` | `.agents/skills/` if it exists, otherwise `.agent/skills/` |
| `claude` | `.claude/skills/` |

If `targets` is missing, it defaults to `["agent"]`, so existing projects are unchanged.

```json
{
  "targets": ["agent", "claude"]
}
```

(`targets` sits alongside the other profile fields; only the new field is shown.)

New project:

```bash
vsk init --type "<project type>" --targets agent,claude
```

Existing project: edit `targets` in `.vsk/skill-profile.json`, then run:

```bash
vsk sync
```

Behavior:

- `vsk sync` links (junction / symlink, or copies in copy mode) each profile skill into every target directory.
- Removing a target from `targets` and running `vsk sync` removes vsk links from that directory.
- `vsk remove <skill>` and `vsk prune` clean links in all targets.
- `vsk status`, `vsk doctor` and `vsk inventory` also show or scan `.claude/skills`.

## Load Verification

Verify the router is visible before relying on automatic behavior:

```bash
vsk doctor
vsk inventory --all
```

In Claude Code, confirm in a fresh session that the `vsk` skill instructions are loaded. The official doc states symlinked skill directories are supported, but it does not mention Windows directory junctions, which vsk uses on Windows. After `vsk sync`, run `/reload-skills` (or start a fresh session) and check that the linked skills appear. If they do not load, use copy mode or update the path according to current vendor docs.

## Safety

vsk only removes links that point into the Vault skills directory. Physical folders and links pointing elsewhere are preserved.

Before changing physical Claude Code skills:

```bash
vsk inventory --all --json
vsk conflicts --json
```

Do not delete physical skill folders directly. Use quarantine when cleanup is required:

```bash
vsk quarantine <path> --reason "manual cleanup"
```
