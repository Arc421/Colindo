---
name: stats
description: Shows what Colindo spared the user (large outputs shortened, tokens kept out of context, sub-agents started, sessions). When they ask what Colindo saved or whether it is worth it.
user-invocable: false
---

# /colindo:stats

Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/outputs.js" --report "${CLAUDE_PLUGIN_DATA}"` and give its figures in the user's language, with the period and the fact that tokens are estimated.

Only these figures: no money, percentage or time saved worked out from them, and no saving on sub-agents.
