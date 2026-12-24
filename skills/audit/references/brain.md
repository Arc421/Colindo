# Auditing the brain

The brain is wherever the user keeps lasting facts: an MCP server, a plugin or a folder of notes. `<Claude config folder>/colindo/config.json`, field `brain` (`kind`, `name`, `how`), says which one and how to read and write it. The "Colindo audit, local details" note may add paths, other access routes, subsystems and folders.

## Which check

- **Folder of Markdown notes in the Basic Memory format** (frontmatter, Observations, Relations): run the script on the folder.
  `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/lint_brain.py" "<brain folder>" --out "<run folder>/brain.json"` (`py -3` on Windows).
  If the brain has a note named `memory-model.md`, it is authoritative: the script reads the allowed types and the relation vocabulary from it on every run.
- **Anything else**: do not run the script. Read the brain the way `how` says, give the note text to one worker per folder or topic, and have it apply the same signals by hand, as far as they make sense for that format (the plugin's agents have no connector). Slower and more expensive than the script.

## What the script flags and the expected verdict

| Signal | Verdict |
|---|---|
| `merge_then_archive` (journal/, inbox/ older than 14 days) | ARCHIVE (procedure below) |
| `content_after_relations` (often a fact added by an append tool, which writes after `## Relations`) | REPAIR: move the fact up into Observations |
| `to_split` (more than 10 observations) | REPAIR: split into linked notes (`contains` / `part_of`, with the brain's own verbs) |
| `relation_outside_vocabulary` | REPAIR with the closest verb in the vocabulary, or propose adding the verb to the memory model note if none fits |
| `unknown_type`, `old_type`, `no_frontmatter`, `incomplete_frontmatter`, `no_observations`, `no_relations` | REPAIR to the format |
| `unreadable_note` | REPAIR or remove the entry |
| `dead_link` | REPAIR (right title) or remove the link |
| `link_to_redirect` | REPAIR: point to the target note |
| `duplicate_title` | MERGE into the most complete one; the other becomes a one-line redirect |
| `orphan` | Link to the right hub, or MERGE |
| `possible_secret` | DELETE the line (rule: never a password, account balance or IBAN), after the orchestrator has checked it |
| `old_todo` | TO DECIDE: done, dropped or still relevant? |
| `history_line` | Move under `## History` (or the existing `## Historique`) in the same note, placed before `## Relations`: an outdated fact is never erased |
| `heavy_note` | Split or lighten |

## What only a model sees (Sonnet engineer)

- **Outdated facts and contradictions.** Read the hub notes (system, preferences, the note about the user) and list the claims that contradict each other, with their dates. The user's most recent decision wins; the replaced line goes under `## History` in the same note, never deleted.
- **Bloat**: routine lines with no lasting value ("Test X: done ($0.97)"), copies of the same fact in several notes, inbox entries already copied into the notes.
- **Facts made false by the new models**: model and effort settings in the notes (see `models.md`).

## Archiving procedure (after the user's approval)

1. If the brain is a git repository, `git -C <brain> status`: if there are changes, commit "before colindo-audit YYYY-MM-DD". Otherwise back up the notes to be touched.
2. For each dated note to archive, a Haiku worker extracts the lasting facts that are not already in a note (it checks with a search). It returns: target note, line `- [category] fact` to add.
3. The orchestrator writes these lines into the notes' Observations section (read the note, rewrite it or edit the file; never an append that writes after Relations). If a note goes over 10 observations, split it.
4. Move each note to `archive/<folder>/<name>.md` (`git mv` in a repository), then commit "colindo-audit: N notes archived".
5. Check that a search on an archived topic does not return mostly notes from `archive/`. If it does, propose (TO DECIDE) excluding `archive/` from the brain's search.

Nothing changes without the user's OK on the report point.
