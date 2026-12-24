---
name: uninstall
description: Removes what Colindo stored on this machine, then the plugin. When the user wants to uninstall Colindo or erase its data.
user-invocable: false
---

# /colindo:uninstall

1. Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" uninstall "${CLAUDE_PLUGIN_DATA}"` (deletes nothing). Show its whole list, in the user's language.
2. If it names audit backups, say that they can contain secrets and are the way back from an audit, and ask separately whether they go too (then add `--backups` to the next command). Ask for a yes. Anything else: stop, nothing is deleted.
3. On a yes: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" uninstall --yes "${CLAUDE_PLUGIN_DATA}"`, and report what it says.
4. Ask them to type `/plugin uninstall colindo@colindo`, then `/plugin marketplace remove colindo`, right away: while the plugin is installed, the next message creates settings again.
