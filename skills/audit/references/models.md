# Model reference (snapshot of 2026-12-22)

This page is a starting point. At each audit, `model_watch.py --json` says whether the lineup changed. If so, the engineer rebuilds this sheet from official sources and the orchestrator records it in the brain's audit log (Reference). The brain's version wins over this page when it is more recent.

## Current lineup

| Model | API ID | Released | Default effort (API) | Price input / output per MTok | Advised role |
|---|---|---|---|---|---|
| Fable 5.2 | `claude-fable-5-2` | Nov 9, 2026 | high | $8 / $40 | Hard reasoning, long work, coordinating many subagents |
| Opus 5.6 | `claude-opus-5-6` | not stated | medium | $4 / $20 | Default choice: long coding and knowledge work |
| Sonnet 5.6 | `claude-sonnet-5-6` | not stated | medium | $2 / $10 | Best balance of speed and intelligence |
| Haiku 5.5 | `claude-haiku-5-5` | Oct 7, 2026 | medium | from $0.10 / $0.50 | Volume, classification, extraction, routing, fast subagent |

All: 1M context, 128K output, adaptive thinking (always on for Fable 5.2, Opus 5.6 and Sonnet 5.6), reliable knowledge up to October 2026 (Opus and Sonnet 5.6) or June 2026 (Fable 5.2, Haiku 5.5). Mythos 5.2 = same model as Fable 5.2, reserved for verified organizations.

Retired (Anthropic API): Opus 4.1, Opus 4, Sonnet 4.5, Sonnet 4. Still listed but old: Fable 5.1, Fable 5, Opus 5.5, Sonnet 5.5, Opus 5, Opus 4.5 to 4.8, Sonnet 5, Sonnet 4.6, Haiku 4.5.

## What changed for the config (sources below)

1. **Haiku made a leap.** Haiku 5.5 replaces Haiku 4.5 (a year apart): 72.4% on offline OSWorld 2.1 against 15.7% for Haiku 4.5. Anthropic presents it as a good subagent for Opus 5.5 and Sonnet 5.5. Consequence: instructions that chopped work into crumbs or watched Haiku step by step can be lightened; tasks given to Sonnet "because Haiku couldn't" should be retested on Haiku.
2. **Effort needs recalibrating.** Opus 5.5 at medium matches or beats Opus 5 at high on coding and knowledge work. A "hard → Opus high effort" setting inherited from Opus 5 may cost more than it returns.
3. **Shouted instructions overreact.** Recent models follow instructions closely: "CRITICAL / MUST / ALWAYS" in capitals, repetitions and "if in doubt, use the tool" cause excess (tool called too often, subagents launched for nothing). A normal instruction is enough.
4. **"Think carefully" is no longer useful.** Thinking is adaptive and driven by effort. "Think step by step", "ultrathink", "think carefully" lengthen without gain; Anthropic observed faster answers without "think carefully".
5. **Search on Haiku 5.5.** A general "always search" instruction made it search on half the requests that did not need it. Give today's date and a precise trigger.
6. **Low effort on Haiku 5.5: early stopping.** For long agent work at low, add "keep going until everything is done" and require a real check before "done". Going from low to medium roughly halves early stops.
7. **Obsolete API.** `budget_tokens` returns a 400 error since the 4.7 models; response prefill is no longer accepted since 4.6. Any script or agent using them is broken or will be.
8. **Subagents.** Recent models orchestrate subagents on their own and tend to overdo it (Opus 4.6, Opus 5). Fable 5.2 is presented as the best coordinator, able to drive hundreds of subagents.

Opus 5.6 (official guide): keep the Opus 5.5 prompts and add an excerpt from the guide only if the behaviour is observed (useless check-ins, plan not announced, tool outputs too large, excessive concision, word limits exceeded, calculations in a bare answer, simple visuals, truncated lists, slow commands).

## What Claude Code now does natively (version 2.1.3xx, Dec 2026)

| Native | Since | Makes useless |
|---|---|---|
| `/doctor prompt-audit`: looks in CLAUDE.md, rules, skills, commands, agents, styles for instructions for old models, dead references and contradictions | v2.1.283 | A home-made CLAUDE.md audit skill |
| `/skill-doctor`: context cost and usage of each skill, unused plugins (Stats tab of `/plugin`, text with `-p`) | v2.1.252 | A home-made count of skill usage |
| `/doctor`: estimated cost of the skill listing | | |
| `claude plugin validate`: plugins, and also skill folders (`~/.claude/skills`) | v2.1.233 | A home-made frontmatter validator |
| Direct reading of `AGENTS.md` | v2.1.277 | A CLAUDE.md saying "read AGENTS.md", a SessionStart hook that prints it |
| Auto memory (`~/.claude/projects/<project>/memory/MEMORY.md`, first 200 lines or 25 KB loaded) | | A home-made project memory in .md |
| `.claude/rules/` with `paths:` (rules loaded only for the matching files) | | CLAUDE.md sections specific to one part of the code |
| `skillOverrides` (`on`, `name-only`, `user-invocable-only`, `off`) | | Uninstalling a skill just to reduce context |
| `prompt` and `agent` hooks, exec form (`args`), `shell: powershell`, hooks in a skill's frontmatter | | Home-made wrapper scripts |
| `userConfig` and `${CLAUDE_PLUGIN_DATA}` in plugins | | Home-made settings files to edit by hand |

Official size landmarks: a CLAUDE.md aims for under 200 lines; `@` imports do not lighten context; the skill listing has a budget of about 1% of the context window, beyond which Claude Code cuts the descriptions of the least used skills (they then trigger badly); each description is cut at 1,536 characters.

Official rule: CLAUDE.md and memory are context, not a constraint. To block an action no matter what, a PreToolUse hook. For a rule that must hold every time, a hook; for a judgment instruction, CLAUDE.md or a skill.

## Sources

- Anthropic, Prompting Claude Opus 5.6: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6
- Anthropic, Models overview: https://platform.claude.com/docs/en/about-claude/models/overview
- Anthropic, Prompting best practices (migration, tools, subagents): https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Anthropic, Prompting Claude Opus 5.5: https://platform.claude.com/docs/build-with-claude/prompt-engineering/prompting-claude-opus-5-5
- Anthropic, Prompting Claude Haiku 5.5: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-haiku-5-5
- Anthropic, Claude Fable 5.2 and Mythos 5.2: https://www.anthropic.com/news/claude-fable-and-mythos-5-2
- Claude Code, Skills (listing budget, /skill-doctor, skillOverrides): https://code.claude.com/docs/en/skills
- Claude Code, Memory (CLAUDE.md, /doctor prompt-audit, AGENTS.md, rules): https://code.claude.com/docs/en/memory
- Claude Code, Hooks: https://code.claude.com/docs/en/hooks
- Claude Code, Plugin manifest: https://code.claude.com/docs/en/plugins/manifest-reference
- 9to5Mac, Haiku 5.5 (Oct 7, 2026) and YourStory (OSWorld): https://9to5mac.com/2026/10/07/anthropic-upgrades-claude-with-new-haiku-5-5-model-details-here/
