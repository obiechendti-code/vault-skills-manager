# Antigravity vsk Setup

## Install

Antigravity-related skills may exist in:

```text
~/.gemini/antigravity/skills/
```

This path is supported by vsk inventory as a known location. Confirm current Antigravity behavior if your installation uses a different directory.

Run the wizard and select Antigravity, or use:

```bash
vsk onboard --agent antigravity --yes
```

Review the displayed target before confirming. Third-party `find-skills` is not installed by default.

## Project Link

vsk project-local links use:

```text
.agent/skills/
.agents/skills/
```

The project profile is always stored at `.vsk/skill-profile.json`.

## Load Verification

Run:

```bash
vsk inventory --all
vsk conflicts --json
```

Confirm that Antigravity sees the router skill in its configured skill directory before relying on automatic sync.

## Safety

Antigravity and Gemini folders often contain duplicate links. Treat duplicate names as review items:

```bash
vsk conflicts --json
```

Use quarantine before removing any physical folder.
