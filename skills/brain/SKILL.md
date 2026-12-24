---
name: brain
description: Links the user's lasting notes to Colindo (MCP connector, plugin or folder), or creates a folder of notes when they have none, so that it reads and writes there. When they say where their notes, second brain or knowledge base are, or want Colindo to remember what lasts.
argument-hint: "[where your notes are and how to use them, or a folder to create]"
user-invocable: false
---

# colindo:brain

Aim: Colindo knows how to read and write the user's notes, in a few lines that every session can afford.

Given: $ARGUMENTS

They have notes: "Link". They have none and want some: "Create". Not clear which: ask with a card.

## Link

1. **Find it.** From the description: an MCP connector (its tools are in your list, perhaps deferred: load them), a plugin (its skills), or a folder. No description: look at what is connected and at the usual folders, then ask with a card which one it is. Never pick silently.
2. **Try reading.** List or search, then open one note, ideally the one that states its rules. It fails: say what is missing and stop, nothing is linked.
3. **Understand its rules**: where a decision, a preference, a project or a person goes, the format of a line, what must not be written there. Do not write a test note: ask first if you need one.
4. **Save.** Write `how` in 700 characters at most: which tools or path, what to read first, where to write what, the rules of format. No secret, no copy of the notes. Then, with the JSON on standard input:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" brain <<'JSON'
   {"kind": "mcp", "name": "My notes", "how": "…"}
   JSON
   ```

   `kind`: `mcp`, `plugin` or `folder`. For a folder, also give `"path"`, its absolute path: the doctor checks it and the uninstall never touches it. In PowerShell, use a here-string piped into `node`.
5. **Show** the user the saved `how` and what you read as proof. They correct it: save again.

From now on, from level medium up, Colindo reads it when the topic calls for it, and writes there what lasts plus whatever the user asks it to note. To unlink: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" no-brain` (the notes are not touched).

## Create

1. Cloud chat (`CLAUDE_CODE_REMOTE` is `true`): the folder would disappear with the conversation. Say so, create nothing, and suggest asking again in Claude Code on their computer.
2. A brain is already linked (`node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" show`): ask before replacing the link. Its notes stay where they are.
3. Create and link: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" create-brain "<folder>"`. No folder given: `~/colindo-brain`. The script refuses a folder that is not empty: offer to link it, or another place.
4. Offer to start it with what this conversation already says about them (preferences, projects, decisions). Show the lines, write them once they agree, following the rules in `index.md`.
5. Close in two lines: where it is, and that any Markdown editor (Obsidian, for instance) opens it.
