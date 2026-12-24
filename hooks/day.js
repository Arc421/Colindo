// day.js: keeps "done" honest during the day (levels full and strict). At night, night.js does it with stronger locks.
//   Questions first: a message that asks for something to be made gets a note, and the first file written without any question is refused, once per session.
//   The lock: code or pages changed and nothing run since: Claude is sent back to try them, once per message of the user.
//   The record: what really ran, for the receipt (scripts/receipt.js). Program and plain arguments only, never the whole command, which can hold a password.
// One line per event in the session log (config.js): p = the user wrote, x = and wants no test, q+ / q- = questions wanted / settled, e FILE = changed, k TIME WHAT = ran well, b = sent back.
// shortcut: it reads the words of messages and commands. "Something ran" is not "it is right": /colindo:check has a fresh agent for that.
const fs = require("fs"), path = require("path"), os = require("os"), cfg = require("./config.js");
const { statements } = require("./guard.js");

// ---------- what counts as work to try ----------

const CODE = /(?:\.(?:[cm]?[jt]sx?|py|pyw|ipynb|rb|php|go|rs|java|kts?|swift|c|h|cc|cpp|cxx|hpp|ino|cs|fs|vb|lua|r|jl|dart|scala|exs?|erl|hs|clj|zig|asm|s|v|vhdl?|sv|sql|sh|bash|zsh|fish|ps1|psm1|bat|cmd|gradle|tf|ya?ml|toml)|[\\/](?:Makefile|Dockerfile|CMakeLists\.txt|package\.json|tsconfig[\w.]*\.json|manifest\.json|hooks\.json))$/i;
const PAGE = /\.(?:html?|css|s[ac]ss|less|vue|svelte|astro)$/i;
const real = (p) => { try { return fs.realpathSync.native(p); } catch (_) { return path.resolve(p); } };
const inside = (p, root) => { const r = path.relative(root, p); return !path.isAbsolute(r) && r.split(path.sep)[0] !== ".."; };
const TMP = [...new Set([os.tmpdir(), "/tmp", "/private/tmp"].map(real))];
function trial(file, cwd) { // outside the project, in a temporary folder or Claude's own: a try, a plan, a note
  const here = real(cwd || "."), full = path.resolve(here, file), p = path.join(real(path.dirname(full)), path.basename(full));
  return !inside(p, here) && [...TMP, real(path.dirname(cfg.dir()))].some((d) => inside(p, d));
}
const matters = (file, cwd) => typeof file === "string" && (CODE.test("/" + file) || PAGE.test(file)) && !trial(file, cwd);
// A word or a colour in a page: nobody needs a test for that. In code, one character is enough to break it.
function tiny(t, file) {
  const a = t.old_string, b = t.new_string;
  if (!PAGE.test(file) || typeof a !== "string" || typeof b !== "string") return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 40;
}

// ---------- what a command did ----------

const WRAPS = /^(?:sudo|time|nohup|command|exec|env|npx|bunx|pnpx|winpty|xvfb-run)$/;
// Programs that show, move or tidy files: having run one proves nothing about the work.
const INERT = new Set(("cd ls dir cat bat head tail less more grep egrep rg ag find fd git gh glab echo printf mkdir cp mv rm rmdir touch chmod chown ln pwd which where type wc sort uniq cut tr sed awk diff cmp tree stat file du df ps kill pkill lsof sleep wait " +
  "export set unset source . true false test [ [[ date whoami uname basename dirname realpath readlink xargs tee zip unzip tar gzip gunzip open start xdg-open code alias read if then else fi for do done while case esac clear history man tput " +
  "get-content set-content add-content select-string get-childitem copy-item move-item remove-item new-item get-item test-path get-location set-location write-output write-host get-command out-file get-process start-sleep join-path " +
  "prettier eslint stylelint black isort ruff flake8 pylint gofmt rustfmt clang-format shellcheck playwright-cli-version brew apt apt-get winget choco scoop pip pip3 pipx conda uv").split(" "));
const MANAGERS = /^(?:npm|pnpm|yarn|bun)$/, NOT_RUN = /^(?:i|install|add|ci|remove|rm|uninstall|update|upgrade|init|create|list|ls|view|info|config|publish|login|outdated|audit|link|cache|why|pack|version)$/;
const WRITES = /writeFile|appendFile|createWriteStream|\.write\(|\.writelines\(|write_text|write_bytes|open\([^)\n]*,\s*(?:mode\s*=\s*)?["'][wax]|Set-Content|Out-File/;
const program = (w) => (w || "").replace(/^.*[\\/]/, "").replace(/\.(?:exe|cmd|bat)$/i, "");
// Kept for the receipt: plain words, short, nothing that looks like a key, an address or a value given to an option.
const plain = (a) => /^[\w.\\/:+-]{1,60}$/.test(a) && !/:\/\//.test(a) && !/^(?=.*\d)(?=.*[a-z])[\w-]{20,}$/i.test(a);

function commandDid(command, ps, cwd) {
  const did = { edits: [], ran: "" }, bare = command.replace(/<<-?[ \t]*(["']?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\r?\n|$|\))/g, "$3").replace(/@(["'])\r?\n[\s\S]*?\r?\n\1@/g, "");
  const edit = (f) => { if (f && matters(f, cwd)) { did.edits.push(f); did.ran = ""; } };
  for (const m of bare.matchAll(/(?:^|[^<>=&\d-])(?:\d?>>?)\s*(["']?)([^\s"'&|;<>()]+)\1/g)) edit(m[2]);
  for (const s of statements(command, ps)) {
    let w = s.w.slice();
    while (w.length && (WRAPS.test(program(w[0])) || /^\w+=/.test(w[0]) || (/^timeout$/.test(program(w[0])) && w.splice(1, 1)))) { w.shift(); while (/^-/.test(w[0] || "") && w.length > 1) w.shift(); }
    const p = program(w[0]), name = p.toLowerCase(), args = w.slice(1), inline = s.doc.concat(args.filter((a, i) => /^-(?:c|e|-eval|Command)$/i.test(args[i - 1] || ""))).join("\n");
    if (!p) continue;
    if (/^(?:tee|set-content|add-content|out-file)$/.test(name)) { args.filter((a) => !/^-/.test(a)).forEach(edit); continue; }
    if ((name === "sed" || name === "perl") && args.some((a) => /^-\w*i/.test(a))) { args.filter((a) => !/^-/.test(a)).forEach(edit); continue; }
    if (inline && WRITES.test(inline)) { // a script typed on the spot that rewrites files: it is the change, not its proof
      const files = [...inline.matchAll(/["'`]([^"'`\n]+\.\w{1,6})["'`]/g)].map((m) => m[1]).filter((f) => matters(f, cwd));
      if (files.length) { files.forEach(edit); continue; }
    }
    if (INERT.has(name) || args.every((a) => /^-{1,2}(?:v|version|h|help)$/i.test(a)) && args.length) continue;
    if (MANAGERS.test(name) && NOT_RUN.test(args.find((a) => !/^-/.test(a)) || "install")) continue;
    did.ran = [p, ...args.filter((a, i) => !/^-/.test(a) && !/^--?\w[\w-]*$/.test(args[i - 1] || "") && plain(a)).slice(0, 2)].join(" ");
  }
  return did;
}
const LOOKS = /^mcp__.*(?:browser|playwright|chrome|puppeteer|selenium|preview)/i; // a page opened and used through a connector

// ---------- the session so far ----------

function state(id) {
  const s = { edits: new Set(), ran: [], sent: false, free: false, wants: false, asked: false };
  let t = "";
  try { t = fs.readFileSync(cfg.log(id), "utf8"); } catch (_) { return s; }
  for (const l of t.split("\n")) {
    if (l === "p") { s.sent = false; s.free = false; }
    else if (l === "x") s.free = true;
    else if (l === "b") s.sent = true;
    else if (l === "q+") s.wants = true;
    else if (l === "q-") { s.wants = false; s.asked = true; }
    else if (l.startsWith("e ")) s.edits.add(l.slice(2));
    else if (l.startsWith("k ")) { s.edits.clear(); const m = /^k (\d+) (.*)$/.exec(l); if (m) s.ran.push({ at: +m[1], what: m[2] }); }
  }
  return s;
}
const mark = (id, l) => cfg.note(id, l.replace(/[\r\n]+/g, " ").slice(0, 400));

// ---------- questions first ----------

const any = (...l) => new RegExp(`(?<![\\p{L}\\d])(?:${l.join("|")})(?![\\p{L}\\d])`, "iu");
const MAKE = any("make|build|create|write|design|redesign|develop|code|draft|generate|prepare|plan|set up|redo|rework|rebuild|rewrite|refactor|improve|add|organi[sz]e|i(?:['’]d| would)? (?:want|need|like)|let['’]?s",
  "fai[st]|faire|refai[st]?|refaire|cr[ée]e[rsz]?|cr[ée]er|construi[st]|construire|d[ée]veloppe[rsz]?|cod(?:e[rsz]?)|con[çc]ois|concevoir|[ée]cri[st]|[ée]crire|r[ée][ée]cri[st]|r[ée]dige[rsz]?|pr[ée]pare[rsz]?|g[ée]n[èeé]re[rsz]?|imagine[rsz]?|am[ée]liore[rsz]?|ajoute[rsz]?|mets|mettre|organise[rsz]?|il me faut|je (?:veux|voudrais)|j['’](?:aimerais|ai besoin)|on (?:fait|va faire)",
  "haz(?:me)?|hacer|crea(?:me)?|crear|construye|escribe|diseña|desarrolla|prepara|mejora|quiero|necesito|bau(?:e|en)?|erstell(?:e|en)?|schreib(?:e|en)?|entwirf|mach(?:e|en)?|ich (?:will|möchte|brauche)|fammi|costruisci|scrivi|voglio|fa[zç]a?|crie|criar|escreva|quero|preciso");
const TALK = /^\s*(?:what|why|how|who|when|where|which|is|are|does|did|explain|tell me|pourquoi|comment|c['’]est|est-ce|qu(?:['’]|e\b|i\b|el)|quand|où|combien|explique|dis[- ]moi|por qué|cómo|qué|warum|wie|was)(?!\p{L})/iu;
const PRECISE = /`[^`]+`|[\w-]\.(?:[cm]?[jt]sx?|py|html?|css|json|md|c|cpp|ino|php|rb|go|rs|java|sh|ya?ml|txt|docx?|xlsx?|pptx?|pdf)\b|\b(?:lines?|lignes?) \d+/i;
const NO_ASK = any("surprise(?:[- ](?:me|moi))?|(?:don['’]?t|do not|without|no need to) (?:ask|asking)(?: me)?|no questions?|up to you|as you like|carte blanche|sans (?:me )?(?:poser|demander)[^.]*|(?:ne )?(?:me )?pose(?:z)? (?:pas|aucune)[^.]*|pas de questions?|comme tu (?:veux|le sens)|fais au mieux|sin preguntar\\p{L}*|ohne (?:rück)?fragen");
const NO_TEST = any("(?:don['’]?t|do not|no need to|without|skip(?: the)?) (?:run(?:ning)?|test(?:s|ing)?|check(?:ing)?|try(?:ing)?)(?: it| anything)?", "(?:sans|pas besoin de|inutile de|pas la peine de) (?:\\p{L}+ )?(?:test\\p{L}*|lancer|v[ée]rifier|essayer)|(?:ne )?(?:le |la )?(?:teste|lance|v[ée]rifie)[sz]? (?:pas|rien)");
const makes = (p) => p.trim().length > 8 && !/^\s*\//.test(p) && MAKE.test(p) && !TALK.test(p) && !PRECISE.test(p) && !NO_ASK.test(p);

const NOTE = "Colindo: something has to be made here. Before any change, list for yourself the choices that would change the result and that the user did not state: who it is for, what is in and out, the look, the limits, what proves it is right. " +
  "One is open, or you hesitate: run the colindo:ask-me skill now. A question too many costs them ten seconds, a wrong guess an hour. Nothing open, or a small change to what you are both already on: start, and say in one line what you took for granted.";

// alone: night mode has been offered for this message, and asks its own questions.
function onPrompt(e, level, alone) {
  if (!["full", "strict"].includes(level)) return "";
  mark(e.session_id, "p");
  if (NO_TEST.test(e.prompt)) mark(e.session_id, "x");
  const ask = !alone && makes(e.prompt), s = state(e.session_id);
  if (ask && !s.asked) mark(e.session_id, "q+");
  else if (s.wants) mark(e.session_id, "q-"); // about the message before
  return ask ? NOTE : "";
}

// ---------- hooks ----------

const HOLD = "Colindo: refused once. The user asked for something to be made, and you are writing it without having asked anything. A choice that would change the result is open: run the colindo:ask-me skill now, then write. " +
  "Truly nothing is open, or nobody is there to answer: do this same call again, it goes through. Do not mention this note.";

function onTool(e) { // PreToolUse: Write, Edit, NotebookEdit, AskUserQuestion, Skill
  const id = e.session_id, t = e.tool_input || {};
  if (e.tool_name === "AskUserQuestion" || (e.tool_name === "Skill" && /colindo:(?:ask-me|night)$/.test(t.skill || ""))) { if (!e.agent_id && !state(id).asked) mark(id, "q-"); return null; }
  const file = t.file_path || t.notebook_path;
  if (!/^(?:Write|Edit|NotebookEdit)$/.test(e.tool_name) || !file) return null;
  if (!e.agent_id && !trial(file, e.cwd) && state(id).wants) { // an agent cannot ask the user anything
    mark(id, "q-");
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: HOLD } };
  }
  if (matters(file, e.cwd) && !tiny(t, file)) mark(id, "e " + file);
  return null;
}

function afterTool(e) { // PostToolUse, only for calls that succeeded: a failed test proves nothing
  const id = e.session_id, t = e.tool_input || {};
  if (LOOKS.test(e.tool_name)) return mark(id, `k ${Date.now()} browser`);
  if (!/^(?:Bash|PowerShell)$/.test(e.tool_name) || typeof t.command !== "string" || t.command.length > 200000) return;
  const did = commandDid(t.command, e.tool_name === "PowerShell", e.cwd);
  for (const f of did.edits.slice(0, 20)) mark(id, "e " + f);
  if (did.ran && !t.run_in_background) mark(id, `k ${Date.now()} ${did.ran}`);
}

function onStop(e) {
  if (e.stop_hook_active || e.agent_id) return null;
  const night = require("./night.js").read(e.session_id);
  if (night && night.status === "active") return null;
  const s = state(e.session_id), said = String(e.last_assistant_message || "").replace(/[\s*_`)»"”]+$/, "");
  if (!s.edits.size || s.sent || s.free || said.endsWith("?")) return null; // a question to the user is not a "done"
  const waits = (t) => t.status === "running" && (!/^(?:shell|monitor)$/.test(t.type) || (commandDid(String(t.command || ""), false, e.cwd).ran && !/\b(?:dev|serve|server|start|watch|http\.server|preview)\b/.test(t.command)));
  if ((e.background_tasks || []).some(waits)) return null; // its end wakes Claude up
  const files = [...s.edits].map((f) => path.basename(f)), pages = [...s.edits].some((f) => PAGE.test(f));
  mark(e.session_id, "b");
  return { decision: "block", reason: `Colindo: ${files.slice(0, 4).join(", ")}${files.length > 4 ? ` and ${files.length - 4} more` : ""} changed, and nothing has been run since: this is not done yet. Try it now, the way the user will use it: ` +
    `${pages ? "the page with the colindo:test skill, " : ""}the program, its tests, or at least a build. Fix what fails. Then answer again, with what you ran and what came out, in one line. ` +
    "It cannot be tried here (hardware, account, missing tool): say plainly that it is not tested, why, and how the user can try it. Do not mention this note." };
}

function run(e) {
  if (!cfg.atLeast(e, "full")) return null;
  if (e.hook_event_name === "PreToolUse") return onTool(e);
  if (e.hook_event_name === "PostToolUse") { afterTool(e); return null; }
  return e.hook_event_name === "Stop" ? onStop(e) : null;
}

module.exports = { onPrompt, state };

function test() { // node day.js --test
  const assert = require("assert"), t = real(fs.mkdtempSync(path.join(os.tmpdir(), "day-"))), cwd = path.join(t, "work"), other = real(os.homedir());
  fs.mkdirSync(cwd); delete process.env.COLINDO; delete process.env.CLAUDE_CODE_REMOTE; process.env.CLAUDE_CONFIG_DIR = path.join(t, "cfg"); cfg.save({ level: "full" });

  // files
  for (const f of ["a.js", "src/b.py", "index.html", "Makefile", "x/package.json", path.join(other, "c.ino")]) assert(matters(f, cwd), f);
  for (const f of ["README.md", "notes.txt", "data.json", "a.png", path.join(os.tmpdir(), "try.js"), path.join(t, "cfg", "plans", "p.py")]) assert(!matters(f, cwd), f);
  assert(tiny({ old_string: '<p style="color:red">Hi</p>', new_string: '<p style="color:blue">Hi</p>' }, "a.html") && !tiny({ old_string: "a<b", new_string: "a>b" }, "a.js") && !tiny({ old_string: "x", new_string: "y".repeat(80) }, "a.html"));

  // commands: [command, what ran, files changed]
  for (const [c, ran, edits = []] of [["npm test", "npm test"], ["cd x && npm run build 2>&1 | tail -5", "npm run build"], ["node tests/a.js --port 80", "node tests/a.js"], ["python3 -c 'print(1)'", "python3"], ["pytest -q", "pytest"], ["./run.sh", "run.sh"],
    ["FOO=1 timeout 60 node a.js", "node a.js"], ["npx jest cart", "jest cart"], ["curl -s http://localhost:3000/", "curl"], ["playwright-cli -s=x click e4", "playwright-cli click e4"], ["arduino-cli compile .", "arduino-cli compile ."],
    ["git status && ls -la", ""], ["npm install express", ""], ["npm i", ""], ["node --version", ""], ["cat a.js | grep x", ""], ["npx prettier -w .", ""], ["sleep 5", ""], ["mkdir -p a && cp b c", ""],
    ["cat > a.js <<'EOF'\nconsole.log(1) // node b.js\nEOF", "", ["a.js"]], ["cat > a.js <<EOF\nx\nEOF\nnode a.js", "node a.js", ["a.js"]], ["echo hi > notes.md; node a.js > out.txt", "node a.js"], ["sed -i 's/a/b/' src/a.ts", "", ["src/a.ts"]],
    ["python3 - <<'E'\nopen('app.py','w').write('x')\nE", "", ["app.py"]], ["python3 - <<'E'\nopen('chart.png','wb').write(b)\nE", "python3"], ["node a.js 2>/dev/null", "node a.js"], ["node a.js 2>&1", "node a.js"]]) {
    const d = commandDid(c, false, cwd); assert.strictEqual(d.ran, ran, c); assert.deepStrictEqual(d.edits, edits, c);
  }
  // nothing secret reaches the log
  for (const c of ["curl -H 'Authorization: Bearer abc' https://u:pw@x.io/k", "deploy --token s3cretvalue sk-abcdef0123456789abcdef", "mysql -phunter2 -u root db"]) assert(!/abc|pw|s3cret|hunter/.test(commandDid(c, false, cwd).ran), c);

  // which messages ask for something to be made
  for (const p of ["Make me a landing page for my bakery", "fais moi un site pour mon boulanger", "je veux une appli qui range mes photos", "peux-tu créer un logo ?", "can you build a small game?", "Ajoute un panier au site", "Hazme una web para mi bar", "Ich brauche eine Seite für meinen Laden"]) assert(makes(p), p);
  for (const p of ["how do I make a page?", "pourquoi ça marche pas", "ok merci", "fix the null check in `cart.js`", "add a semicolon in src/a.ts line 4", "/colindo:check", "fais une page, surprise-moi", "Make a page, don't ask me anything", "lance les tests", "c'est quoi un hook", "continue"]) assert(!makes(p), p);

  // a session
  let id = "s"; const up = (prompt, level = "full", alone) => onPrompt({ session_id: id, prompt }, level, alone), go = (o) => run({ session_id: id, cwd, ...o });
  const write = (file, o) => go({ hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(cwd, file), content: "x" }, ...o }), did = (command, o) => go({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command, ...o }, tool_response: {} });
  const stop = (o) => go({ hook_event_name: "Stop", last_assistant_message: "Done.", ...o }), refused = (r) => r && r.hookSpecificOutput.permissionDecision === "deny";
  assert(up("Make me a page for my bakery").includes("ask-me")); assert.strictEqual(write("a.py", { agent_id: "x" }), null, "an agent cannot ask");
  assert(refused(write("index.html")) && !write("index.html"), "refused once");
  id = "s2"; up("Make me a page"); go({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} }); assert(!write("index.html"), "asked: goes through");
  let b = stop(); assert(b.decision === "block" && b.reason.includes("index.html") && b.reason.includes("colindo:test"), JSON.stringify(b)); assert.strictEqual(stop(), null, "once per message");
  up("ok go on"); assert(stop(), "the next message closes the lock again"); up("and now?"); assert.strictEqual(stop({ stop_hook_active: true }), null);
  assert.strictEqual(stop({ last_assistant_message: "Blue or red?**" }), null, "a question"); assert.strictEqual(stop({ background_tasks: [{ type: "subagent", status: "running" }] }), null); assert.strictEqual(stop({ background_tasks: [{ type: "shell", status: "running", command: "npm test" }] }), null);
  assert(stop({ background_tasks: [{ type: "shell", status: "running", command: "npm run dev" }] }), "a server left on is not a check");
  up("go"); did("git add -A"); did("npm test", { run_in_background: true }); did("node a.js"); assert.strictEqual(stop(), null, "something ran"); assert.deepStrictEqual(state(id).ran.map((r) => r.what), ["node a.js"]);
  up("go"); write("README.md"); assert.strictEqual(stop(), null, "prose"); write("b.py"); go({ hook_event_name: "PostToolUse", tool_name: "mcp__Claude_Browser__computer", tool_input: {} }); assert.strictEqual(stop(), null, "looked at in a browser");
  up("change it but no need to test it"); write("b.py"); assert.strictEqual(stop(), null, "the user said no"); up("merci"); assert(stop(), "only for that message");
  up("Make another page"); assert(!write("c.html"), "one refusal per session at most");
  id = "s3"; assert.strictEqual(up("Make me a page", "medium"), ""); assert.strictEqual(up("Finish the app tonight, make it work", "full", true), ""); assert(!write("a.js"), "night mode asks its own questions");
  const n = path.join(cfg.dir(), "nights"); fs.mkdirSync(n, { recursive: true }); fs.writeFileSync(path.join(n, "s3.json"), '{"status":"active"}'); assert.strictEqual(stop(), null, "the night has its own lock");
  id = "s4"; write("a.js"); cfg.save({ level: "medium" }); assert.strictEqual(stop(), null); assert.strictEqual(write("a.js"), null); cfg.save({ level: "full" }); assert(stop());
  for (const bad of [{}, { hook_event_name: "Stop" }, { hook_event_name: "PreToolUse", tool_name: "Write" }, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: 3 } }]) run(bad);
  fs.rmSync(t, { recursive: true }); console.log("OK day");
}

if (require.main === module) {
  if (process.argv[2] === "--test") test();
  else {
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (s += d));
    process.stdin.on("end", () => {
      let out = null;
      try { out = run(JSON.parse(s)); } catch (_) { /* never in the way of the work */ }
      if (out) process.stdout.write(JSON.stringify(out));
      process.exitCode = 0;
    });
  }
}
