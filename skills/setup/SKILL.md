---
name: setup
description: Guided setup of Colindo (level, brain, language). At the first chat after installation once the user agrees, or when they ask to set Colindo up again.
---

# /colindo:setup

Aim: Colindo set to the user's taste in one card.

1. Current settings: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" show`.
2. One AskUserQuestion card, in the user's language. The recommended choice first; mark the current one "(current)", or say that none was chosen yet when `levelChosen` is false:
   - **Level**: full (Recommended) = everything, with questions when a request is vague and a critic on big work; medium = quiet, memory after compaction and large outputs; strict = full, and agents that cost too much are refused, other plugins' too; low = sub-agents and the push guard only.
   - **Brain**, "Where are your lasting notes?": link the ones I have (an MCP connector, a plugin, a folder); create one on this computer, a folder of Markdown notes; none for now.
   - **Language** of replies: the one I write in (Recommended); always the same one.
3. Apply:
   - level: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" level <level>`; language: `… language <name|auto>`;
   - brain: follow the `colindo:link-brain` or `colindo:create-brain` skill;
   - then `… setup done`. Each command answers in one line: no need to run `show` again.
4. Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/colindo.js" --rules`: what it prints applies from now on, starting with the request that was waiting.
5. Close in three lines at most: what is set, what was not tried (writing in the brain, for example: offer to try it with a first real note), and that `/colindo:level` and `/colindo:setup` change it.

"Later": run `… setup later`, so that it is not offered again, and stop there. Colindo works at level medium in the meantime.

Cloud chat (`CLAUDE_CODE_REMOTE` is `true`): the machine is new for each conversation, so these settings last only for this one. Say so before the card.
