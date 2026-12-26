# Privacy

Colindo has no telemetry, no account and no server of its own. Nothing is sent to its author. It runs on your machine, inside Claude Code.

What Claude reads, including what Colindo hands to it, is part of your conversation and goes to Anthropic like the rest of it, under the terms of your Claude account.

## What it reads

- **Your messages**: to spot the `/colindo:level` command and requests that hold several tasks, ask for something to be made, or leave Claude alone for the night. Not stored by Colindo, except what you agree on for a night: its goal, its details and what waits for you.
- **Agent calls**, and the settings at the top of your own agent files: to check them.
- **Shell commands**: to spot a `git push`. Before one, it reads your git settings and what would be sent (commits, tags, Git LFS files).
- **Every shell command and connector call during a night** (`/colindo:night`): to refuse what you did not allow. The ones refused are noted for the report.
- **Your plan usage** (percentages and reset times), where Claude Code gives it, and the power source of the computer, for night mode.
- **The files Claude changes and the commands it runs** (levels `full` and `strict`): to know whether anything was tried since the last change. The file name and a short form of the command are noted, see below.
- **Large command and connector outputs** (level `medium` and up).
- **The conversation file** Claude Code keeps on disk, after a compaction (level `medium` and up): your requests, your answers, refusals, tasks, changed files and errors are extracted and given back to Claude. No copy is made.
- **Your Claude setup**, only when you ask for an audit: instruction files, settings, `~/.claude.json`, skills, plugins, agents, MCP configuration, and your brain. The inventory script masks the secrets it recognises; it may miss some.

## What it writes and keeps

`~/.claude` below means your Claude config folder. The plugin data folder is Colindo's folder under `~/.claude/plugins/data/`.

| What | Where | Kept |
|---|---|---|
| Settings: level, language, setup, browser tests, how to reach your brain | `~/.claude/colindo/config.json` | until you delete it |
| One log per session: agents started, tokens kept out, level, advice given; names of the code files and pages changed; programs run, with their time and whether they failed, common words such as `test`, and files of the project (nothing else from the command); the start of the messages Claude schedules for later, so that they never pass for yours | `~/.claude/colindo/sessions/` | removed after 30 days, when a new session starts |
| Nights: goal, tasks, verdicts, refused commands, figures | `~/.claude/colindo/nights/` | removed after 30 days, when a new session starts |
| Last known plan usage | `~/.claude/colindo/limits.json` | replaced as you work |
| Receipts: what Claude says it tried, your screenshots if it adds some, and the programs run in that session | `~/.claude/colindo/receipts/`, or where you ask | until you delete them |
| Your visual taste profiles | `~/.claude/colindo/taste/`, and your brain if you linked one | until you delete them |
| **Large outputs, in full and as is** | plugin data folder, `outputs/` | see below |
| Date and size of each reduced output | plugin data folder, `outputs/report.tsv` | until you delete it |
| Models already known, audit reports and inventories | plugin data folder | until you delete them |
| Models seen, written when you adapt Colindo to a new model or run the audit | `models-seen.json` and `models-audited.txt`, in the plugin's data folder (`~/.claude/colindo` if the script is run by hand) | until you delete it |
| Backups made before an audit changes a file: **they can contain secrets** | `~/.claude/backups/colindo-audit-*`, `*.bak-colindo-audit-*` next to the file | until you delete them |

**Kept outputs can contain passwords, keys or personal data**, if the command or connector printed them. They are readable by your user account only (on macOS and Linux). A session's folder is removed once it has received nothing for 7 days, the next time a session starts or resumes, or at the next large output. If you stop using Claude Code, they stay.

When you ask, or agree, it also writes: notes in your brain, a new brain folder (`~/colindo-brain` by default), images and `CREDITS.md` in your project, a `HANDOFF.md`, and the changes you approve after an audit.

At level `off`, the hooks still note the level of the session and clean old files.

## Your brain

If you link one, Claude is told how to reach it at each session (level `medium` and up), reads it when the topic calls for it, and writes there on its own what lasts (decisions, preferences, lessons), saying so. It is told never to write a password, key, bank detail or ID number. A brain that is an online connector receives what is written to it.

## What leaves your machine

Besides your conversation with Claude:

- **Guard before a push**: `git ls-remote` to the address you are pushing to, with your own git credentials, to learn which commits it already has.
- **Images** (on request, and by itself at level `full`): your search words and the downloads go to Openverse, Wikimedia Commons, Poly Haven, ambientCG, Pexels (only if you set `PEXELS_API_KEY`, which is sent to Pexels alone) and the image servers they use (Flickr, rawpixel, StockSnap and others). The requests carry the name of the tool and the address of this repository, not yours; the servers see your IP address.
- **Model list** (audit, adapting to a new model): a download of Anthropic's public models page.
- **Skills that make Claude go online**: documentation and guides (`docs`, `better-prompt`, `update`, `audit`), your own sites (`taste`), the page under test (`test`), web search by agents. `test` can install `playwright-cli` from npm and download a browser, and asks first.

The level band above the prompt reads local files, writes the last known plan usage, and saves the level when you change it there.

## Delete everything

Say "uninstall Colindo": it lists what would go, waits for your yes, and asks separately about the audit backups in `~/.claude/backups/`, since they are your way back. It cannot find the `*.bak-colindo-audit-*` copies an audit left next to files outside `~/.claude`: the audit report names them.

By hand: `claude plugin uninstall colindo@colindo` (without `--keep-data`) and `claude plugin marketplace remove colindo`, then delete `~/.claude/colindo/` and the audit backups listed above. Your brain notes and the files in your projects are yours: delete them if you want to. What was sent to a service or to Anthropic is governed by its own rules.
