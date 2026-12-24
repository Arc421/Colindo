#!/usr/bin/env python3
"""Self-check of the plugin's scripts: python3 tests/test_scripts.py (no dependency).

French fixtures are deliberate: the scripts must keep detecting French writing.
"""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent / "scripts"


def run(script, *args, env=None, cwd=None):
    r = subprocess.run([sys.executable, str(SCRIPTS / script), *args], capture_output=True, text=True,
                       env={**os.environ, **(env or {})}, cwd=cwd)
    assert r.returncode == 0, r.stderr
    return r


def write(p, text):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


def test_brain(tmp):
    c = tmp / "cerveau"
    write(c / "systeme/modele-memoire.md", "---\ntitle: Modèle de la mémoire\ntype: systeme\npermalink: x\n---\n## Observations\n"
           "- [types] Valeurs de `type:` dans le frontmatter : personne, projet, systeme. Les anciennes valeurs (entreprise) restent.\n"
           "- [relations] Vocabulaire : contient, concerne, redirige_vers. Une relation absente...\n## Relations\n- contient [[Alice]]\n")
    obs = "".join(f"- [fait] point {i}\n" for i in range(11))
    write(c / "personnes/alice.md", f"---\ntitle: Alice\ntype: personne\npermalink: a\n---\n## Observations\n{obs}"
           "- [a-faire] relancer le 01/10/2026\n- [banque] IBAN FR76 3000 6000 0112 3456 7890 189\n## Relations\n- connait [[Bob]]\n- concerne [[Vieux nom]]\n")
    write(c / "personnes/alice-bis.md", "---\ntitle: Alice\ntype: entreprise\npermalink: ab\n---\n## Observations\n- [x] y\n## Relations\n- concerne [[Alice]]\n")
    write(c / "personnes/vieux.md", "---\ntitle: Vieux nom\ntype: personne\npermalink: v\n---\n## Observations\n- [r] fusionnée\n## Relations\n- redirige_vers [[Alice]]\n")
    write(c / "projets/seul.md", "---\ntitle: Seul\ntype: projet\npermalink: s\n---\n## Observations\n- [x] y\n## Relations\n")
    write(c / "inbox/2026-11-01.md", "---\ntitle: Inbox\ntype: inbox\npermalink: i\n---\n- 10:00 truc\n")
    write(c / "archive/inbox/2026-01-01.md", "ignorée\n")
    write(c / "archive/journal/2026-02-30.md", "date impossible\n")
    out = tmp / "lint.json"
    run("lint_brain.py", str(c), "--today", "2026-12-15", "--out", str(out))
    d = json.loads(out.read_text(encoding="utf-8"))
    types = {nid: {p["type"] for p in pbs} for nid, pbs in d["by_note"].items()}
    assert d["notes"] == 6, d["notes"]  # archive/ excluded
    assert {"to_split", "old_todo", "possible_secret", "relation_outside_vocabulary", "dead_link",
            "link_to_redirect", "duplicate_title"} <= types["personnes/alice"], types["personnes/alice"]
    assert "old_type" in types["personnes/alice-bis"]
    assert "orphan" in types["projets/seul"]
    assert types["inbox/2026-11-01"] == {"merge_then_archive"}
    assert "personnes/vieux" not in types or "duplicate_title" not in types["personnes/vieux"]
    # 1.0.1: history does not count in the 10 observations; an example link in `code` is not dead
    hist = "".join(f"- [vieux] fait {i} (remplacé le 01/12/2026)\n" for i in range(5))
    write(c / "projets/histo.md", "---\ntitle: Histo\ntype: projet\npermalink: h\n---\n## Observations\n" + "".join(f"- [f] {i}\n" for i in range(8))
           + "Exemple : `- relation [[Titre de la note cible]]` et [[...]]\n## Historique\n" + hist + "## Relations\n- concerne [[Seul]]\n")
    write(c / "projets/seul2.md", "---\ntitle: Seul2\ntype: projet\npermalink: s2\n---\n## Observations\n- [x] TP12 avec Léon pour voir demain\n## Relations\n- concerne [[2026-01-01]]\n- concerne [[Seul]]\n")
    out = tmp / "absent/lint.json"
    run("lint_brain.py", str(c), "--today", "2026-12-15", "--out", str(out))
    d = json.loads(out.read_text(encoding="utf-8"))
    assert not {p["type"] for p in d["by_note"].get("projets/seul2", [])} & {"possible_secret", "dead_link"}, d["by_note"]["projets/seul2"]
    assert "projets/histo" not in d["by_note"], d["by_note"].get("projets/histo")


def test_brain_traps(tmp):
    c = tmp / "brain"
    (c / "folder.md").mkdir(parents=True)
    write(c / "a.md", "[[b]] [[gone]] [[" * 2 + "[[" * 20000)
    write(c / "b.md", "[[a|alias]]\n")
    try:
        (c / "gone.md").symlink_to(tmp / "nowhere")
    except OSError:  # Windows without the symlink privilege
        pass
    start = time.time()
    d = json.loads(run("lint_brain.py", str(c)).stdout)
    assert time.time() - start < 10, "LINK regex is not linear"
    assert d["notes"] == 2 and "dead_link" not in d["summary"], d["summary"]
    assert not (c / "gone.md").is_symlink() or d["by_note"]["gone"] == [{"type": "unreadable_note"}], d["by_note"]


def test_brain_english(tmp):
    c = tmp / "brain"
    write(c / "people/bob.md", "---\ntitle: Bob\ntype: person\npermalink: brain/people/bob\n---\n## Observations\n- [todo] call 2026-01-01\n"
          "- [bank] balance: 1200\n- [x] old address (replaced)\n## History\n- [x] obsolete phone\n## Relations\n- redirects_to [[Bob]]\n")
    write(c / "people/ann.md", "---\ntitle: Ann\ntype: person\npermalink: a\n---\n## Observations\n- [x] old address (replaced)\n## History\n- [x] obsolete phone\n## Relations\n- knows [[Bob]]\n")
    out = tmp / "lint.json"
    run("lint_brain.py", str(c), "--today", "2026-12-15", "--out", str(out))
    d = json.loads(out.read_text(encoding="utf-8"))
    types = {nid: [p["type"] for p in pbs] for nid, pbs in d["by_note"].items()}
    assert types["people/ann"] == ["link_to_redirect", "history_line"], types
    assert {"old_todo", "possible_secret"} <= set(types["people/bob"]) and "unknown_type" not in types["people/bob"], types


def test_inventory(tmp):
    home = tmp / "home"
    cfg = home / ".claude"
    write(cfg / "CLAUDE.md", "# Règles\nCRITICAL: ALWAYS think step by step.\nUtilise claude-sonnet-4-5 pour les sous-agents.\n@regles/absent.md\n")
    write(cfg / "settings.json", json.dumps({"hooks": {"UserPromptSubmit": [{"hooks": [
        {"type": "command", "command": "commande-qui-nexiste-pas --x"}, "a string"]}, "another"]}, "env": {"API_TOKEN": "sk-abcdefghijklmnopqrstuv"}}))
    write(cfg / "skills/li-post/SKILL.md", "---\nname: li-post\ndescription: Post LinkedIn\n---\nCorps\n")
    p = cfg / "plugins/cache/m/linkedin/1.0.0"
    write(p / ".claude-plugin/plugin.json", json.dumps({"name": "linkedin", "version": "1.0.0"}))
    write(p / "skills/li-post/SKILL.md", "---\nname: li-post\ndescription: >\n  Écrit un post\n  LinkedIn\n---\nx\n")
    write(p / "hooks/hooks.json", json.dumps({"hooks": {"SessionStart": [{"hooks": [
        {"type": "command", "command": "python3 \"${CLAUDE_PLUGIN_ROOT}/absent.py\""}]}]}}))
    q = cfg / "plugins/cache/m/lazy/1.0.0"  # 1.0.1: hooks declared as a list in plugin.json (ponytail's case)
    write(q / ".claude-plugin/plugin.json", json.dumps({"name": "lazy", "version": "1.0.0", "hooks": ["./hooks/autres.json"]}))
    write(q / "hooks/autres.json", json.dumps({"hooks": {"SubagentStart": [{"hooks": [{"type": "command", "command": "node x.js"}]}]}}))
    write(q / "skills/etude/SKILL.md", "---\nname: etude\ndescription: Étude\n---\nCinq modèles (Claude Sonnet 4.6, GPT-5.4, Gemini 3 Flash) ont écrit.\n")
    project = tmp / "project"
    write(project / "CLAUDE.md", "Lis AGENTS.md avant tout.\n")
    out = tmp / "inv.json"
    run("inventory.py", "--out", str(out), env={"HOME": str(home), "USERPROFILE": str(home), "CLAUDE_CONFIG_DIR": str(cfg)}, cwd=project)
    raw = out.read_text(encoding="utf-8")
    d = json.loads(raw)
    assert "sk-abcdefghijklmnopqrstuv" not in raw, "secret not masked"
    user = next(i for i in d["instructions"] if i["scope"] == "user")
    s = user["signals"]
    assert s["shouting_caps"] >= 2 and s["thinking_prompts"] == [2] and s["old_models"][0]["line"] == 3, s
    assert user["imports"] == [{"target": "regles/absent.md", "exists": False}], user["imports"]
    assert any(i.get("reads_agents_md_in_words") for i in d["instructions"])
    assert "li-post" in d["duplicates"]["skill_names"]
    assert d["meta"]["prompt_hooks"] == 1 and d["meta"]["broken_hooks"] == 3, d["meta"]  # 3rd: x.js missing from the "lazy" plugin
    plug = next(x for x in d["plugins"] if x["name"] == "linkedin")
    assert plug["skills"][0]["desc_chars"] == len("Écrit un post LinkedIn"), plug["skills"]
    lazy = next(x for x in d["plugins"] if x["name"] == "lazy")
    assert [h["event"] for h in lazy["hooks"]] == ["SubagentStart"], lazy["hooks"]
    assert lazy["skills"][0]["signals"]["old_models"] == [], "a study quotation is not a setting"



def test_bad_current(tmp):
    for bad in ("bad", "opus=x"):
        r = subprocess.run([sys.executable, str(SCRIPTS / "inventory.py"), "--current", bad], capture_output=True, text=True)
        assert r.returncode != 0 and r.stderr.startswith("usage:") and len(r.stderr.splitlines()) == 1, r.stderr


def test_traps(tmp):
    """Secrets, double reading, cached versions, disabled plugin."""
    home = tmp / "home"
    cfg = home / ".claude"
    fake = ["AIzaSyFAUXFAUXFAUXFAUXFAUX", "valeurcourte1", "valeurcourte2", "valeurcourte3", "valeurcourte4", "valeurcourte5", "valeurcourte6", "github_pat_FAUXFAUXFAUXFAUX", "valeurcourte7", "valeurcourte8", "valeurcourte9", "suite10", "sk-fakefakefakefakefake", "valeur13", "valeur14", "valeur15", "glpat-fakefakefakefake16"]
    write(cfg / "settings.json", json.dumps({"enabledPlugins": {"eteint@m": False}, "permissions": {"allow": ["Bash(curl -H \"X-API-Key: " + fake[8] + "\" https://x.io)", "Bash(psql postgres://a:" + fake[13] + "@h/b)", "Bash(curl -u a:" + fake[14] + " x)", "Bash(mysql -p" + fake[15] + ")", "Bash(x " + fake[16] + ")"]}, "env": {"GITHUB_PAT": fake[7], "GEMINI_KEY": fake[0], "ANTHROPIC_MODEL": "opus"},
        "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "cd /tmp && ls --token " + fake[1]}, {"type": "command", "command": "~/.claude/ok.sh -u a:" + fake[14] + " postgres://a:" + fake[13] + "@h/b"}]}]}}))
    write(home / ".claude.json", json.dumps({"mcpServers": {
        "a": {"url": "https://x.io/mcp?api_key=" + fake[2] + "/chemin"}, "b": {"command": "npx", "args": ["--access-token", fake[3], "--api-key=" + fake[4], "--port", "80"]},
        "c": {"headers": {"X-Perso": fake[5]}, "url": "https://moi:" + fake[6] + "@x.io"},
        "d": {"command": "npx", "args": ["-y", "paquet-mcp", "--header", "X-API-Key: " + fake[9]]}, "e": {"url": "https://x.io/s/" + fake[10] + "/mcp"},
        "f": {"command": "x", "args": ["--password=abc " + fake[11]]}}}))
    for f in (cfg / "CLAUDE.md", home / "projects/b/CLAUDE.md"):
        write(f, "Pour lancer le service, utilise toujours la clef " + fake[12] + "\n")
    write(cfg / "ok.sh", "")
    write(cfg / "skills/seul/SKILL.md", "---\nname: seul\ndescription: d\n---\n")
    write(cfg / "agents/a.md", "\ufeff---\nname: a\n---\n")  # Windows BOM
    for nom, v in (("vivant", "1.0.0"), ("vivant", "1.1.0"), ("eteint", "1.0.0")):
        p = cfg / "plugins/cache/m" / nom / v
        write(p / ".claude-plugin/plugin.json", json.dumps({"name": nom, "version": v}))
        write(p / "skills/s/SKILL.md", "---\nname: s\ndescription: dix lettres\n---\n")
    write(cfg / "plugins/installed_plugins.json", json.dumps({"version": 2, "plugins": {
        "vivant@m": [{"installPath": str(cfg / "plugins/cache/m/vivant/1.1.0")}], "eteint@m": [{"installPath": str(cfg / "plugins/cache/m/eteint/1.0.0")}]}}))
    write(home / "projects/app/CLAUDE.md", "x\n")
    out = tmp / "inv.json"
    run("inventory.py", "--out", str(out), env={"HOME": str(home), "USERPROFILE": str(home), "CLAUDE_CONFIG_DIR": str(cfg)}, cwd=home)
    raw = out.read_text(encoding="utf-8")
    flat = raw.replace("-", "").replace("_", "").lower()
    assert [f for f in fake if f in raw or f.replace("-", "").replace("_", "").lower() in flat] == [], "secret not masked"
    assert "x.io" in raw and "--port" in raw and '"opus"' in raw and "paquet-mcp" in raw, "too much masked"
    d = json.loads(raw)
    assert len(d["skills"]) == 1 and [a["name"] for a in d["agents"]] == ["a"], "user config read twice"
    assert sorted((p["name"], p["version"], p["active"]) for p in d["plugins"]) == [("eteint", "1.0.0", False), ("vivant", "1.1.0", True)]
    assert d["duplicates"]["skill_names"] == {}, d["duplicates"]
    assert d["meta"]["broken_hooks"] == 0
    assert any("projects" in i["path"] for i in d["instructions"]), "projects folder skipped"


def test_model_watch(tmp):
    page = tmp / "overview.md"
    page.write_text("| Claude API ID | `claude-opus-5-5` | `claude-haiku-5-5` |\n[Claude Opus 5.5](x) [Claude Haiku 5.5](y) Claude Opus 5\n", encoding="utf-8")
    state = tmp / "state.json"
    r = run("model_watch.py", "--source", str(page), "--state", str(state))
    assert r.stdout == "", "first run: memorize without alerting"
    page.write_text(page.read_text(encoding="utf-8") + "[Claude Opus 6](z) `claude-opus-6`\n", encoding="utf-8")
    r = run("model_watch.py", "--source", str(page), "--state", str(state))
    assert "Opus 6" in r.stdout, r.stdout
    r = run("model_watch.py", "--source", str(page), "--state", str(state))
    assert r.stdout == "", "no double alert"
    j = json.loads(run("model_watch.py", "--source", str(page), "--state", str(state), "--json").stdout)
    assert "claude-opus-6" in j["latest_ids"] and j["new"] == []
    state.write_text('{"seen": ["Opus 5.5", "Haiku 5.5", "Opus 5"]}', encoding="utf-8")
    r = run("model_watch.py", "--source", str(page), "--state", str(state))
    assert "Opus 6" in r.stdout and "Opus 5.5" not in r.stdout, r.stdout
    for damaged in ("", "[]", "{broken"):
        state.write_text(damaged, encoding="utf-8")
        assert run("model_watch.py", "--source", str(page), "--state", str(state)).stdout == ""
        assert "Opus 6" in json.loads(state.read_text(encoding="utf-8"))["seen"], damaged


def test_description(t):
    # claude.ai refuses the plugin beyond 500 characters; `claude plugin validate` does not see it.
    d = json.loads((Path(__file__).parent.parent / ".claude-plugin/plugin.json").read_text(encoding="utf-8"))["description"]
    assert len(d.encode("utf-8")) <= 500, len(d)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as t:
        for f in (test_brain, test_brain_traps, test_brain_english, test_inventory, test_bad_current, test_traps, test_model_watch, test_description):
            d = Path(t) / f.__name__
            d.mkdir()
            f(d)
            print("ok", f.__name__)
