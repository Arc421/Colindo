// awake.js: night mode. Keeps the computer awake while Claude works alone, turns the screen off, and sleeps or shuts down once the night is over.
// A detached "keeper" (node awake.js keep <stateFile>) reads the state file that the rest of night mode writes, and owns a "holder" process
// that keeps the system awake and dies with it. The keeper's own report is <stateFile>.awake: { ok, method, why, keeper, holder }.
// CLI: node awake.js power | screen <seconds> | keep <stateFile> | --test
// shortcut: closing the lid or pressing the power button still puts the computer to sleep, tell the user before the night if that is not enough.
const fs = require("fs"), path = require("path"), os = require("os");
const { spawn, execFileSync } = require("child_process");

const TICK = 15000, WAIT = 25000; // a cold PowerShell alone can take 10 seconds
const METHOD = { win32: "SetThreadExecutionState", darwin: "caffeinate", linux: "systemd-inhibit" };

const run = (exe, args, timeout = 5000) => execFileSync(exe, args, { encoding: "utf8", timeout, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
const psArgs = (script) => ["-NoProfile", "-NonInteractive", "-Command", script];
const firstLine = (t) => (String(t || "").split("\n").map((l) => l.trim()).find(Boolean) || "").slice(0, 200);
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // the callers are synchronous hooks

function alive(pid) {
  if (!(pid > 0)) return false;
  try { process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; }
  try { return !/\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8")); } catch (_) { return true; } // Linux: a finished child not yet reaped still answers
}

// ---- power status

const unknown = () => ({ plugged: null, battery: null, laptop: null, standby: false });

function parseMac(text) {
  const from = /drawing from '([^']+)'/.exec(text);
  if (!from) return unknown();
  const bat = /InternalBattery[^\n]*?(\d+)%/.exec(text);
  return { plugged: from[1] === "AC Power", battery: bat ? +bat[1] : null, laptop: /InternalBattery/.test(text), standby: false };
}

// `powercfg /a` is translated: rely on the layout. An unavailable state is followed by its reason, indented further.
function parseStandby(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim()), indent = (l) => (l || "").match(/^\s*/)[0].length;
  return lines.some((l, i) => indent(l) > 0 && /\(S0\b/.test(l) && indent(lines[i + 1]) <= indent(l));
}

// First line: PowerLineStatus|BatteryChargeStatus|BatteryLifePercent*100, then the output of `powercfg /a`.
function parseWindows(text) {
  const [head, ...rest] = String(text).trim().split(/\r?\n/), m = /^(Online|Offline|Unknown)\|([^|]*)\|(\d+)$/.exec(head.trim());
  if (!m) return { ...unknown(), standby: null };
  const laptop = /NoSystemBattery/.test(m[2]) ? false : /Unknown/.test(m[2]) ? null : true;
  return {
    plugged: m[1] === "Unknown" ? null : m[1] === "Online",
    battery: laptop && +m[3] <= 100 ? +m[3] : null,
    laptop,
    standby: rest.join("").trim() ? parseStandby(rest.join("\n")) : null, // null: powercfg said nothing, screenOff must not guess
  };
}

function readLinux(root = "/sys/class/power_supply") {
  let names;
  try { names = fs.readdirSync(root); } catch (_) { return unknown(); }
  const get = (n, f) => { try { return fs.readFileSync(path.join(root, n, f), "utf8").trim(); } catch (_) { return ""; } };
  const all = names.map((n) => ({ type: get(n, "type"), online: get(n, "online"), capacity: get(n, "capacity"), status: get(n, "status"), scope: get(n, "scope") }));
  const bats = all.filter((s) => s.type === "Battery" && s.scope !== "Device"); // "Device": the battery of a mouse or a headset
  const bat = bats.find((s) => s.capacity !== "");
  let plugged = null;
  if (all.some((s) => /^(Mains|USB)/.test(s.type) && s.online === "1")) plugged = true;
  else if (all.some((s) => s.type === "Mains" && s.online === "0") || bats.some((s) => s.status === "Discharging")) plugged = false;
  else if (bats.some((s) => /^(Charging|Full)$/.test(s.status))) plugged = true;
  return { plugged, battery: bat ? +bat.capacity : null, laptop: bats.length > 0, standby: false };
}

// PATHEXT missing: PowerShell takes ".CPL" alone, opens powercfg.cpl (the Power Options window) and catches no output from an .exe.
const PS_POWER = "$env:PATHEXT = '.COM;.EXE;.BAT;.CMD'; Add-Type -AssemblyName System.Windows.Forms; $p = [System.Windows.Forms.SystemInformation]::PowerStatus; " +
  '"$($p.PowerLineStatus)|$($p.BatteryChargeStatus)|$([int]($p.BatteryLifePercent * 100))"; powercfg.exe /a';

function status(platform = process.platform, exec = run) {
  try {
    if (platform === "win32") return parseWindows(exec("powershell.exe", psArgs(PS_POWER)));
    if (platform === "darwin") return parseMac(exec("pmset", ["-g", "batt"]));
    if (platform === "linux") return readLinux();
  } catch (_) { /* unknown */ }
  return { ...unknown(), standby: platform === "win32" ? null : false };
}
function power() { const s = status(); return { ...s, standby: s.standby === true }; }

// ---- screen, sleep, shutdown

const win32Type = (name, member) => `Add-Type -Namespace Colindo -Name ${name} -MemberDefinition '${member}'; `;
const PS_SCREEN = win32Type("Screen", '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);') +
  // every window, WM_SYSCOMMAND, SC_MONITORPOWER, 2 = off. Posted, not sent: a frozen window cannot block it.
  "if (-not [Colindo.Screen]::PostMessage([IntPtr]0xFFFF, 0x0112, [IntPtr]0xF170, [IntPtr]2)) { exit 1 }";

function screenOff({ platform = process.platform, env = process.env, exec = run, standby } = {}) {
  const no = (why) => ({ ok: false, why });
  try {
    if (platform === "darwin") exec("pmset", ["displaysleepnow"]);
    else if (platform === "win32") {
      const s = standby !== undefined ? standby : status(platform, exec).standby;
      if (s !== false) return no(s ? "this computer uses Modern Standby: turning the screen off could suspend the work" : "cannot tell whether this computer uses Modern Standby");
      exec("powershell.exe", psArgs(PS_SCREEN));
    } else if (platform === "linux") {
      if (!env.DISPLAY || env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === "wayland") return no("only possible in an X11 session");
      exec("xset", ["dpms", "force", "off"]);
    } else return no(`not supported on ${platform}`);
  } catch (e) { return no(firstLine(e.stderr) || e.code || firstLine(e.message)); }
  return { ok: true, why: "" };
}

// The visible delay of macOS: Cancel raises an error that stops the script; with no answer, the shutdown follows.
const MAC_OFF = [
  'display dialog "Colindo: the night is over. This Mac shuts down in 2 minutes." buttons {"Shut down now", "Cancel"} default button "Cancel" cancel button "Cancel" giving up after 120',
  'tell application "System Events" to shut down',
];
// shortcut: macOS may ask once to let the terminal control System Events, and unsaved documents can block the shutdown; ask for it during setup if users report it.
// shortcut: Windows hibernates instead of sleeping when hibernation is on, and Modern Standby may ignore SetSuspendState; use a native call if users report it.
// Milliseconds since somebody last touched the keyboard or the mouse, null when unknown (Linux).
const PS_IDLE = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class ColindoIdle { [StructLayout(LayoutKind.Sequential)] struct I { public uint s; public uint t; } " +
  "[DllImport(\"user32.dll\")] static extern bool GetLastInputInfo(ref I i); public static uint Ms() { I i = new I(); i.s = 8; return GetLastInputInfo(ref i) ? unchecked((uint)Environment.TickCount - i.t) : 4294967295; } }'; [ColindoIdle]::Ms()";
function idle(platform = process.platform, exec = run) {
  try {
    if (platform === "win32") { const n = parseInt(exec("powershell.exe", psArgs(PS_IDLE), 20000), 10); return n >= 0 && n < 4294967295 ? n : null; }
    if (platform === "darwin") { const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(exec("ioreg", ["-c", "IOHIDSystem", "-d", "4", "-r"])); return m ? Math.round(m[1] / 1e6) : null; }
  } catch (_) { /* unknown */ }
  return null;
}
const PRESENT = 5 * 60e3; // touched less than 5 minutes ago: somebody is there, the computer stays on

function action(kind, platform = process.platform, exec = run) {
  if (kind !== "sleep" && kind !== "shutdown") return;
  const off = kind === "shutdown";
  if (platform === "win32") {
    if (off) exec("shutdown", ["/s", "/t", "120", "/c", "Colindo: the night is over. To cancel, run: shutdown /a"]);
    else exec("powershell.exe", psArgs("Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"), 60000);
  } else if (platform === "darwin") {
    if (off) exec("osascript", MAC_OFF.flatMap((l) => ["-e", l]), 300000);
    else exec("pmset", ["sleepnow"]);
  } else if (platform === "linux") exec("systemctl", [off ? "poweroff" : "suspend"], 60000);
}

// ---- the process that holds the computer awake

// Each one ends by itself when the keeper's process is gone, however it ended.
// shortcut: a keeper pid given to a new process right after the keeper is killed would keep the holder alive; compare start times if it ever happens.
function holderCommand(platform, keeper) {
  if (platform === "darwin") return ["caffeinate", ["-i", "-s", "-w", String(keeper)]];
  // 2147483649 = ES_CONTINUOUS | ES_SYSTEM_REQUIRED, written in decimal: PowerShell 5.1 reads 0x80000001 as a negative number.
  if (platform === "win32") return ["powershell.exe", psArgs(win32Type("Power", '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);') +
    `if ([Colindo.Power]::SetThreadExecutionState([uint32]2147483649) -eq 0) { exit 1 }; [Console]::WriteLine('held'); Wait-Process -Id ${+keeper} -ErrorAction SilentlyContinue`)];
  if (platform === "linux") return ["systemd-inhibit", ["--what=idle:sleep", "--mode=block", "--who=Colindo", "--why=Claude is working", "sh", "-c", `echo held; while kill -0 ${+keeper} 2>/dev/null; do sleep 2; done`]];
  return null;
}

// { pid, ready: Promise of { ok, why }, alive(), release() }. Ready once it says "held"; caffeinate says nothing, so once it has stayed up a moment.
function hold(platform = process.platform, command = holderCommand(platform, process.pid)) {
  if (!command) return { pid: 0, ready: Promise.resolve({ ok: false, why: `not supported on ${platform}` }), alive: () => false, release: async () => {} };
  const child = spawn(command[0], command[1], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: platform !== "win32" });
  let over = false, out = "", err = "", timers = [];
  const ended = new Promise((done) => { for (const e of ["exit", "error"]) child.once(e, (x) => { over = true; if (e === "error") err = x.message; done(); }); });
  const ready = new Promise((done) => {
    const answer = (ok, why = "") => { timers.forEach(clearTimeout); done({ ok, why }); };
    child.stdout.on("data", (x) => { out += x; if (out.includes("held")) answer(true); });
    child.stderr.on("data", (x) => (err = (err + x).slice(0, 2000)));
    child.once("close", () => answer(false, firstLine(err) || `${command[0]} stopped at once`));
    child.once("error", (e) => answer(false, `${command[0]}: ${e.code || e.message}`));
    if (platform === "darwin") timers.push(setTimeout(() => answer(!over), 500));
    timers.push(setTimeout(() => answer(false, `${command[0]} did not answer`), 20000));
  });
  const release = async () => {
    if (over || !child.pid) return;
    try { platform === "win32" ? child.kill() : process.kill(-child.pid); } catch (_) { child.kill(); } // the group: systemd-inhibit and its loop
    await ended;
  };
  return { pid: child.pid || 0, ready, alive: () => !over, release };
}

// ---- the keeper

// "gone", the new reading, or the previous one while the file is being written.
function readState(file, previous) {
  let s;
  try { s = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); }
  catch (e) { return e.code === "ENOENT" ? "gone" : previous; }
  return s && typeof s === "object" ? s : previous;
}

// "hold", "quit", "sleep" or "shutdown". Whatever is not clearly an order to sleep or shut down is not one.
function decide(s, now, isAlive) {
  if (!s || s === "gone") return "quit";
  if (s.status === "active") return now > s.deadline || (s.pid && !isAlive(s.pid)) ? "quit" : "hold";
  if (s.status !== "ended" || s.user > s.ended || (s.end !== "sleep" && s.end !== "shutdown")) return "quit";
  if (!Number.isFinite(s.ended) || !Number.isFinite(s.endAt)) return "quit";
  if (now > s.endAt + 10 * 60e3) return "quit"; // it was suspended meanwhile: whoever woke it up is using it
  return now >= s.endAt ? s.end : "hold";
}

// io: { read(previous), now(), wait(), alive(pid), hold(), report(info), act(kind), slept(from, to) }
async function keep(io) {
  let s = io.read(null), holder = null;
  try {
    for (;;) {
      const next = decide(s, io.now(), io.alive);
      if (next !== "hold") {
        if (!holder) io.report({ ok: false, why: "nothing to hold: the state file does not ask for it" });
        else await holder.release(); // before the action: our own lock would block it
        holder = null;
        if (next !== "quit") io.act(next);
        return next;
      }
      if (!holder || !holder.alive()) {
        const first = !holder;
        if (holder) await holder.release();
        holder = io.hold();
        const { ok, why } = await holder.ready;
        io.report({ ok, why, holder: ok ? holder.pid : 0 });
        if (!ok) {
          await holder.release();
          if (first) return "cannot"; // later failures are retried at the next turn
        }
      }
      const before = io.now();
      await io.wait();
      if (io.now() - before > 5 * 60e3) io.slept(before, io.now()); // nobody was running: lid closed, sleep, hibernation
      s = io.read(s);
    }
  } finally { if (holder) await holder.release(); }
}

const report = (stateFile) => `${stateFile}.awake`;
const readReport = (stateFile) => { try { return JSON.parse(fs.readFileSync(report(stateFile), "utf8")); } catch (_) { return null; } };

async function main(stateFile) {
  const tick = Math.min(TICK, Math.max(50, +process.env.COLINDO_AWAKE_TICK || TICK));
  const mine = () => (readReport(stateFile) || {}).keeper === process.pid;
  const clean = () => { if (mine()) fs.rmSync(report(stateFile), { force: true }); };
  process.on("exit", clean);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(0)); // the holder sees the keeper gone
  let failed = false;
  const result = await keep({
    read: (previous) => {
      let s = readState(stateFile, previous);
      for (let i = 0; !s && i < 10; i++) { pause(100); s = readState(stateFile, previous); } // first reading of a half-written file
      return s;
    },
    now: Date.now,
    wait: () => new Promise((done) => setTimeout(done, tick)),
    alive,
    hold: () => hold(),
    report: (info) => {
      failed = !info.ok;
      const tmp = `${report(stateFile)}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify({ method: METHOD[process.platform] || "none", keeper: process.pid, holder: 0, ...info }));
        fs.renameSync(tmp, report(stateFile));
      } catch (_) { fs.rmSync(tmp, { force: true }); }
    },
    slept: (from, to) => {
      const night = require("./night.js"), id = path.basename(stateFile, ".json"), at = (t) => new Date(t).toLocaleTimeString("sv").slice(0, 5);
      try { if (night.read(id)?.status === "active") night.update(id, (x) => { x.incidents.push({ at: to, what: `the computer slept from ${at(from)} to ${at(to)} (lid closed, or sleep asked by hand)` }); }); } catch (_) { /* only a line of the report */ }
    },
    act: (kind) => { clean(); try { const n = idle(); if (n === null || n > PRESENT) action(kind); } catch (_) { /* nobody to tell: the computer stays on */ } },
  });
  if (failed || result === "cannot") pause(1000); // leave startKeeper the time to read why before the report goes
}

function held(stateFile) {
  const r = readReport(path.resolve(stateFile));
  return !!(r && r.ok && alive(r.keeper) && alive(r.holder));
}

function startKeeper(stateFile) {
  const file = path.resolve(stateFile), method = METHOD[process.platform] || "none";
  if (held(file)) return { ok: true, method, why: "" }; // one keeper per state file is enough
  try {
    fs.rmSync(report(file), { force: true });
    // cwd: on Windows a running process locks its folder, which must not be the user's project.
    const child = spawn(process.execPath, [__filename, "keep", file], { detached: true, stdio: "ignore", windowsHide: true, cwd: os.tmpdir() });
    child.on("error", () => {});
    child.unref();
    for (const end = Date.now() + WAIT; Date.now() < end; pause(50)) {
      const r = readReport(file);
      if (r && r.keeper === child.pid) return { ok: r.ok, method: r.method, why: r.why };
    }
  } catch (e) { return { ok: false, method, why: e.code || e.message }; }
  return { ok: false, method, why: "the keeper gave no answer" };
}

// Off in a moment, so that the user can read the last message. "" when it will, or why not.
function screenLater(seconds, standby) {
  const r = screenOff({ exec: () => "", standby });
  if (r.ok) spawn(process.execPath, [__filename, "screen", String(seconds)], { detached: true, stdio: "ignore", windowsHide: true, cwd: os.tmpdir() }).unref();
  return r.ok ? "" : `Screen left on: ${r.why}. Say so.`;
}

module.exports = { power, screenOff, screenLater, startKeeper, held, idle };

// ---- tests

async function test() { // node awake.js --test : nothing here sleeps, shuts down or turns the screen off
  require("assert").strictEqual(idle("darwin", () => '  | |   "HIDIdleTime" = 61000000000\n'), 61000); require("assert").strictEqual(idle("win32", () => "4200\r\n"), 4200); require("assert").strictEqual(idle("linux"), null);
  const assert = require("assert"), t = fs.mkdtempSync(path.join(os.tmpdir(), "awake-"));

  // The loop, with a fake clock and fake actions. `steps[i]` is what the state file says at turn i.
  async function scene(steps, { dead = [], crash = [], refuse = [], nap = 0 } = {}) {
    let turn = 0, holds = 0, holding = 0, now = 1000;
    const acts = [], reports = [], naps = [];
    const result = await keep({
      read: (previous) => { assert(turn < steps.length, "the keeper did not quit"); const s = steps[turn]; return s === "half" ? previous : s; },
      now: () => now,
      wait: async () => { turn++; now += TICK + (turn === 1 ? nap : 0); },
      alive: (pid) => !dead.includes(pid),
      hold: () => {
        const n = holds++; let up = !refuse.includes(n); holding++;
        return { pid: 100 + n, ready: Promise.resolve({ ok: up, why: up ? "" : "no" }), alive: () => up && !(crash.includes(n) && turn > 0), release: async () => { if (up !== null) { holding--; up = null; } } };
      },
      report: (r) => reports.push(r), slept: (from, to) => naps.push(to - from),
      act: (kind) => { assert.strictEqual(holding, 0, "released before the action"); acts.push([kind, now]); },
    });
    assert.strictEqual(holding, 0, "nothing left holding");
    return { result, holds, acts, reports, turn, naps };
  }
  const active = { status: "active", deadline: 1e9, pid: 7, end: "none" };
  const ended = (more) => ({ status: "ended", ended: 500, endAt: 1000 + 2 * TICK, end: "sleep", user: 400, ...more });
  const quiet = async (steps, o) => { const r = await scene(steps, o); assert.strictEqual(r.result, "quit"); assert.deepStrictEqual(r.acts, []); return r; };

  assert.strictEqual((await quiet([active, active, { status: "stopped" }], { nap: 36e5 })).naps.length, 1, "an hour asleep is noticed"); assert.strictEqual((await quiet([active, { status: "stopped" }])).naps.length, 0);
  let r = await quiet([active, active, { status: "stopped" }]);
  assert(r.turn === 2 && r.holds === 1 && r.reports[0].ok && r.reports[0].holder === 100, "active holds, stopped releases");
  await quiet([active, "gone"]);
  await quiet([active, "half", { status: "stopped" }]);
  assert.strictEqual((await quiet([{ ...active, deadline: 1000 + TICK - 1 }, { ...active, deadline: 1000 + TICK - 1 }])).turn, 1, "deadline");
  assert.strictEqual((await quiet([active], { dead: [7] })).holds, 0, "watched process dead");
  await quiet([{ ...active, pid: 0 }, { status: "stopped" }], { dead: [0] });
  await quiet([active, { status: "odd", end: "shutdown" }]);
  await quiet([active, ended({ end: "none" })]);
  await quiet([active, ended({ user: 501 })]);
  await quiet([active, ended({ endAt: undefined })]);
  await quiet([active, ended({ ended: undefined })]);
  await quiet([active, ended(), ended({ user: 600 })]); // the user comes back during the wait
  await quiet([active, ended(), "gone"]);
  for (const end of ["sleep", "shutdown"]) {
    r = await scene([ended({ end, pid: 7 }), ended({ end, pid: 7 }), "half"], { dead: [7] });
    assert.deepStrictEqual(r.acts, [[end, 1000 + 2 * TICK]], "not before endAt, whatever the watched process does");
  }
  r = await scene([active, active, { status: "stopped" }], { crash: [0] });
  assert(r.holds === 2 && r.reports[1].holder === 101, "holder restarted");
  r = await scene([active, active, active, { status: "stopped" }], { crash: [0], refuse: [1] });
  assert(r.holds === 3 && !r.reports[1].ok && r.reports[2].ok, "a failed restart is retried");
  r = await scene([active], { refuse: [0] });
  assert(r.result === "cannot" && !r.reports[0].ok && r.reports[0].why === "no" && !r.acts.length);

  // The state file
  const state = path.join(t, "state.json"), write = (s) => fs.writeFileSync(state, JSON.stringify(s));
  assert.strictEqual(readState(state, active), "gone");
  fs.writeFileSync(state, '{"status":"act'); assert.strictEqual(readState(state, active), active);
  fs.writeFileSync(state, "null"); assert.strictEqual(readState(state, active), active);
  write(active); assert.deepStrictEqual(readState(state, null), active);

  // Power status
  for (const x of PS_POWER.match(/powercfg\S*/g)) assert.strictEqual(x, "powercfg.exe");
  if (process.platform === "win32") { const kept = process.env.PATHEXT; delete process.env.PATHEXT; try { assert.notStrictEqual(status().standby, null, "read, not a window opened"); } finally { process.env.PATHEXT = kept; } }
  const batt = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=123)\t73%; discharging; 4:10 remaining present: true\n";
  assert.deepStrictEqual(parseMac(batt), { plugged: false, battery: 73, laptop: true, standby: false });
  assert.deepStrictEqual(parseMac("Now drawing from 'AC Power'\n"), { plugged: true, battery: null, laptop: false, standby: false });
  assert.deepStrictEqual(parseMac(""), unknown());
  const s0 = "The following sleep states are available on this system:\n    Standby (S0 Low Power Idle) Network Connected\n    Hibernate\n\nThe following sleep states are not available on this system:\n    Standby (S1)\n\tThe system firmware does not support this standby state.\n";
  const s3 = "The following sleep states are available on this system:\n    Standby (S3)\n\nThe following sleep states are not available on this system:\n    Standby (S0 Low Power Idle)\n        The system firmware does not support this standby state.\n";
  assert(parseStandby(s0) && !parseStandby(s3) && parseStandby(s0.replace(/\n/g, "\r\n")));
  assert.deepStrictEqual(parseWindows(`Online|High, Charging|88\r\n${s0}`), { plugged: true, battery: 88, laptop: true, standby: true });
  assert.deepStrictEqual(parseWindows(`Online|NoSystemBattery|255\n${s3}`), { plugged: true, battery: null, laptop: false, standby: false });
  assert.deepStrictEqual(parseWindows("Unknown|Unknown|255"), { plugged: null, battery: null, laptop: null, standby: null });
  assert.strictEqual(parseWindows("garbage").laptop, null);
  const supplies = (o) => {
    const d = fs.mkdtempSync(path.join(t, "sys-"));
    for (const [name, files] of Object.entries(o)) { fs.mkdirSync(path.join(d, name)); for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(d, name, f), v + "\n"); }
    return readLinux(d);
  };
  const BAT = { type: "Battery", capacity: 41, status: "Discharging" };
  assert.deepStrictEqual(supplies({ AC: { type: "Mains", online: 0 }, BAT0: BAT }), { plugged: false, battery: 41, laptop: true, standby: false });
  assert.strictEqual(supplies({ AC: { type: "Mains", online: 1 }, BAT0: BAT }).plugged, true);
  assert.deepStrictEqual(supplies({ port: { type: "USB", online: 0 }, mouse: { ...BAT, scope: "Device" } }), { plugged: null, battery: null, laptop: false, standby: false });
  assert.deepStrictEqual(readLinux(path.join(t, "none")), unknown());
  assert.deepStrictEqual(status("win32", () => { throw new Error(); }), { ...unknown(), standby: null });

  // Commands, recorded instead of run
  const calls = [], fake = (exe, args) => { calls.push([exe, ...args].join(" ")); return ""; };
  for (const p of ["win32", "darwin", "linux"]) for (const k of ["sleep", "shutdown", "none", undefined]) action(k, p, fake);
  assert.strictEqual(calls.length, 6, "nothing but sleep and shutdown");
  assert(calls[1].startsWith("shutdown /s /t 120 /c ") && calls[2] === "pmset sleepnow" && /giving up after 120.*System Events/.test(calls[3]) && calls[5] === "systemctl poweroff");
  calls.length = 0;
  assert(screenOff({ platform: "darwin", exec: fake }).ok && screenOff({ platform: "win32", exec: fake, standby: false }).ok);
  assert(screenOff({ platform: "linux", exec: fake, env: { DISPLAY: ":0" } }).ok && calls[2] === "xset dpms force off");
  for (const o of [{ platform: "win32", standby: true }, { platform: "win32", standby: null }, { platform: "linux", env: {} }, { platform: "linux", env: { DISPLAY: ":0", WAYLAND_DISPLAY: "w" } }]) {
    const no = screenOff({ exec: fake, ...o }); assert(!no.ok && no.why);
  }
  assert.strictEqual(calls.length, 3);
  assert(!screenOff({ platform: "darwin", exec: () => { throw new Error("boom"); } }).ok);

  // A holder that cannot start says why
  const missing = hold("linux", ["no-such-tool", []]), answer = await missing.ready;
  assert(!answer.ok && /ENOENT/.test(answer.why), answer.why);
  await missing.release();

  // For real, on this system
  process.env.COLINDO_AWAKE_TICK = "200";
  const until = async (ok, ms) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((d) => setTimeout(d, 50))) if (ok()) return true; return ok(); };
  write({ ...active, deadline: Date.now() + 120000, pid: process.pid });
  const started = startKeeper(state);
  // A cold PowerShell can take longer than startKeeper waits.
  if (started.ok || (process.platform !== "linux" && (await until(() => held(state), 30000)))) {
    const info = readReport(state);
    assert(held(state) && info.keeper !== info.holder);
    write({ status: "ended", end: "none", ended: Date.now() });
    assert(await until(() => !alive(info.keeper) && !alive(info.holder), 6000), "both processes gone");
    console.log(`real run: held with ${started.method}, then released`);
  } else {
    assert(process.platform === "linux" && started.why, `cannot hold: ${started.why}`); // Windows and macOS must hold
    console.log(`real run: cannot hold here (${started.why})`);
    write({ status: "stopped" });
  }
  assert(await until(() => !fs.existsSync(report(state)), 6000), "report removed");
  assert.strictEqual(held(state), false);
  fs.rmSync(t, { recursive: true, force: true });
  console.log("OK awake");
}

if (require.main === module) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "--test") test().catch((e) => { console.error(e); process.exit(1); });
  else if (cmd === "power") console.log(JSON.stringify(power()));
  else if (cmd === "screen") setTimeout(() => screenOff(), Math.min(600, +arg || 0) * 1000);
  else if (cmd === "keep" && arg) main(path.resolve(arg)).then(() => process.exit(0), () => process.exit(1));
}
