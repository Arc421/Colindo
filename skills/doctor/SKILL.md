---
name: doctor
description: Checks that Colindo works on this machine and says how to fix what does not. When Colindo seems to do nothing, a hook fails, or the user wants to report a bug.
argument-hint: "[report]"
---

# /colindo:doctor

Asked: `$ARGUMENTS`

1. Run, from the project folder: `node "${CLAUDE_PLUGIN_ROOT}/hooks/doctor.js" "${CLAUDE_PLUGIN_DATA}"`
2. Explain, in the user's language and plain words, only the lines that are not `ok`, each with its fix. All `ok`: say so in one line, with the level.
3. Offer to run the fixes you can (installing a program, correcting the settings file); act only on a yes.
4. A bug to report, or `report` asked: run it again with `--report` and give the output as is in a code block, to paste in an issue at https://github.com/Arc421/colindo/issues (no path, user name or note name in it).

`node` not found: Colindo does nothing without it, the doctor included. Say so, and that Node.js 18 or later is at https://nodejs.org (Windows: `winget install OpenJS.NodeJS.LTS`; macOS: `brew install node`; Linux: the distribution's package, if recent enough). Then restart Claude Code, and the terminal, so that it is found.
