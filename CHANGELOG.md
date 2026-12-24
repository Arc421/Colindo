# Changelog

## 1.6.1 (beta), 2026-12

Learned from a real 13-hour night, run with the same method.

- Night mode: write while it works and ask for more, `add` puts it in the plan with its own proof.
- A cloud chat that works on your computer from a distance: it asks for that computer to stay awake, and plans for when it does not answer.

## 1.6.0 (beta), 2026-12

- Night mode, `/colindo:night`: long work with nobody watching. Colindo asks everything before you leave, shows each task with its proof, then works alone. At levels `full` and `strict` it starts by itself when you say you are leaving.
  - A task is done only when a new agent, `colindo:checker`, has proved it. The verdict is read from its report by a hook, not taken from Claude's word. At the end, the whole is checked again, then judged by the critic.
  - Claude cannot stop while something is left. Questions and permission requests, which nobody could answer, are refused and noted for the morning. What cannot be undone (push, put online, send, delete, pay) goes through only if you ticked it.
  - The computer stays awake (Windows, macOS, Linux). Screen off, sleep or shutdown at the end if you want.
  - A share of the week's usage can be kept, where Claude Code gives the figure.

## 1.5.71 (beta), 2026-12

- The check before a push no longer stops a Python or Node script that only mentions a push in a text.
- A web page: [colindo.arc421.fr](https://colindo.arc421.fr).

## 1.5.70 (beta), 2026-12

First public version.

- Levels `off`, `low`, `medium`, `full`, `strict`.
- Lighter sub-agents, and an independent critic that sees only the goal and the result.
- Your requests, choices and refusals brought back after a compaction.
- Large outputs kept out of the conversation.
- A check for secrets and large files before a `git push`.
- Skills to clarify a request, write a prompt, test a page, find images, hand work over and audit your setup.
- Optional notes of your own ("brain") and visual taste profiles.
