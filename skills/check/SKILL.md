---
name: check
description: Is it really finished? A fresh agent that never saw the work uses it, tries to break it and says what is wrong, then a receipt tells what was tried and what was not. On the work just done, or on any project, even one made long before Colindo. When the user asks whether something is really done, doubts it, or wants it checked before sending or publishing it.
argument-hint: "[what to check: a folder, a page, a file; empty = the last work]"
---

# /colindo:check

Aim: an honest answer to "is it really finished?", with the proof. Good news without proof is worth nothing here, and neither is a list of worries.

Asked: $ARGUMENTS

1. **What.** Given: that. Nothing given: the work of this conversation; none, then the project in the current folder and what changed last in it (`git log -3 --stat`, or the newest files). Still not clear, or several unrelated things: one card. Do not ask what to look for.
2. **Goal and proof.** The goal in one sentence, in the user's words when this conversation holds them; otherwise what the README, the page or the code promises, and say so in your answer. Then what would convince the person who will use it: real use, with real input, not "the code looks right".
3. **Send a fresh eye.** A new agent `colindo:checker`, brief: `Check` on the first line, then Goal, Proof, where the result is and how to start it. Never how it was made, nor what you suspect. Several independent parts (site and script, two pages): one checker each, in the same message. It must not send, publish, delete or pay: anything of the kind is replaced by a trial copy, or goes to "not tested".
4. **Judge what comes back.** Do it again yourself for each failure before believing it.
   - Work of this conversation: fix what is real, then a new checker on the whole. 3 rounds at most.
   - Work from before: change nothing. Say what you found, the worst first, and offer to fix it.
5. **Receipt.** `node "${CLAUDE_PLUGIN_ROOT}/scripts/receipt.js"` says what it wants. Everything the checkers could not try goes to `notTested`. A screenshot when it is something one looks at.
6. **Answer**, five lines at most: finished or not in the first words, what was wrong and whether it is fixed, what was not tried, the path of the receipt. Nothing wrong found: say so in one line, it is a good answer.
