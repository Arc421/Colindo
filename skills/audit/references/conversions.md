# Conversions: .md rule → hook, scattered pieces → plugin

Use for the CONVERT points the user approved. The engineer designs, a worker writes, the orchestrator tests before removing anything from the old location.

## Choose the event

| The rule says… | Hook | How it acts |
|---|---|---|
| "never do X with this tool / command / file" | `PreToolUse` with `matcher` (tool name) and `if` (e.g. `"Bash(git push*)"`, `"Edit(*.env)"`) | Denial: JSON output `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"<why, read by Claude>"}}` or exit code 2 with the reason on stderr. `"ask"` to have the user confirm |
| "always format / check after a change" | `PostToolUse` matcher `Edit\|Write` | Runs the tool, returns the error to Claude if needed |
| "at the start of each session, load / remind …" | `SessionStart` (matcher `startup`) | Text on stdout = Claude's context (10,000 characters max); `systemMessage` = message to the user |
| "remind yourself on every request …" | `UserPromptSubmit` | Costs on EVERY prompt: keep it for truly cross-cutting rules, short text |
| "before finishing, check that …" | `Stop` | Code 2 = Claude takes over again with the reason |
| Judgment (tone, style, priorities, "prefer") | None | Stays in CLAUDE.md or a skill |

`if` field: only on `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `PermissionDenied`. PreToolUse format: `decision` / `reason` at the top level and the values `approve` / `block` are obsolete; old hooks that use them are to REPAIR.

## Writing the hook on Windows

On many Windows machines `python` is the Microsoft Store alias (does not work) while `py -3` works, `bash` on the PATH is the WSL one, and Git Bash may be installed with `CLAUDE_CODE_GIT_BASH_PATH` empty. Check on the machine.

- **Python script**: exec form, no shell, the safest on Windows:
  `{"type":"command","command":"py","args":["-3","<path>\\hook.py"],"timeout":10}`
  `py.exe` is a real executable; `python3`/`python` may be the Store alias.
- **Bash script**: `"shell":"bash"` (Git Bash) and command `bash "<path>/hook.sh"`; builtins only, to stay fast. First check that Claude Code finds Git Bash (otherwise set `CLAUDE_CODE_GIT_BASH_PATH` in `env` of `~/.claude/settings.json`).
- **PowerShell**: `"shell":"powershell"`, no interpreter to install, slower startup.
- In a plugin: paths with `${CLAUDE_PLUGIN_ROOT}` (never hard-coded), state in `${CLAUDE_PLUGIN_DATA}`.
- The hook reads the event's JSON on stdin (`tool_name`, `tool_input`, `cwd`, `session_id`…). When in doubt it lets through (exit 0, nothing): a crashing hook must not block the user.

## Test before removing the rule

1. Replay the hook by hand with a simulated input: `echo '{"tool_name":"Bash","tool_input":{"command":"git push"}}' | py -3 hook.py` → denial expected; a harmless input → nothing.
2. Settings JSON valid (`py -3 -m json.tool settings.json`).
3. In a session: `/hooks` shows the hook; trigger the real case once.
4. Only then remove the rule from the .md (or cut it to one line: "enforced by hook X").

## Grouping into a plugin (private marketplace)

Typical case: the same method exists in two versions on two machines (a `.js` hook on one, a `.py` hook on the other) with its agents copied in two places. A single plugin installs it the same way everywhere and updates with one command.

```
my-method/
├── .claude-plugin/plugin.json      {"name":"my-method","version":"1.0.0","description":"…"}
├── hooks/hooks.json                {"hooks":{…}}   (paths via ${CLAUDE_PLUGIN_ROOT})
├── hooks/guard.py
├── agents/worker.md, agents/coder.md
└── skills/<name>/SKILL.md          (if a procedure goes with it)
```

Marketplace: a folder (or a private GitHub repository of the user) with `.claude-plugin/marketplace.json`:
```json
{"name":"my-plugins","owner":{"name":"<the user>"},
 "plugins":[{"name":"my-method","source":"./plugins/my-method","description":"My method"}]}
```
Install on each machine: `/plugin marketplace add <folder or user/repository>` then `/plugin install my-method@my-plugins`. Update: change `version`, then `/plugin marketplace update my-plugins`.
Alternative without a marketplace: upload the plugin to the claude.ai account; it then syncs to the app and to Claude Code (no `bin/` folder, refused by claude.ai).

Checks: `claude plugin validate <folder>` must pass; kebab-case names; never a name starting with `claude-` or `anthropic-`. After installing, remove the old copies (hooks in `settings.json`, agents in `~/.claude/agents`) only once the plugin is verified in a session, otherwise both run twice.
