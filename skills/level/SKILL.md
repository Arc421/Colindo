---
name: level
description: Shows or changes how much Colindo does (off, low, medium, full, strict). When the user asks to turn Colindo down, up, on or off.
argument-hint: "[off|low|medium|full|strict]"
---

# /colindo:level

Asked: `$ARGUMENTS`

| Level | What runs on its own |
|---|---|
| `off` | nothing |
| `low` | sub-agents: advice when one loads everything, delegation reminder on big requests; and the guard before a `git push` |
| `medium` | low, plus memory after compaction, large outputs kept out of context, the linked brain |
| `full` (the default) | medium, plus the method: questions before making something, no "done" without having run the work, try / check / fix loop, web page tests, taste, docs, independent critic, receipt, night mode when the user leaves |
| `strict` | full, plus agents that cost too much are refused before they start, those of other plugins included: they need a model and an effort. For people who want every token watched |

`/colindo:ask-me`, `/colindo:check`, `/colindo:night` and `/colindo:doctor` work at every level when the user types them, and so does the rest when they ask for it in words ("audit my setup", "write a handoff").

- A level was given and the context already says "Colindo level is…": it is done, confirm in one short line.
- A level was given without that confirmation: run `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" level <level>`, then confirm.
- No level: run `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" show`, give the current level and the table in short.

The level holds for every session on this machine until the next change. In a cloud chat it holds for that conversation.

They want replies always in one language: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" language <name>` (`auto`: the one they write in).
