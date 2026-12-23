---
name: link-brain
description: Links the user's own notes (MCP connector, plugin or folder) to Colindo, so that it reads and writes there. When they say where their notes, second brain or knowledge base are.
argument-hint: "[what your brain is and how to use it]"
---

# /colindo:link-brain

Aim: Colindo knows how to read and write the user's brain, in a few lines that every session can afford.

Description given: $ARGUMENTS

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

From now on, at level medium and full, Colindo reads it when the topic calls for it, and writes there what lasts plus whatever the user asks it to note. To unlink: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" no-brain` (the notes are not touched).
