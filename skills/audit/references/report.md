# Report, approval, applying

## Shape of the report

In the user's language, no needless jargon, short sentences, no em dashes. Saved in `<run folder>/report.md` and shown in the conversation. The template below is in English; translate its headings.

```
# Audit of <date> — <machine or "Claude app">
Reference models: <list>. <One sentence: what changed since the last audit, or "lineup unchanged">.
Summary: <N> points. Estimated gain: ~<X> context tokens per session, <Y> broken hooks repaired, <Z> notes archived.
Not covered: <what could not be read and why> (or nothing).

## To delete
1. <item> — <reason in one sentence, evidence path:line or measurement>. Gain: <…>. Action: <exact>.
## To repair
…
## To convert (hook, plugin, skill)
…
## To trim
…
## Brain
…
## For you to decide
…
## Kept as is
<short grouped list, unnumbered>
```

- Numbering runs through the whole report (1, 2, 3… up to the last actionable point): the user answers by numbers.
- One point = one item = one action. 🔒 items carry the padlock and the cited decision.
- For TRIM: show the before (short excerpt) and the full after.
- For CONVERT: say which hook or plugin, which event, what will then be removed.
- For TO DECIDE: two options and their cost.
- `uncertain` points the engineer did not settle go under "For you to decide", never presented as certain.
- End with: "Reply OK to apply everything, or give your changes by number (e.g. "OK except 4; 7: keep but as a plugin; 9: no")."

## Reading the user's answer

| Answer | Effect |
|---|---|
| "OK", "go", "approved" | All actionable points, except "For you to decide" without a choice |
| "OK except 3, 8" | All but 3 and 8 |
| "3: no" / "3: keep" | Point 3 dropped |
| "3: keep but as a plugin / more optimized" | New verdict for 3 (CONVERT TO PLUGIN / TRIM): the engineer designs it, the orchestrator shows the result before applying |
| "5: option B" | Choice for a TO DECIDE point |
| Question about a point | Answer, then ask again for approval of that point only |

When in doubt about what the user wants for a point, ask about that point; apply the others.

## Apply

Order: backups → repairs → deletions and disabling → conversions → trimming → brain → other subsystems. One step at a time, tested before the next (Colindo method: Haiku fails, retry with Sonnet with the reason; Sonnet fails, explain to the user and ask).

1. **Backup** before any change:
   - files of `~/.claude` and of projects: copy into `~/.claude/backups/colindo-audit-<YYYYMMDD-HHMM>/`, keeping the tree;
   - brain: git commit before and after if it is a repository, otherwise a copy of the notes touched;
   - other files: copy `.bak-colindo-audit-<date>` next to the file.
2. **Test** each change: JSON that reads back, `claude plugin validate` for a plugin, hook replayed with a simulated input, script rerun, note reread.
3. **What Claude cannot do alone** (remove a plugin or connector from the claude.ai account, app settings): list it at the end under "For you to do", without inventing a menu path.
4. **Failure**: restore the backup of the file concerned, note the failure, carry on with the other points.

## Close the run

1. Add the current lineup's IDs (all of `latest_ids`) and the session's ID to `${CLAUDE_PLUGIN_DATA}/models-audited.txt` (one per line, no duplicates): the startup hook will stop alerting.
2. Linked brain: note "Colindo audit, log" (create it in the brain's own format if it does not exist): read it, then rewrite it with at most 10 observations:
   - `[last-audit] <date> on <machine>: <N> points, <M> applied`
   - `[reference] models <list>; key changes: <one sentence>` (replaces the previous one)
   - `[machine] <machine>: <count of skills, plugins, hooks, connectors>; last audit <date>` (one line per machine, updated)
   - `[todo] <what is left for the user to do>`
3. If the brain keeps a journal, add the summary to it (points applied, dropped, failures, gain).
4. Last message to the user: what changed, what is left for them to do, in a few lines.
