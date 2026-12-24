#!/usr/bin/env python3
"""READ-ONLY inventory of a machine's Claude configuration.

Covers: CLAUDE.md / AGENTS.md / rules, skills and commands, agents, plugins
(installed and synced from claude.ai), hooks, MCP servers, settings,
hygiene (trash, backups, large folders). Changes nothing. Masks secrets.

Usage: inventory.py [--out FILE] [--roots FOLDER ...] [--current opus=5.5,sonnet=5.5,...]
Output: full JSON in --out (otherwise stdout), one-line summary on stderr.
"""
import argparse, json, os, platform, re, shutil, subprocess, sys, time
from pathlib import Path

CURRENT = {"opus": 5.6, "sonnet": 5.6, "haiku": 5.5, "fable": 5.2, "mythos": 5.2}
EXCLUDED = {"node_modules", ".git", "AppData", "venv", ".venv", "site-packages", "__pycache__",
          ".cache", ".trash", "dist", "build", ".next", "Library"}
EXCLUDED_CLAUDE = {"projects", "file-history", "shell-snapshots", "todos", "debug", "statsig", "backups", "plugins"}  # under .claude only
SECRET_KEY = re.compile(r"(token|secret|passw|key(?![a-z])|apikey|pwd|auth|bearer|cookie|credential|private)", re.I)
SECRET_VALUE = re.compile(r"(sk-[A-Za-z0-9_-]{16,}|glpat-[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}"
                            r"|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{20,}|sbp_[A-Za-z0-9]{16,})")
WORDS = r"[\w.-]*(?:token|secret|passw|pwd|key|auth|cookie|credential|sig)[\w.-]*"
# KEY=x, --token=x, --token x, X-API-Key: x: keep the name, mask up to the quote, the next option or the end
NAME_VALUE = re.compile(r"((?:--?" + WORDS + r"(?:=|\s+)|\b" + WORDS + r"(?:=|\s*:\s*))[\"']?)(?!-)[^\"']+?(?=\s+-|[\"')]|$)", re.I | re.M)
URL = re.compile(r"\b([a-z][a-z0-9+.-]*://)(?:[^/\s@\"']*@)?([^/\s\"'?#)]+)[^\s\"')]*", re.I)  # the audit only needs the host
CREDENTIAL = re.compile(r"(\s-u\s*[^\s:/\\]+:|\bmysql\w*\b.*?\s-p|mot de passe\s*[:=]\s*)[^\s\"']+", re.I)  # curl -u me:x, mysql -px
AUTHORIZATION = re.compile(r"\b(bearer|basic)\s+[^\s\"']+", re.I)
INSTRUCTION_NAMES = {"CLAUDE.md", "CLAUDE.local.md", "AGENTS.md"}

# Signals of writing meant for older models (see references/criteria.md), English and French
SHOUTING = re.compile(r"\b(CRITICAL|IMPORTANT|MUST|NEVER|ALWAYS|MANDATORY|JAMAIS|TOUJOURS|OBLIGATOIRE|INTERDIT|IMPÉRATIF|ABSOLUMENT)\b")
THINKING = re.compile(r"think (step[- ]by[- ]step|hard|harder|carefully|deeply)|ultrathink|r[ée]fl[ée]chis (bien|[ée]tape par [ée]tape|attentivement|longuement)|pense [ée]tape par [ée]tape", re.I)
ANTI_LAZINESS = re.compile(r"sois exhaustif|ne sois pas paresseux|don'?t be lazy|be (very )?thorough|if in doubt|en cas de doute,? utilise|always (use|search)|toujours (utiliser|chercher|rechercher)", re.I)
OLD_API = re.compile(r"budget_tokens|prefill|thinking[\"' :{]+type[\"' :]+enabled", re.I)
MODEL = re.compile(r"\b(?:claude[- ])?(opus|sonnet|haiku|fable|mythos)[- ](\d+)(?:[.-](\d+))?\b", re.I)
OTHER_MODELS = re.compile(r"\b(GPT-?\d|Gemini|DeepSeek|Llama|Mistral|Kimi)\b", re.I)
OLD_CLAUDE = re.compile(r"\bclaude[- ](?:instant|2(?:\.\d)?|3(?:[.-]\d)?)\b", re.I)
IMPERATIVE = re.compile(r"\b(jamais|toujours|ne (?:jamais|pas)|interdit|never|always|do not|don'?t)\b", re.I)


def scrub(text):
    text = URL.sub(r"\1\2/…", text)
    text = SECRET_VALUE.sub("***", text)
    text = AUTHORIZATION.sub(r"\1 ***", text)
    text = CREDENTIAL.sub(r"\1***", text)
    return NAME_VALUE.sub(r"\1***", text)


def mask(obj, key=""):
    """Mask everything where keys live (env, headers, args), keep only what the audit reads."""
    if isinstance(obj, dict):
        if key.lower() == "headers":
            return {k: "***" for k in obj}
        if key.lower() == "env":
            return {k: v if "MODEL" in k.upper() or str(v).lower() in ("0", "1", "true", "false") else "***" for k, v in obj.items()}
        return {k: mask(v, k) for k, v in obj.items()}
    if isinstance(obj, list):
        if key.lower() == "args":  # options, and first word (package or script)
            return [re.sub(r"=.*", "=***", v, flags=re.S) if re.match(r"--?[\w-]+(=|$)", v) else scrub(v) if all(str(x).startswith("-") for x in obj[:i]) and not (i and SECRET_KEY.search(obj[i - 1])) else "***"
                    for i, v in enumerate(map(str, obj))]
        if key.lower() in ("allow", "deny", "ask"):  # permission rule: the tool and the first word are enough
            return [scrub(re.sub(r"\((\S+)\s.*\)$", r"(\1 …)", str(v), flags=re.S)) for v in obj]
        return [mask(v, key) for v in obj]
    if isinstance(obj, str):
        if key and SECRET_KEY.search(key) and obj:
            return "***"
        return scrub(obj)
    return obj


def read(p, limit=400_000):
    try:
        with open(p, "r", encoding="utf-8-sig", errors="replace") as f:
            return f.read(limit)
    except OSError:
        return ""


def read_json(p):
    try:
        return json.loads(read(p, 5_000_000) or "null")
    except ValueError as e:
        return {"__error__": f"invalid JSON: {e}"}


def file_info(p):
    try:
        st = p.stat()
        return {"bytes": st.st_size, "modified": time.strftime("%Y-%m-%d", time.localtime(st.st_mtime))}
    except OSError:
        return {}


def frontmatter(text):
    """YAML subset: key: value and | or > blocks. Enough for SKILL.md / agents."""
    if not text.startswith("---"):
        return {}
    end = text.find("\n---", 3)
    if end < 0:
        return {"__error__": "unclosed frontmatter"}
    res, key, block = {}, None, []
    for line in text[3:end].splitlines():
        m = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if m:
            if key and block:
                res[key] = " ".join(block)
            key, val = m.group(1), m.group(2).strip()
            block = []
            if val in ("|", ">", "|-", ">-", ">+", "|+"):
                res[key] = ""
            else:
                res[key] = val.strip("\"'")
                key = key if val == "" else None
        elif key and line.strip():
            block.append(line.strip().lstrip("- ").strip("\"'"))
    if key and block:
        res[key] = " ".join(block)
    return res


def model_version(major, minor):
    return float(f"{major}.{minor or 0}")


def signals(text, current):
    s = {"shouting_caps": 0, "thinking_prompts": [], "anti_laziness": [], "old_api": [],
         "old_models": [], "imperative_rules": 0}
    for n, line in enumerate(text.splitlines(), 1):
        s["shouting_caps"] += len(SHOUTING.findall(line))
        if IMPERATIVE.search(line):
            s["imperative_rules"] += 1
        for key, rx in (("thinking_prompts", THINKING), ("anti_laziness", ANTI_LAZINESS), ("old_api", OLD_API)):
            if rx.search(line) and len(s[key]) < 10:
                s[key].append(n)
        # shortcut: a line that also names GPT, Gemini, DeepSeek, Llama, Mistral or Kimi is taken as a quotation; a real setting mixed with these names would slip through.
        quotation = OTHER_MODELS.search(line)
        old = [m.group(0) for m in MODEL.finditer(line)
                 if not quotation and model_version(m.group(2), m.group(3)) < current.get(m.group(1).lower(), 0)]
        old += [m.group(0) for m in OLD_CLAUDE.finditer(line)]
        if old and len(s["old_models"]) < 10:
            s["old_models"].append({"line": n, "mentions": sorted(set(old))})
    return s


def imports(text, base):
    res = []
    for m in re.finditer(r"(?<![`\w])@((?:~|\.{1,2}|[A-Za-z]:)?[\\/]?[\w.\-\\/ ]+\.\w+)", text):
        target = m.group(1).strip()
        p = Path(os.path.expanduser(target))
        p = p if p.is_absolute() else base / p
        res.append({"target": target, "exists": p.exists()})
    return res[:30]


def instruction_file(p, scope, current):
    text = read(p)
    d = {"path": str(p), "scope": scope, "lines": text.count("\n") + 1, **file_info(p),
         "imports": imports(text, p.parent), "signals": signals(text, current)}
    if p.name == "CLAUDE.md" and re.search(r"(lis|lire|read).{0,30}AGENTS\.md", text, re.I) and "@AGENTS.md" not in text:
        d["reads_agents_md_in_words"] = True  # native since v2.1.277
    return d


def walk(root, max_depth=6):
    root = Path(root)
    if not root.is_dir():
        return
    for folder, subdirs, files in os.walk(root):
        depth = len(Path(folder).relative_to(root).parts)
        subdirs[:] = [s for s in subdirs if s not in EXCLUDED and not (".claude" in Path(folder).parts[-1:] and s in EXCLUDED_CLAUDE) and not (s.startswith(".") and s not in (".claude",))]
        if depth >= max_depth:
            subdirs[:] = []
        yield Path(folder), files


def folder_size(p, max_files=200_000):
    total = count = 0
    for folder, _, files in os.walk(p):
        for f in files:
            count += 1
            try:
                total += os.path.getsize(os.path.join(folder, f))
            except OSError:
                pass
            if count >= max_files:
                return {"files": count, "bytes": total, "truncated": True}
    return {"files": count, "bytes": total}


def windows_bash():
    """On Windows, the 'bash' on PATH is often WSL's: bash hooks then run in the wrong place."""
    if os.name != "nt":
        return None
    git_bash = os.environ.get("CLAUDE_CODE_GIT_BASH_PATH", "")
    candidates = [git_bash] if git_bash else []
    for base in (os.environ.get("ProgramFiles", r"C:\Program Files"), os.environ.get("LOCALAPPDATA", "")):
        if base:
            candidates += [os.path.join(base, "Git", "bin", "bash.exe"), os.path.join(base, "Programs", "Git", "bin", "bash.exe")]
    found = next((c for c in candidates if c and os.path.isfile(c)), None)
    return {"CLAUDE_CODE_GIT_BASH_PATH": git_bash or None, "git_bash": found,
            "bash_on_PATH": shutil.which("bash"),
            "bash_on_PATH_is_wsl": "system32" in (shutil.which("bash") or "").lower()}


BUILTINS = {"cd", "[", "[[", "test", "export", "source", ".", "set", "if", "for", "while", "exec", "eval", "command", "{", "("}


def check_command(cmd, plugin_root):
    """Check that the first word of a hook command exists on this machine."""
    text = (cmd or "").replace("${CLAUDE_PLUGIN_ROOT}", str(plugin_root or "")).strip()
    text = re.sub(r"^(?:\w+=(?:\"[^\"]*\"|\S*)\s+)+", "", text)  # FOO=1 command
    word = re.match(r'^"([^"]+)"|^(\S+)', text)
    if not word:
        return {"ok": False, "reason": "empty command"}
    first = word.group(1) or word.group(2)
    if first in BUILTINS:
        return {"executable": first, "ok": None, "reason": "shell builtin, check by hand"}
    if first.startswith("$") or "/" in first or "\\" in first:
        ok = Path(os.path.expanduser(first)).exists() if not first.startswith("$") else None
        return {"executable": first, "ok": ok}
    path = shutil.which(first)
    d = {"executable": first, "resolved": path, "ok": bool(path)}
    if path and "windowsapps" in path.lower():
        d.update(ok=False, reason="Microsoft Store alias, not a real interpreter")
    if path and first == "bash" and "system32" in path.lower():
        d.update(ok=False, reason="WSL bash: the script receives a Windows path")
    scripts = [(a or b).replace('"', "") for a, b in re.findall(r'"([^"]+\.(?:py|sh|js|ps1|mjs|cjs))"|(\S+\.(?:py|sh|js|ps1|mjs|cjs))', text)]
    scripts = [os.path.expandvars(os.path.expanduser(s)) for s in scripts]
    # a relative path may target the plugin root (ponytail resolves it itself from CLAUDE_PLUGIN_ROOT)
    missing = [s for s in scripts if "$" not in s and "%" not in s and not Path(s).exists()
                 and not (plugin_root and not Path(s).is_absolute() and (Path(plugin_root) / s).exists())]
    if missing:
        d.update(ok=False, missing_scripts=missing)
    return d


def hooks_of(config, source, plugin_root=None):
    res = []
    for event, groups in config.items() if isinstance(config, dict) else []:
        if not isinstance(groups, list):
            continue
        for g in groups:
            for h in (g.get("hooks") or []) if isinstance(g, dict) else []:
                if not isinstance(h, dict):  # malformed entry: skip it, keep the rest
                    continue
                cmd = h.get("command", "")
                if h.get("args"):
                    cmd = " ".join([cmd] + [f'"{a}"' for a in h["args"]])
                item = {"source": source, "event": event, "matcher": g.get("matcher", ""),
                        "type": h.get("type", "command"), "command": scrub(cmd)[:400],
                        "async": bool(h.get("async") or h.get("asyncRewake")), "timeout": h.get("timeout")}
                if item["type"] == "command":
                    item["check"] = check_command(cmd, plugin_root)
                res.append(item)
    return res


def plugin(folder, origin, current):
    manifest = read_json(folder / ".claude-plugin" / "plugin.json") if (folder / ".claude-plugin" / "plugin.json").exists() else {}
    manifest = manifest if isinstance(manifest, dict) else {}
    d = {"folder": str(folder), "origin": origin, "name": manifest.get("name", folder.name),
         "version": manifest.get("version"), "description": (manifest.get("description") or "")[:300],
         "skills": [], "commands": 0, "agents": [], "hooks": [], "mcp": [], "has_bin": (folder / "bin").is_dir(),
         **folder_size(folder, 20_000)}
    paths = manifest.get("skills") or []
    paths = [paths] if isinstance(paths, str) else paths
    skill_files = set(folder.glob("skills/*/SKILL.md"))
    for c in ["."] * (not paths and (folder / "SKILL.md").exists() and not skill_files) + list(paths):
        base = (folder / c).resolve()
        skill_files |= {base / "SKILL.md"} if (base / "SKILL.md").exists() else set(base.glob("*/SKILL.md"))
    for skill in sorted(skill_files):
        fm = frontmatter(read(skill, 20_000))
        desc = (fm.get("description", "") + " " + fm.get("when_to_use", "")).strip()
        d["skills"].append({"name": fm.get("name", skill.parent.name), "desc_chars": len(desc),
                            "auto": fm.get("disable-model-invocation", "false") != "true",
                            "signals": signals(read(skill), current)})
    d["commands"] = len(list(folder.glob("commands/*.md")))
    for ag in sorted(folder.glob("agents/**/*.md")):
        fm = frontmatter(read(ag, 20_000))
        d["agents"].append({"name": fm.get("name", ag.stem), "model": fm.get("model"), "effort": fm.get("effort")})
    hooks_json = folder / "hooks" / "hooks.json"
    if hooks_json.exists():
        h = read_json(hooks_json)
        d["hooks"] = hooks_of((h or {}).get("hooks", {}), f"plugin:{d['name']}", folder) if isinstance(h, dict) else []
    if isinstance(manifest.get("hooks"), dict):
        d["hooks"] += hooks_of(manifest["hooks"], f"plugin:{d['name']}", folder)
    paths = manifest.get("hooks") if isinstance(manifest.get("hooks"), list) else [manifest["hooks"]] if isinstance(manifest.get("hooks"), str) else []
    for rel in paths:
        f = (folder / rel).resolve()
        if f.is_file() and f != hooks_json.resolve():
            h = read_json(f)
            if isinstance(h, dict) and isinstance(h.get("hooks", {}), dict):
                d["hooks"] += hooks_of(h.get("hooks", {}), f"plugin:{d['name']}", folder)
    mcp = read_json(folder / ".mcp.json") if (folder / ".mcp.json").exists() else {}
    if isinstance(mcp, dict):
        d["mcp"] = sorted((mcp.get("mcpServers") or mcp).keys())
    if isinstance(manifest.get("mcpServers"), dict):
        d["mcp"] = sorted(set(d["mcp"]) | set(manifest["mcpServers"].keys()))
    d["listing_cost_chars"] = sum(min(s["desc_chars"], 1536) + len(s["name"]) for s in d["skills"] if s["auto"])
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    ap.add_argument("--roots", nargs="*", default=[], help="extra folders to search for CLAUDE.md, rules, .mcp.json")
    ap.add_argument("--current", default="", help="e.g. opus=5.5,sonnet=5.5,haiku=5.5,fable=5.2")
    ap.add_argument("--depth", type=int, default=6)
    a = ap.parse_args()
    current = dict(CURRENT)
    try:
        for paire in filter(None, a.current.split(",")):
            k, v = paire.split("=")
            current[k.strip().lower()] = float(v)
    except ValueError:
        sys.exit("usage: inventory.py --current opus=5.5,sonnet=5.5 (got %r)" % a.current)

    home = Path.home()
    config = Path(os.environ.get("CLAUDE_CONFIG_DIR") or home / ".claude")
    cwd = Path.cwd()
    claude = shutil.which("claude")
    version = None
    if claude:
        try:
            version = subprocess.run([claude, "--version"], capture_output=True, text=True, timeout=15).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            pass
    inv = {"meta": {"date": time.strftime("%Y-%m-%d %H:%M"), "machine": platform.node(), "system": platform.platform(),
                    "python": platform.python_version(), "claude_code": version, "config": str(config), "cwd": str(cwd),
                    "current_models": current, "windows_bash": windows_bash()},
           "instructions": [], "skills": [], "agents": [], "plugins": [], "hooks": [], "mcp": [],
           "settings": [], "hygiene": {}, "duplicates": {}}

    # 1. Instruction files: user, ancestors of cwd, subtree of cwd, extra roots
    seen = set()
    def add_instruction(p, scope):
        r = os.path.realpath(p)
        if r not in seen and p.is_file():
            seen.add(r)
            inv["instructions"].append(instruction_file(p, scope, current))
    for name in ("CLAUDE.md", "AGENTS.md"):
        add_instruction(config / name, "user")
    for r in sorted((config / "rules").rglob("*.md")) if (config / "rules").is_dir() else []:
        add_instruction(r, "user:rules")
    for anc in [cwd, *cwd.parents][:-1]:
        for name in INSTRUCTION_NAMES:
            add_instruction(anc / name, "ancestor")
            add_instruction(anc / ".claude" / name, "ancestor")
    for root in [cwd, *map(Path, a.roots)]:
        for folder, files in walk(root, a.depth):
            for f in files:
                if f in INSTRUCTION_NAMES or (folder.name == "rules" and f.endswith(".md") and ".claude" in folder.parts):
                    add_instruction(folder / f, "project")
                elif f == ".mcp.json":
                    m = read_json(folder / f)
                    for name, cfg in ((m or {}).get("mcpServers") or {}).items() if isinstance(m, dict) else []:
                        inv["mcp"].append({"name": name, "source": str(folder / f), "config": mask(cfg)})
                elif f.startswith("settings") and f.endswith(".json") and folder.name == ".claude" and os.path.realpath(folder) != os.path.realpath(config):
                    inv["settings"].append({"file": str(folder / f), "content": mask(read_json(folder / f))})

    # Duplicate lines across instruction files (rules copied in several places)
    index = {}
    for ins in inv["instructions"]:
        for line in read(ins["path"]).splitlines():
            norm = re.sub(r"[^\w ]", "", scrub(line).lower()).strip()
            if len(norm) >= 40:
                index.setdefault(norm, set()).add(ins["path"])
    inv["duplicates"]["lines_across_files"] = [{"text": k[:120], "files": sorted(v)}
                                                 for k, v in index.items() if len(v) > 1][:40]

    # 2. User settings and hooks
    for name in ("settings.json", "settings.local.json"):
        p = config / name
        if p.exists():
            s = read_json(p)
            inv["settings"].append({"file": str(p), "content": mask(s)})
    for r in inv["settings"]:
        c = r["content"] if isinstance(r["content"], dict) else {}
        inv["hooks"] += hooks_of(c.get("hooks"), r["file"])
    claude_json = home / ".claude.json"
    if claude_json.exists():
        cj = read_json(claude_json)
        cj = cj if isinstance(cj, dict) else {}
        for name, cfg in (cj.get("mcpServers") or {}).items():
            inv["mcp"].append({"name": name, "source": "~/.claude.json (user)", "config": mask(cfg)})
        for project, pc in (cj.get("projects") or {}).items():
            for name, cfg in ((pc or {}).get("mcpServers") or {}).items():
                inv["mcp"].append({"name": name, "source": f"~/.claude.json project {project}", "config": mask(cfg)})

    # 3. Skills, commands and agents outside plugins
    # run from the home folder, the "project" is the user config: do not count it twice
    separate_project = os.path.realpath(cwd / ".claude") != os.path.realpath(config)
    sources = [(config / "skills", "user")] + [(cwd / ".claude" / "skills", "project")] * separate_project
    sources += [(d, "account:synced") for d in (config / "skills" / "synced").glob("*") if d.is_dir()] if (config / "skills" / "synced").is_dir() else []
    for base, scope in sources:
        for skill in sorted(base.glob("*/SKILL.md")) if base.is_dir() else []:
            if ".trash" in skill.parts:
                continue
            text = read(skill)
            fm = frontmatter(text)
            inv["skills"].append({"name": fm.get("name", skill.parent.name), "scope": scope, "path": str(skill),
                                  "description": (fm.get("description") or "")[:300],
                                  "desc_chars": len(fm.get("description", "") + fm.get("when_to_use", "")),
                                  "auto": fm.get("disable-model-invocation", "false") != "true",
                                  "lines": text.count("\n") + 1, **file_info(skill), "signals": signals(text, current)})
    for base, scope in [(config / "commands", "user:command")] + [(cwd / ".claude" / "commands", "project:command")] * separate_project:
        for cmd in sorted(base.glob("*.md")) if base.is_dir() else []:
            text = read(cmd)
            inv["skills"].append({"name": cmd.stem, "scope": scope, "path": str(cmd),
                                  "description": (frontmatter(text).get("description") or "")[:300],
                                  "lines": text.count("\n") + 1, **file_info(cmd), "signals": signals(text, current)})
    for base, scope in [(config / "agents", "user")] + [(cwd / ".claude" / "agents", "project")] * separate_project:
        for ag in sorted(base.glob("**/*.md")) if base.is_dir() else []:
            text = read(ag)
            fm = frontmatter(text)
            inv["agents"].append({"name": fm.get("name", ag.stem), "scope": scope, "path": str(ag),
                                  "model": fm.get("model"), "effort": fm.get("effort"), "tools": fm.get("tools"),
                                  **file_info(ag), "signals": signals(text, current)})

    # 4. Plugins: installed (cache/marketplaces) and synced from the claude.ai account
    seen_folders = set()
    plugins_dir = config / "plugins"
    enabled = {}
    for r in inv["settings"]:
        e = r["content"].get("enabledPlugins") if isinstance(r["content"], dict) else None
        enabled.update(e if isinstance(e, dict) else {})
    inst = read_json(plugins_dir / "installed_plugins.json") if (plugins_dir / "installed_plugins.json").exists() else {}
    inst = inst.get("plugins") if isinstance(inst, dict) else {}
    installed = {os.path.realpath(e["installPath"]) for v in (inst or {}).values()
                 for e in (v if isinstance(v, list) else [v]) if isinstance(e, dict) and e.get("installPath")}
    if plugins_dir.is_dir():
        for manifest in plugins_dir.rglob(".claude-plugin/plugin.json"):
            d = manifest.parent.parent
            if d.relative_to(plugins_dir).parts[:1] in (("data",), ("marketplaces",)):
                continue
            real = os.path.realpath(d)
            if real in seen_folders or len(d.relative_to(plugins_dir).parts) > 6:
                continue
            parts = d.relative_to(plugins_dir).parts
            if parts[0] == "cache" and installed and real not in installed:
                continue  # old version left in the cache
            seen_folders.add(real)
            origin = "claude.ai account" if "synced" in d.parts else "installed"
            p = plugin(d, origin, current)
            meta = d.parent / (d.name + ".meta.json")
            if meta.exists():
                p["meta"] = read_json(meta)
            p["active"] = not (parts[0] == "cache" and len(parts) >= 3 and enabled.get(f"{parts[2]}@{parts[1]}") is False)
            inv["plugins"].append(p)
            if p["active"]:
                inv["hooks"] += p["hooks"]
        for name in ("installed_plugins.json", "known_marketplaces.json"):
            if (plugins_dir / name).exists():
                inv["hygiene"][name] = mask(read_json(plugins_dir / name))

    # Duplicate skill names (without the plugin prefix) and total listing cost
    names = {}
    for s in inv["skills"]:
        names.setdefault(s["name"].split(":")[-1], []).append(s["scope"] + ":" + s["path"])
    for p in filter(lambda x: x["active"], inv["plugins"]):
        for s in p["skills"]:
            names.setdefault(s["name"].split(":")[-1], []).append(f"plugin {p['name']}")
    inv["duplicates"]["skill_names"] = {k: v for k, v in names.items() if len(v) > 1}
    inv["meta"]["skill_listing_cost_chars"] = sum(p["listing_cost_chars"] for p in inv["plugins"] if p["active"]) + \
        sum(min(s.get("desc_chars", 0), 1536) + len(s["name"]) for s in inv["skills"] if s.get("auto", True))
    inv["meta"]["prompt_hooks"] = sum(1 for h in inv["hooks"] if h["event"] == "UserPromptSubmit")
    inv["meta"]["broken_hooks"] = sum(1 for h in inv["hooks"] if h.get("check", {}).get("ok") is False)

    # 5. Hygiene: trash folders, backups that may contain secrets, large folders
    trash = config / "skills" / ".trash"
    if trash.is_dir():
        inv["hygiene"]["skills_trash"] = folder_size(trash)
    backups = []
    for p in list((config / "backups").glob("*")) + list(config.glob("*.bak*")) + list(home.glob(".claude.json.*")):
        if p.is_file():
            backups.append({"path": str(p), **file_info(p),
                                "likely_secret": bool(SECRET_VALUE.search(read(p, 2_000_000)) or
                                                        re.search(r'"(oauthAccount|primaryApiKey|accessToken)"', read(p, 2_000_000)))})
    inv["hygiene"]["backups"] = backups
    for name in ("projects", "file-history", "todos", "shell-snapshots", "debug", "plugins"):
        if (config / name).is_dir():
            inv["hygiene"][f"size_{name}"] = folder_size(config / name)

    output = json.dumps(inv, ensure_ascii=False, indent=1)
    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(output, encoding="utf-8")
    else:
        print(output)
    m = inv["meta"]
    print(f"inventory: {len(inv['instructions'])} instruction files, {len(inv['skills'])} skills/commands, "
          f"{len(inv['agents'])} agents, {len(inv['plugins'])} plugins, {len(inv['hooks'])} hooks "
          f"({m['broken_hooks']} broken, {m['prompt_hooks']} on every prompt), {len(inv['mcp'])} MCP servers, "
          f"skill listing ~{m['skill_listing_cost_chars'] // 4} tokens", file=sys.stderr)


if __name__ == "__main__":
    main()
