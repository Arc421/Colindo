---
name: create-brain
description: Creates a brain on the user's computer, a folder of Markdown notes that Colindo reads and writes, and links it. When they have no notes system and want Colindo to remember what lasts.
argument-hint: "[folder, ~/colindo-brain by default]"
---

# /colindo:create-brain

Folder asked: `$ARGUMENTS`

1. Cloud chat (`CLAUDE_CODE_REMOTE` is `true`): the folder would disappear with the conversation. Say so, create nothing, and suggest running this command in Claude Code on their computer.
2. A brain is already linked (`node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" show`): ask before replacing the link. Its notes stay where they are.
3. Create and link: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" create-brain "<folder>"`. No folder given: `~/colindo-brain`. The script refuses a folder that is not empty: offer to link it, or another place.
4. Offer to start it with what this conversation already says about them (preferences, projects, decisions). Show the lines, write them once they agree, following the rules in `index.md`.
5. Close in two lines: where it is, and that any Markdown editor (Obsidian, for instance) opens it.
