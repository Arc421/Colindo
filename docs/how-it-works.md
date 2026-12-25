# How Colindo works

The details behind the [README](../README.md). For what it reads, keeps and sends, see [PRIVACY.md](../PRIVACY.md).

## Four agents

<p align="center">
  <img src="../assets/agents.png" width="880" alt="A hand held out above four rings of steel, copper, black and pale gold, floating in a circle">
</p>

| Agent | Model, effort | Tools | What it is for |
|---|---|---|---|
| `colindo:worker` | Haiku, medium | files, shell, web | search, read, sort, simple writing |
| `colindo:coder` | Sonnet, medium | files, shell | write or fix a part of the code |
| `colindo:critic` | Opus, medium | read, shell, the tester for web pages | judge whether the result reaches the goal, without the reasoning |
| `colindo:tester` | Sonnet, medium (Haiku for a simple check) | files, shell | use a web page like a visitor: clicks, forms, hidden errors, phone width |

The critic can start the tester itself when the result has a web page. None of them has a connector or a skill. Night mode and `/colindo:check` add `colindo:checker` (Sonnet, effort high). The audit adds two, read-only: `colindo:audit-worker` (Haiku) and `colindo:audit-engineer` (Sonnet, effort high, with the web).

Without Colindo, a general-purpose agent leaves with everything:

```text
Agent(model: "sonnet", effort: "high", prompt: "Goal: code the menu")
→ it loads every tool and connector, useful or not
```

With Colindo, Claude is pointed once per session to a lighter agent. Agents that a skill or another plugin asked for are left alone. At level `strict`, the call is refused before it starts, whoever asked for it:

```text
Colindo: a general-purpose agent loads every connector: use colindo:worker (standard) or colindo:coder (code).
If it really needs a connector, add a line "Connector: <name>" to the brief.
```

## The path of a request

1. **Checkable goal**: if the request is vague, `ask-me` first asks the questions that matter. Then we set what we want and how we will know it is done.
2. **Loop**: try, check, fix, 3 attempts at most, proof at the end. Long work without you: night mode, below.
3. **Work in parallel**: a list of things to do or fix is first split by file or area. Parts that touch different files go out together, one agent each, with a Goal / Check / Means / Limits / Output brief. The orchestrator, the main conversation, keeps what is tiny, shared, or within its reach only, and moves it forward instead of waiting for a build.
4. **Failure**: Haiku fails, we try again on Sonnet with the reason. Sonnet fails, the orchestrator explains and asks before trying itself.
5. **Independent critic**: for non-trivial development or creation, `colindo:critic` gets the main goal and the result, nothing else: no reasoning, choices or doubts. The orchestrator judges its remarks against the request. 3 passes at most; if only minor points are left, it stops and reports them.
6. **Report**: `Task: … | Status: done / partial / failed | Proof: …`, then the state of things and the next steps.

## The day: questions first, no "done" without a try

At levels `full` and `strict`. Four things, all in `hooks/day.js` except the last.

| What | How |
|---|---|
| Questions first | a message that asks for something to be made gets a note: list the choices left open, ask if there is one. The first file written without any question is refused, once per session: Claude asks, or writes again if nothing is open |
| The lock on "done" | code or a page changed and nothing run since: the answer is sent back, to try it. Once per change, so that "it cannot be tried here, because…" is an answer. Reading, moving or formatting files does not count as trying, nor does a command that failed. Checking the syntax is enough for the lock, not for the receipt |
| The record | each command that ran, with its time, and whether it failed: the name of the program, common words such as `test` or `build`, and files of the project. Nothing else from the command, since any word can be a password: a program it does not know is noted as "a program" |
| The receipt | `scripts/receipt.js` makes one page from what Claude tried and did not, and adds the record itself. The title is worked out, nobody chooses it: a failure gives "Not finished"; something left untried, or changed after the last run, "Not everything was tried"; and "Done, says Claude" when Colindo saw nothing run but a build, or when a last run failed |

<details>
<summary>What it does not do</summary>

- Something ran is not the same as it is right. The lock stops the bare "done"; `/colindo:check`, the critic and your own eyes do the rest.
- It sends Claude back once, not until it works. A lock without a way out would trap you when something cannot be tried here.
- A failure the command itself hides (`npm test | tail`, `|| true`) looks like a success to it. Tests started in the background satisfy the lock, but not the receipt. A server started does not: a page has to be opened.
- A word or a colour changed in a page, a note or a text file, does not trigger it. Nor does "do not test".
- What asks for something to be made is guessed from words, in English, French and a few others. A clear request with a file name in it goes straight through.
- What the receipt says was tried is Claude's word. Only the last list is Colindo's, and it covers the whole conversation: keep one conversation per client.
- A file replaced by `cp`, `mv`, `git apply` or `git checkout` does not trigger the lock.

</details>

## Night mode

`/colindo:night`, or by itself at levels `full` and `strict` when you say you are leaving. Four moments:

1. **Before you leave**: Claude goes through the work in its head and asks everything it would have asked at 3 a.m.: the result, the forks, what must not be touched, what may be done that cannot be undone, the time, the usage, the computer, the extras. The last card shows each task with what will prove it.
2. **Rehearsal**: tests, tools, sites and permissions are tried while you can still say yes.
3. **Alone**: one line per finished task. A failed check is fixed; after three, another approach; then the task is dropped and its files put back.
4. **When you come back**: what is finished, what is not, what waits for your yes, the figures, how to try it.

What is code, and does not depend on Claude's good will:

| Lock | How |
|---|---|
| A task is done only once proved | the hook reads the verdict in the report of `colindo:checker`, an agent that knows the goal and the proof, not how the work was done. "Pass, except this point" counts as a failure, and the same agent cannot turn its own failure into a pass. Under git, a file changed after the final check makes that check start again, eight final checks at most. After six that failed, the night can end, and the report says so first |
| The night does not stop halfway | the `Stop` hook sends Claude back to the next step until the plan, the final check and the critic are through, or the time is over. Only you can stop it before, by writing. A task is given up only after four failed checks, when the checker confirms that nobody but you can unblock it, or when the time or the usage you gave is nearly used up |
| Nobody is asked anything | questions, plans to approve and permission requests are refused, noted, and the work goes on. It never gives a permission in your place |
| Nothing irreversible without your tick | pushes, merges, publications, messages, payments and deletions are recognised by the words of the command or the name of the connector's tool. A push can be limited to one branch; rewriting or deleting on the remote is a separate tick. In the project, what git holds or what the night made can go; the usual ways to delete or empty a file that only exists there, like a `.env`, are refused |
| It survives a compaction | the plan is in a file, and comes back with the next step |
| The computer stays awake | a small process asks the system, and lets go at the end, at your hour plus one, or if Claude Code closes; it starts again when you resume the session. The night refuses to start on battery. Sleep or shutdown at the end is dropped if somebody used the keyboard or the mouse in the last 5 minutes (Windows, macOS) |

**Where it comes from.** On the night of 23 to 24 December 2026, Claude spent 13 hours criticising and improving a 3D house one can walk through, with the same method given by hand, before it was a mode of Colindo. The user looked in during the first hours, then not at all for the last ten. It noticed that an export had failed while its script carried on, and fixed the script; it measured stutters in front of the house, and its last report says they are gone. It also ended with points it called "still to improve", which night mode would have sent back to work or put first. So this run is proof of the method, not of the locks above: those are tested by a scripted night in the real Claude Code (`tests/test_night.js`).

<details>
<summary>What it does not do</summary>

- Closing the lid, a power cut, a restart or a lost connection still stop the work. Open the same conversation again (`claude --continue`) and the plan comes back; say how long it has from now, since the time lost is not given back by itself. If the computer slept, the report says from when to when.
- In a permission mode that asks (default, accept edits, plan, don't ask), what needs a yes would be refused all night: it asks you to switch before starting. It never switches by itself.
- The list of irreversible actions is a net, not a wall. It knows the common commands, not all of them, nor every way to write one: a script that pushes or sends by itself gets through, and so does a click in a browser. Claude Code's own permissions stay in charge.
- A verdict is an agent's: it runs the proof, but can miss what nobody thought of. Hence the card where you approve the proofs.
- The part of the week to keep is only watched where Claude Code gives the figure (terminal and desktop app, recent versions), and only between tasks. Waiting for a usage limit to reset is Claude Code's own feature: three times at most.
- Cloud chats: nothing to keep awake, and no usage figure.
- Screen off by command is not possible on Windows with Modern Standby, nor on Linux with Wayland.
- "I am leaving" is recognised by words in a few European languages; beyond that, Claude has to understand it by itself.

</details>

## Memory after compaction

<picture>
  <source media="(max-width: 600px)" srcset="../assets/memory-mobile.svg">
  <img src="../assets/memory.svg" width="880" alt="A conversation full of logs, file reads and small talk, with four lines that matter. After a compaction, Colindo brings back only those four: the request, the choice, the refusal and the open task">
</picture>

A long conversation is mostly noise: logs, files read twice, trials that led nowhere. When it gets summarised, your decisions can sink with the rest. Colindo acts twice:

1. **Before**, it tells the summary what to keep: goal, exact state, decisions, failures, useful values, next action.
2. **After**, it brings back what you decided, in your words: your requests (even those sent while it was working), your answers, the actions you refused and why, open tasks, changed files, the last errors. 9,500 characters at most. A long request is cut and marked with "…", and the path to the full conversation lets Claude find the rest.

It stores nothing more: it rereads the conversation Claude Code already keeps on disk.

## Your brain

What lasts beyond a conversation goes into your own notes. Say "link my notes" for the ones you have, or "make me a brain" for a new folder of Markdown notes: an index, preferences, decisions, lessons, projects, people. Any Markdown editor opens it.

Colindo reads it when the topic calls for it, and writes there what lasts (decisions, preferences, lessons) plus whatever you ask it to note, and says so. It is told never to write a password, key or bank detail there.

## Your taste

Popular design skills apply their author's taste. Colindo learns yours. If you have a brain, it starts by itself with what your notes, sites and brands already show, opening the real pages since notes get old; then it asks what is missing. No brain: it asks straight away, with reference images. After that it learns from a site you like, a picture, a "too AI" said in passing. It keeps one short file per use (a brand, a kind of document, a side project) in Claude's config folder on your machine, copied into your brain if you linked one so that your other computers have it, creates a new one when two tastes do not go together, and asks for a reference when a project has no style yet.

## The guard before a push

Before a `git push`, Colindo looks at what is about to leave: keys and passwords, files over 50 MB, more than 100 MB in total, Git LFS included. Something wrong: Claude Code asks you, with the list, and only you can let it through. The secret itself is never shown. It reads your commits locally and only asks the remote which commits it already has.

To be checked, a push must be a plain `git push` on its own line. Commit and push in one go, or a push wrapped in another program: Colindo sends Claude back to do it in two steps, without bothering you. If something could not be read in time, it says so instead of staying silent.

<details>
<summary>What it does not see</summary>

- A push made by a script, a Makefile, an editor or anything outside Claude's shell.
- Uploads other than a push: `gh gist`, `gh release`, an API.
- The inside of binary files, archives and submodules.
- A secret under a name that does not say so. Apart from well-known tokens (GitHub, AWS, Stripe…), Colindo goes by the name next to the value (`password`, `wifi_psk`, `api_key`, `secret`…): a password called `x`, or alone in a table, goes through.
- Values that are too plain: passwords under 8 characters, or made of letters only outside `.env` and Arduino or C code; API keys under 16 characters, 12 under a name that says "secret", or 20 under any other name without "key", unless they mix several kinds of characters (then 12); encoded secrets; anything that looks like a placeholder ("example", "xxxx").
- In documentation, examples, tests, lock and minified files, it only flags private keys and tokens of a known shape, to avoid false alarms. Test keys in a library will still make it ask.

It is a safety net, not a guarantee: keep GitHub's own secret scanning on.

</details>

## Large outputs

A command or a connector returns more than 16,000 characters? The full output goes to a file. Claude gets the beginning, the end, the middle lines that look like an error, and the path to search the rest. Nothing is refused or rerun.

<details>
<summary>What it does and does not do</summary>

- Beyond 30,000 characters, Claude Code stores a command's output itself and only shows its beginning. Colindo then takes its extract from that full file, with the real end. If it cannot read it, it leaves Claude Code's answer as it is.
- The output of a failed command is not reduced: Claude Code does not allow it.
- Errors are spotted by words: some may be missing.
- The files stay on your machine. A session's folder is removed once it has received nothing for 7 days, when a session starts or resumes, or at the next large output.
- What it saved: `node hooks/outputs.js --report <plugin data folder>`, also given when you ask what Colindo saved.

</details>

## Measurements

<picture>
  <source media="(max-width: 600px)" srcset="../assets/measures-mobile.svg">
  <img src="../assets/measures.svg" width="880" alt="Tokens per agent. At startup: Explore 87,385, Colindo's worker 16,307, 81% less. The same question: 114,477 against 45,334, 60% less. Six runs, five right answers out of five in each.">
</picture>

It started with a bill: on 15 December 2026, one user's sessions had started 152 sub-agents in two days, at about 88,000 tokens each before any useful work.

| Measure | Without | With Colindo |
|---|---|---|
| Starting a Haiku agent | 87,385 tokens | 16,307 (`colindo:worker`) |
| The same question, Haiku, average of 3 runs | 114,477 tokens, 13.5 s | 45,334 tokens, 12.5 s |
| A review of the plugin, real passes | about 180,000 tokens (Sonnet) | about 76,000 (`colindo:critic`, Opus) |
| Verbose `npm install` | 25,480 characters | 6,591 |
| `apt list --installed` | 23,433 characters | 6,419 |
| An output under 16,000 characters | untouched | untouched |

**Read this before quoting these figures.** Startup depends on your connectors: the author has many, the gap shrinks if you have few. They are the size of an agent's context at its end, not the sum of its requests, and tokens are not dollars, because a good part comes from the cache. And three runs on one question do not make a law. Raw data, method and limits: [benchmarks/2026-12-22.md](../benchmarks/2026-12-22.md).

## Limits

- In chats of the Claude app, the conversation is not kept on the machine: the summary is guided, but your exact words cannot be brought back, and Colindo tells Claude so. In Claude Code on your computer, they can.
- Tested by its self-checks on Linux, Windows and macOS at every change. Used for real on Linux and Windows only.
- Memory gives back exact words, not always all of them: 600 characters per request, 1,200 for the last one, 840 for the first, about 18 answers to cards. The oldest give way when the budget is full, and Colindo says so.
- It rereads the internal format of Claude Code conversations, which is not guaranteed. If it changes, the recall stays empty and nothing breaks.
- Stored outputs contain the data as is, secrets included if there were any, for at least 7 days.
- In Claude's cloud chats, an agent cannot start another one: the critic then tests the page itself.
- The delegation reminder guesses "several tasks" from the shape of the message: list, length, a few words in English or French. It can be wrong.

## Under the hood

<details>
<summary>The hooks</summary>

| Moment | What happens | From level |
|---|---|---|
| `SessionStart` | the method in a few sentences, and the linked brain | medium |
| | alert if the model was never audited on this machine | full |
| | after compaction, the memory | medium |
| `UserPromptSubmit` | delegation reminder, only if the request looks like several tasks; new rules when the level changes; one line of welcome, once | low |
| | night mode, if the message leaves Claude alone; questions first, if something has to be made | full |
| `PreToolUse` (file changes, questions), `PostToolUse`, `PostToolUseFailure`, `Stop` | questions first, the lock on "done", what really ran | full |
| `PreToolUse` (Agent, Task) | agent checks | low |
| `PreToolUse` (Bash, PowerShell) | the guard, only for a `git push` | low |
| `PreToolUse` (Bash, PowerShell, `mcp__*`, questions, plans), `PermissionRequest`, `Stop`, `StopFailure` | night mode, only while a night runs | low |
| `SubagentStop`, `PostToolUse` (`SubagentHandback`) | reads the verdicts of the checker and the critic during a night | low |
| `SubagentStart` | counts the agents of the session | low |
| `SessionStart` (compact, resume) | the plan of the night, if one runs | low |
| `PreCompact` | instructions for the summary | medium |
| `PostToolUse` (Bash, PowerShell, `mcp__*`) | large outputs | medium |

Settings are in `colindo/config.json` in Claude's config folder (`~/.claude`), counters in `colindo/sessions/`.

</details>

<details>
<summary>The tests</summary>

```bash
for f in config colindo day guard memory outputs doctor awake risky night; do node hooks/$f.js --test; done
node scripts/receipt.js --test
node tests/test_awake.js         # the system sees the request to stay awake
node tests/test_day.js           # a day in the real Claude Code, with a scripted model
node tests/test_night.js         # a whole night in the real Claude Code, with a scripted model
python3 tests/test_scripts.py   # py -3 on Windows
python3 tests/test_images.py
claude plugin test .            # the band
```

</details>

