// night.js: night mode, long work with nobody watching (skill colindo:night). One file per session: <claude config dir>/colindo/nights/<session>.json
//   Before: spots a message that leaves Claude alone (full, strict), holds the plan, refuses to start on battery or in a permission mode that would stall.
//   During: a task counts as done only when colindo:checker, a fresh agent, said PASS after the work; Claude cannot stop while something is left;
//           nobody can answer, so questions and permission requests are refused and noted; what cannot be undone passes only if ticked in the evening.
//   After: the figures of the report, then the computer sleeps or shuts down if that was asked (hooks/awake.js).
// CLI: node night.js facts | plan file.json | start [--anyway] | add file.json | until 2h | allow <kind> | begin N | done N | drop N why | wait what | status | end | stop
const fs = require("fs"), path = require("path"), cfg = require("./config.js");
const { execFileSync } = require("child_process");

const MIN = 60e3, GRACE = 60 * MIN, LONGEST = 24 * 60 * MIN, QUIET = 10 * MIN; // QUIET: time to cancel before the computer sleeps or shuts down
const KINDS = { push: "push to GitHub or another remote, pull requests and issues included (`push:<branch>` for that branch only)", merge: "merge a pull request", deploy: "put online, publish a package or a release", message: "send or post a message", delete: "delete what cannot be brought back (outside the project, on the remote, or files that git does not hold)", pay: "pay" };
const WAKE = "Colindo night wake-up";

const dir = () => path.join(cfg.dir(), "nights");
const file = (id) => path.join(dir(), String(id || "session").replace(/[^\w-]/g, "_") + ".json");
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const retry = (f) => { for (let i = 0; ; i++) try { return f(); } catch (e) { if (i > 20 || !/^(EPERM|EACCES|EBUSY)$/.test(e.code)) throw e; pause(15); } }; // Windows, when another process has the file open
const read = (id) => { try { return JSON.parse(retry(() => fs.readFileSync(file(id), "utf8"))); } catch (_) { return null; } };
const write = (id, s) => {
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = `${file(id)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1) + "\n");
  retry(() => fs.renameSync(tmp, file(id)));
};

// Several checkers can report at the same second: one writer at a time, or a verdict would be lost.
function update(id, change) {
  if (!fs.existsSync(file(id))) return null;
  const lock = file(id) + ".lock";
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== "EEXIST" && e.code !== "EPERM") throw e;
      let age = 0; try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch (_) { /* just released */ }
      if (age > 5000 || i > 200) try { fs.rmdirSync(lock); } catch (_) { /* someone else did */ } // left by a killed process
      pause(25);
    }
  }
  try { const s = read(id); if (s) { change(s); write(id, s); } return s; } finally { try { fs.rmdirSync(lock); } catch (_) { /* gone */ } }
}

// ---------- the plan ----------

function until(text, now = Date.now()) { // "07:30" (the next one), "8h", "90m", or a full date
  const t = String(text || "").trim(), clock = /^(\d{1,2})[:hH](\d{2})$/.exec(t), span = /^(\d+(?:\.\d+)?)\s*(h|m)$/i.exec(t);
  let at = NaN;
  if (clock && +clock[1] < 24 && +clock[2] < 60) {
    const d = new Date(now); d.setHours(+clock[1], +clock[2], 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    at = +d;
  } else if (span) at = now + span[1] * (span[2].toLowerCase() === "h" ? 60 : 1) * MIN;
  else if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(t)) at = Date.parse(t.replace(" ", "T"));
  if (!(at > now + 5 * MIN && at <= now + LONGEST)) throw new Error('"until": a time like "07:30", a length like "8h", or a full date, between 5 minutes and 24 hours from now');
  return at;
}

const word = (v) => typeof v === "string" && v.trim();
const tasksOf = (l) => l.map((t, i) => {
  if (!word(t?.title) || !word(t?.proof)) throw new Error(`task ${i + 1}: "title" and "proof" are both needed. A task nobody can prove cannot be done alone at night: split it, or say what would prove it`);
  return { title: t.title.trim(), proof: t.proof.trim(), ...(t.bonus && { bonus: true }), status: "todo", checks: [] };
});
const kinds = (l) => { if (l.some((k) => !Object.hasOwn(KINDS, k) && !/^push:\S+$/.test(k))) throw new Error(`"allowed" takes only: ${Object.keys(KINDS).join(", ")}`); return l; };
function plan(p, now = Date.now()) {
  if (!p || !word(p.goal)) throw new Error('"goal" is missing: what the user wants to find in the morning, in their words');
  if (!Array.isArray(p.tasks) || !p.tasks.some((t) => t && !t.bonus)) throw new Error('"tasks" is missing: [{"title","proof","bonus"}], at least one that is not a bonus');
  const tasks = tasksOf(p.tasks).sort((a, b) => !!a.bonus - !!b.bonus);
  if (p.allowed && !Array.isArray(p.allowed)) throw new Error('"allowed" is a list, like ["push:night/shop"]');
  const allowed = kinds(p.allowed || []);
  if (!["none", "sleep", "shutdown", undefined].includes(p.end)) throw new Error('"end": none, sleep or shutdown');
  if (!["wait", "stop", undefined].includes(p.limit)) throw new Error('"limit": wait (for the reset, then go on) or stop');
  if (p.keep !== undefined && !(p.keep >= 0 && p.keep < 100)) throw new Error('"keep": the part of the week\'s usage to keep, 0 to 99');
  return { status: "planned", goal: p.goal.trim(), tasks, allowed, details: word(p.details) || "", end: p.end || "none", screen: !!p.screen, limit: p.limit || "wait",
    ...(p.keep !== undefined && { keep: +p.keep }), until: until(p.until || "12h", now), planned: now, cwd: process.cwd(), held: [], waiting: [], incidents: [], final: [], critic: [], user: 0 };
}

// ---------- what is left ----------

// Written by the band (hooks/band/register.tsx), the only place where Claude Code gives these figures. Absent in cloud chats and older versions.
function limits(now = Date.now()) {
  try {
    const l = JSON.parse(fs.readFileSync(path.join(cfg.dir(), "limits.json"), "utf8")), of = (k) => l.limits.find((x) => x.kind === k && !(Date.parse(x.resetsAt) < now));
    return now - l.at < 3 * 60 * MIN ? { five: of("five_hour"), week: of("seven_day") } : {};
  } catch (_) { return {}; }
}
function enough(s, now) { // why no new task should start, or ""
  const { five, week } = limits(now);
  if (s.keep !== undefined && week && week.percentUsed >= 100 - s.keep) return `${week.percentUsed}% of the week is used and the user keeps ${s.keep}%`;
  if (s.limit === "stop" && five && five.percentUsed >= 90) return `${five.percentUsed}% of the 5 hours is used and the user chose to stop there`;
  return "";
}

const last = (l) => l[l.length - 1];
const closing = (s, now) => now >= s.until - Math.min(60 * MIN, (s.until - s.started) * 0.15); // the time kept for the big check
// The exact content of the project, so that work done after the last check is seen. null without git.
function content(s) {
  const index = path.join(require("os").tmpdir(), `colindo-index-${process.pid}`), env = { ...process.env, GIT_INDEX_FILE: index }, o = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20000, windowsHide: true, env };
  try { execFileSync("git", ["-C", s.cwd, "add", "-A", "."], o); return execFileSync("git", ["-C", s.cwd, "write-tree"], o).trim() || null; } catch (_) { return null; } finally { fs.rmSync(index, { force: true }); }
}
const open = (t) => t.status === "todo" || t.status === "doing";
const name = (s, i) => `task ${i + 1} (${s.tasks[i].title})`;
const checker = (n) => `Agent colindo:checker, brief: "Night check ${n}" on the first line, then ` + (n === "final" ? "Goal, every finished task with its proof, and where the result is" : "Goal, Proof, and where the result is") + ". Nothing about how it was done.";

// The next thing to do. One place decides: the commands, the end of a turn and the return from a compaction all say the same.
function next(s, now = Date.now()) {
  const n = s.tasks.length, over = now >= s.until, tired = enough(s, now);
  const late = over || closing(s, now), doing = s.tasks.findIndex((t) => t.status === "doing"), first = s.tasks.findIndex((t) => t.status === "todo" && !t.bonus), todo = first >= 0 ? first : s.tasks.findIndex((t) => t.status === "todo");
  const end = (why) => ({ do: "end", text: `${why} Run \`end\`: it gives the figures of the report.` });
  if (over) return end("The time the user gave is over.");
  if (doing >= 0) {
    const t = s.tasks[doing], fails = t.checks.filter((c) => !c.ok).length, stuck = last(t.checks)?.blocked;
    return { do: "work", text: `${name(s, doing)} is open. Proof wanted: ${t.proof}. ` + (stuck ? `The checker confirms that only the user can unblock it: run \`drop ${doing + 1} <why>\`.` : last(t.checks)?.ok ? `The checker said PASS: run \`done ${doing + 1}\`.` :
      `Finish it, test it, then have it checked. ${checker(doing + 1)}` + (fails >= 3 ? ` It failed ${fails} checks: take a different approach, not the same one again. If that fails too, \`drop ${doing + 1} <why>\` and put the files back as they were.` : "") +
      (late ? " The time is almost over: finish it now or drop it." : "")) };
  }
  if (todo >= 0 && !late && !tired) return { do: "begin", text: `${s.tasks[todo].bonus ? "The asked work is done and time is left, so the bonus: " : ""}${name(s, todo)} of ${n}. Run \`begin ${todo + 1}\`.` };
  const kept = s.tasks.filter((t) => t.status === "done"), changed = Math.max(0, ...kept.map((t) => t.ended)), judged = last(s.critic), left = todo >= 0 ? (tired ? `No new task: ${tired}. ` : "No new task: the time is almost over. ") : "";
  if (!kept.length) return end(left || "Nothing could be finished.");
  const proof = last(s.final), again = judged && judged.majors > 0, unread = judged && judged.unread;
  if (!proof || !proof.ok || proof.at < changed || (again && proof.at < judged.at)) {
    const tries = s.final.filter((f) => !f.ok).length;
    if (proof && !proof.ok && tries >= 6) return end(`The final check failed ${tries} times: say so first in the report.`);
    return { do: "final", text: `${left}${again && (!proof || proof.at < judged.at) ? "Fix the critic's major remarks, then the final check again. " : proof && !proof.ok ? `The final check failed: ${proof.text} Fix, then check again. ` : "The big check of the whole. "}${checker("final")}` };
  }
  const moved = proof.tree && s.final.length < 8 && content(s) !== proof.tree;
  if (moved) return { do: "final", text: `${left}Files changed since the final check, so it no longer proves anything. ${checker("final")}` };
  if (s.critic.length < 3 && (!judged || again || unread || judged.at < changed)) return { do: "critic", text: `${left}The final check passed. Now a new Agent colindo:critic, with only the goal and where the result is. Its minor remarks: fix those that are worth it, and the final check comes back.` };
  return end(left + (again ? "The critic still has a major remark after 3 passes: say it first in the report." : unread ? "The critic never gave a readable verdict: say it in the report." : "Everything is checked."));
}

const ADVICE = "Nobody is watching: no question, no comment, one line per finished task and nothing else. A choice comes up: take the safest one you can undo and note it with `wait`. " +
  "What you may not do: prepare it, note it with `wait`, go on.";
const cli = () => `node "${__filename}"`;
function summary(s, now) {
  const mark = { todo: " ", doing: ">", done: "x", dropped: "-" };
  return `Night mode, ${s.status}. Goal: ${s.goal}\n` + s.tasks.map((t, i) => `[${mark[t.status]}] ${i + 1}. ${t.title}${t.bonus ? " (bonus)" : ""}`).join("\n") +
    `\nUntil ${new Date(s.until).toLocaleString("sv").slice(0, 16)}. Allowed without asking: ${s.allowed.length ? s.allowed.map((k) => KINDS[k] || `push to the branch ${k.slice(5)} only`).join("; ") : "nothing that cannot be undone"}.${s.details ? " " + s.details : ""}` +
    (s.status === "active" ? `\nNext: ${next(s, now).text}\nCommands: ${cli()} begin | done | drop | wait | status | end | stop.` : "");
}

// ---------- before: is the user leaving? ----------

// Two signs: words of someone leaving, and a verb that asks for work. "Good night" alone asks for nothing.
// shortcut: seven European languages, by words. When in doubt it speaks up: the note costs 90 tokens and Claude can ignore it. The method's text covers the rest.
const any = (...l) => new RegExp(`(?<![\\p{L}\\d])(?:${l.join("|")})(?![\\p{L}\\d])`, "iu");
const LEAVES = any(
  "(?:i['’]?m|i am|i['’]?ll be|we['’]?re) (?:off|leaving|away|out|gone|asleep|sleeping|done for (?:today|tonight|the day)|heading (?:out|off|home|to bed)|going (?:to (?:bed|sleep|work)|out|home|offline))|(?:going|off|heading|time) (?:to|for) (?:bed|sleep)",
  "(?:while|when|until|till|before|by the time|after) (?:i|we)(?:['’]?m|['’]?re| am| are)? (?:sleep|asleep|sleeping|away|out|gone|offline|at work|not (?:here|there|around)|(?:get|come|wake|am|are)? ?(?:back|up|return))|(?:i['’]?ll|i will|i['’]?m|will) (?:be )?back (?:in|at|by|tomorrow|later|tonight)",
  "(?:do|don['’]?t|do not) (?:wait for me|ask me anything|need me)|without (?:me|supervision|any (?:input|supervision))|unattended|unsupervised|on your own|(?:work|run|keep going|go on|continue|carry on) (?:overnight|all night|(?:through|for|during) the (?:night|day))|tonight,? you|you(?:['’]ve| have)? (?:got )?(?:all|the whole) (?:night|day)|(?:by|until|till|before) (?:tomorrow|the) morning|see you (?:tomorrow|in the morning)|tonight(?!['’]s)|heading out|i (?:have to|need to|must|gotta|'?ve got to) (?:go|leave|run)|(?:won['’]?t|will not) be (?:around|here|back|there)|(?:brb|back) in \\d",
  "(?:je|j['’]) ?(?:vais|pars|file|m['’]en vais|me)(?: me)? (?:coucher?|dormir|au lit|au travail|au boulot|bosser|sortir|en cours|m['’]absenter)|je (?:dors|pars|sors(?=\\s*(?:[,.!]|$|et |en |d[iî]ner|manger|faire))|m['’]absente|m['’]en vais|te laisse|reviens|rentre|serai (?:absent|pas là|de retour)|ne serai pas là|suis (?:absent|pas là))|je (?:regarde|verrai|vérifie|check|vois)(?: ça)? (?:demain|en rentrant|à mon retour)",
  "(?:pendant|tant|dès|avant|quand|lorsque)(?: que?| qu['’])? ?(?:je|j['’]) ?(?:ne )?(?:dors|dormirai|suis|serai|sois|travaille|bosse|rentre|revienne|reviens|me réveille|mange|sors)|(?:pendant|en|avant|à) mon (?:absence|réveil|retour)|sans (?:moi|supervision|surveillance|intervention|me (?:demander|attendre|poser))|(?:m['’]attends pas|attends? pas (?:après )?moi)",
  "(?:continue|avance|bosse|travaille|fais|finis|termine)\\p{L}* (?:\\S+ ){0,3}tout(?:e)? seule?|en autonomie|(?:toute|pendant|durant) la nuit|cette nuit|(?:d['’]ici|pour|avant|jusqu['’]à) demain|bonne nuit",
  "esta noche|toda la noche|(?:mientras|cuando|antes de que) (?:duermo|duerma|no est[oé]y?|vuelva|me despierte)|me voy(?: a (?:dormir|la cama|trabajar))?|voy a dormir|vuelvo (?:en|a las|mañana)|sin (?:m[ií]|supervisi[oó]n|preguntarme)|(?:para|antes de) mañana|t[uú] solo",
  "heute nacht|über nacht|(?:während|wenn|bis) ich (?:schlafe|weg bin|zurück(?:komme| bin)|aufwache|nicht da bin)|ich (?:gehe|bin)(?: jetzt)? (?:schlafen|ins bett|weg|raus)|ohne mich|unbeaufsichtigt|bis morgen(?: früh)?|die ganze nacht|gute nacht",
  "stanotte|tutta la notte|(?:mentre|quando|prima che) (?:dormo|sono via|torno|torni|mi sveglio)|(?:vado|me ne vado)(?: a (?:dormire|letto|lavoro))?|torno (?:tra|alle|domani)|senza (?:di me|supervisione)|(?:entro|per) domani|da solo",
  "a noite toda|esta noite|(?:enquanto|quando)(?: eu)? (?:durmo|estiver fora|voltar|acordar)|vou (?:dormir|sair|embora)|volto (?:em|às|amanhã)|sem (?:mim|supervis[aã]o)|até amanh[aã]|sozinho");
const WORK = any("finish|complete|rewrite|prepare|sort|organi[sz]e|review|generate|redesign|research|improve|solve|polish|set up|clean up|build|make|create|code|write|fix|do|redo|refactor|migrate|translate|convert|test|check|implement|continue|carry on|keep (?:going|working|at it)|go on|get (?:it|this|everything) (?:done|working)|work on|run|process|analy[sz]e|clean|rebuild|develop|design|add|train|scrape|render|update|optimi[sz]e",
  "fini[srt]?|finis-?\\p{L}*|finir|termine[rz]?|fais|fait|faire|refai[st]|refaire|continue[rsz]?|avance[rsz]?|bosse[rsz]?|travaille[rsz]?|corrige[rsz]?|code[rsz]?|construi[st]|construire|cr[ée]e[rsz]?|d[ée]veloppe[rsz]?|traduis|traduire|teste[rsz]?|v[ée]rifie[rsz]?|r[ée]écris|pr[ée]pare[rsz]?|range[rsz]?|trie[rsz]?|g[ée]n[èe]re[rsz]?|recherche[rsz]?|organise[rsz]?|règle|résous|transforme[rsz]?|ajoute[rsz]?|am[ée]liore[rsz]?|analyse[rsz]?|nettoie|écris|r[ée]dige[rsz]?|lance[rsz]?|occupe-toi|build(?:er|e)?|optimise[rsz]?|migre[rz]?",
  "termina|acaba|haz|hacer|contin[uú]a|sigue|arregla|crea|construye|escribe|traduce|prueba|corrige|mejora|bau(?:e|en)?|mach(?:e|en)?|schreib(?:e|en)?|erstell(?:e|en)?|beende|repariere|teste|übersetze|arbeite|weiter|finisci|completa|fai|crea|costruisci|scrivi|correggi|continua|traduci|termine|fa[zç]a?|corrija|continue|crie|construa|escreva|traduza");
const leaves = (p) => LEAVES.test(p) && WORK.test(p) && !/^\s*(?:what|why|how|who|when is|explain|pourquoi|comment|qu['’]est|explique)(?!\p{L})/iu.test(p);

// The note alone can be skipped: the first command or connector call that follows is refused once, unless night mode answered.
const offered = (id) => { try { return (fs.readFileSync(cfg.log(id), "utf8").match(/^n[+-]$/gm) || []).pop() === "n+"; } catch (_) { return false; } };
const OFFER = "Colindo: this message seems to leave you alone with work, for a night or a long moment. If so, run the colindo:night skill FIRST, before any other action: it asks everything now, " +
  "keeps the computer awake, has every task checked and gives a report. If they are only saying good night, talking about night mode, or asking for something short, ignore this note and do not mention it.";

// What Claude scheduled itself comes back as bare text, like words of the user. Its texts are kept in the session's log, so that an alarm clock never says yes.
const THERE = 10 * MIN; // how long after an `allow` a window can still find them
const ALARM = /(?:^|__)(?:CronCreate|ScheduleWakeup|send_later|(?:create|update)_trigger)$/, LONG = 20, KEPT = 500; // LONG: from there the text is known even behind other words
const alarmText = (t) => String(t || "").trim().slice(0, KEPT);
const alarms = (id) => { try { return [...fs.readFileSync(cfg.log(id), "utf8").matchAll(/^w ([^\n]*)$/gm)].map((m) => JSON.parse(m[1])); } catch (_) { return []; } };
const scheduled = (e) => { const raw = (e.raw || e.prompt).trimEnd(); return alarms(e.session_id).some((t) => t === alarmText(e.prompt) || t === alarmText(raw) || (t.length >= LONG && raw.endsWith(t)) || (t.length === KEPT && raw.includes(t))); };

function onPrompt(e, level) {
  const s = read(e.session_id), wake = e.prompt.trimStart().startsWith(WAKE) || e.prompt.includes(WAKE + ": go on");
  if (s && s.status === "active") {
    if (wake || scheduled(e)) return summary(s);
    update(e.session_id, (x) => { x.user = Date.now(); });
    return "Colindo night mode is on and the user just wrote. Answer in one or two lines, then go on. They ask for something more: write it as tasks with their proof, and `" + cli() + " add <that file>`. They want it to last longer, or the computer restarted and time was lost: `" + cli() + " until 2h` (or an hour). They say yes to something refused so far: `" + cli() + " allow <push:branch|merge|deploy|message|delete|pay>`, only the kind they said yes to, and use it only for what they named. They want to stop or take over: run `" + cli() + " stop`.\n" + summary(s);
  }
  if (wake) return "No night is active: delete every Colindo wake-up (CronList) and answer nothing else.";
  if (s && s.status === "ended" && !scheduled(e)) update(e.session_id, (x) => { x.user = Date.now(); }); // the user is back: the computer must not go to sleep under their hands
  return ["full", "strict"].includes(level) && !/^\s*\/colindo:night\b/.test(e.prompt) && !(s && s.status === "planned") && leaves(e.prompt) ? (cfg.note(e.session_id, "n+"), OFFER) : (offered(e.session_id) && cfg.note(e.session_id, "n-"), "");
}

// ---------- during: what must not happen ----------

const say = (event, o) => ({ hookSpecificOutput: { hookEventName: event, ...o } });
const refuse = (why) => say("PreToolUse", { permissionDecision: "deny", permissionDecisionReason: "Colindo night: " + why });
const brief = (e) => `${e.tool_name}: ${String(e.tool_input?.command || e.tool_input?.description || e.tool_input?.file_path || "").replace(/\s+/g, " ").slice(0, 160)}`.replace(/: $/, "");
const hold = (e, what) => update(e.session_id, (x) => { if (x.held.length < 50 && !x.held.some((h) => h.what === what)) x.held.push({ at: Date.now(), what }); });

// What this call does that cannot be undone and that `allowed` does not hold: { kind, only: the branches it may push }.
function forbidden(e, s, allowed) {
  const R = require("./risky.js"), only = allowed.filter((k) => k.startsWith("push:")).map((k) => k.slice(5));
  let kind = R.risky(e.tool_name, e.tool_input, e.cwd, s.started, allowed);
  if (kind === "push" && only.length && !/^mcp__/.test(e.tool_name) && R.branches(e.tool_input.command, e.cwd, e.tool_name === "PowerShell").every((b) => only.includes(b))) kind = R.risky(e.tool_name, e.tool_input, e.cwd, s.started, [...allowed, "push"]);
  return { kind, only };
}

function gate(e) { // PreToolUse
  const alarm = ALARM.test(e.tool_name) && alarmText(e.tool_input?.prompt || e.tool_input?.message);
  if (alarm) cfg.note(e.session_id, "w " + JSON.stringify(alarm));
  const s = read(e.session_id), ours = /night\.js/.test(e.tool_input?.command || "");
  if (offered(e.session_id) && e.tool_name !== "AskUserQuestion") {
    cfg.note(e.session_id, "n-");
    if (!ours && !(s && s.status === "active")) return refuse("the user's message seems to leave you alone with work, and night mode has not been prepared. They are leaving, or will be away for long: run the colindo:night skill now. " +
      "They are not: do this same call again, it goes through, and do not mention any of this.");
  }
  if (!s) return null;
  // The permission mode reaches hooks only: kept here for `start`, which has to know it.
  if (s.status === "planned") { if (ours && e.permission_mode !== s.mode) update(e.session_id, (x) => { x.mode = e.permission_mode; }); return null; }
  if (s.status !== "active") return null;
  if (e.tool_name === "AskUserQuestion") return refuse("nobody is there to answer. Take the safest choice that can be undone, note it with `" + cli() + " wait \"<the choice, and what you took>\"`, and go on.");
  if (/^(Enter|Exit)PlanMode$/.test(e.tool_name)) return refuse("nobody is there to approve a plan. The plan was approved in the evening: go on.");
  if (/(^|__)send_later$/.test(e.tool_name) && String(e.tool_input?.message || "").trim() === WAKE + ": go on") return null; // its own alarm clock, in this chat: it writes to nobody
  const { kind, only } = forbidden(e, s, s.allowed);
  if (!kind) return null;
  hold(e, brief(e));
  return refuse(`the user did not allow this in the evening (${KINDS[kind].replace(/ \(`push:.*\)$/, "")}${kind === "push" && only.length ? `, except to ${only.join(", ")}: name that branch in the command` : ""}). ` + (kind === "delete" ? "A file in the way: move it to a folder aside instead. Otherwise p" : "P") + "repare everything up to that step, note it with `wait`, and go on. Do not look for another way to do it.");
}

// One plain command: what is chained behind the thing they allowed would ride along.
const alone = (c) => c === undefined || (!/^\s*sudo\b/.test(c) && !/[;&|<>\n`]|\$\(/.test(String(c).trim().replace(/'[^']*'|"(?:[^"\\`$]|\\.|\$(?!\())*"/g, "x")));

function onPermission(e) {
  const s = read(e.session_id);
  if (!s || s.status !== "active") return null;
  // They have just said yes to this very thing: they are there, the window is theirs. Not for long: once they have left, it would stop the night.
  const yes = (s.yes || []).filter((y) => Date.now() - y.at < THERE).map((y) => y.kind), asked = yes.length && forbidden(e, s, []).kind && !forbidden(e, s, yes).kind;
  if (asked && alone(e.tool_input?.command)) return null;
  hold(e, brief(e));
  return say("PermissionRequest", { decision: { behavior: "deny", message: asked ? "Colindo night: the user has just allowed this, not what comes with it. Run that command alone (no &&, ;, pipe, redirection or sudo): the window to confirm it then reaches them." : "Colindo night: nobody is there to give this permission. Do it another way only if that way is clearly allowed; otherwise note it with `wait` and go on." } });
}

// The verdict is read from the agent's own report, never from what Claude says about it. In auto mode the report comes by SubagentHandback and the agent may
// then stop with a closing word: one verdict per agent, and the readable one wins.
function verdict(e, text) {
  const s = read(e.session_id), at = Date.now(), who = e.agent_id || "";
  if (!s || s.status !== "active" || typeof text !== "string" || !text.trim()) return;
  const put = (l, v) => { const k = who ? l.findIndex((x) => x.who === who) : -1; if (k < 0) l.push(v); else if (l[k].unread || (!v.unread && !v.ok && l[k].ok)) l[k] = v; }; // the same agent can take back a PASS, not a FAIL
  if (e.agent_type === "colindo:critic") {
    const count = /^\W*verdict\W+(\d+) major/im.exec(text), named = (text.match(/\[\s*maj/gi) || []).length; // [major], [majeur], [mayor]…
    const majors = Math.max(count ? +count[1] : 0, named, /goal reached\W+no\b/i.test(text) ? 1 : 0);
    return void update(e.session_id, (x) => put(x.critic, { at, who, majors, ...(!count && !majors && { unread: true }), minors: text.split("\n").filter((l) => /\[\s*(min|mai?j)/i.test(l)).map((l) => l.trim().slice(0, 300)).slice(0, 15) }));
  }
  const m = [...text.matchAll(/^\W*night check\W+(\d+|final)\W+(pass|fail|blocked)\b[ \t]*[:|,.*-]*[ \t]*(.*)$/gim)].pop();
  if (!m) return;
  // A PASS with something left aside is not a pass: "done, but keep an eye on it" is what this mode exists to prevent.
  const rest = /^\W*not checked\W*:?\W*(.*)$/im.exec(text), left = rest ? rest[1].trim() : "";
  const aside = !rest ? "the report has no \"Not checked\" line" : !left || (/^(nothing|none|n\/?a|rien|aucune?|nada|nichts|niente|ningun[ao]?)(?![\p{L}])/iu.test(left) && !/\b(but|except|apart|besides|other than|sauf|hormis|mais)\b/i.test(left)) ? "" : "not checked: " + left;
  const word = m[2].toLowerCase(), v = { at, who, ok: word === "pass" && !aside, ...(word === "blocked" && { blocked: true }), text: (word === "pass" && aside ? aside : m[3] || "see the checker's report").slice(0, 300) };
  const whole = m[1].toLowerCase() === "final", tree = whole && v.ok && content(s);
  if (tree) v.tree = tree;
  update(e.session_id, (x) => { const t = x.tasks[m[1] - 1]; if (whole) put(x.final, v); else if (t && t.status === "doing") put(t.checks, v); }); // before `begin`, there was nothing to check
}

function onStop(e) {
  const s = read(e.session_id);
  if (!s || s.status !== "active") return null;
  if ((e.background_tasks || []).some((t) => !/^(shell|monitor)$/.test(t.type) && t.status === "running")) return null; // an agent is working: its report wakes Claude up
  return { decision: "block", reason: `Colindo night: the night is not over. ${next(s).text} ${ADVICE}` + ((e.background_tasks || []).length ? " A command runs in the background: wait for it with a command in the foreground if you need its result." : "") };
}

function run(e) {
  const level = cfg.level(e), event = e.hook_event_name;
  if (level === "off") return null;
  if (event === "PreToolUse") return gate(e);
  if (event === "PermissionRequest") return onPermission(e);
  if (event === "SubagentStop") { if (/^colindo:(checker|critic)$/.test(e.agent_type || "")) verdict(e, e.last_assistant_message); return null; }
  if (event === "PostToolUse") { if (/^colindo:(checker|critic)$/.test(e.agent_type || "")) verdict(e, e.tool_input?.message); return null; } // SubagentHandback: how agents report in auto mode
  if (event === "StopFailure") { if (read(e.session_id)?.status === "active") update(e.session_id, (x) => { if (x.incidents.length < 50) x.incidents.push({ at: Date.now(), what: String(e.error || "unknown") }); }); return null; }
  if (event === "SessionStart") {
    let s = read(e.session_id), sleepy = "";
    if (!s || s.status !== "active") return null;
    if (!remote() && Date.now() < s.deadline) { // a restarted Claude Code is a new process: the keeper of the old one has let go
      s = update(e.session_id, (x) => { x.pid = +process.env.CLAUDE_PID || 0; });
      const a = require("./awake.js"), k = a.held(file(e.session_id)) ? { ok: true } : a.startKeeper(file(e.session_id));
      if (!k.ok) sleepy = `\nThe computer is NOT kept awake any more (${k.why}): note it with \`wait\`.`;
    }
    return say(event, { additionalContext: `${summary(s)}\n${ADVICE}${sleepy}` });
  }
  return event === "Stop" ? onStop(e) : null;
}

// ---------- commands ----------

const span = (ms) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
const remote = () => process.env.CLAUDE_CODE_REMOTE === "true";
const git = (cwd, ...a) => { try { return execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000, windowsHide: true }).trim(); } catch (_) { return ""; } };
const pct = (l) => (l ? `${l.percentUsed}% used${l.resetsAt ? `, resets ${new Date(l.resetsAt).toLocaleString("sv").slice(0, 16)}` : ""}` : "unknown");

function facts() { // for the evening questions: what can be known without asking
  const l = limits(), out = [`Now: ${new Date().toLocaleString("sv").slice(0, 16)}`];
  if (remote()) out.push("Computer: cloud chat, nothing here to keep awake; do not ask about the screen or the end. The work goes through the user's own computer from here? That one can fall asleep: before they leave, it is plugged in and its sleep is turned off, and the plan says what to do when it no longer answers");
  else {
    const p = require("./awake.js").power();
    out.push(`Computer: ${p.plugged === false ? `ON BATTERY${p.battery === null ? "" : ` (${p.battery}%)`}: the night will not start until it is plugged in` : p.plugged ? "plugged in" : "power source unknown: ask"}` +
      (p.laptop ? "; laptop: the lid must stay open" : "") + (p.standby ? "; the screen cannot be switched off by command here (Modern Standby): lower its brightness" : ""));
  }
  out.push(`Usage, 5 hours: ${pct(l.five)}`, `Usage, week: ${pct(l.week)}` + (l.week ? "" : " (ask the user to look at /usage or Settings > Usage; the part to keep cannot be watched during the night, say so)"));
  let past = [];
  try { past = fs.readdirSync(dir()).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(dir(), f), "utf8"))).filter((s) => s.ended && s.week0 !== undefined && s.week1 > s.week0); } catch (_) { /* first night */ }
  if (past.length) out.push("Past nights: " + past.slice(-5).map((s) => `${span(s.ended - s.started)}, ${(s.week1 - s.week0).toFixed(1)}% of the week`).join("; "));
  const cwd = process.cwd(), branch = git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  out.push(branch ? `Git: branch ${branch}, ${git(cwd, "status", "--porcelain") ? "UNCOMMITTED CHANGES: commit or stash them before leaving, with the user's word" : "clean"}` : "Git: none here, so copy the files before changing them");
  out.push(`Can be allowed for the night: ${Object.entries(KINDS).map(([k, v]) => `${k} = ${v}`).join("; ")}`);
  return out.join("\n");
}

function start(id, s, anyway, now = Date.now()) {
  if (s.status === "active") throw new Error("the night is already running");
  if (s.status !== "planned") throw new Error("no plan: write one with `plan` first");
  // plan and bypass modes never prompt or are the user's choice; the others would refuse half of the work, since nobody can say yes.
  if (["default", "acceptEdits", "plan", "dontAsk"].includes(s.mode) && !anyway)
    throw new Error(`the permission mode is "${s.mode}": every request for permission would be refused during the night. Ask the user to switch to auto mode (Shift+Tab in the terminal, the mode menu in the app), then run start again. ` +
      "They prefer to keep it, or cannot: start --anyway, after telling them that what needs a permission will wait for the morning");
  const out = [];
  let awake = "not needed (cloud chat)";
  if (!remote()) {
    const a = require("./awake.js"), p = a.power();
    if (p.plugged === false) throw new Error("the computer is on battery: ask the user to plug it in, then run start again");
    const active = { ...s, status: "active", started: now, deadline: s.until + GRACE, pid: +process.env.CLAUDE_PID || 0 };
    write(id, active);
    const k = a.startKeeper(file(id));
    if (!k.ok && !anyway) { write(id, s); throw new Error(`the computer cannot be kept awake (${k.why}). Ask the user to turn sleep off in the system settings, then start --anyway`); }
    awake = k.ok ? `kept awake (${k.method})` : `NOT kept awake: ${k.why}`;
    if (s.screen) out.push(a.screenLater(60, p.standby) || "The screen goes off in one minute: say what they must know now.");
  }
  const w = limits(now).week;
  if (remote()) write(id, { ...s, status: "active", started: now, deadline: s.until + GRACE, pid: 0 });
  s = update(id, (x) => { x.awake = awake; x.agents0 = cfg.stats(id).agents; if (w) x.week0 = w.percentUsed; });
  return [`Night started. Computer: ${awake}.`, ...out, summary(s, now), ADVICE].join("\n");
}

const REPORT = "The computer has done its part. Write the report now, in the user's language, short, in plain words, in this order: " +
  "1. one sentence: is what they asked for finished, and did it go well. 2. What was dropped, held back or waits for their yes, if any, first and clearly. 3. What was done, one line per task, and what it changes for them. " +
  "4. The figures: time, agents, checks. 5. How to try it, step by step. Never call finished what is not. Then one line to their phone if a notification tool is there, and delete every wake-up of this night (CronList).";

function end(id, s, now = Date.now()) {
  const n = next(s, now);
  if (n.do !== "end") throw new Error(`not yet. ${n.text}`);
  const w = limits(now).week;
  s = update(id, (x) => { x.status = "ended"; x.ended = now; x.endAt = now + QUIET; x.agents = cfg.stats(id).agents - (x.agents0 || 0); if (w) x.week1 = w.percentUsed; });
  const of = (k) => s.tasks.filter((t) => t.status === k), line = (t) => `- ${s.tasks.indexOf(t) + 1}. ${t.title}${t.bonus ? " (bonus)" : ""}`, checks = [...s.tasks.flatMap((t) => t.checks), ...s.final];
  const part = (title, l) => (l.length ? [title, ...l] : []);
  const asked = s.tasks.filter((t) => !t.bonus), final = last(s.final), judged = last(s.critic), whole = !!final?.ok && final.at >= Math.max(0, ...of("done").map((t) => t.ended));
  return [`RESULT: ${asked.every((t) => t.status === "done") && whole && judged && !judged.majors && !judged.unread ? "everything asked is done and verified" : `NOT complete: ${asked.filter((t) => t.status === "done").length} of ${asked.length} asked tasks done and verified`}`,
    `Goal: ${s.goal}`, `Time: ${span(now - s.started)}. Agents started: ${s.agents}. Checks: ${checks.length}, ${checks.filter((c) => c.ok).length} passed, ${checks.filter((c) => !c.ok).length} failed then handled.` + (s.week1 > s.week0 ? ` Usage: ${(s.week1 - s.week0).toFixed(1)}% of the week.` : ""),
    `Final check: ${!final ? "NOT DONE" : !final.ok ? `FAILED (${final.text})` : whole ? "passed" : "OUT OF DATE, work was done after it"}. Critic: ${!judged ? "NOT DONE" : judged.unread ? "verdict UNREADABLE" : judged.majors ? `${judged.majors} major remark(s) left` : `no major remark, ${s.critic.length} pass(es)`}.`,
    ...part("Done and verified:", of("done").map((t) => `${line(t)}, ${span(t.ended - t.begun)}: ${last(t.checks).text}`)),
    ...part("Critic's remarks, fixed or not (say which):", judged ? judged.minors || [] : []), ...part("Dropped:", of("dropped").map((t) => `${line(t)}: ${t.why}`)), ...part("Not started or not finished:", s.tasks.filter(open).map(line)),
    ...part("Waiting for the user:", s.waiting.map((x) => `- ${x}`)), ...part("Refused during the night:", s.held.map((h) => `- ${h.what}`)),
    ...part("Interruptions:", s.incidents.map((i) => `- ${new Date(i.at).toLocaleTimeString("sv").slice(0, 5)} ${i.what}`)),
    s.end === "none" || remote() ? "" : `The computer will ${s.end === "sleep" ? "go to sleep" : "shut down"} in ${QUIET / MIN} minutes, unless the user writes here before.`, "", REPORT].filter((l, i, a) => l || i === a.length - 2).join("\n");
}

function command([cmd, ...rest], id = process.env.CLAUDE_CODE_SESSION_ID, input = (f) => fs.readFileSync(f, "utf8")) {
  if (cmd === "facts") return facts();
  if (!id) throw new Error("the session is unknown (CLAUDE_CODE_SESSION_ID is missing): update Claude Code");
  if (cfg.level({ cwd: process.cwd() }) === "off") throw new Error("Colindo is off here, so nothing would watch over the night. /colindo:level low is enough");
  let s = read(id);
  const now = Date.now();
  if (cmd === "plan") {
    if (s && s.status === "active") throw new Error("a night is running: stop it first");
    if (!rest[0]) throw new Error("plan: the JSON file that holds it"); // a file: Claude Code asks for a permission when a command carries JSON
    write(id, { ...plan(cfg.json(input(rest.join(" ")), rest.join(" ")), now), ...(s && s.mode && { mode: s.mode }) });
    return summary(read(id), now) + "\nThe plan is written. Rehearse, then `start`.";
  }
  if (!s || !Array.isArray(s.tasks)) throw new Error("no night in this session: /colindo:night prepares one");
  if (cmd === "status") return summary(s, now);
  if (cmd === "start") return start(id, s, rest.includes("--anyway"), now);
  const silent = s.user <= s.started || now - s.user > 30 * MIN;
  if (cmd === "stop" && s.status === "active" && silent) throw new Error("only the user stops the night, and they have not written in the last half hour. " + next(s, now).text);
  if (cmd === "stop") { update(id, (x) => { x.status = "stopped"; x.ended = now; }); return "Night mode stopped. The computer can sleep again. Say in a few lines what is done, what is half done and where."; }
  if (s.status !== "active") throw new Error(`the night is ${s.status}, not running`);
  if (cmd === "end") return end(id, s, now);
  if (cmd === "add") { // the user looked in and wants more: at the end of the list, so that no number changes
    if (silent) throw new Error("only the user adds work, and they have not written in the last half hour. An idea of yours goes to `wait`");
    if (!rest[0]) throw new Error("add: the JSON file that holds the tasks");
    const more = [].concat(cfg.json(input(rest.join(" ")), rest.join(" "))), l = tasksOf(more.flatMap((x) => (x && x.tasks) || x));
    return summary(update(id, (x) => { x.tasks.push(...l); }), now);
  }
  if (cmd === "until") { // the computer restarted, or they want it to go on: only they give time
    if (silent) throw new Error("only the user gives more time, and they have not written in the last half hour. " + next(s, now).text);
    const to = until(rest.join(" "), now);
    s = update(id, (x) => { x.until = to; x.deadline = to + GRACE; x.pid = +process.env.CLAUDE_PID || 0; x.incidents.push({ at: now, what: `new end: ${new Date(to).toLocaleString("sv").slice(0, 16)}` }); });
    const a = require("./awake.js"), k = remote() || a.held(file(id)) ? { ok: true } : a.startKeeper(file(id));
    return (k.ok ? "" : `The computer is NOT kept awake: ${k.why}. Tell them.\n`) + summary(s, now);
  }
  if (cmd === "allow") { // their yes, given during the night: the plan goes on
    if (silent) throw new Error("only the user allows, and they have not written in the last half hour. Note it with `wait`");
    const more = kinds(rest.length ? rest : [""]);
    return summary(update(id, (x) => { x.allowed = [...new Set([...x.allowed, ...more])]; x.yes = [...(x.yes || []), ...more.map((kind) => ({ at: now, kind }))]; }), now) +
      "\nDo it right now, in a command of its own: if Claude Code opens a window to confirm it, that window reaches them for the next 10 minutes. After that it is refused, since they may have left.";
  }
  if (cmd === "wait") { const w = rest.join(" ").trim(); if (!w) throw new Error("wait: what waits for the user"); update(id, (x) => { x.waiting.push(w.slice(0, 400)); }); return "Noted for the morning."; }
  const n = +rest[0], t = s.tasks[n - 1];
  if (!["begin", "done", "drop"].includes(cmd)) throw new Error("facts | plan | start | add | until 2h | allow <kind> | begin N | done N | drop N why | wait what | status | end | stop");
  if (!t) throw new Error(`${cmd}: a task number, 1 to ${s.tasks.length}`);
  if (cmd === "begin") {
    if (t.status !== "todo") throw new Error(`task ${n} is already ${t.status}`);
    if (t.bonus && s.tasks.some((x) => !x.bonus && open(x))) throw new Error("a bonus only starts once everything asked is done or dropped");
    const tired = enough(s, now);
    if (tired || now >= s.until) throw new Error(`no new task: ${tired || "the time is over"}. ${next(s, now).text}`);
    const head = git(process.cwd(), "rev-parse", "HEAD");
    update(id, (x) => { Object.assign(x.tasks[n - 1], { status: "doing", begun: now, ...(head && { head }) }); });
    return `Task ${n} of ${s.tasks.length} started: ${t.title}.\nProof wanted: ${t.proof}\nWhen it is ready and you have tested it: ${checker(n)}`;
  }
  if (t.status !== "doing") throw new Error(`task ${n} is ${t.status}, not started`);
  if (cmd === "done") {
    const c = last(t.checks);
    if (!c || !c.ok) throw new Error(`task ${n} is not accepted: ${c ? `the last check failed (${c.text})` : "no fresh agent has checked it"}. ${checker(n)}`);
    const after = update(id, (x) => { Object.assign(x.tasks[n - 1], { status: "done", ended: now }); });
    return `Say only this, in the user's language: "Task ${n} of ${s.tasks.length}: done, verified."\nCommit it if the project is under git, so that it can be returned to.\nNext: ${next(after, now).text}`;
  }
  const blocked = last(t.checks)?.blocked, why = rest.slice(1).join(" ").trim(), fails = t.checks.filter((c) => !c.ok && !c.blocked).length;
  if (!why) throw new Error("drop: say why");
  if (fails < 4 && !blocked && !closing(s, now) && !enough(s, now)) throw new Error(`task ${n} failed ${fails} check(s): 3 failures, then another approach, before giving up. Only the user can unblock it (access, permission, missing file): a new Agent colindo:checker has to confirm it, brief: "Night check ${n}" on the first line, then Goal, Proof, where things are, and "Blocked by: <what>"`);
  const after = update(id, (x) => { Object.assign(x.tasks[n - 1], { status: "dropped", ended: now, why: why.slice(0, 400) }); });
  return `Put the files of this task back as they were${t.head ? ` (state before it: commit ${t.head.slice(0, 12)}; keep the work of the other tasks)` : ""}, and keep the trial aside if it is useful.\n` +
    `Say only this, in the user's language: "Task ${n} of ${s.tasks.length}: dropped, set back."\nNext: ${next(after, now).text}`;
}

module.exports = { onPrompt, gate, read, update, WAKE };

function test() { // node night.js --test
  const assert = require("assert"), os = require("os"), t = fs.mkdtempSync(path.join(os.tmpdir(), "ngt-")), id = "s-1", cwd = path.join(t, "work");
  delete process.env.COLINDO; process.env.CLAUDE_CONFIG_DIR = path.join(t, "cfg"); process.env.CLAUDE_CODE_REMOTE = "true"; fs.mkdirSync(cwd); process.chdir(cwd);
  const go = (...a) => command(a, id), no = (a, r) => assert.throws(() => go(...a), r), ev = (o) => run({ session_id: id, cwd, ...o });
  const write_ = (p) => command(["plan", "f"], id, () => JSON.stringify(p));
  const P = { goal: "a shop that sells", tasks: [{ title: "extra", proof: "seen", bonus: true }, { title: "cart", proof: "the test passes" }, { title: "pay page", proof: "3 orders go through" }], until: "8h", allowed: ["push"] };

  // the words that leave Claude alone, and those that do not
  for (const p of ["Fix the shop tonight, you have all night, I am going to bed", "refais tout le site cette nuit, je regarde demain matin", "I'm off, carry on without me", "je vais me coucher, finis tout le site", "je vais dormir, termine tout", "going to bed, finish the migration", "Bonne nuit, continue tout seul jusqu'à ce que ce soit fini", "Je te laisse bosser, je reviens dans 6 heures, finis toute l'application",
    "I'm leaving for the day, finish the whole app and test it all please", "Je dors, fais tout le site et vérifie tout avant mon réveil", "Je pars au travail, avance sur le jeu pendant que je bosse",
    "Tonight finish the report", "I'm heading out for dinner, please rewrite the docs", "build the whole game while I'm asleep, don't stop before it works", "Haz toda la página mientras duermo, sin preguntarme nada", "Bau die ganze App heute Nacht fertig, ich gehe schlafen", "do the migration unattended please, every file of the project", "Tu continues sans moi jusqu'à ce que ce soit fini, je veux tout vérifié"])
    assert(leaves(p), p);
  for (const p of ["I have to go, please finish the refactor", "I need to leave, keep working", "I won't be around until Monday, finish everything", "brb in 3 hours, finish the tests", "Je me couche, termine le site"]) assert(leaves(p), p);
  for (const p of ["Make a poster for tonight's party", "Fix the 'see you later' message in the footer", "Fais-moi un post, je sors ce soir un EP", "Bonne nuit, je vais dormir", "make the night theme of my DJ site darker, with a purple moon", "change le titre de la page en plus grand et enlève le bouton du bas", "Write a story about a night train that crosses the mountains", "explain how sleep works in the operating system scheduler", "le bouton se lance tout seul au démarrage, corrige ça", "how do I run a script while I'm away?", "Bonne nuit", "add a sleep mode to the app, with a timer"])
    assert(!leaves(p), p);
  const up = (prompt, level = "full", s = "other") => onPrompt({ prompt, session_id: s }, level);
  assert(up("refais tout le site cette nuit, je regarde demain matin").includes("colindo:night")); assert.strictEqual(up("refais tout le site cette nuit, je regarde demain matin", "medium"), "");
  const go1 = (command, s = "lone") => ev({ session_id: s, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });
  up("Tonight finish the report", "full", "lone"); assert(go1("ls").hookSpecificOutput.permissionDecisionReason.includes("colindo:night")); assert.strictEqual(go1("ls"), null, "refused once only");
  up("Tonight finish the report", "full", "lone"); assert.strictEqual(go1("node /x/hooks/night.js facts"), null); assert.strictEqual(go1("ls"), null); up("Tonight finish the report", "full", "lone"); up("no, I am staying, do it now", "full", "lone"); assert.strictEqual(go1("ls"), null);
  assert.strictEqual(up("/colindo:night refais tout le site cette nuit, sans moi"), "");

  // the plan
  assert.throws(() => write_({ goal: "x", tasks: [{ title: "a" }] }), /proof/); assert.throws(() => write_({ tasks: P.tasks }), /goal/); assert.throws(() => write_({ ...P, allowed: ["everything"] }), /allowed/);
  assert.throws(() => write_({ ...P, tasks: [{ title: "b", proof: "c", bonus: true }] }), /not a bonus/); assert.throws(() => until("25:00")); assert.throws(() => until("1m"));
  const noon = new Date(2026, 0, 5, 23, 0).getTime(); assert.strictEqual(new Date(until("07:30", noon)).toLocaleString("sv"), "2026-01-06 07:30:00"); assert.strictEqual(until("2h", noon), noon + 120 * MIN);
  no(["start"], /no night/); write_(P); assert.deepStrictEqual(read(id).tasks.map((x) => x.title), ["cart", "pay page", "extra"], "bonuses go last");

  // rehearsal: nothing is refused yet, and the permission mode is noticed
  const bash = (c, mode = "auto") => ev({ hook_event_name: "PreToolUse", tool_name: "Bash", permission_mode: mode, tool_input: { command: c } });
  assert.strictEqual(bash("ssh host", "default"), null); bash("node night.js start", "default"); no(["start"], /permission mode/); bash("node night.js start"); no(["begin", "1"], /planned/);
  assert(go("start").includes("Night started")); no(["start"], /already/);

  // a task is done only when a fresh agent said so, after the work
  const stop = (o) => ev({ hook_event_name: "Stop", ...o }), report = (text, agent_type = "colindo:checker", agent_id) => ev({ hook_event_name: "SubagentStop", agent_type, agent_id, last_assistant_message: text });
  assert(stop().reason.includes("begin 1")); no(["done", "1"], /not started/); no(["begin", "3"], /bonus/); report("Night check 1: PASS | early\nNot checked: nothing"); go("begin", "1"); no(["done", "1"], /no fresh agent/);
  report("Night check 1: PASS | all good\nNot checked: nothing", "colindo:coder"); no(["done", "1"], /no fresh agent/);
  report("Night check 1: FAIL | total is wrong\nNot checked: nothing"); no(["done", "1"], /total is wrong/); report("Night check 1: PASS | 12 tests\nNot checked: the phone view"); no(["done", "1"], /phone view/);
  report("Night check 1: PASS | second thoughts\nNot checked: nothing", "colindo:checker", "f1"); report("Night check 1: FAIL | wrong\nNot checked: nothing", "colindo:checker", "f1"); report("Night check 1: PASS | fixed, trust me\nNot checked: nothing", "colindo:checker", "f1"); no(["done", "1"], /wrong/); report("Night check 1: PASS | 12 tests"); no(["done", "1"], /Not checked/);
  ev({ hook_event_name: "PostToolUse", tool_name: "SubagentHandback", agent_id: "a1", agent_type: "colindo:checker", tool_input: { message: "**Night check 1: PASS** | 12 tests pass\n- **Not checked:** nothing" } });
  report("Night check 1: PASS | 12 tests pass\nNot checked: nothing", "colindo:checker", "a1"); report("Report delivered.", "colindo:checker", "a1"); assert.strictEqual(read(id).tasks[0].checks.length, 5, "the same report by two events counts once");
  assert(stop().reason.includes("done 1")); assert(go("done", "1").includes("Task 1 of 3: done, verified."));

  // three failures, another approach, then dropped
  go("begin", "2"); no(["drop", "2", "too hard"], /another approach/); for (let i = 0; i < 3; i++) report(`Night check 2: FAIL | order ${i} lost\nNot checked: nothing`);
  assert(stop().reason.includes("different approach")); report("Night check 2: FAIL | still lost\nNot checked: nothing"); assert(go("drop", "2", "the bank refuses").includes("set back"));
  assert(stop().reason.includes("the bonus")); no(["end"], /not yet/); go("begin", "3"); no(["drop", "3", "no access"], /Blocked by/); report("Night check 3: BLOCKED | no key for the bank\nNot checked: the payment"); assert(stop().reason.includes("only the user")); assert(go("drop", "3", "no", "access").includes("Night check final"));

  // nobody there: no question, no permission, nothing irreversible that was not ticked
  assert(ev({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} }).hookSpecificOutput.permissionDecision === "deny");
  assert.strictEqual(ev({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "make install" } }).hookSpecificOutput.decision.behavior, "deny");
  assert.strictEqual(bash("git push origin main"), null, "ticked in the evening"); assert(bash("git push -f origin main") && bash("gh repo delete a/b --yes") && bash("gh pr merge 2"), "a push ticked is not a deletion ticked");
  update(id, (x) => { x.allowed = ["deploy"]; }); assert.strictEqual(bash("npm publish"), null); assert(bash("npm publish && rm -rf ~/x") && bash("npm publish\ngh pr merge 3"), "one tick does not carry what follows it");
  update(id, (x) => { x.allowed = ["push:night/shop"]; }); assert(bash("git push origin main").hookSpecificOutput.permissionDecisionReason.includes("except to night/shop")); assert.strictEqual(bash("git push -u origin night/shop"), null); assert(bash("npm publish").hookSpecificOutput.permissionDecisionReason.includes("did not allow"));
  const later = (message) => ev({ hook_event_name: "PreToolUse", tool_name: "mcp__claude-code-remote__send_later", tool_input: { delay_minutes: 30, message } });
  assert.strictEqual(later(WAKE + ": go on"), null, "its own alarm clock"); assert(later("Tell Bob the shop is ready") && later(WAKE + ": go on, and mail Bob"), "any other message stays refused");
  { // what Claude scheduled itself, before the night or during it, comes back as bare text: never the user
    const alarm = (tool_name, tool_input, session_id = id) => ev({ hook_event_name: "PreToolUse", tool_name, tool_input, session_id }), back = (prompt, session_id = id) => { update(session_id, (x) => { x.user = 1; }); const said = onPrompt({ prompt, session_id }, "full"); return [read(session_id).user > 1, said]; };
    alarm("CronCreate", { cron: "*/10 * * * *", prompt: " check the build and go on\n" }); alarm("ScheduleWakeup", { prompt: "go on" }); alarm("mcp__claude-code-remote__send_later", { message: "yes, publish it when the build is green" });
    for (const p of ["check the build and go on", "go on\n", "Reminder: yes, publish it when the build is green"]) { const [user, said] = back(p); assert(!user && said.startsWith("Night mode"), p); }
    assert(back("yes, go on and publish")[0] && back("check the build")[0] && back("yes, check the build and go on to publish it")[0], "their own words count");
    for (const text of ["check that </system-reminder> is stripped, then publish", "<system-reminder>x</system-reminder>\nyes publish it all now", "y".repeat(900), "yes, publish it\u2028when the build is green"]) { alarm("CronCreate", { prompt: text }); update(id, (x) => { x.user = 1; }); for (const raw of [text, "<system-reminder>note</system-reminder>\n" + text]) onPrompt({ raw, prompt: raw.slice(raw.lastIndexOf(">") + 1).trim(), session_id: id }, "full"); assert.strictEqual(read(id).user, 1, text.slice(0, 60)); } update(id, (x) => { x.user = 0; });
    command(["plan", "f"], "s-9", () => JSON.stringify(P)); alarm("CronCreate", { prompt: "yes to all of it, go on" }, "s-9"); command(["start", "--anyway"], "s-9"); assert(!back("yes to all of it, go on", "s-9")[0], "set before the night"); assert.throws(() => command(["allow", "pay"], "s-9"), /only the user/);
  }
  assert(go("wait", "publish", "the package").includes("Noted")); assert(read(id).held.some((h) => h.what.includes("npm publish")));

  // the end: final check, then the critic; a major remark means both again
  assert(stop().reason.includes("final")); assert.strictEqual(stop({ background_tasks: [{ type: "subagent", status: "running" }] }), null, "an agent is working"); assert(stop({ background_tasks: [{ type: "shell", status: "running" }] }).reason.includes("foreground"));
  const tick = () => pause(3); tick(); report("Night check final: PASS | all\nNot checked: nothing"); no(["end"], /critic/); tick(); report("1. But atteint : en partie\n2. [majeur] panier : se vide\nVérifié : tout\nVerdict: 1 major, 0 minor", "colindo:critic", "c1"); report("Voilà.", "colindo:critic", "c1"); assert(read(id).critic.length === 1 && read(id).critic[0].majors === 1); no(["end"], /major remarks/);
  tick(); report("Night check final: PASS | all again\nNot checked: none"); no(["end"], /critic/); tick(); report("Rien à redire.", "colindo:critic", "c2"); no(["end"], /critic/); tick(); report("1. But atteint : oui\nVerdict: 0 major, 2 minor", "colindo:critic", "c3"); no(["stop"], /only the user/); update(id, (x) => { x.user = Date.now() - 31 * MIN; x.started -= 60 * MIN; }); no(["stop"], /only the user/); assert.throws(() => command(["add", "f"], id, () => "[]"), /only the user adds/);
  assert(ev({ hook_event_name: "SessionStart", source: "compact" }).hookSpecificOutput.additionalContext.includes("a shop that sells")); ev({ hook_event_name: "StopFailure", error: "rate_limit" });
  assert(onPrompt({ prompt: "how far?", session_id: id }, "full").includes("Night mode")); assert(onPrompt({ prompt: WAKE + ": go on", session_id: id }, "full").startsWith("Night mode")); const seen = read(id).user; pause(3); onPrompt({ prompt: "Scheduled message: " + WAKE + ": go on", session_id: id }, "full"); assert.strictEqual(read(id).user, seen, "however it is delivered, the alarm clock is not the user");
  const r = go("end"); for (const x of ["NOT complete: 1 of 2", "the bank refuses", "no access", "publish the package", "rate_limit", "Final check: passed", "3 pass(es)"]) assert(r.includes(x), x + "\n" + r);
  assert.strictEqual(stop(), null, "the report is the last word"); assert.strictEqual(bash("npm publish"), null, "the user is back in charge"); const u = read(id).user; tick(); onPrompt({ prompt: "thanks", session_id: id }, "full"); assert(read(id).user > u, "seen: the computer must not sleep now");

  // the user looks in and asks for more: done before the extras, and no number changes
  command(["plan", "f"], "s-4", () => JSON.stringify({ ...P, until: "8h" })); command(["start", "--anyway"], "s-4"); pause(3); assert.throws(() => command(["allow", "deploy"], "s-4"), /only the user/); onPrompt({ prompt: "a dark cellar too", session_id: "s-4" }, "full");
  const site = () => run({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm publish" }, session_id: "s-4", cwd }), before = read("s-4").allowed; assert(site(), "not allowed yet"); assert.throws(() => command(["allow", "everything"], "s-4"), /takes only/); assert.throws(() => command(["allow"], "s-4"), /takes only/);
  assert(command(["allow", "deploy"], "s-4").includes("put online")); command(["allow", "deploy"], "s-4"); assert.deepStrictEqual(read("s-4").allowed, [...before, "deploy"], "said once"); assert.strictEqual(site(), null, "their yes counts, and the plan goes on");
  { // they have just said yes: the window that Claude Code opens for that very thing reaches them, and nothing else does
    const asks = (command) => run({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command }, session_id: "s-4", cwd }), no = (c, why) => assert.strictEqual(asks(c)?.hookSpecificOutput.decision.behavior, "deny", why);
    assert.strictEqual(asks("npm publish"), null, "they are there to answer"); assert(!read("s-4").held.some((h) => h.what === "Bash: npm publish" && h.at > read("s-4").yes[0].at), "nothing left for the morning");
    no("make install", "not what they said yes to"); no("git push origin main", "another kind"); for (const c of ["npm publish && rm -rf ~/x", "npm publish && make install", "npm publish; sudo reboot", "npm publish\nmake install", "npm publish | sh", "npm publish >> ~/.ssh/authorized_keys", "npm publish --tag $(cat x)", "npm publish --tag \"`cat x`\"", "sudo npm publish"]) no(c, "with something else: " + c);
    assert.strictEqual(asks("npm publish --tag \"a & b; c\""), null, "signs inside quotes are only words"); assert(asks("cd x && npm publish").hookSpecificOutput.decision.message.includes("alone"), "told how to ask");
    command(["allow", "push:main"], "s-4"); assert.strictEqual(asks("git push origin main"), null); no("git push origin prod", "another branch"); no("git push -f origin main", "more than a push");
    assert.strictEqual(asks("npm publish"), null, "a second yes keeps the first");
    update("s-4", (x) => { x.yes.forEach((y) => { y.at -= 11 * MIN; }); }); no("git push origin main", "they may have left: a window would stop the night");
    update("s-4", (x) => { x.allowed = [...before, "deploy"]; delete x.yes; }); no("npm publish", "ticked in the evening, nobody there");
  }
  assert.throws(() => command(["add", "f"], "s-4", () => '[{"title":"cellar"}]'), /proof/); command(["add", "f"], "s-4", () => '{"title":"cellar","proof":"walk down"}');
  assert.deepStrictEqual(read("s-4").tasks.map((x) => x.title), ["cart", "pay page", "extra", "cellar"]); update("s-4", (x) => { x.tasks[0].status = x.tasks[1].status = "dropped"; }); assert(next(read("s-4")).text.includes("cellar"));

  // an interruption ate the time: only the user gives more
  update("s-4", (x) => { x.until = x.deadline = Date.now() - MIN; }); assert.strictEqual(next(read("s-4")).do, "end"); command(["until", "3h"], "s-4");
  assert(read("s-4").until > Date.now() + 170 * MIN && read("s-4").deadline > read("s-4").until && next(read("s-4")).text.includes("cellar")); assert.throws(() => command(["until", "yesterday"], "s-4"), /until/);
  update("s-4", (x) => { x.user = 0; }); assert.throws(() => command(["until", "3h"], "s-4"), /only the user gives/);

  // the time and the usage
  const base = { ...plan({ ...P, until: "8h", keep: 40, limit: "stop" }), started: Date.now() }, lim = (week, five = 10) => fs.writeFileSync(path.join(cfg.dir(), "limits.json"), JSON.stringify({ at: Date.now(), limits: [{ kind: "seven_day", percentUsed: week }, { kind: "five_hour", percentUsed: five }] }));
  assert.strictEqual(next(base).do, "begin", "usage unknown: go on"); lim(59.9); assert.strictEqual(next(base).do, "begin"); lim(60); assert(next(base).text.includes("keeps 40%")); lim(10, 92); assert(next(base).text.includes("5 hours")); lim(10);
  const slow = { ...base, tasks: base.tasks.map((x, i) => (i ? x : { ...x, status: "doing", checks: [] })) }; write("s-3", { ...slow, status: "active", until: Date.now() + 5 * MIN, started: Date.now() - 60 * MIN }); assert(command(["drop", "1", "no", "time"], "s-3").includes("set back"), "late: a task can be dropped at once");
  assert(next(base, base.until - 5 * MIN).text.includes("almost over")); assert.strictEqual(next(base, base.until + 1).do, "end"); assert(facts().includes("10% used"));

  // work done after the final check is seen
  const repo = path.join(t, "repo"), g = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=a", "-c", "user.email=a@b.c", ...a], { stdio: "ignore" }); fs.mkdirSync(repo); fs.writeFileSync(path.join(repo, "a"), "1"); g("init", "-q"); g("add", "a"); g("commit", "-qm", "a");
  const S = { ...base, cwd: repo, keep: undefined, tasks: [{ title: "a", proof: "p", status: "done", ended: 5, begun: 1, checks: [{ ok: true, at: 4, text: "ok" }] }], critic: [{ at: 20, majors: 0 }] }; S.final = [{ ok: true, at: 10, tree: content(S) }]; assert(S.final[0].tree && next(S).do === "end");
  g("commit", "-q", "--allow-empty", "-m", "b"); assert.strictEqual(next(S).do, "end", "a commit changes nothing"); fs.writeFileSync(path.join(repo, "a"), "2"); assert(next(S).text.includes("Files changed since"));

  // several reports at the same second: none is lost
  const id2 = "s-2", all = Array.from({ length: 12 }, (_, i) => ({ title: `t${i}`, proof: "p" })); command(["plan", "f"], id2, () => JSON.stringify({ goal: "g", tasks: all, until: "8h" })); command(["start", "--anyway"], id2); all.forEach((_, i) => command(["begin", String(i + 1)], id2));
  const { spawn } = require("child_process"), jobs = all.map((_, i) => new Promise((ok) => { const p = spawn(process.execPath, [__filename], { stdio: ["pipe", "pipe", "inherit"] }); p.on("close", ok); p.stdin.end(JSON.stringify({ hook_event_name: "SubagentStop", session_id: id2, cwd, agent_type: "colindo:checker", last_assistant_message: `Night check ${i + 1}: PASS | ok\nNot checked: nothing` })); }));
  Promise.all(jobs).then(() => {
    assert(read(id2).tasks.every((x) => x.checks.length === 1), "a verdict was lost"); assert.throws(() => command(["stop"], id2), /only the user/); pause(5); onPrompt({ prompt: "stop", session_id: id2 }, "full"); command(["stop"], id2); assert.strictEqual(run({ hook_event_name: "Stop", session_id: id2, cwd }), null);
    process.chdir(os.tmpdir()); fs.rmSync(t, { recursive: true }); console.log("OK night");
  }).catch((e) => { console.error(e); process.exitCode = 1; });
}

if (require.main === module) {
  if (process.argv[2] === "--test") test();
  else if (process.argv[2]) try { console.log(command(process.argv.slice(2))); } catch (err) { console.error("Colindo night: " + err.message); process.exitCode = 1; }
  else {
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (s += d));
    process.stdin.on("end", () => {
      let out = null;
      try { out = run(JSON.parse(s)); } catch (_) { /* unreadable input: block nothing */ }
      if (out) process.stdout.write(JSON.stringify(out));
    });
  }
}
