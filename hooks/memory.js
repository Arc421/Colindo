// memory.js: keeps the thread when Claude Code compacts the conversation (level medium and above).
//   PreCompact: tells the summary what to keep.
//   SessionStart (source compact): rereads the full conversation, which Claude Code keeps on disk, and gives Claude
//     the exact facts back: the user's requests, choices, open tasks, changed files, last errors.
// Stores nothing.
const fs = require("fs"), path = require("path"), cfg = require("./config.js");

const GUIDE = `This summary replaces the conversation: Claude must be able to pick up at the same point without asking the user anything again.
Write it in the language of the conversation, with, in this order:
1. The current goal and how we will know it is reached.
2. Exactly where things stand: what is done and checked (with the proof), what is started, the precise next action.
3. The user's decisions and preferences, with their reason, including what they refused or corrected. Quote their words when they are precise.
4. What was tried without success, and why, so it is not done again.
5. The exact values needed next: paths, names, commands, versions, identifiers, settings. Never a password or key.
6. Open questions and pending approvals. An approval covers only what it was given for.
Drop raw tool output, detours that led nowhere and what can be read again in a file (give its path).
Keep what is checked apart from what is assumed.`;

const NO_FILE = "Colindo: the full conversation is not on this machine, so the user's exact words could not be brought back. The summary is all there is: if a decision or a value is missing or unclear in it, ask rather than guess.";
const MAX = 9500; // Claude Code cuts a hook's output at 10,000 characters
const NOISE = /^\s*(<task-notification|<agent-message|<local-command|<bash-|<system-reminder|\[Subagent hand-back\]|\[Request interrupted|Caveat:)/;

const cut = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b && b.type === "text").map((b) => b.text).join("\n") : "");

function request(raw) {
  const cmd = /<command-name>([^<]*)<\/command-name>/.exec(raw);
  if (cmd) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(raw);
    return (cmd[1] + " " + (args ? args[1] : "")).trim();
  }
  const t = raw.replace(/<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder[^>]*>/g, "").trim();
  return NOISE.test(t) ? "" : t.replace(/\s*\n\s*/g, " / ");
}

// One line per question: a card holds up to 8. Unknown shape: the raw text, cut.
function answers(output, detail) {
  const a = detail && detail.answers, clean = (t) => String(t).replace(/ \(Recommended\)/g, "").replace(/\s+/g, " ").trim();
  const pairs = a && typeof a === "object" ? Object.entries(a) : [...output.matchAll(/"([^"]+)"="([\s\S]*?)"(?=, "|\.? (?:You can|Read the)|\.?\s*$)/g)].map((m) => [m[1], m[2]]);
  return pairs.length ? pairs.map(([q, r]) => `${cut(clean(q), 70)} → ${cut(clean(r), 220)}`) : [cut(clean(output), 900)];
}

function reread(lines) {
  const f = { requests: [], choices: [], files: new Map(), tasks: new Map(), errors: [], refusals: [] };
  const calls = new Map(), parents = new Map(), lastFrom = new Map(), cancelled = new Set(), origin = [];
  for (const l of lines) {
    let d;
    try { d = JSON.parse(l); } catch (_) { continue; } // the last line is sometimes incomplete
    if (!d || d.isSidechain || d.isMeta || d.isCompactSummary) continue;
    if (d.uuid) parents.set(d.uuid, d.parentUuid);
    if (d.type === "attachment" && d.attachment && d.attachment.type === "queued_command") { // sent while Claude was working
      const q = d.attachment.commandMode && d.attachment.commandMode !== "prompt" ? "" : request(textOf(d.attachment.prompt));
      if (q) { f.requests.push(q); origin.push(d.uuid); }
      continue;
    }
    if (!d.message) continue;
    const c = d.message.content, blocks = Array.isArray(c) ? c : [];
    if (d.type === "assistant") {
      for (const b of blocks) if (b && b.type === "tool_use") calls.set(b.id, { name: b.name, e: b.input || {} });
      continue;
    }
    if (d.type !== "user") continue;
    const t = request(textOf(c));
    if (t && !blocks.some((b) => b && b.type === "tool_result")) {
      if (d.parentUuid) { // same starting point as an older request: the user went back, the older one is cancelled
        if (lastFrom.has(d.parentUuid)) cancelled.add(lastFrom.get(d.parentUuid));
        lastFrom.set(d.parentUuid, d.uuid);
      }
      f.requests.push(t); origin.push(d.uuid);
    }
    for (const b of blocks) {
      if (!b || b.type !== "tool_result") continue;
      const a = calls.get(b.tool_use_id), output = textOf(b.content);
      if (!a) continue;
      const target = a.e.file_path || a.e.notebook_path, what = cut(String(a.e.command || target || "").replace(/\s+/g, " "), 120);
      const reason = /the user said:\s*([\s\S]+)/i.exec(output);
      if (b.is_error && /user doesn't want to (?:proceed|take)/i.test(output)) f.refusals.push({ u: d.uuid, t: `${a.name} ${what} : ${reason ? reason[1].replace(/\s+/g, " ").trim() : "refused without a reason"}` });
      else if (b.is_error) f.errors.push(`${a.name} ${what} : ${cut(output.replace(/\s+/g, " "), 200)}`);
      else if (a.name === "AskUserQuestion") for (const t of answers(output, d.toolUseResult)) f.choices.push({ u: d.uuid, t });
      else if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(a.name) && target) { f.files.delete(target); f.files.set(target, 1); }
      else if (a.name === "TodoWrite") f.tasks = new Map((a.e.todos || []).map((x, i) => [String(i), { subject: x.content, status: x.status }]));
      else if (a.name === "TaskCreate") { const id = /#(\d+)/.exec(output); if (id) f.tasks.set(id[1], { subject: a.e.subject, status: "pending" }); }
      else if (a.name === "TaskUpdate" && f.tasks.has(String(a.e.taskId))) {
        const x = f.tasks.get(String(a.e.taskId));
        x.status = a.e.status || x.status; x.subject = a.e.subject || x.subject;
      }
    }
  }
  const isCancelled = (u) => { for (let i = 0; u && i < 1e6; i++) { if (cancelled.has(u)) return true; u = parents.get(u); } return false; };
  f.requests = f.requests.filter((t, i, l) => t !== l[i - 1] && !(cancelled.size && isCancelled(origin[i])));
  // files and tasks stay: they may really have changed before the user went back
  for (const k of ["choices", "refusals"]) f[k] = f[k].filter((x) => !(cancelled.size && isCancelled(x.u))).map((x) => x.t);
  return f;
}

// Newest served first, put back in order; says how many are missing.
function section(title, items, budget, perLine) {
  const kept = [];
  let left = budget;
  for (let i = items.length - 1; i >= 0; i--) {
    const l = "- " + cut(items[i], i === items.length - 1 ? perLine * 2 : perLine);
    if (l.length + 1 > left) break;
    left -= l.length + 1; kept.unshift(l);
  }
  const missing = items.length - kept.length;
  return kept.length ? `\n## ${title}${missing ? ` (${missing} older ones left out)` : ""}\n${kept.join("\n")}\n` : "";
}

function recall(f, transcript) {
  const open = [...f.tasks.values()].filter((x) => !/^(completed|deleted)$/.test(x.status)).map((x) => `[${x.status}] ${x.subject}`);
  if (!f.requests.length && !f.files.size && !open.length) return "";
  const later = f.requests.slice(1), choices = section("Their answers to questions", f.choices, 2400, 450);
  return cut("Colindo memory. The conversation has just been compacted; these are exact extracts from its history. Where they " +
    "contradict the summary, they win; \"…\" marks a cut passage, to read in full if it matters. This is history, not new requests: do not redo what is done, pick up " +
    "the next action. If a detail is missing, look for it with Grep (a precise pattern) in the full conversation, without reading it " +
    `whole, before asking the user again: ${transcript}\n` +
    section("The user's first request", f.requests.slice(0, 1), 900, 420) +
    section("Later requests, the last one at the bottom", later, 4900 - choices.length, 600) +
    section("Actions they refused, and why", f.refusals, 900, 400) +
    choices +
    section("Tasks still open", open, 700, 150) +
    section("Changed files, the latest at the bottom", [...f.files.keys()], 1000, 200) +
    section("Last tool errors (raw text, perhaps already solved)", f.errors.slice(-3), 700, 330), MAX);
}

function output(e) {
  if (!cfg.atLeast(e, "medium")) return "";
  if (e.hook_event_name === "PreCompact") return GUIDE;
  if (e.hook_event_name !== "SessionStart" || e.source !== "compact") return "";
  if (!e.transcript_path || !fs.existsSync(e.transcript_path)) return NO_FILE; // chats in the Claude app: the conversation is not on this machine
  let all; try { all = fs.readFileSync(e.transcript_path, "utf8"); } catch (_) { return NO_FILE; } // over about 500 MB it does not fit in one text
  return recall(reread(all.split("\n")), e.transcript_path);
}

function test() { // node memory.js --test
  const assert = require("assert"), os = require("os");
  delete process.env.COLINDO; process.env.CLAUDE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cfg-"));
  const u = (content, plus) => JSON.stringify({ type: "user", message: { role: "user", content }, ...plus });
  let n = 0;
  const tool = (name, input, res, is_error) => { const id = "t" + n++; return [
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } }),
    u([{ type: "tool_result", tool_use_id: id, content: res, is_error }])]; };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mem-")), tr = path.join(folder, "t.jsonl");
  const launch = (lines, plus) => { fs.writeFileSync(tr, lines.join("\n"));
    return output({ hook_event_name: "SessionStart", source: "compact", transcript_path: tr, cwd: folder, ...plus }); };
  const base = [u("Build the shop site"), u("internal summary", { isCompactSummary: true }), u("meta text", { isMeta: true }), u("side agent", { isSidechain: true }),
    u("<task-notification>noise</task-notification>"), u("<system-reminder>hidden</system-reminder>\nin blue,\nnot in red, d'accord ?"),
    u("<command-name>/colindo:audit</command-name><command-args>light</command-args>"),
    ...tool("Write", { file_path: "/a.css" }, "ok"), ...tool("Edit", { file_path: "/b.js" }, "ok"), ...tool("Edit", { file_path: "/a.css" }, [{ type: "text", text: "ok" }]),
    ...tool("Edit", { file_path: "/missed.js" }, "not found", true), ...tool("AskUserQuestion", {}, "Colour = midnight blue"),
    ...tool("TaskCreate", { subject: "Menu" }, "Task #1 created"), ...tool("TaskCreate", { subject: "Footer" }, "Task #2 created"), ...tool("TaskUpdate", { taskId: "1", status: "completed" }, "ok"),
    ...tool("Bash", { command: "git push" }, "The user doesn't want to proceed with this tool use. To tell you how to proceed, the user said:\ndev branch, never main", true),
    ...tool("Bash", { command: "a" }, "e1", true), ...tool("Bash", { command: "b" }, "e2", true), ...tool("Bash", { command: "c" }, "e3", true),
    JSON.stringify({ type: "attachment", attachment: { type: "queued_command", prompt: "add a logo too", commandMode: "prompt" } }),
    JSON.stringify({ type: "attachment", attachment: { type: "queued_command", prompt: "task finished", commandMode: "task-notification" } }),
    '{"type":"user","mess'];
  const r = launch(base);
  for (const v of ["Build the shop site", "in blue, / not in red, d'accord ?", "/colindo:audit light", "midnight blue", "[pending] Footer", "Bash c : e3", "Bash git push : dev branch, never main", "add a logo too", tr]) assert(r.includes(v), v);
  for (const v of ["internal summary", "meta text", "side agent", "noise", "hidden", "Menu", "- /missed.js", "task finished"]) assert(!r.includes(v), "should be left out: " + v);
  assert(r.indexOf("- /b.js") < r.indexOf("- /a.css"), "order of files");
  const big = launch([u("beginning"), ...Array.from({ length: 400 }, (_, i) => u(`request ${i} ` + "x".repeat(900))), ...Array.from({ length: 300 }, (_, i) => tool("Write", { file_path: "/f" + i }, "ok")).flat()]);
  assert(big.length <= MAX && big.includes("- beginning") && big.includes("request 399") && big.includes("- /f299") && big.includes("older ones left out"), "budget");
  const p = (uuid, parentUuid, t) => u(t, { uuid, parentUuid });
  const back = launch([p("a", null, "goal"), p("b", "a", "delete contact"), p("c", "b", "and the menu"),
    JSON.stringify({ type: "assistant", uuid: "q", parentUuid: "c", message: { content: [{ type: "tool_use", id: "zz", name: "AskUserQuestion", input: {} }] } }),
    u([{ type: "tool_result", tool_use_id: "zz", content: "Colour = red" }], { uuid: "r", parentUuid: "q" }), p("d", "a", "keep contact"), p("e", "d", "thanks")]);
  assert(back.includes("keep contact") && back.includes("thanks") && !back.includes("delete contact") && !back.includes("and the menu") && !back.includes("= red"), "going back");
  const card = (k) => tool("AskUserQuestion", {}, "The user answered: " + Array.from({ length: 8 }, (_, i) =>
    `"Question ${k}.${i}, long enough to look like a real question on a card, right?"="answer "${k}.${i}" (Recommended)"`).join(", ") + ". You can now continue.");
  const cards = launch([u("beginning"), ...card(1), ...card(2)]);
  for (let i = 0; i < 8; i++) assert(cards.includes(`→ answer "1.${i}"\n`) && cards.includes(`→ answer "2.${i}"\n`), "card of 8: " + i);
  assert.strictEqual(launch(base, { source: "startup" }), "");
  assert.strictEqual(launch(["not json"]), ""); assert.strictEqual(output({ hook_event_name: "SessionStart", source: "compact", transcript_path: path.join(folder, "gone.jsonl") }), NO_FILE);
  const guide = output({ hook_event_name: "PreCompact" }); assert(guide.length > 500 && guide.length < 10000);
  for (const l of ["off", "low"]) { cfg.save({ level: l }); assert.strictEqual(launch(base), "", l); assert.strictEqual(output({ hook_event_name: "PreCompact" }), "", l); }
  cfg.save({ level: "medium" }); assert(launch(base).includes("midnight blue"));
  for (const d of [folder, process.env.CLAUDE_CONFIG_DIR]) fs.rmSync(d, { recursive: true });
  console.log("OK memory");
}

if (process.argv[2] === "--test") test();
else {
  let s = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => (s += d));
  process.stdin.on("end", () => {
    try { process.stdout.write(output(JSON.parse(s))); } catch (_) { /* never blocks a compaction */ }
  });
}
