// Does the system itself see the keeper's request? Starts a real keeper and asks the system, while it runs and after it is told to stop.
// Windows needs admin rights for `powercfg /requests` (GitHub runners have them). Nothing sleeps, shuts down or turns the screen off.
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const awake = require("../hooks/awake.js");

const out = (exe, ...args) => execFileSync(exe, args, { encoding: "utf8", timeout: 30000, windowsHide: true });
const SEEN = {
  darwin: (holder) => out("pmset", "-g", "assertions").includes(`pid ${holder}(caffeinate)`),
  win32: () => /powershell\.exe/i.test(out("powercfg.exe", "/requests").split("SYSTEM:")[1].split("AWAYMODE:")[0]),
  linux: () => /Colindo/.test(out("systemd-inhibit", "--list", "--no-pager")),
};
const sleep = (ms) => new Promise((d) => setTimeout(d, ms));
const until = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await sleep(500); return ok(); };

(async () => {
  const idle = awake.idle();
  console.log(`last touched: ${idle} ms ago`);
  if (process.platform !== "linux") assert(Number.isFinite(idle), "the system says when it was last touched");
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "awake-proof-")), state = path.join(t, "state.json");
  const write = (s) => fs.writeFileSync(state, JSON.stringify(s));
  process.env.COLINDO_AWAKE_TICK = "200";
  write({ status: "active", deadline: Date.now() + 180000, pid: process.pid, end: "none" });
  const started = awake.startKeeper(state);
  try {
    // A cold PowerShell can take longer than startKeeper waits.
    if (!(await until(() => awake.held(state) || (process.platform === "linux" && !started.ok)))) assert.fail(`the keeper does not hold: ${started.why}`);
    if (!awake.held(state)) return console.log(`OK awake proof: nothing to inspect, this system cannot hold (${started.why})`);
    const { holder } = JSON.parse(fs.readFileSync(`${state}.awake`, "utf8")), seen = SEEN[process.platform];
    assert(await until(() => seen(holder)), "the system does not list the request");
    write({ status: "stopped" });
    assert(await until(() => !awake.held(state) && !seen(holder)), "the request is still listed");
    console.log(`OK awake proof: ${started.method} listed by the system while the keeper runs, gone after`);
  } finally {
    write({ status: "stopped" });
    await until(() => !fs.existsSync(`${state}.awake`));
    fs.rmSync(t, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
