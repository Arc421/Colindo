// doctor.js (/colindo:doctor): what works, what is missing and how to fix it. One line per check: ok, missing or problem.
//   node doctor.js [--report] [plugin data folder]   --report: no path, user name or note name, to paste in a GitHub issue.
const fs = require("fs"), path = require("path"), os = require("os"), cfg = require("./config.js");
const { execFileSync, execSync, spawnSync } = require("child_process");

const WIN = process.platform === "win32";

// The version a tool prints, or "" when it does not answer within 5 seconds.
function version(cmd) {
  const o = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000, windowsHide: true }, [exe, ...args] = cmd.split(" ");
  try {
    const out = WIN && exe === "playwright-cli" ? execSync(cmd, o) : execFileSync(exe, args, o); // npm installs a .cmd on Windows: it needs a shell
    return (/\d+\.\d+(\.\d+)?/.exec(out) || [""])[0];
  } catch (_) { return ""; }
}

// Can a file be created there (or, for a folder not created yet, in its nearest parent)?
function writable(folder) {
  let d = folder;
  while (!fs.existsSync(d) && d !== path.dirname(d)) d = path.dirname(d);
  const probe = path.join(d, `.colindo-probe-${process.pid}`);
  try { fs.writeFileSync(probe, "", { flag: "wx" }); fs.unlinkSync(probe); return true; } catch (_) { return false; }
}

// Each hook gets a harmless event and a throwaway config folder, and must give its expected answer.
const BIG = "line of output\n".repeat(2000);
const HOOKS = [
  ["colindo.js", { hook_event_name: "SessionStart", source: "resume", session_id: "doctor" }, "additionalContext"],
  ["guard.js", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "bash -c 'git push'" } }, "permissionDecision"], // only read, never run
  ["memory.js", { hook_event_name: "PreCompact" }, "summary"],
  ["outputs.js", { hook_event_name: "PostToolUse", session_id: "doctor", tool_name: "Bash", tool_use_id: "doctor", tool_response: { stdout: BIG, stderr: "" } }, "updatedToolOutput"],
  ["day.js", { hook_event_name: "Stop", session_id: "doctor", last_assistant_message: "Done." }, "nothing has been run", "e app.py"],
];
function hook(folder, [name, event, expected, log]) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-"));
  try {
    const env = { ...process.env, CLAUDE_CONFIG_DIR: t, CLAUDE_PLUGIN_DATA: path.join(t, "data") };
    delete env.COLINDO; delete env.CLAUDE_CODE_REMOTE;
    if (log) { fs.mkdirSync(path.join(t, "colindo", "sessions"), { recursive: true }); fs.writeFileSync(path.join(t, "colindo", "sessions", "doctor.log"), log + "\n"); }
    const r = spawnSync(process.execPath, [path.join(folder, name)], { input: JSON.stringify({ ...event, cwd: t }), cwd: t, env, encoding: "utf8", timeout: 8000, windowsHide: true });
    if (r.status === 0 && r.stdout.includes(expected)) return "";
    const why = String(r.stderr || "").split("\n").find((l) => /Error/.test(l));
    return (r.error ? r.error.code : why) || `no answer (exit ${r.status})`;
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
}

function folderSize(p) {
  let s;
  try { s = fs.lstatSync(p); } catch (_) { return 0; }
  return s.isDirectory() ? fs.readdirSync(p).reduce((a, n) => a + folderSize(path.join(p, n)), 0) : s.isFile() ? s.size : 0;
}

// `hidden` is what only the user may see: paths, names, raw errors. --report leaves it out.
function doctor({ data, report, cwd = process.cwd(), hooks = __dirname } = {}) {
  const out = [];
  const say = (state, text, fix, hidden) => out.push(`${state.padEnd(8)}${text}${!report && hidden ? `: ${hidden}` : ""}${fix ? `. Fix: ${fix}` : ""}`);

  let plugin = "unknown";
  try { plugin = JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".claude-plugin", "plugin.json"), "utf8")).version; }
  catch (_) { say("problem", "plugin.json cannot be read", "reinstall the plugin"); }
  say("ok", `Colindo ${plugin} on ${os.type()} ${os.release()} (${process.arch})`);

  const node = process.versions.node;
  if (+node.split(".")[0] >= 18) say("ok", `Node.js ${node}`);
  else say("problem", `Node.js ${node} is too old, 18 is the minimum`, "install the current LTS from https://nodejs.org, then restart Claude Code");

  const py = version(WIN ? "py -3 --version" : "python3 --version"), [major, minor] = py.split(".").map(Number);
  if (major === 3 && minor >= 8) say("ok", `Python ${py} (audit and images)`);
  else say(py ? "problem" : "missing", `${py ? `Python ${py} is too old` : `Python not found (\`${WIN ? "py -3" : "python3"}\`)`}: only the audit and the images need it`, "install Python 3.8 or later from https://python.org, then restart Claude Code");

  const git = version("git --version");
  if (git) say("ok", `git ${git} (guard before a push)`);
  else say("missing", "git not found: there is nothing for the push guard to check", "install it from https://git-scm.com, then restart Claude Code");

  const n = spawnSync(process.execPath, [path.join(hooks, "night.js"), "facts"], { cwd, encoding: "utf8", timeout: 15000, windowsHide: true }), pc = /^Computer: (.*)$/m.exec(n.stdout || "");
  if (!pc) say("problem", "night mode does not answer", "update or reinstall the plugin, then report it on GitHub", (n.stderr || "").split("\n").find((l) => /Error/.test(l)));
  else if (process.platform === "linux" && process.env.CLAUDE_CODE_REMOTE !== "true" && !version("systemd-inhibit --version") && !fs.existsSync("/usr/bin/systemd-inhibit")) say("missing", "systemd-inhibit (night mode cannot keep this computer awake)", "turn sleep off in the system settings before a night");
  else say("ok", `night mode ready (${pc[1].split(";")[0]})`);

  const pw = version("playwright-cli --version");
  if (pw) say("ok", `playwright-cli ${pw} (web page tests)`);
  else say("missing", "playwright-cli (optional, web page tests)", "npm install -g @playwright/cli@latest, or ignore this line if you do not test web pages");

  let text, broken = false;
  try { text = fs.readFileSync(cfg.file(), "utf8"); }
  catch (e) {
    if (e.code === "ENOENT") say("ok", "no settings file yet: defaults apply");
    else { broken = true; say("problem", `settings file cannot be read (${e.code})`, "give your user the right to read it", cfg.file()); }
  }
  if (text !== undefined) try {
    const c = JSON.parse(text.replace(/^\uFEFF/, ""));
    if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error();
    say("ok", "settings file readable and valid", "", cfg.file());
    if (c.level !== undefined && !cfg.LEVELS.includes(c.level)) say("problem", "the level written in the settings does not exist, so the default applies", "/colindo:level full (or another level)");
  } catch (_) { broken = true; say("problem", "settings file is not valid JSON: it is ignored and never overwritten", "correct it, or delete it: everything goes back to the defaults", cfg.file()); }
  for (const f of [path.join(path.dirname(cfg.dir()), "settings.json"), path.join(cwd, ".claude", "settings.json"), path.join(cwd, ".claude", "settings.local.json")]) {
    let s = {};
    try { s = JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { continue; }
    if (s.disableAllHooks === true) say("problem", "Claude Code is told to run no hook at all, so Colindo does nothing", 'remove "disableAllHooks" from that file', f);
    if (Object.entries(s.enabledPlugins || {}).some(([k, v]) => k.startsWith("colindo@") && v === false)) say("problem", "Colindo is installed but switched off", "/plugin enable colindo@colindo", f);
  }
  if (writable(cfg.dir())) say("ok", "settings folder writable", "", cfg.dir());
  else say("problem", "settings folder not writable", "give your user the right to write in it", cfg.dir());

  const off = cfg.noColindo(cwd), level = cfg.level({ cwd });
  if (/^off$/i.test(process.env.COLINDO || "")) say("ok", "level off, because the COLINDO=off environment variable is set");
  else if (off) say("ok", "level off here, because of a .no-colindo file (delete it to switch Colindo back on)", "", off);
  else if (!broken && cfg.LEVELS.includes(cfg.read().level)) say("ok", `level ${level}, set in the settings (change it with /colindo:level)`);
  else say("ok", `level ${level}, the default since none is chosen (change it with /colindo:level)`);

  const brain = cfg.read().brain;
  if (!brain) say("ok", "no brain linked (optional: say where your notes are, or ask for a new notes folder)");
  else if (brain.kind !== "folder") say("ok", `brain linked (${brain.kind === "mcp" ? "MCP connector" : "plugin"}), not checked from here`, "", brain.name);
  else {
    const [folder] = cfg.brainFolders(brain);
    if (!folder || !fs.existsSync(folder)) say("problem", "brain folder not found", "say where your notes are now", folder);
    else if (!fs.statSync(folder).isDirectory() || !writable(folder)) say("problem", "brain folder not writable", "give your user the right to write in it", folder);
    else say("ok", "brain folder exists and is writable", "", folder);
  }

  for (const h of HOOKS) {
    const why = hook(hooks, h);
    if (!why) say("ok", `hook ${h[0]} starts and answers`);
    else say("problem", `hook ${h[0]} does not answer`, "update or reinstall the plugin, then report it on GitHub", why);
  }

  const dirs = cfg.dataDirs(data);
  if (!dirs.length) say("ok", "no kept outputs yet (plugin data folder not created)");
  else say("ok", `kept outputs: ${cfg.size(dirs.reduce((a, d) => a + folderSize(path.join(d, "outputs")), 0))}, removed after 7 days`, "", dirs.join(", "));
  return out.join("\n");
}

function test() { // node doctor.js --test
  const assert = require("assert"), t = fs.mkdtempSync(path.join(os.tmpdir(), "doc-"));
  delete process.env.COLINDO; delete process.env.CLAUDE_CODE_REMOTE; delete process.env.CLAUDE_PLUGIN_DATA;
  process.env.CLAUDE_CONFIG_DIR = path.join(t, "secret-user");
  const data = path.join(t, "data"), run = (o) => doctor({ data, cwd: t, ...o });
  const first = run();
  assert(first.split("\n").every((l) => /^(ok|missing|problem) /.test(l)), first);
  for (const [name] of HOOKS) assert(first.includes(`hook ${name} starts and answers`), first);
  assert(first.includes("defaults apply") && first.includes("level full, the default"), first);
  assert(!fs.existsSync(cfg.dir()), "nothing created");
  fs.mkdirSync(path.join(t, ".claude")); const st = path.join(t, ".claude", "settings.json");
  fs.writeFileSync(st, '{"disableAllHooks":true,"enabledPlugins":{"colindo@colindo":false}}'); assert(run().includes("run no hook at all") && run().includes("switched off")); fs.rmSync(st);
  const brain = cfg.createBrain(path.join(t, "my secret notes"));
  cfg.save({ level: "full" }); fs.writeFileSync(path.join(t, ".no-colindo"), "");
  const full = run(); assert(full.includes("because of a .no-colindo") && full.includes(t) && full.includes("exists and is writable"), full);
  const shared = run({ report: true }); assert(!shared.includes(t) && !shared.includes("secret"), shared);
  fs.rmSync(brain, { recursive: true }); assert(run().includes("problem brain folder not found"));
  fs.writeFileSync(cfg.file(), "{broken"); assert(run().includes("problem settings file is not valid JSON"));
  fs.writeFileSync(path.join(t, "colindo.js"), "nonsense(");
  const dead = run({ hooks: t }); assert(dead.includes("problem hook colindo.js") && dead.includes("problem hook memory.js"), dead);
  assert.strictEqual(version("no-such-tool --version"), "");
  fs.rmSync(t, { recursive: true }); console.log("OK doctor");
}

if (process.argv[2] === "--test") test();
else console.log(doctor({ report: process.argv.includes("--report"), data: process.argv.slice(2).filter((a) => a !== "--report").join(" ") }));
