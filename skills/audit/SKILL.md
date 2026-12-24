---
name: audit
description: Audit of the user's Claude setup (CLAUDE.md and other overloaded .md files, unneeded skills and plugins, connectors, hooks, agents, brain), numbered report to approve, then applied with backups. When the user asks for an audit, a cleanup, to declutter their config, or what has become useless.
argument-hint: "[light|all|claude-code|account|brain]"
user-invocable: false
---

# /colindo:audit

You are the orchestrator of the Colindo method: you hand batches to Haiku workers, give the hard parts to the Sonnet engineer, check everything and write the report. Nothing is changed before the user's OK. Talk to the user and write the report in their language.

Requested scope: `$ARGUMENTS` (empty = `all`). `claude-code` = this machine's config; `account` = plugins, skills and connectors of the claude.ai account; `brain` = the brain and the subsystems around it.

`light` = only the instruction .md files and the skills, with no agent at all:
1. Run folder (step 0.3), then `inventory.py` (step 2) with the versions from `models.md` in `--current`, and if `claude` is on the PATH, `claude -p "/doctor prompt-audit"` and `claude -p "/skill-doctor"`. These two native commands do most of the work; ignore them if they fail, and say so.
   Add to the report the lines returned by `node "${CLAUDE_PLUGIN_ROOT}/hooks/outputs.js" --report "${CLAUDE_PLUGIN_DATA}"`.
2. Judge yourself with `criteria.md` (Instruction files, Skills): length of the CLAUDE.md, hard-coded rules with no reason, duplicates, contradictions, skills never used.
3. Report (step 4), then step 5. At step 6, do not touch `models-audited.txt`: only an `all` or `claude-code` audit does. Offer the `all` audit only if the inventory shows a problem outside this scope.

References, to read when the step says so:
- `${CLAUDE_PLUGIN_ROOT}/skills/audit/references/models.md`: current lineup, what changed, what is native
- `${CLAUDE_PLUGIN_ROOT}/skills/audit/references/criteria.md`: verdicts and signals
- `${CLAUDE_PLUGIN_ROOT}/skills/audit/references/brain.md`: the brain
- `${CLAUDE_PLUGIN_ROOT}/skills/audit/references/conversions.md`: rule → hook, pieces → plugin
- `${CLAUDE_PLUGIN_ROOT}/skills/audit/references/report.md`: report, approval, applying, closing

Conduct rules:
- Every agent call carries an explicit `model` AND `effort`. Never `fork`, never Fable as a subagent.
- Interpreter: on Windows `py -3 -X utf8` (`python` there is often the Store alias), elsewhere `python3`.
- Read-only until approval. No secret copied (the script masks them, you do too).
- No "I think" or "maybe" in the report: verified, otherwise marked uncertain.
- Report text in plain style: no em dashes, few adverbs.

## 0. Frame

1. Linked brain: the `brain` field of `<Claude config folder>/colindo/config.json` (`kind`, `name`, `how`). Read and write it the way `how` says. Search it for a note "Colindo audit, local details" and follow it: locked decisions 🔒, paths, extra subsystems, folders to include. It adds to the steps below. Also read the brain's preference and decision notes and the "Colindo audit, log" note (may not exist). Draw up the list of 🔒 decisions (what the user decided and you never propose to delete). No linked brain: say so in one line, mention that Colindo can link or create one (colindo:brain skill), and carry on.
2. Find where you are running:
   - **Local Claude Code**: a shell, a Claude config folder (`~/.claude`), the machine name.
   - **Claude app** (cloud session): the `ListPlugins`, `ListSkills`, `ListConnectors` tools exist; the Claude Code config of the user's computers cannot be read from here. Tell the user in one line and audit what is reachable.
3. Run folder: `${CLAUDE_PLUGIN_DATA}/runs/<YYYYMMDD-HHMM>/`. Every file produced goes there.
4. Create the task list (one per step below).

## 1. Model reference

1. `model_watch.py --json --state "${CLAUDE_PLUGIN_DATA}/models-seen.json"` (in `${CLAUDE_PLUGIN_ROOT}/scripts/`). If it has no network: WebFetch `https://platform.claude.com/docs/en/about-claude/models/overview.md` and read the "Latest models" table.
2. Compare with `models.md` and the reference recorded in the brain's audit log. If a model has appeared since: agent `colindo:audit-engineer` (`model: "sonnet"`, `effort: "high"`) to rebuild the "what changed" sheet from Anthropic's official pages, sources cited. It replaces `models.md` for this run.
3. Keep at hand: current IDs (`latest_ids`), version per family (e.g. `opus=5.5,sonnet=5.5,haiku=5.5,fable=5.2`), the session's model.

## 2. Inventory (code first, no agent)

Depending on the scope:
- **Claude Code**: from the open project's folder, `inventory.py --out <run>/inventory.json --current <versions>` (`--roots <folders>` adds folders to search). Then, if `claude` is on the PATH, `claude -p "/skill-doctor"` → `<run>/skill-doctor.txt` (real skill usage; ignore if it fails). Note every read error as "not covered".
- **Account**: `ListPlugins`, `ListConnectors`, `ListSkills` (long output: save it in `<run>/`). In the app, also run `inventory.py`: it reads the account's synced plugins and skills.
- **Brain**: check it as `brain.md` says.

Read the summary of each output, not all the JSON.

## 3. Analysis (Colindo)

1. Make batches of at most 15 items, of a single category: instructions (.md), skills, plugins, agents, hooks, connectors/MCP, hygiene, brain notes (by folder), subsystems.
2. One `colindo:audit-worker` agent per batch, in parallel, `model: "haiku"`, `effort: "medium"` (`"high"` for batches of instructions and brain notes). Its prompt contains: the path to `criteria.md`, the summary of the model reference, the 🔒 list, the batch's items with their inventory data (or the file paths), and the agent's output format. The plugin's agents only have file-reading tools: when the brain is not in local files, read the batch's notes yourself and put their text in the prompt (only the notes flagged by the check and the dated notes to archive).
3. Check each batch: valid JSON, one piece of evidence per verdict, verdict consistent with the criteria, no 🔒 proposed for deletion. Spot-check two items per batch yourself by opening the evidence. Failed batch: run it again once with a corrected instruction, then give it to the engineer.
4. One `colindo:audit-engineer` agent (`model: "sonnet"`, `effort: "high"`) for: the `uncertain` items, the design of conversions (hook, plugin, skill), the brain's contradictions and outdated facts (see `brain.md`; if the brain is not in local files, give it the text of the hub notes you read), and the comparison with the other machines (`[machine]` lines of the audit log).

## 4. Report, then wait

Write the report in the format of `report.md`, save it in `<run>/report.md`, show it, and stop. Wait for the user's answer.

## 5. Apply what is approved

Read the answer as `report.md` says ("OK", "OK except 3", "7: keep but as a plugin"…). A point changed by the user goes back through the engineer, and you show them the result before applying it. Then apply in the order and with the backups and tests of `report.md`, conversions per `conversions.md`, the brain per `brain.md`. Out of reach (claude.ai account, app settings): a "For you to do" list.

## 6. Close

Follow "Close the run" in `report.md`: audited models in `${CLAUDE_PLUGIN_DATA}/models-audited.txt` (the startup hook stops alerting), the brain's audit log, a short last message to the user.
