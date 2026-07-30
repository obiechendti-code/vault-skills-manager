# Claude Code vsk Setup

## Install

Claude Code users should keep `vsk` as the router skill and place optional skills in the Vault rather than enabling every skill globally.

The exact Claude Code global skill directory can change by product version. Confirm the current path with official Claude Code documentation before copying or linking `vsk/SKILL.md`.

Recommended first steps:

```bash
vsk onboard
# Non-interactive alternative:
vsk onboard --agent claude-code --yes
vsk packs list
```

Review the displayed target path before confirming. `find-skills` is optional and is not installed by default.

## Project Link

vsk links project-local skills into:

```text
.agent/skills/
.agents/skills/
```

If `.agents/skills/` exists, vsk prefers it. Otherwise vsk uses `.agent/skills/`.

## Load Verification

Verify the router is visible before relying on automatic behavior:

```bash
vsk doctor
vsk inventory --all
```

In Claude Code, also confirm in a fresh session that the `vsk` skill instructions are loaded. If Claude Code does not load the configured folder, update the install path according to current vendor docs.

## Safety

Before changing physical Claude Code skills:

```bash
vsk inventory --all --json
vsk conflicts --json
```

Do not delete physical skill folders directly. Use quarantine when cleanup is required:

```bash
vsk quarantine <path> --reason "manual cleanup"
```
