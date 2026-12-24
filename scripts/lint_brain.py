#!/usr/bin/env python3
"""READ-ONLY check of a brain made of Markdown notes linked as a graph (Basic Memory format).

If the brain has a memory model note (memory-model.md or modele-memoire.md), it is reread on
every run: note types and relation vocabulary come from the note itself. Flags: format,
notes too long, relations outside the vocabulary, dead links, links to a redirect,
duplicate titles, orphans, dated notes to merge then archive, open tasks that linger,
possible secrets. Changes nothing. Reads notes written in English or French.

Usage: lint_brain.py BRAIN_FOLDER [--days 14] [--overdue 30] [--today YYYY-MM-DD] [--out FILE]
"""
import argparse, datetime as dt, json, re, sys, unicodedata
from pathlib import Path

DEFAULT_TYPES = ["person", "organization", "project", "preference", "system", "topic", "tracking", "journal",
                 "personne", "organisation", "projet", "systeme", "sujet", "suivi"]
RULES_NOTES = ("memory-model.md", "modele-memoire.md")
DATED = {"journal", "inbox"}
SECRET = re.compile(r"(?-i:\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b)"           # IBAN
                    r"|mot de passe\s*[:=]|password\s*[:=]|\bsolde\s*(?:de|:|=)?\s*-?\d|\bbalance\s*(?:of|:|=)\s*[$€£]?\s*-?\d"
                    r"|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}", re.I)
TODO = re.compile(r"^- \[(a-faire|afaire|todo|to-do|à faire)\]", re.I)
DATE_TEXT = re.compile(r"(\d{4})-(\d{2})-(\d{2})|\b(\d{1,2})/(\d{1,2})(?:/(\d{4}))?\b")  # shortcut: slash dates are read day/month, add a flag if a month/day brain appears
OUTDATED = re.compile(r"\(remplac|obsol[eè]te|ne plus (utiliser|écrire)|\bannul[ée]e?s?\b"
                      r"|\((replaced|superseded)|\bobsolete\b|no longer (use|write)|\bcancell?ed\b", re.I)
LINK = re.compile(r"\[\[((?:(?!\[\[)[^\]|#])+)(?:[|#](?:(?!\[\[)[^\]])*)?\]\]")  # stops at the next [[ to stay linear
RELATION = re.compile(r"^- ([a-z_]+) \[\[")
HISTORY = ("## history", "## historique")


def norm(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def read_note(p):
    text = p.read_text(encoding="utf-8-sig", errors="replace")
    fm, body = {}, text
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end > 0:
            for line in text[3:end].splitlines():
                m = re.match(r"^(\w+):\s*(.*)$", line)
                if m:
                    fm[m.group(1)] = m.group(2).strip().strip("\"'")
            body = text[end + 4:]
    return text, fm, body


def rules(folder):
    """Types and vocabulary reread from the memory model note (the note is authoritative)."""
    types, old_types, vocab = list(DEFAULT_TYPES), [], set()
    found = [p for name in RULES_NOTES for p in sorted(folder.rglob(name))
             if p.is_file() and not any(part == "archive" or part.startswith(".") for part in p.relative_to(folder).parts)]
    if found:
        text = found[0].read_text(encoding="utf-8-sig", errors="replace")
        m = re.search(r"\[types\][^:]*:[^:]*:\s*([^.\n]+)", text)
        if m:
            types = [t.strip(" `") for t in m.group(1).split(",") if t.strip()]
        m = re.search(r"(?:anciennes valeurs|old values|legacy values) \(([^)]*)\)", text, re.I)
        if m:
            old_types = [t.strip(" `") for t in m.group(1).split(",")]
        m = re.search(r"\[relations\][^:]*:\s*([^\n]+)", text)
        if m:
            vocab = {t.strip(" `.") for t in m.group(1).split(".")[0].split(",") if t.strip()}
    return types, old_types, vocab


def date_of(text):
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", text)
    try:
        return dt.date(*map(int, m.groups())) if m else None
    except ValueError:  # impossible date, e.g. 2026-02-30
        return None


def line_dates(line, year):
    res = []
    for m in DATE_TEXT.finditer(line):
        try:
            if m.group(1):
                res.append(dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))))
            else:
                res.append(dt.date(int(m.group(6) or year), int(m.group(5)), int(m.group(4))))
        except ValueError:
            pass
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--days", type=int, default=14, help="age beyond which a dated note is to merge then archive")
    ap.add_argument("--overdue", type=int, default=30, help="age beyond which a dated to-do is flagged")
    ap.add_argument("--today")
    ap.add_argument("--out")
    a = ap.parse_args()
    root = Path(a.folder)
    if not root.is_dir():
        sys.exit(f"folder not found: {root}")
    today = dt.date.fromisoformat(a.today) if a.today else dt.date.today()
    types, old_types, vocab = rules(root)

    notes, archived, unreadable = {}, set(), {}
    for p in sorted(root.rglob("*.md")):
        rel = p.relative_to(root)
        if any(part.startswith(".") for part in rel.parts) or p.is_dir():
            continue
        try:
            text, fm, body = read_note(p)
        except OSError:
            archived.add(norm(p.stem))  # it exists: a link to it is not dead
            if rel.parts[0] != "archive":
                unreadable[rel.with_suffix("").as_posix()] = [{"type": "unreadable_note"}]
            continue
        if rel.parts[0] == "archive":  # not checked, but a link to it is not dead
            archived |= {norm(p.stem), norm(fm.get("title", ""))}
            continue
        notes[rel.with_suffix("").as_posix()] = {"path": p, "text": text, "fm": fm, "body": body}

    titles = {}
    for nid, n in notes.items():
        for key in {norm(n["fm"].get("title", "")), norm(nid), norm(nid.split("/")[-1]),
                    norm(re.sub(r"^(cerveau|brain)/", "", n["fm"].get("permalink", "")))} - {""}:
            titles.setdefault(key, set()).add(nid)
    redirects = {nid for nid, n in notes.items() if re.search(r"^- (redirige_vers|redirects_to) \[\[", n["body"], re.M)}

    report, incoming = unreadable, {nid: 0 for nid in notes}
    outgoing = {}
    for nid, n in notes.items():
        issues = []
        fm, body = n["fm"], n["body"]
        dated = nid.split("/")[0] in DATED or bool(re.match(r"\d{4}-\d{2}-\d{2}", nid.split("/")[-1]))
        if not fm:
            issues.append({"type": "no_frontmatter"})
        missing = [k for k in ("title", "type", "permalink") if k not in fm]
        if fm and missing:
            issues.append({"type": "incomplete_frontmatter", "missing": missing})
        t = fm.get("type")
        if t and t not in types and not (dated and t in ("inbox", "journal")):
            issues.append({"type": "old_type" if t in old_types else "unknown_type", "value": t})

        links = [c for c in LINK.findall(re.sub(r"`[^`]*`", "", body)) if c.strip(". ")]  # example links in `code` or [[...]] ignored
        outgoing[nid] = len(links)
        for target in links:
            found = titles.get(norm(target)) or titles.get(norm(target.split("/")[-1]))
            if not found and norm(target.split("/")[-1]) in archived:
                continue
            if not found:
                issues.append({"type": "dead_link", "target": target})
                continue
            for c in found:
                incoming[c] += 1 if c != nid else 0
                if c in redirects and nid not in redirects:
                    issues.append({"type": "link_to_redirect", "target": target})

        if dated:
            d = date_of(nid) or date_of(fm.get("title", ""))
            if d and (today - d).days > a.days:
                issues.append({"type": "merge_then_archive", "age_days": (today - d).days})
        else:
            lines = body.splitlines()
            obs_at = next((i for i, l in enumerate(lines) if l.strip().lower() == "## observations"), None)
            rel_at = next((i for i, l in enumerate(lines) if l.strip().lower() == "## relations"), None)
            if obs_at is None:
                issues.append({"type": "no_observations"})
            if rel_at is None:
                issues.append({"type": "no_relations"})
            obs_end = rel_at if rel_at is not None and obs_at is not None and rel_at > obs_at else len(lines)
            hist_at = next((i for i, l in enumerate(lines) if l.strip().lower() in HISTORY), None)
            if hist_at is not None and obs_at is not None and obs_at < hist_at < obs_end:
                obs_end = hist_at  # history (outdated facts) does not count in the 10 observations
            obs = [l for l in lines[(obs_at or 0) + 1:obs_end] if l.startswith("- [")] if obs_at is not None else []
            if len(obs) > 10 and nid not in redirects:
                issues.append({"type": "to_split", "observations": len(obs)})
            if rel_at is not None:
                after = [l for l in lines[rel_at + 1:] if l.strip()]
                stray = [l for l in after if not RELATION.match(l)]
                if stray:
                    issues.append({"type": "content_after_relations", "lines": len(stray), "start": stray[0][:100]})
                for l in after:
                    m = RELATION.match(l)
                    if m and vocab and m.group(1) not in vocab:
                        issues.append({"type": "relation_outside_vocabulary", "relation": m.group(1)})
            for l in lines:
                m = RELATION.match(l)
                if m and rel_at is None and vocab and m.group(1) not in vocab:
                    issues.append({"type": "relation_outside_vocabulary", "relation": m.group(1)})

        in_history = False
        for i, l in enumerate(n["text"].splitlines(), 1):
            if l.startswith("## "):
                in_history = l.strip().lower() in HISTORY
            if SECRET.search(l):
                issues.append({"type": "possible_secret", "line": i})
            if TODO.match(l.strip()):
                old = [d for d in line_dates(l, today.year) if (today - d).days > a.overdue]
                if old:
                    issues.append({"type": "old_todo", "line": i, "age_days": (today - max(old)).days})
            if OUTDATED.search(l) and not in_history and nid not in redirects:
                issues.append({"type": "history_line", "line": i, "text": l.strip()[:100]})
        if len(n["text"].encode("utf-8")) > 6000:
            issues.append({"type": "heavy_note", "bytes": len(n["text"].encode("utf-8"))})
        if issues:
            report[nid] = issues

    for nid in notes:
        dated = nid.split("/")[0] in DATED
        if not dated and nid not in redirects and incoming[nid] == 0 and outgoing.get(nid, 0) == 0:
            report.setdefault(nid, []).append({"type": "orphan"})
    for key, ids in titles.items():
        real = sorted(i for i in ids if i not in redirects)
        if len(real) > 1 and key == norm(notes[real[0]]["fm"].get("title", "")):
            for i in real:
                report.setdefault(i, []).append({"type": "duplicate_title", "with": [j for j in real if j != i]})

    summary = {}
    for issues in report.values():
        for p in issues:
            summary[p["type"]] = summary.get(p["type"], 0) + 1
    output = {"date": today.isoformat(), "notes": len(notes), "valid_types": types, "vocabulary": sorted(vocab),
              "summary": dict(sorted(summary.items(), key=lambda x: -x[1])), "by_note": report}
    text = json.dumps(output, ensure_ascii=False, indent=1)
    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(text, encoding="utf-8")
    else:
        print(text)
    print(f"brain: {len(notes)} notes, {len(report)} with at least one point, {summary}", file=sys.stderr)


if __name__ == "__main__":
    main()
