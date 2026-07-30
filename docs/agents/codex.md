# Codex vsk Setup

## Install

Codex may have skills under `~/.codex/skills` and plugin-provided skill caches. Treat these as separate from the vsk Vault.

Run the interactive wizard and select Codex, or use the explicit non-interactive form:

```bash
vsk onboard
vsk onboard --agent codex --yes
```

The wizard previews the target before linking. It never imports `find-skills` unless you explicitly opt in.

vsk stores managed skills in:

```text
~/.vsk-vault/skills/
```

Use read-only inventory before importing or changing Codex skills:

```bash
vsk inventory --all
```

## Project Link

vsk links selected project skills into:

```text
.agent/skills/
.agents/skills/
```

These links are project-local. They do not replace Codex's own installed skill folders.

## Load Verification

Run:

```bash
vsk doctor
vsk conflicts --json
```

Then verify in Codex that the expected skills are available in the session. If the Codex skill discovery path differs from `~/.codex/skills`, follow current Codex documentation.

## Safety

Codex physical skills are marked by inventory with:

```text
physical-skill-requires-user-decision
```

That means vsk will not delete them automatically. Decide whether to keep them local, import a reviewed copy into the Vault, or quarantine an obsolete copy.
