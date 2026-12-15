# Antigravity vsk Setup

## Install

Antigravity's global skills path is:

```text
~/.gemini/config/skills/
```

`~/.gemini/antigravity/skills/` is a legacy, pre-migration directory. `vsk inventory` still scans it and reports its entries as `antigravity-legacy`; vsk does not link new skills there. `vsk doctor` warns if your configured global skills directory still points at the legacy path.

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
