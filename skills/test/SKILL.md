---
name: test
description: Tests a web page for real in a browser without a window (clicks, forms, hidden errors, phone width) and returns the proof. Run it on your own only if the Colindo method is in the context (level full or strict) and a web page has just been created or changed, beyond a word or a colour. Also when the user asks to test, check or screenshot a page.
argument-hint: "[address or file, and what a visitor should be able to do]"
user-invocable: false
---

# /colindo:test

Aim: know that the page works, not that it looks right.

Asked: $ARGUMENTS (empty: the page just worked on).

1. **Tool.** `playwright-cli --version`. Missing:
   - Run on your own and `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" show` gives `"browserTests": "off"`: the user already said no. Check another way and say what was not tested.
   - Otherwise ask with a card: install it (`npm install -g @playwright/cli@latest`, a free Microsoft tool), or do without. Yes: install, check the version. No: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" browser-tests off`, and do not ask again. If no browser is found afterwards, `playwright-cli install-browser chromium` downloads one (say so first), and the tester opens it with `--browser=chromium`: put that in its Limits.
2. **Goal.** In one sentence, what a visitor should be able to do. Local file or project: find the command that serves it, a server is better than `file://`.
3. **Start `colindo:tester`** with Goal / Page / Limits, never how the page was built. It costs Sonnet by default: for a simple check (it loads, one click, one text), pass `model: "haiku"`, `effort: "low"`. Independent pages or paths: one tester each, in the same message.
4. **Fix** what is valid, then start a new tester on what was broken. 3 rounds at most, then say what still blocks.
5. **Report** with the proof: what works, what was fixed, what was not tested.

Never the user's own browser, unless they ask for it by name.
