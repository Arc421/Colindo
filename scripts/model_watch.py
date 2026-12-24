#!/usr/bin/env python3
"""Claude model watch: reads the official models page and reports any model never seen before.

No agent, standard library only. First run: memorizes without alerting.
Text output (default): one line per new model, nothing otherwise, ready to feed a notification.
--json output: object latest_ids, models, new, read by /colindo:audit.
No curly braces in the code: some schedulers refuse them in the instruction that carries it.

Usage: model_watch.py [--state FILE] [--source URL_OR_FILE] [--json]
"""
import argparse, json, os, re, sys, urllib.request
from pathlib import Path

SOURCE = "https://platform.claude.com/docs/en/about-claude/models/overview.md"
NAME = re.compile(r"\bClaude (Fable|Mythos|Opus|Sonnet|Haiku) (\d+(?:\.\d+)?)\b")
ID = re.compile(r"`(claude-(?:fable|mythos|opus|sonnet|haiku)-\d+(?:-\d+)?)`")


def read(source):
    if Path(source).exists():
        return Path(source).read_text(encoding="utf-8")
    req = urllib.request.Request(source, headers=dict([("User-Agent", "colindo-models/1")]))
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", default=str(Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "colindo" / "models-seen.json"))
    ap.add_argument("--source", default=SOURCE)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    try:
        page = read(a.source)
    except OSError as e:
        sys.exit("model_watch: models page unreachable (%s)" % e)
    models = sorted(set("%s %s" % fv for fv in NAME.findall(page)))
    ids = sorted(set(ID.findall(page)))
    if not models:
        sys.exit("model_watch: no model found, the page has changed shape")
    state = Path(a.state)
    try:
        seen = set(json.loads(state.read_text(encoding="utf-8"))["seen"])
    except (FileNotFoundError, ValueError, KeyError, TypeError):  # missing or damaged: first run again
        seen = None
    new = [] if seen is None else [m for m in models if m not in seen]
    state.parent.mkdir(parents=True, exist_ok=True)
    state.write_text(json.dumps(dict(seen=sorted((seen or set()) | set(models))), ensure_ascii=False), encoding="utf-8")
    if a.json:
        print(json.dumps(dict(latest_ids=ids, models=models, new=new), ensure_ascii=False))
    else:
        for m in new:
            print("New Claude model: %s. Ask Claude to adapt Colindo to it, then to audit your setup." % m)


if __name__ == "__main__":
    main()
