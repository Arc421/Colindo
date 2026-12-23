# Verdict criteria

Each audited item gets ONE verdict, one piece of evidence and one exact action. No verdict without evidence (path:line, measurement, official page).

## Verdicts

| Verdict | When | Typical action |
|---|---|---|
| DELETE | No longer used: replaced by a native feature, exact duplicate, never used and worthless, broken with no useful fix | Back up, then delete or disable |
| DISABLE | Useful one day but costs context every day (plugin skills never invoked) | `skillOverrides` to `off` or `name-only`, disable the plugin in `/plugin`, or remove it from the account |
| CONVERT TO HOOK | A rule written in .md that must hold every time and bears on a checkable action (tool, file, command, send, deletion, network, format after edit) | Write the hook, test it, then remove the rule from the .md (or cut it to a one-line reminder) |
| CONVERT TO PLUGIN | Several related pieces scattered around (skills + hooks + agents + scripts), especially if they exist on several machines | Group them into a versioned plugin of a private marketplace |
| CONVERT TO SKILL | A multi-step or topic-specific procedure, loaded every session in a CLAUDE.md | Move into a skill (loaded only when used) or a rule with `paths:` |
| MERGE | Two items do the same thing (two skills, two notes, two agents) | Keep the best, redirect or delete the other |
| TRIM | Still has a purpose but written for an old model, or too long | Full rewrite proposed (before / after) |
| REPAIR | Breaks or will break: interpreter not found, missing script, invalid JSON, dead import, removed model ID, `budget_tokens`, prefill | Exact fix and test |
| ARCHIVE | Dated brain note older than 14 days | Lasting facts into the notes, then move to `archive/` |
| KEEP | Useful and up to date | Nothing. Say it in one line, grouped |
| TO DECIDE | A choice that belongs to the user (cost against comfort, subscription, hobby plugin) | Ask the question with both options and their figures |

Items marked 🔒 are the user's decisions written in the brain (decision, preference and security notes, or listed in "Colindo audit, local details"). Never propose deleting them. You may propose to REPAIR, TRIM or CONVERT them (for example into a plugin) or flag a contradiction, citing the decision.

## Signals by category

### Instruction files (CLAUDE.md, CLAUDE.local.md, AGENTS.md, rules, bodies of skills and agents)
- Written for an old model: emphatic capitals (CRITICAL, MUST, ALWAYS, NEVER…), repetitions of the same constraint, threats ("this is EXTREMELY important"), "think step by step", "ultrathink", anti-laziness instructions ("be thorough", "if in doubt use the tool", "always search"), old or removed model ID, `budget_tokens`, prefill. → TRIM or REPAIR. Show the rewritten sentence.
- Overload of hard rules: many prohibitions or step-by-step "how", without the reason. The model over-applies the rule and looks less for other ways. → TRIM: write the goal, the reason and the way to check, leave the path free. Safety, money, deletion and sending limits stay strict, as a hook if possible.
- Line-by-line test: if you remove it, does Claude get it wrong? If not → DELETE.
- The native feature already does it (see `models.md`, "native" table) → DELETE the instruction.
- An imperative rule on an action ("never delete", "always send through X", "never Chrome") → CONVERT TO HOOK if it can be checked on a tool's input; otherwise it stays in .md.
- Already enforced by an existing hook → DELETE the .md copy (or a one-line reminder if the hook blocks without explaining).
- More than 200 lines, or a section that only serves one folder → CONVERT TO SKILL or a `paths:` rule.
- The same line in several files (`duplicates.lines_across_files`) → keep a single copy at the right level (user level if it applies everywhere).
- Contradiction between two files or with the brain → flag both passages; the user's most recent decision wins, the other passage gets fixed.
- `@` import of a missing file, cited path that no longer exists → REPAIR.
- Preference that already exists in the brain or the app's memory: a single place is authoritative (the brain). The .md keeps at most a pointer.

### Skills and commands
- Duplicate name or role (`duplicates.skill_names`, similar descriptions) → MERGE.
- Never invoked according to `/skill-doctor` and costly in the listing → DISABLE or DELETE.
- The total listing exceeds the budget (about 1% of context, i.e. ~10,000 tokens out of 1M): descriptions get cut and the affected skills trigger badly → propose disabling in order of cost / usefulness.
- `.claude/commands/*.md` command: still works. Migrate to a skill only if it needs extra files.
- Skill that spells out a procedure the model does on its own today → TRIM (keep the "what", remove the step-by-step "how").

### Plugins (claude.ai account and installed)
- Outside the user's life (tools for other countries, jobs they do not do) → TO DECIDE, with the listing cost.
- Overlaps a connector or another plugin → MERGE or DELETE the weaker one.
- Hooks that run on every prompt or at every end of turn (UserPromptSubmit, Stop with a model review): put a figure on the cost, check the value follows.
- Hook whose interpreter does not work on this machine (`check.ok = false`: `python3` = Store alias on Windows, `bash` = WSL, missing script) → REPAIR or DISABLE on this machine.
- `bin/` folder: claude.ai and Cowork refuse to install these plugins.

### Agents
- `model` pinned to an old ID (e.g. `claude-sonnet-4-5`) → REPAIR (alias `haiku`, `sonnet`, `opus` or current ID).
- Effort inherited from an old model → TO DECIDE along with the recalibration (see `models.md`).
- Same agent twice (two folders, two machines) → CONVERT TO PLUGIN or MERGE.

### Hooks
- Hook that prints what Claude Code already loads (AGENTS.md, a CLAUDE.md) → DELETE.
- SessionStart or UserPromptSubmit hook that injects a lot of text: measure it (cap of 10,000 characters per output); what is not useful every session moves to a skill.
- Hooks with the same role on several machines in different languages → CONVERT TO a single PLUGIN.

### Connectors and MCP servers
- Connector never used, or covered by another (several flight comparators, two accesses to the same mailbox) → TO DECIDE or DELETE.
- Local MCP server that no longer starts → REPAIR.
- Connector incompatible with the machine (the brain notes it) → DELETE on this machine.

### Hygiene
- Backups that probably contain secrets (`hygiene.backups[].likely_secret`) → DELETE the oldest, keep the latest.
- Full trash folders (`skills/.trash`) → DELETE after checking no wanted skill is sleeping there.
- Large folders (`projects`, `file-history`): Claude Code already cleans them according to `cleanupPeriodDays`; flag only if huge.

## Evidence and figures

- Cost of an always-loaded text: characters / 4 ≈ tokens, multiplied by the number of sessions or prompts.
- Cite `path:line`, the inventory measurement, or the official URL. "I think" and "maybe" are forbidden in the report: write what is verified, and mark `uncertain` what is not so the engineer settles it.
