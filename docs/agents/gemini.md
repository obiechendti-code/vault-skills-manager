# Gemini vsk Setup

## Install

vsk currently defaults the global skill directory to:

```text
~/.gemini/config/skills/
```

The onboarding wizard links the vsk router there only after Gemini is selected and the plan is confirmed:

```bash
vsk onboard
# Non-interactive alternative:
vsk onboard --agent gemini --yes
```

`find-skills` is a separate opt-in and is not installed automatically.

## Project Link

Project-local skills are linked from the Vault into:

```text
.agent/skills/
.agents/skills/
```

The project profile is stored at:

```text
.vsk/skill-profile.json
```

## Load Verification

Run:

```bash
vsk doctor
vsk status
vsk inventory --all
```

Then open a Gemini agent session and confirm `vsk` is available as a loaded skill.

## Safety

Before changing physical global Gemini skills:

```bash
vsk inventory --all
vsk conflicts --json
```

Only run quarantine or other cleanup commands after reviewing the inventory output.
