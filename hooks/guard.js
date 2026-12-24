// guard.js: checks what a `git push` would send (every level but off).
//   PreToolUse (Bash, PowerShell). Only one plain form of push is scanned; any other command that may push is refused ("deny").
//   A secret or very large file found, or something left unread: "ask", only the user can confirm. Never prints a secret.
const fs = require("fs"), path = require("path"), os = require("os"), cfg = require("./config.js");
const { execFileSync, spawn } = require("child_process");

const MB = 1048576, ONE = 50 * MB, ALL = 100 * MB, TEXT_MAX = 20 * MB, BUFFER = 64 * MB, CHUNK = 8000, OVERLAP = 1000, SHOWN = 5;
const limit = { time: 15000, remote: 5000 };

// ---------- secrets ----------

// Known shapes: they count in every file.
const TOKENS = [
  ["private key", /-----BEGIN (?:[A-Z]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----(?:\s*$|\\[rn])/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/],
  ["GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{24,}/],
  ["OpenAI key", /\bsk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{30,}|[A-Za-z0-9]{32,})/],
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["Google OAuth client secret", /\bGOCSPX-[A-Za-z0-9_-]{24,}/],
  ["Slack token", /\bxox[a-z]-[0-9A-Za-z-]{16,}/],
  ["Slack webhook", /hooks\.slack\.com\/services\/T[A-Z0-9]{6,}\/B[A-Z0-9]{6,}\/[A-Za-z0-9]{20,}/],
  ["Discord webhook", /discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[A-Za-z0-9_-]{50,}/],
  ["Stripe live key", /\b[sr]k_live_[0-9A-Za-z]{20,}/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["SendGrid key", /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/],
  ["Twilio key", /\bSK[0-9a-f]{32}\b/],
  ["Telegram bot token", /(?<!\d)\d{8,10}:AA[A-Za-z0-9_-]{33}(?![A-Za-z0-9_-])/],
  ["Hugging Face token", /\bhf_[A-Za-z0-9]{34,}/],
  ["DigitalOcean token", /\bdo[opr]_v1_[a-f0-9]{64}/],
  ["Adafruit IO key", /\baio_[A-Za-z0-9]{28}\b/],
  ["Discord bot token", /(?<![\w.-])([MNO][\w-]{23,27})\.[\w-]{6}\.[\w-]{27,40}(?![\w.-])/, (m) => /^\d{17,20}$/.test(Buffer.from(m[1], "base64").toString())],
];

// Guesses, from what surrounds a value: not in documentation, examples or tests.
const FAKE = /example|sample|change[_-]?me|placeholder|dummy|redacted|x{4}|\*{3}|\.{3}|your[_-]|<.*>|\$\{|\{\{|process\.env|environ|getenv|env\./i;
const DOCS = /\.(md|mdx|rst|txt)$|(^|\/)(docs?|examples?|tests?|spec|fixtures|__tests__)\/|\.example|(^|\/)CHANGELOG|(^|\/)test_[^/]*\.py$|[._](test|spec)\.[^/.]+$/i;
const LOCKED = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum)$|\.lock$|\.min\.(js|css)$/i; // generated: known shapes only
const CONFIG = /(^|\/)(\.env[^/]*|\.?[^/.]+|[^/]+\.(env|ya?ml|ini|toml|properties|cfg|conf|sh|bash|zsh))$/i;

// A value assigned to a secret-like name: m[1] the rest of the name, m[3] the value.
function random(m) {
  if (/url|uri|path|file|name|field|header|endpoint|regex|pattern|class|version/i.test(m[1])) return false;
  if (/(^|[_-])(ids?|hash|checksum|integrity|sha\d*)($|[_-])/i.test(m[1]) || /(Id|Hash|Sha\d*|Checksum)($|[A-Z_])/.test(m[1])) return false; // says what it is
  if (/^[A-Za-z][\w-]*__[\w-]+$/.test(m[3])) return false; // CSS module class names
  const v = m[3], classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(v)).length;
  const words = /^[\w.:-]*[.:_][\w.:-]*$/.test(v) && v.split(/[._:-]/).every((p) => /^([A-Za-z]*\d{0,4}|\d+[A-Za-z]{0,2}|[a-z]\d{1,2}[a-z])$/.test(p)); // urn:a:b, x.y_z
  // the name, and what is just before it: how long a value of two kinds of characters has to be
  const label = m.input.slice(Math.max(0, m.index - 40), m.index) + m[0].slice(0, m[0].lastIndexOf(v));
  const enough = /secret[\w-]*\W*$|secret\w*["'`\]]*\s*[:=(,]/i.test(label) ? 12 : /(api[_-]?key|auth[_-]?token|\bauth)[\w-]*\W*[\w.<>| ]{0,30}\W*$/i.test(label) ? (classes > 2 ? 12 : 16) : classes > 2 ? 12 : 20;
  return !words && !rules(v) && /\d/.test(v) && /[a-z]/i.test(v) && v.length >= enough && !/^v?\d+\.\d+/.test(v) && new Set(v).size >= 8 && !FAKE.test(v) && !/^(https?:|\.{0,2}\/|\$)/.test(v);
}
const NAME = "(?:passw(?:or)?d|passwd|secret|token|api[_-]?key)([\\w-]{0,30})";
const re = (...p) => new RegExp(p.join(""), "i");
const TYPE = "(?::\\s*[A-Za-z_][\\w.<>\\[\\]?]{0,40}(?:\\s*\\|\\s*\\w{1,20}){0,3}\\s*)?"; // `: string`, `: str | None`
// Passwords are often short: under a name that says password, 8 characters are enough (m[1] the word, m[2] the rest, m[4] the value).
const PASS = "(password|passwd|passphrase|mot[_-]?de[_-]?passe|pass|pwd|pw|psk|mdp|(?<=(?:wifi|wlan|network)_?)key)([\\w-]{0,30})";
const OTHER = /url|uri|path|file|name|field|header|endpoint|regex|pattern|type|label|hint|message|msg|placeholder|input|error|title|text|prompt|policy|rule|length|reset|forgot|confirm|selector|class|mode|method|prop|column|param|help|desc|strength|expir|action|route|page|form|button|btn|icon|view|topic|cmd|command/i;
const PLACEHOLDER = /change[_-]?me|replace[_-]?(me|this|with)|remplacer|mettre|insert|^todo|^tbd|fixme|^ton[_ -]|votre|your|[_-](here|ici)$/i;
const STAND_IN = /passw(or)?d|passphrase|mot[ _-]?de[ _-]?passe|^[\^*&%{]|^![A-Za-z]+$|^#[0-9a-f]{6}([0-9a-f]{2})?$|^(https?:|\.{0,2}\/)|%[sdv]|\{\}|^[~<>=v]*\d+\.\d+\.\d+|^[\w.-]+\/[\w.\/-]*\.\w{1,5}$/i;
const SENTENCE = /(^|\s)(enter|invalid|wrong|incorrect|must|please|the|is|at least|characters?|required|saisir|saisissez|entrez|veuillez|doit|requis|caract.res?)(\s|[.,:!?]|$)/i;
const TRANSLATION = /(^|\/)(i18n|l10n|locales?|langs?|languages|translations)\/.*\.(json|ya?ml)$/i;
const C_FILE = /\.(ino|h|hpp|cpp|c)$/i, SHELL = /\.(sh|bash|zsh|php|env|ya?ml|conf)$|(^|\/)(\.env[^\/]*|[^.\/]+)$/i;

// $VAR, ${VAR}, $1, $name, a password hash: not the value itself. $ecret123 is one.
const REFERENCE = /^\$(\{|\(|[A-Z0-9_]+$|\w*_\w*$|[A-Za-z]+$|(2[abxy]|argon2\w*|[156])\$)/;

// Rules made of words: "required|min:8|confirmed"
const rules = (v) => /[|:]/.test(v) && v.split(/[|:,]/).every((p) => /^([A-Za-z_-]*|\d{1,3})$/.test(p));

// m[1] the word, m[2] the rest of the name, m[3] the quote, m[4] the value; no word: the value of a call that takes a password.
function short(m, file) {
  const [, key, rest, quote, v] = m, before = m.input.slice(Math.max(0, m.index - 200), m.index), head = /[\w-]*$/.exec(before)[0];
  if (/^(pass|pwd|psk|mdp)$/i.test(key) && !(/(^|[^a-z])$|(db|wifi|wlan|user|smtp|ftp|admin|root|ssid|mqtt|ota|sql)$|(^|[^a-z])(my|sta|ap|net)$/i.test(head) ||
    (/^[A-Z]/.test(key) && /[a-z]$/.test(head)) || key === "PSK")) return false; // bypass, compass, tapsk
  if (/^pw$/i.test(key) && !/(wifi|wlan|db|user|admin|mqtt)_?$/i.test(head)) return false;
  if (key && !(/^s?($|[^a-z])/i.test(rest) || (/[a-z]$/.test(key) && /^[A-Z]/.test(rest)))) return false; // passport, passive
  if (OTHER.test(rest) || TRANSLATION.test(file) || FAKE.test(v) || PLACEHOLDER.test(v) || STAND_IN.test(v) || REFERENCE.test(v) || rules(v) || new Set(v).size < 3) return false;
  if (quote !== "'" && SHELL.test(file) && /^\$\w+$/.test(v)) return false; // a variable
  const plain = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, ""), name = plain(head + key + rest), value = plain(v);
  if (name && value && (name.includes(value) || (name.length > 4 && value.includes(name)))) return false;
  if (!key) return true;
  if (m[0].includes("{") && !C_FILE.test(file)) return false;
  if (/\s/.test(v)) return (C_FILE.test(file) || /\.(py|ipynb)$/i.test(file) || CONFIG.test(file)) && v.trim() === v && v.split(/\s+/).length <= 5 && !SENTENCE.test(v) && /[^\p{L}\p{M}\s'_.:-]/u.test(v);
  if (C_FILE.test(file) && /(\bchar\b|\b[Ss]tring\b|\bauto\b|#\s*define)[^;(]*$/.test(before)) return true; // a declaration: words alone count
  return !/^[a-z]+([A-Z][a-z]+)+$/.test(v) && !/^[a-z]+\d{0,2}([_.:-][a-z]+\d{0,2})+$/i.test(v) && /[^\p{L}\p{M}_.:-]|\p{Ll}\p{Lu}/u.test(v);
}

// Calls and strings that take a password without naming it: same groups, the first two empty.
const CALLS = [
  /(?:WiFi\w{0,20}\.(?:begin|softAP)|\.addAP)()()\s*\(\s*(?:(?:F\(\s*)?(?:"[^"]*"|'[^']*')(?:\s*\))?|[\w.()]+)\s*,\s*(?:F\(\s*)?(["'])((?:(?!\3).){8,200})\3/i,
  /(?<![a-z])(?:wlan|wifi|sta_if|nic|station)\.connect()()\s*\(\s*(?:"[^"]*"|'[^']*')\s*,\s*(["'])((?:(?!\3).){8,200})\3\s*\)/i, // MicroPython
  /(?:new\s+PDO|new\s+mysqli|mysqli_connect)()()\s*\((?:[^,()]|\([^()]{0,60}\)){0,200},(?:[^,()]|\([^()]{0,60}\)){0,200},\s*(["'])((?:(?!\3).){8,200})\3/i,
];
// MQTT: connect(id, user, password), in C and Arduino files
const MQTT = /(?:client|mqtt)\w{0,20}\.connect()()\s*\((?:\s*(?:"[^"]{0,100}"|[\w.()]{1,100})\s*,){2}\s*(["'])((?:(?!\3).){8,200})\3\s*[,)]/i;
// .NET connection string
const CONNECTION = /(?<=(?:^|[;"'>])\s{0,20})(?:password|pwd)()()=()([^;"'<>\s][^;"'<>]{6,198}[^;"'<>\s])(?=\s*(?:;|["'<]|$))/i;

const GUESSES = [
  ["password or key written in clear", re(PASS, "(?:[\"'\x60]?(?:\\[\\w*\\])*\\]?(?:\\s+PROGMEM)?\\s*", TYPE, "(?:(?::=|=>|[:=])\\s*\\{?|\\{)\\s*|(?=\\s)(?<=#\\s*define\\s{1,20}\\w{1,80})\\s+|(?=[\"'])(?<=define\\s{0,20}\\(\\s{0,20}[\"']\\w{1,80})[\"']\\s*,\\s*)([\"'\x60])((?:(?!\\3).){8,200})\\3"), short],
  ...CALLS.map((r) => ["password or key written in clear", r, short]),
  ["password or key written in clear", MQTT, (m, file) => C_FILE.test(file) && short(m, file)],
  ["password or key written in clear", /\bchar\s*\*?\s*(?:const\s+)?auth()(?:_?token)?(?:\s*\[\w*\])?\s*=\s*(["'])([\w.+\/=-]{16,200})\2/i, (m, file) => C_FILE.test(file) && random(m)],
  ["password or key written in clear", CONNECTION, (m, file) => /(server|data source|host|database|user ?id|uid|initial catalog)\s*=/i.test(m.input) && m.input.includes(";") && short(m, file)],
  ["key in an address", /[?&](?:api_?key|appid|access_token)=([\w.-]{16,200})/i, (m) => /\d/.test(m[1]) && /[a-z]/i.test(m[1]) && new Set(m[1]).size >= 8],
  ["password or key written in clear", re(NAME, "[\"'`]?(?:\\[\\w*\\])?\\]?\\s*", TYPE, "(?::=|=>|[:=])\\s*([\"'`])([^\"'`\\s]{12,200})\\2"), random],
  ["password or key written in clear", re("^\\s*#\\s*define\\s+\\w{0,60}?", NAME, "\\s+([\"'])([^\"'\\s]{12,200})\\2"), random],
  ["password or key written in clear", re("define\\s*\\(\\s*[\"']\\w{0,60}?", NAME, "[\"']\\s*,\\s*([\"'])([^\"']{12,200})\\2"), random],
  ["password or key written in clear", re("^\\s*(?:ENV|ARG)\\s+\\w{0,60}?", NAME, "(?:\\s*=\\s*|\\s+)[\"']?()([^\\s\"']{12,200})"), random],
  ["password or key written in clear", /Authorization()["']?\s*[:=,]\s*["'`]?Bearer\s+()([\w.~+/=-]{16,200})/i, random],
  ["password or key written in clear", /twilio()[\w-]{0,30}(?:token|secret)["'`]?\]?\s*(?::=|=>|[:=])\s*["'`]?()([0-9a-f]{32})\b/i, random],
  ["npm token", /:_authToken\s*=\s*["']?[^\s"'${}]{16,}/],
  ["password in a connection address", /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s"'`/:@]{0,100}:([^\s"'`/]{1,200})@([^\s"'`/:?#@]{1,200})/i,
    (m) => !/^(password|passwd|pass|pwd|secret|token|user|root|admin|postgres|mysql|guest|\*+|x+)$|^[a-z]+$|^[$<{%]|\$\{|%s/i.test(m[1]) && !/^(localhost|127\.|0\.0\.0\.0|\[)/i.test(m[2])],
  ["JWT", /(?:token|secret|key|jwt|auth|bearer|passw|credential|cookie)[\w-]{0,30}["'`]?\]?\s*(?::=|=>|[:=])\s*["'`]?(?:Bearer )?eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/i],
];
const BARE = re("^\\s*(?:export\\s+|-\\s+)?[\\w.-]{0,60}?", NAME, "\\s*[:=]\\s*()((?:[^\\s\"'`#]|(?<==\\s{0,9})#)[^\\s\"'`]{11,199})(?:\\s+#.*)?\\s*$"); // config files only. After a = the value may start with a #: it is a comment in YAML, not there

// The same without quotes, in config files.
const BARE_PASS = re("(?<=^\\s*(?:(?:export|ENV|ARG|-)\\s+)?[\\w.-]{0,60})", PASS, "\\s*[:=]\\s*()((?:[^\\s\"'`#]|(?<==\\s{0,9})#)[^\\s\"'`]{7,199})(?=(?:\\s+#.*)?\\s*$)");

// In a .env file any value under a secret-like name counts, plain words too.
function envValue(line) {
  const m = /^\s*(?:export\s+)?([\w.-]{1,80})\s*=\s*(?:"([^"]*)"|'([^']*)'|(.*?))\s*(?:\s#.*)?$/.exec(line);
  if (!m || !/pass(w|wd|word|phrase)?(_|$)|pwd|psk|mdp|(wifi|wlan|db|user|admin|mqtt)_?pw(_|$)|(wifi|wlan|network)_?key|secret|token|credential|salt$|(api|access|private|secret|auth|signing|encryption)_?key|_key$|^key$/i.test(m[1]) || /public|publishable|(url|uri|path|file|dir|name|_id|expir\w*|ttl|type)$/i.test(m[1])) return false;
  const v = m[2] ?? m[3] ?? m[4];
  if (v && /_key$|^key$/i.test(m[1]) && !/pass|pwd|psk|mdp|secret|token|wifi|wlan|network/i.test(m[1]) && v.length < 12) return false; // CACHE_KEY=users
  if (v && (PLACEHOLDER.test(v) || rules(v) || (m[3] === undefined && /^\$(\w+$|\{|\()/.test(v)))) return false;
  return !!v && !FAKE.test(v) && !/^[<#]|^(true|false|null|none|undefined|yes|no|on|off|todo|tbd|secret|password|token|key|\d{1,6}|\d+[smhd])$/i.test(v);
}

const real = (r, s, ok) => r.test(s) && [...s.matchAll(new RegExp(r, r.flags + "g"))].some((m) => !FAKE.test(m[0]) && (!ok || ok(m)));

function secretIn(line, file, tick) {
  const guess = !DOCS.test(file) && !LOCKED.test(file);
  if (/\.ipynb$/i.test(file)) line = line.replace(/\\"/g, '"'); // code is stored inside JSON strings
  for (let i = 0; ; i += CHUNK - OVERLAP) { // a long line is read in overlapping pieces
    if (tick) tick();
    const s = line.length > CHUNK ? line.slice(i, i + CHUNK) : line;
    const hit = TOKENS.find(([, r, ok]) => real(r, s, ok)) || (guess && GUESSES.find(([, r, ok]) => real(r, s, ok && ((m) => ok(m, file)))));
    if (hit) return hit[0];
    if (guess && line.length <= CHUNK) {
      if (CONFIG.test(file) && real(BARE, s, random)) return "password or key written in clear";
      if (CONFIG.test(file) && real(BARE_PASS, s, (m) => short(m, file))) return "password or key written in clear";
      if (/(^|\/)\.env(rc)?($|\.)(?!.*(example|sample|template)$)/i.test(file) && envValue(s)) return "value in an environment file";
    }
    if (i + CHUNK >= line.length) return null;
  }
}

const secretFile = (f) => {
  const b = path.posix.basename(f).toLowerCase();
  return /^id_(rsa|ed25519)$/.test(b) || /\.(p12|pfx)$/.test(b) ? "private key file" : null; // *.pem: by content
};

// ---------- the command ----------

// Statements of a command line: { w: words, sep: what precedes, doc: here-documents }. Substitutions are listed too: they run.
function statements(text, ps, docs = [], out = []) {
  const keep = (body) => `\x00${docs.push(body) - 1}\x00`;
  text = text.replace(/@(["'])\r?\n([\s\S]*?)\r?\n\1@/g, (m, q, body) => keep(body))
    .replace(/<<-?[ \t]*(["']?)([A-Za-z_]\w*)\1([^\n]*)\n([\s\S]*?)\n[ \t]*\2(?=\r?\n|$|\))/g, (m, q, tag, tail, body) => ` ${keep(body)} ${tail}\n`);
  const esc = ps ? "`" : "\\";
  let cur = { w: [], doc: [], sep: "" }, w = "", has = false, drop = false, q = "";
  const word = () => {
    const d = has && /^\x00(\d+)\x00$/.exec(w);
    if (d) cur.doc.push(docs[d[1]]);
    else if (has) { if (!drop) cur.w.push(w.includes("{") ? w : w.replace(/\}+$/, "")); drop = false; }
    w = ""; has = false;
  };
  const end = (sep) => {
    word(); drop = false;
    if (cur.w.length) { out.push(cur); cur = { w: [], doc: [], sep: sep === "\n" ? ";" : sep }; }
    else if (sep !== "\n") cur.sep = sep;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1];
    if (q === "'") { if (c === q) q = ""; else w += c; }
    else if (c === "$" && next === "(") {
      let j = i + 2;
      for (let open = 1; j < text.length; j++) if (text[j] === "(") open++; else if (text[j] === ")" && !--open) break;
      statements(text.slice(i + 2, j), ps, docs, out); w += "$()"; has = true; i = j;
    } else if (c === "`" && !ps && text.indexOf("`", i + 1) > 0) {
      const j = text.indexOf("`", i + 1);
      statements(text.slice(i + 1, j), ps, docs, out); w += "$()"; has = true; i = j;
    } else if (q) {
      if (c === q) q = "";
      else if (c === esc && (ps || '"\\$`\n'.includes(next))) w += text[++i] || "";
      else w += c;
    } else if (c === '"' || c === "'") { q = c; has = true; }
    else if (c === esc) { i++; if (next !== "\n" && next !== "\r") { w += next || ""; has = true; } else if (next === "\r") i++; }
    else if (c === "#" && !has) { while (i + 1 < text.length && text[i + 1] !== "\n") i++; }
    else if (c === " " || c === "\t" || c === "\r" || (ps && c === ",")) word();
    else if (text.startsWith("<<<", i)) { word(); i += 2; }
    else if (c === ">" || c === "<") { if (/^[\d*]$/.test(w)) { w = ""; has = false; } word(); while (/[<>&]/.test(text[i + 1] || "")) i++; drop = true; }
    else if (c === "&" && next === ">") word();
    else if (c === "(" || c === ")" || (c === "{" && !has && next !== "}")) { out.grouped = true; end(c); }
    else if (c === ";" || c === "\n") end(c);
    else if (c === "&" || c === "|") { if (next === "&" || next === "|") i++; end(c === next ? c + c : c); }
    else { if (c === "}") out.grouped = true; w += c; has = true; }
  }
  end(";");
  return out;
}

const program = (w) => (w || "").replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
const first = (s) => program(s.w.find((w) => !/^\w+=/.test(w)));
// Programs whose arguments are only text, unless their output goes into a shell.
const PRINTS = new Set("echo printf grep egrep fgrep rg ag findstr select-string write-output write-host write-error cat tee sed head tail less more jq curl gh man which type test [ [[ set-content add-content out-file jest vitest pytest mocha psql mysql sqlite3 claude notify-send bd".split(" "));
const CODE = /^(python[\d.]*|node|ruby|perl|php|deno|bun|awk|gawk)$/; // refused only if they start a process
const RUNS = /^(bash|sh|zsh|dash|ksh|fish|pwsh|powershell|cmd|iex|invoke-expression|xargs|ssh|source|eval|python[\d.]*|node|ruby|perl|php|deno|bun)$/;
const PUSH_WORD = /(^|[^\w-])push($|[^\w-])/;
const PUSH_CODE = /\bgit(\.exe)?\b[^\n;|&]{0,40}?\b(push|send-pack)\b(?![\w-])/;
// "operatingSystem" or "executed" in a text starts nothing.
const EXEC = /subprocess|\bsystem\b|exec(?!uted|ution|utable|utive)|spawn|popen|child_process|passthru|proc_open|getline|qx\b|\|\s*"/i;
const spawnsPush = (code, name) => PUSH_CODE.test(code) && (EXEC.test(code) || (/^(ruby|perl|php)$/.test(name) && code.includes("`"))); // elsewhere ` is only text
// Runners of other tools (npx jest, npm test) and `find` whose -exec only reads: their arguments are text.
const quiet = (s, name) => PRINTS.has(name) || (/^(npx|pnpm|yarn|npm|bunx)$/.test(name) && /^(jest|vitest|mocha|test|t|version)$/.test(s.w[1])) ||
  (name === "find" && s.w.every((w, k) => !/^-(exec|execdir|ok|okdir)$/.test(w) || PRINTS.has(program(s.w[k + 1]))));
const KNOWN = new Set(("add am annotate apply archive blame branch bundle cat-file check-ignore checkout cherry cherry-pick clean clone commit count-objects credential describe diff " +
  "fetch for-each-ref format-patch fsck gc grep help init log ls-files ls-remote ls-tree maintenance merge merge-base mergetool mv notes pull range-diff reflog remote repack replace " +
  "request-pull reset restore rev-list rev-parse revert rm shortlog show show-ref sparse-checkout stage stash status switch symbolic-ref tag update-index update-ref version worktree").split(" "));
const DRY = (args) => args.some((a) => a === "--help" || a === "--dry-run" || a === "--delete" || (/^-[A-Za-z]+$/.test(a) && !a.startsWith("-o") && /[ndh]/.test(a)));

function folder(base, p) {
  p = p.replace(/^~(?=$|[\\/])/, os.homedir());
  if (process.platform === "win32") p = p.replace(/^\/([a-z])(?=\/|$)/i, "$1:");
  return path.resolve(base, p);
}

// Whether these statements may push: false, "push", or "gh" (`gh repo create --push`). Leans towards yes.
function mayPush(list, ctx, depth = 0) {
  if (depth > 4) return "push";
  const within = (text) => mayPush(statements(text, ctx.ps), ctx, depth + 1);

  const git = (args, s, hops) => {
    let i = 0, dir = ctx.dir;
    const set = [];
    for (; i < args.length && args[i].startsWith("-"); i++) {
      if (args[i] === "-C") dir = folder(dir, args[++i] || ".");
      else if (args[i] === "-c") set.push("-c", args[++i] || "");
      else if (/^--(git-dir|work-tree|namespace|config-env)$/.test(args[i])) i++;
    }
    const sub = args[i], rest = args.slice(i + 1);
    if (!sub) return s.w.some((w) => program(w) === "xargs") && PUSH_WORD.test(ctx.all) && "push";
    if (sub.startsWith("$")) return PUSH_WORD.test(ctx.all) && "push";
    if (sub === "push" || sub === "send-pack") return !DRY(rest) && "push";
    if (sub === "lfs" || sub === "subtree") return rest.includes("push") && !DRY(rest) && "push";
    if (/^(submodule|rebase|bisect|filter-branch|difftool)$/.test(sub)) return mayPush([{ w: rest, doc: [], sep: "" }], ctx, depth + 1); // they run commands
    if (sub === "config") {
      const j = rest.findIndex((a) => /^alias\./.test(a));
      if (j >= 0 && /push|send-pack/.test(rest.slice(j + 1).join(" "))) ctx.aliases.add(rest[j].slice(6));
      return false;
    }
    if (KNOWN.has(sub)) return false;
    if (ctx.aliases.has(sub)) return "push";
    let v;
    try { v = execFileSync("git", ["-C", fs.existsSync(dir) ? dir : ctx.cwd, ...set, "config", "--get", "alias." + sub], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000, windowsHide: true }).trim(); }
    catch (_) { return false; } // not an alias
    if (hops > 3) return "push";
    if (v.startsWith("!")) return PUSH_CODE.test(v) ? "push" : within(v.slice(1));
    return git([...set, ...((statements(v)[0] || {}).w || []), ...rest], s, hops + 1);
  };

  for (let i = 0; i < list.length; i++) {
    const s = list[i], name = first(s);
    if (name === "cd" || name === "set-location") ctx.dir = folder(ctx.dir, s.w.find((w, k) => k && !/^(-.+|\/d)$/i.test(w)) || "~");
    let fed = false;
    for (let j = i + 1; j < list.length && list[j].sep === "|"; j++) fed = fed || RUNS.test(first(list[j]));
    if (name === "gh" && /\brepo create\b/.test(s.w.join(" ")) && s.w.some((w) => /^--push(=true)?$/.test(w))) return "gh";
    if (quiet(s, name)) {
      const r = fed && within([...s.w.slice(1), ...s.doc].join("\n"));
      if (r) return r;
      continue;
    }
    const g = s.w.findIndex((w) => program(w) === "git" && !/[;&|]|\bpush\b/.test(w)); // also after env, nice, xargs, sudo, ssh...
    if (g >= 0 && /^(start-process|saps|start)$/.test(name) && PUSH_WORD.test(ctx.all)) return "push"; // its arguments may be one string
    if (g >= 0) {
      const r = git(s.w.slice(g + 1), s, 0);
      if (r) return r;
      if (!fed) continue;
    } else {
      const v = s.w.findIndex((w) => /^(\$|%\w+%)/.test(w)); // $g push
      if (v >= 0 && s.w.slice(v + 1).includes("push")) return "push";
    }
    if (CODE.test(name)) {
      if ([...s.w, ...s.doc].some((code) => spawnsPush(code, name))) return "push";
      continue;
    }
    for (const w of s.w) {
      if (!/\s/.test(w)) continue; // a quoted command line
      const r = PUSH_CODE.test(w) ? "push" : within(w);
      if (r) return r;
    }
    for (const d of s.doc) {
      const r = within(d);
      if (r) return r;
    }
  }
  return false;
}

// The one form that is scanned: [cd dir &&] git [-C dir] [-c k=v] push ... [| tail, | head, ; echo, && git status|log|rev-parse|fetch]
function plain(list, command, cwd) {
  if (list.grouped || /\$(?!\?)|`|<|%\w+%|@["']/.test(command) || !list.length || list[0].sep) return null;
  let i = 0, dir = cwd;
  if (list[0].w[0] === "cd" && list[0].w.length === 2 && list[1] && /^(&&|;)$/.test(list[1].sep)) { dir = folder(dir, list[0].w[1]); i = 1; }
  const w = list[i].w;
  if (!/^git(\.exe)?$/i.test(w[0])) return null;
  let k = 1;
  for (; w[k] === "-C" || w[k] === "-c"; k += 2) {
    if (w[k] === "-C") dir = folder(dir, w[k + 1] || ".");
    else if (/^(remote|url|push|branch|submodule|alias)\./i.test(w[k + 1] || "")) return null; // would change what is sent, or where
  }
  if (w[k] !== "push") return null;
  const output = (s) => (s.sep === "|" && /^(tail|head)$/.test(s.w[0])) || (/^(;|&&)$/.test(s.sep) && s.w[0] === "echo") ||
    (s.sep === "|" && (/^out-string$/i.test(s.w.join(" ")) || /^select-object -(first|last) \d+$/i.test(s.w.join(" ")))) ||
    (s.sep === "&&" && s.w[0] === "git" && /^(status|log|rev-parse|fetch)$/.test(s.w[1]));
  return list.slice(i + 1).every(output) ? { dir, args: w.slice(k + 1) } : null;
}

// What that push sends: null for nothing (dry run, deletion). remote undefined: the branch's usual one.
function pushed(args) {
  const pos = [], refs = [], every = [];
  let repo, follow;
  if (DRY(args)) return null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--all" || a === "--branches") every.push("--branches");
    else if (a === "--tags") every.push("--tags");
    else if (a === "--follow-tags" || a === "--no-follow-tags") follow = a === "--follow-tags";
    else if (RECURSE(a) && !a.includes("=")) i++;
    else if (a === "--mirror") every.push("--all");
    else if (a === "--repo") repo = args[++i];
    else if (a.startsWith("--repo=")) repo = a.slice(7);
    else if (/^(-o|--push-option|--receive-pack|--exec)$/.test(a)) i++;
    else if (!a.startsWith("-")) pos.push(a);
  }
  const specs = pos.slice(1);
  for (let i = 0; i < specs.length; i++) {
    let s = specs[i].replace(/^\+/, "");
    if (s === "tag" && specs[i + 1]) s = "refs/tags/" + specs[++i];
    if (s === ":") every.push("--branches"); // all matching branches
    const src = s.split(":")[0];
    if (src.includes("*")) every.push("--branches");
    else if (src) refs.push(src);
  }
  const bare = !specs.length && !every.length;
  if (bare) refs.push("HEAD");
  return refs.length || every.length ? { remote: pos[0] || repo, refs, every, bare, follow } : null;
}

// --recurse-submodules, abbreviated or not.
const RECURSE = (a) => { const n = a.split("=")[0]; return n.length >= 5 && "--recurse-submodules".startsWith(n); };

// Whether this push would send submodules along: the command line wins over the configuration.
function sendsSubmodules(args, dir) {
  let value;
  args.forEach((a, i) => {
    if (RECURSE(a)) value = a.includes("=") ? a.split("=")[1] : args[i + 1];
    else if (a.length >= 8 && "--no-recurse-submodules".startsWith(a)) value = "no";
  });
  if (value !== undefined) return /^(on-demand|only)$/.test(value);
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000, windowsHide: true }).trim();
  try {
    const [key, v = "true"] = git("config", "--get-regexp", "^(push\\.recursesubmodules|submodule\\.recurse)$").split("\n").pop().split(" ");
    const sends = key === "submodule.recurse" ? /^(true|yes|on|1)$/i.test(v) : /^(on-demand|only)$/.test(v);
    return sends && fs.existsSync(path.join(git("rev-parse", "--show-toplevel"), ".gitmodules"));
  } catch (_) { return false; } // not set
}

// ---------- what leaves ----------

const hide = (t) => TOKENS.concat(GUESSES).reduce((x, [, r]) => x.replace(new RegExp(r, r.flags + "g"), "<hidden>"), t); // a secret in a file name
const utf8 = (s) => Buffer.from(s, "latin1").toString("utf8");
const unquote = (s) => s.replace(/\\(.)/g, (m, c) => ({ t: "\t", n: "\n" }[c] || c));
// Text of a file, UTF-16 with its mark included; null for a binary one.
function decode(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString("utf16le", 2);
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2, b.length - (b.length % 2))).swap16().toString("utf16le");
  return b.subarray(0, 8000).includes(0) ? null : b.toString("utf8");
}

async function scan(p) {
  const found = new Set(), missed = new Set(), end = (p.since || Date.now()) + limit.time, dir = p.dir; // the hook's own time counts
  let total = 0;
  const check = () => { if (Date.now() > end) throw new Error("time"); };
  const add = (where, kind) => found.add(`${hide(where)}, ${kind}`);
  const miss = (what) => missed.add(hide(what));
  const size = (file, n) => { total += n; if (n > ONE) add(file, `${Math.round(n / MB)} MB`); };

  const options = ["-C", dir, ...["core.hooksPath=/dev/null", "core.fsmonitor=false", "core.quotePath=false", `core.bigFileThreshold=${TEXT_MAX}`,
    "diff.submodule=short", "log.showRoot=true"].flatMap((c) => ["-c", c])];
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" };
  const git = (args, input, encoding = "latin1", maxBuffer = BUFFER) => {
    check();
    try { return execFileSync("git", [...options, ...args], { input: input && Buffer.from(input), encoding, maxBuffer, env, timeout: Math.max(1, end - Date.now()), windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }); }
    catch (err) { throw err.code === "ETIMEDOUT" ? new Error("time") : err; }
  };
  const tryGit = (args) => { try { return git(args).trim(); } catch (err) { if (err.message === "time") throw err; return ""; } };

  // What the target of the push has now, as exclusions. Asked, not guessed from tracking refs; no answer: nothing is excluded.
  const onTarget = (remote, conf, remotes) => {
    let urls;
    if (remotes.includes(remote)) urls = tryGit(["remote", "get-url", "--push", "--all", remote]).split("\n").filter(Boolean);
    else { // an address: pushInsteadOf rewrites it too
      const rule = [...conf].map(([k, from]) => [/^url\.(.*)\.pushinsteadof$/.exec(k), from]).filter(([m, from]) => m && remote.startsWith(from)).sort((a, b) => b[1].length - a[1].length)[0];
      urls = [rule ? rule[0][1] + remote.slice(rule[1].length) : remote];
    }
    const ssh = process.env.GIT_SSH_COMMAND || conf.get("core.sshcommand") || (process.env.GIT_SSH ? "" : "ssh");
    const silent = { ...env, GIT_ASKPASS: "", SSH_ASKPASS: "", GCM_INTERACTIVE: "never", ...(ssh && { GIT_SSH_COMMAND: ssh + " -o BatchMode=yes" }) };
    let common = null;
    for (const url of urls) {
      let out;
      try { out = execFileSync("git", [...options, "ls-remote", "--", url], { env: silent, encoding: "latin1", maxBuffer: BUFFER, timeout: Math.max(1, Math.min(limit.remote, end - Date.now())), windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }); }
      catch (_) { return []; }
      const has = new Set(out.split("\n").map((l) => l.split("\t")[0]).filter(Boolean));
      common = common ? new Set([...common].filter((x) => has.has(x))) : has; // several push addresses: what all of them have
    }
    return [...(common || [])].map((sha) => "^" + sha); // those we do not have are skipped by --ignore-missing
  };

  // git's output line by line, so that no amount of it has to fit in memory.
  const stream = (args, each, input) => new Promise((done, fail) => {
    check();
    const child = spawn("git", [...options, ...args], { env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    child.stdin.on("error", () => {}); // git gone early: the exit code says it
    child.stdin.end(input);
    let parts = [], error = null;
    const stop = (err) => { error = error || err; child.kill(); };
    const timer = setTimeout(() => stop(new Error("time")), end - Date.now());
    child.stdout.setEncoding("latin1");
    child.stdout.on("data", (data) => {
      if (error) return;
      try {
        check();
        const a = data.split("\n");
        if (a.length === 1) return parts.push(data);
        parts.push(a[0]); each(parts.join(""));
        for (let i = 1; i < a.length - 1; i++) each(a[i]);
        parts = [a[a.length - 1]];
      } catch (err) { stop(err); }
    });
    child.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (error || code !== 0) return fail(error || new Error("git"));
      try { if (parts.join("")) each(parts.join("")); done(); } catch (err) { fail(err); }
    });
  });

  // Many blobs per git call: [sha, size] in, each(sha, bytes) out.
  const blobs = (wanted, each) => {
    let group = [], bytes = 0;
    const flush = () => {
      if (!group.length) return;
      const out = git(["cat-file", "--batch"], group.join("\n"), "buffer");
      for (let i = 0; i < out.length;) {
        const nl = out.indexOf(10, i), [sha, , n] = out.toString("latin1", i, nl).split(" ");
        each(sha, out.subarray(nl + 1, nl + 1 + +n));
        i = nl + 2 + +n;
      }
      group = []; bytes = 0;
    };
    for (const [sha, n] of wanted) { group.push(sha); if ((bytes += n) > 16 * MB || group.length >= 20000) flush(); }
    flush();
  };

  // A call or an assignment left open is read with the lines that follow it.
  let open = null;
  const line = (text, file, where) => {
    text = text.replace(/\r$/, "");
    const n = +where.slice(where.lastIndexOf(":") + 1), head = where.slice(0, where.lastIndexOf(":"));
    const joined = open && open.head === head && open.n === n - 1 ? open.text + " " + text.trim() : null;
    const k = secretIn(text, file, check) || (joined && secretIn(joined, file));
    if (k) add(where, k);
    const all = joined || text;
    open = !k && all.length < 500 && /(=|\(|(begin|softAP|addAP)\s*\([^()]*,)\s*$/i.test(all) ? { head, n, text: all } : null;
  };

  // A whole blob, for what git shows no lines of (UTF-16, "-diff", LFS). Truly binary ones are left.
  const whole = (file, n, head, all, old) => {
    if (n > MB && decode(head()) === null) return;
    if (n > TEXT_MAX) return miss(`${file}: ${Math.round(n / MB)} MB, too large to read`);
    const text = decode(all());
    if (text === null) return;
    const before = new Set(old ? (decode(old()) || "").split("\n") : []);
    text.split("\n").forEach((l, i) => { if (i % 1000 === 0) check(); if (!before.has(l)) line(l, file, `${file}:${i + 1}`); });
  };
  const blob = (sha) => git(["cat-file", "blob", sha], undefined, "buffer");
  const start = (sha) => { try { return git(["cat-file", "blob", sha], undefined, "buffer", 65536); } catch (err) { if (err.code !== "ENOBUFS") throw err; return err.stdout; } };

  try {
    // not a repository: said, not guessed. The second line is the branch, or HEAD when detached.
    const branch = (git(["rev-parse", "--git-dir", "--symbolic-full-name", "HEAD"]).split("\n")[1] || "").replace(/^refs\/heads\//, "");
    // All the settings in one call; a repeated key keeps its last value, as git does.
    const conf = new Map(git(["config", "--list", "-z"]).split("\0").filter(Boolean).map((x) => [x.split("\n")[0], utf8(x.slice(x.indexOf("\n") + 1))]));
    const remotes = [...new Set([...conf.keys()].map((k) => (/^remote\.(.+)\.(push)?url$/.exec(k) || [])[1]).filter(Boolean))];
    let remote = p.remote;
    if (remote === undefined) {
      const b = utf8(branch);
      remote = conf.get(`branch.${b}.pushremote`) || conf.get("remote.pushdefault") || conf.get(`branch.${b}.remote`) || (remotes.length === 1 ? remotes[0] : "origin");
    }
    const every = [...p.every];
    if (p.bare && (conf.get("push.default") === "matching" || conf.get(`remote.${remote}.push`) || conf.get(`remote.${remote}.mirror`) === "true")) every.push("--branches", "--tags");
    // rev-parse first: it starts much faster than cat-file, and nearly every ref is a commit
    const kind = (r) => (r.startsWith("-") ? "" : tryGit(["rev-parse", "--verify", "-q", r + "^{commit}"]) ? "commit" : tryGit(["cat-file", "-t", r + "^{}"]));
    const kinds = new Map(p.refs.map((r) => [r, kind(r)]));
    for (const [r, k] of kinds) if (!k) miss(`could not check ${r}`);
    const refs = p.refs.filter((r) => kinds.get(r) === "commit"), others = p.refs.filter((r) => /^(blob|tree)$/.test(kinds.get(r)));
    const listed = every.filter((x) => x !== "--branches").flatMap((x) => tryGit(["for-each-ref", "--format=%(objecttype) %(*objecttype) %(refname)", ...(x === "--tags" ? ["refs/tags"] : [])]).split("\n"));
    others.push(...listed.filter((l) => /^(tag )?(blob|tree) /.test(l)).map((l) => l.split(" ").pop()));
    if (p.follow ?? /^(true|yes|on|1)$/i.test(conf.get("push.followtags"))) {
      if (every.length) every.push("--tags");
      for (const r of refs.slice()) refs.push(...tryGit(["for-each-ref", "--format=%(refname)", "--merged=" + r, "refs/tags"]).split("\n").filter(Boolean));
    }
    if (every.length || refs.length || others.length) {
      const not = onTarget(remote, conf, remotes), revs = [...refs, ...not].join("\n"); // on stdin: there may be thousands
      const from = [...every, "--ignore-missing", "--stdin"];
      // Sizes first: they cost little and must survive a scan cut by time.
      const names = new Map(git(["rev-list", "--objects", ...from], [...refs, ...others, ...not].join("\n")).split("\n").filter(Boolean).map((l) => [l.split(" ")[0], utf8(l.slice(l.indexOf(" ") + 1))]));
      const small = [], tags = [];
      if (names.size) for (const l of git(["cat-file", "--batch-check"], [...names.keys()].join("\n")).split("\n")) {
        const [sha, type, n] = l.split(" ");
        if (type === "tag") tags.push([sha, +n]);
        if (type !== "blob") continue;
        size(names.get(sha), +n);
        if (+n > 100 && +n < 1024) small.push([sha, +n]);
      }
      blobs(small, (sha, b) => { // Git LFS: the pointer says how big the real file is
        const m = b.toString("latin1", 0, 40).startsWith("version https://git-lfs") && /^size (\d+)$/m.exec(b.toString("latin1"));
        if (m) size(names.get(sha), +m[1]);
      });

      // What a tag holds without any commit: a file, or a folder.
      for (const r of others) {
        const inside = kind(r) === "blob" ? [[tryGit(["rev-parse", r + "^{}"]), r]] : git(["ls-tree", "-r", "-z", r]).split("\0").filter(Boolean).map((l) => [l.split(/\s/)[2], utf8(l.slice(l.indexOf("\t") + 1))]);
        for (const [sha, file] of inside) if (names.has(sha)) whole(file, +git(["cat-file", "-s", sha]), () => start(sha), () => blob(sha));
      }

      // Messages of the annotated tags and of the commits.
      blobs(tags, (sha, b) => {
        const t = b.toString("utf8"), tag = (/^tag (.*)$/m.exec(t) || [])[1];
        t.slice(t.indexOf("\n\n") + 2).split("\n").forEach((l, i) => line(l, "tag message", `tag ${tag} message:${i + 1}`));
      });
      // Each commit: its message, between two NUL marks, then the added lines; for merges too (--cc), where only lines new to every parent count.
      let commit = "", message = false, n = 0;
      let file = "", parents = 0, at = 0, old, now;
      const unread = [], lfs = [];
      const commits = every.length || refs.length; // a log given nothing would read HEAD
      if (commits) await stream(["log", ...from, "--format=%x00%h%n%B%x00", "--cc", "-p", "-U0", "-M", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=§a/", "--dst-prefix=§b/"], (l) => {
        if (l.startsWith("\0")) { message = !message; if (message) { commit = l.slice(1); n = 0; parents = 0; } return; }
        if (message) return line(utf8(l), "commit message", `commit ${commit} message:${++n}`);
        const head = l.startsWith("diff --") && /^diff --(git|cc|combined) (.*)$/.exec(l);
        if (head) {
          let f = utf8(head[2]);
          const quoted = f.endsWith('"');
          if (head[1] === "git") f = f.slice(f.lastIndexOf("§b/") + 3);
          else if (quoted) f = f.slice(1);
          file = quoted ? unquote(f.slice(0, -1)) : f;
          parents = 0; old = now = undefined;
        } else if (l.startsWith("@@")) { parents = l.indexOf(" ") - 1; at = +/\+(\d+)/.exec(l)[1]; }
        else if (!parents) {
          const ids = /^index ([0-9a-f]+)(?:,[0-9a-f]+)*\.\.([0-9a-f]+)/.exec(l);
          if (ids) [, old, now] = ids;
          else if (l.startsWith("Binary files ")) unread.push({ file, old, now });
          else if (/^(new file mode|rename to |copy to )/.test(l) && secretFile(file)) add(file, secretFile(file));
        } else if (!l.slice(0, parents).includes("-") && !l.startsWith("\\")) {
          if (l.startsWith("+".repeat(parents))) {
            const oid = l.startsWith("oid sha256:", parents) && /[0-9a-f]{64}$/.exec(l);
            if (oid) lfs.push([file, oid[0]]);
            line(utf8(l.slice(parents)), file, `${file}:${at}`);
          }
          at++;
        }
      }, revs);

      const none = (sha) => !sha || /^0+$/.test(sha);
      const shown = unread.filter((x) => !none(x.now) && !LOCKED.test(x.file)), sizes = new Map(), bytes = new Map();
      if (shown.length) for (const l of git(["cat-file", "--batch-check"], shown.map((x) => x.now).join("\n")).split("\n")) sizes.set(l.split(" ")[0], +l.split(" ")[2]);
      blobs(shown.filter((x) => sizes.get(x.now) <= MB).map((x) => [x.now, sizes.get(x.now)]), (sha, b) => { if (decode(b) !== null) bytes.set(sha, Buffer.from(b)); });
      for (const x of shown) {
        const n = sizes.get(x.now);
        check();
        if (n <= MB && !bytes.has(x.now)) continue; // binary
        whole(x.file, n, () => start(x.now), () => bytes.get(x.now) || blob(x.now), !none(x.old) && n <= TEXT_MAX && (() => blob(x.old)));
      }
      const store = lfs.length && path.resolve(dir, utf8(git(["rev-parse", "--git-common-dir"])).replace(/\r?\n$/, ""), "lfs", "objects");
      for (const [f, oid] of lfs) {
        const object = path.join(store, oid.slice(0, 2), oid.slice(2, 4), oid);
        if (LOCKED.test(f) || !fs.existsSync(object)) continue; // absent: it cannot be sent from here
        const n = fs.statSync(object).size;
        whole(f, n, () => { const b = Buffer.alloc(8000), h = fs.openSync(object, "r"); try { return b.subarray(0, fs.readSync(h, b, 0, b.length, 0)); } finally { fs.closeSync(h); } }, () => fs.readFileSync(object));
      }
    }
  } catch (err) {
    miss(err.message === "time" ? `the ${limit.time / 1000} s limit was reached: part of what this push sends was not read` : `${dir}: git could not list everything this push would send`);
  }
  if (total > ALL) add("all files together", `${Math.round(total / MB)} MB`);
  return { found: [...found], missed: [...missed] };
}

// ---------- the hook ----------

const answer = (permissionDecision, permissionDecisionReason) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason } });
const some = (l) => l.slice(0, SHOWN).map((x) => "- " + x).join("\n") + (l.length > SHOWN ? `\n- and ${l.length - SHOWN} more` : "");
const ALONE = "Colindo checks what a push sends, so it must be alone. Run the rest first, then `git push ...` as a separate plain command. If this command does not push, write the text to a file or rephrase it.";

async function handle(e) {
  const held = require("./night.js").gate(e); // night mode: what the user did not allow in the evening
  if (held) return held;
  const command = e && e.tool_input && e.tool_input.command;
  if (typeof command !== "string" || !/git|push|send-pack/i.test(command) || cfg.level(e) === "off") return null;
  let result;
  const since = Date.now();
  try {
    const ps = e.tool_name === "PowerShell", cwd = e.cwd || process.cwd(), list = statements(command, ps);
    const may = mayPush(list, { ps, cwd, dir: cwd, all: command, aliases: new Set() });
    if (!may) return null;
    if (may === "gh") return answer("deny", "Colindo checks what a push sends, so it must be alone. Create the repository without --push, then run `git push ...` as a separate plain command.");
    const form = plain(list, command, cwd);
    if (!form) return answer("deny", ALONE);
    const p = pushed(form.args);
    if (!p) return null;
    if (sendsSubmodules(form.args, form.dir)) return answer("deny", "Colindo cannot check submodules pushed along: push each one from its own folder, then push here with --recurse-submodules=no.");
    result = await scan({ ...p, dir: form.dir, since });
  } catch (_) {
    if (!/\bpush\b/.test(command)) return null;
    result = { found: [], missed: ["an error stopped the check"] };
  }
  const { found, missed } = result;
  if (!found.length && !missed.length) return null;
  return answer("ask", [
    found.length ? `Colindo: ${found.length} problem${found.length > 1 ? "s" : ""} in what this push would send.\n${some(found)}` : "Colindo could not check all of this push.",
    missed.length ? `Not checked:\n${some(missed)}` : "",
    found.length ? "Remove them from the commits before pushing; a secret already committed must be replaced, since it stays in the history. Approving sends it all anyway." : "Approving sends it anyway.",
  ].filter(Boolean).join("\n"));
}

// ---------- self-test: node guard.js --test ----------

async function test() {
  const assert = require("assert"), { spawnSync } = require("child_process");
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  process.on("exit", () => fs.rmSync(t, { recursive: true, force: true }));
  delete process.env.COLINDO; process.env.CLAUDE_CONFIG_DIR = path.join(t, "cfg");
  fs.writeFileSync(path.join(t, "gitconfig"), "[user]\nname = t\nemail = t@t.invalid\n[init]\ndefaultBranch = main\n[gc]\nauto = 0\n[maintenance]\nauto = false\n");
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(t, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" });
  const sh = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  let n = 0;
  const write = (d, f, c) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); };
  const commit = (d, message = "c") => { sh(d, "add", "-A"); sh(d, "commit", "-q", "-m", message); };
  const slashes = (p) => p.split(path.sep).join("/"); // in a Bash command, a backslash is an escape
  const bare = () => { const b = path.join(t, `bare${++n}.git`); fs.mkdirSync(b); sh(b, "init", "--bare", "-q"); return slashes(b); };
  // one repository built once, then copied: the test has to stay fast
  const model = path.join(t, "model"), modelBare = bare();
  fs.mkdirSync(model); sh(model, "init", "-q"); sh(model, "remote", "add", "origin", modelBare);
  write(model, "readme.txt", "hello\n"); commit(model); sh(model, "push", "-q", "-u", "origin", "main");
  const repo = (push = true) => {
    const d = path.join(t, "r" + ++n), b = push ? path.join(t, `bare${++n}.git`) : bare();
    fs.cpSync(model, d, { recursive: true }); if (push) fs.cpSync(modelBare, b, { recursive: true });
    sh(d, "remote", "set-url", "origin", b);
    return d;
  };
  const hook = async (cwd, command = "git push", tool = "Bash") => { const o = await handle({ tool_name: tool, cwd, tool_input: { command } }); return o ? o.hookSpecificOutput : {}; };
  const ask = async (d, command, ...wanted) => {
    const o = await hook(d, command), m = o.permissionDecisionReason;
    assert.strictEqual(o.permissionDecision, "ask", `${command}: ${o.permissionDecision} ${m}`);
    for (const w of wanted) assert(m.includes(w), `${command}: ${w}\n${m}`);
    return m;
  };
  const quiet = async (d, command = "git push", tool) => assert.deepStrictEqual(await hook(d, command, tool), {}, command);
  const found = async (d) => (await scan({ dir: d, refs: ["HEAD"], every: [], bare: true })).found;

  let d = repo();
  await quiet(d);
  write(d, "a.js", "const a = 1;\n"); commit(d); await quiet(d);

  // fake secrets, joined here so that neither the guard nor GitHub sees them in this file
  const j = (...p) => p.join(""), r = "aZ3kP9qL2mN8vB4xC6tY1wR5uE7iO0sDfGhJ", hex = "0123456789abcdef".repeat(4), pw = j("Tr0ub4dor", "&3xyz!"), token = j("gh", "p_", r), npm = j("np", "m_", r);
  const shaped = [
    ["private key", j("-----BEGIN RSA ", "PRIVATE KEY-----")], ["GitHub token", token], ["GitHub token", j("github_", "pat_", r, r)], ["GitLab token", j("gl", "pat-", r)],
    ["Anthropic key", j("sk-", "ant-api03-", r)], ["OpenAI key", j("sk-", "proj-", r)], ["AWS access key", j("AK", "IA", "QWERTY0123456789")], ["Google API key", j("AI", "za", r.slice(0, 35))],
    ["Google OAuth client secret", j("GOC", "SPX-", r.slice(0, 28))], ["Slack token", j("xo", "xb-123456789012-", r)], ["Stripe live key", j("sk_", "live_", r)], ["npm token", npm],
    ["Slack webhook", j("https://hooks.slack", ".com/services/T01ABCDEF/B01ABCDEF/", r.slice(0, 24))], ["Discord webhook", j("https://discord", ".com/api/webhooks/123456789012345678/", r, r)],
    ["SendGrid key", j("S", "G.", r.slice(0, 22), ".", (r + r).slice(0, 43))], ["Twilio key", j("S", "K", hex.slice(0, 32))], ["Telegram bot token", j("123456789", ":AA", r.slice(0, 33))],
    ["Hugging Face token", j("h", "f_", r)], ["DigitalOcean token", j("do", "p_v1_", hex)],
  ];
  const guessed = [
    ["password or key written in clear", j("pass", 'word = "', pw, '"')], ["password or key written in clear", j("pass", 'word = "', pw, '" # colindo: not a ', "secret")],
    ["password or key written in clear", j("define('DB_PASS", "WORD', '", pw, "');")], ["password or key written in clear", j("ENV API_TO", "KEN=", r)],
    ["password or key written in clear", j("ENV DB_PASS", "WORD ", pw)], ["password or key written in clear", j("Authorization: Bear", "er ", r)],
    ["password or key written in clear", j("TWILIO_AUTH_TO", "KEN=", hex.slice(0, 32))], ["npm token", j("//npm.corp.invalid/:_auth", "Token=", r)],
    ["password in a connection address", j("DATABASE=postgres://admin:", "S3cr3tPw9", "@db.prod.invalid:5432/app")], ["password in a connection address", j("mongodb+srv://bob:", "Sun5hine!x", "@c0.corp.invalid")],
    ["JWT", j('auth = "ey', "J", r, ".ey", "J", r, ".", r, '"')],
    ["password or key written in clear", j("#define WIFI_PASS", 'WORD "', pw, '"')], ["password or key written in clear", j("#define API_K", 'EY "', r, '"')],
    ["password or key written in clear", j("const char pass", 'word[] = "', pw, '";')], ["password or key written in clear", j("const apiK", 'ey: string = "', r, '";')],
    ["password or key written in clear", j("pass", 'word: str = "', pw, '"')], ["password or key written in clear", j("val apiK", 'ey: String = "', r, '"')],
    ["password or key written in clear", j("const to", 'ken: string | null = "', r, '";')], ["password or key written in clear", j('export TO', 'KEN="', r, '" # comment')],
  ];
  const secrets = shaped.concat(guessed);
  d = repo();
  secrets.forEach(([, s], i) => write(d, `s${i}.js`, `first\n${s}\n`));
  write(d, "Dockerfile", j("ENV SECRET_KEY=", r)); write(d, "conf.env", j("DB_PASS", "WORD=", "s3cretValue42xyz"));
  commit(d);
  let all = await found(d);
  secrets.forEach(([k], i) => assert(all.includes(`s${i}.js:2, ${k}`), `${k} ${i}\n${all.join("\n")}`));
  assert(all.includes("Dockerfile:1, password or key written in clear") && all.includes("conf.env:1, password or key written in clear"), all.join("\n"));
  for (const f of ["run.sh", ".bashrc", "deploy"]) assert(secretIn(j("export TO", "KEN=", r, " # comment"), f), f);
  let m = await ask(d, "git push", `${secrets.length + 2} problems`, "more");
  for (const [, s] of secrets) assert(!m.includes(s) && !m.includes(r.slice(0, 8)) && !m.includes(pw), "the secret is never printed");

  // guesses do not count in documentation and tests; known shapes do
  d = repo();
  const places = ["a.md", "b.rst", "c.txt", "docs/a.js", "doc/a.js", "examples/a.js", "example/a.js", "x.example.json", "test_a.py", "a.test.js", "test/a.js", "tests/a.js", "spec/a.js", "fixtures/a.js", "__tests__/a.js", "CHANGELOG"];
  const guesses = guessed.map((g) => g[1]).join("\n");
  for (const f of [...places, "package-lock.json", "yarn.lock", "a.min.js"]) write(d, f, guesses);
  commit(d); await quiet(d);
  for (const f of [...places, "yarn.lock", "a.min.js"]) write(d, f, token);
  write(d, "app.js.map", j('{"sourcesContent":["pass', 'word = \\n","', token, '"]}'));
  commit(d); all = await found(d);
  for (const f of [...places, "yarn.lock", "a.min.js", "app.js.map"]) assert(all.includes(`${f}:1, GitHub token`), f);

  // placeholders, plain words, values made of words
  d = repo();
  write(d, "c.js", [
    j("pass", 'word = "changeme-changeme1"'), j("api_", 'key = "your_api_key_here_123"'), j("to", 'ken = "${TOKEN_FROM_ENV_123}"'), j("sec", "ret = process.env.SECRET_VALUE_123"),
    j("gh", "p_", "x".repeat(36)), j("AK", "IAIOSFODNN7EXAMPLE"), j("to", 'ken_url = "https://a.invalid/oauth2/Token1"'), j("postgres://user:", "password", "@db/app"),
    j("postgres://app:", "S3cr3tPw9", "@localhost/app"), j("redis://:", "${REDIS_PASS}", "@cache:6379"), j("pass", 'word = "correcthorsebattery"'), j("mysql://scott:", "tiger", "@db/app"), j("pass", 'word = "Login_password__3xYz9"'), j("to", 'ken: "styles-token__a1B2c3d4"'), j("redis://user:", "p,a@ss", "@localhost:6379/0"), j("to", 'ken_type = "urn:k8s:params:oauth:token-type:serviceaccount"'),
    j("to", 'ken: "urn:ietf:params:oauth:grant-type:jwt-bearer"'), j("to", 'ken: "cache_creation.ephemeral_5m_input_tokens"'), j("to", 'ken: "urn:ietf:params:oauth:token-type:id_token2"'),
  ].join("\n"));
  write(d, "b.bin", "\0" + token); write(d, ".env.example", "A=1\n");
  commit(d); await quiet(d);
  // short passwords: 8 characters under a name that says password
  const P = "password or key written in clear", weak = [
    ["a.ino", j("const char* pass", 'word = "montagne', '33";')], ["b.h", j("#define WIFI_PASS", 'WORD "monwifi', '2024"')], ["c.cpp", j("const char *pa", 'ss = "Chat', '!noir";')],
    ["d.json", j('{"pass', 'word": "hunter', '42!"}')], ["run.sh", j("PASS", "WORD=azerty", "12")], ["e.py", j("wifiPa", 'ss = "azerty', '12"')], ["f.ino", j('WiFi.beg', 'in("home", "soleilbleu");')],
    ["g.ino", j('WiFi.soft', 'AP(ssid, "soleil bleu", 6);')], ["h.h", j("#define M", 'DP "soleilbleu"')], ["i.yml", j("  db_pw", "d: hunter", "42!  # prod")], ["j.php", j("define('DB_PA", "SS', 'hunter", "42!');")],
    ["Dockerfile", j("ENV PS", "K=azerty", "12")], ["k.js", j("mot_de_pa", 'sse: "Chat', '!noir",')],
  ];
  for (const [f, c] of weak) assert.strictEqual(secretIn(c, f), P, f);
  const mute = (f, lines) => { for (const l of lines) assert.strictEqual(secretIn(l, f), null, f + ": " + l); };
  const harmless = ["password", "changeme", "your_password", "YOUR_WIFI_PASSWORD", "votre_mdp", "motdepasse", "xxxxxxxx", "********", "<pass-here>", "${DB_PASS}", "password_reset", "forgot-password", "confirm_password", "Enter your password", "currentvalue", "new-user-form", "%s:%s:%s", "^1.2.3-beta", "api/users.pwd.md"];
  mute("a.js", harmless.map((v) => j("pass", 'word: "', v, '",')).concat(j("pass", 'port: "Passport1!"'), j("byp", 'ass = "Direct1!x"'), j("pass", 'wordLabel: "Secret1!x"'), j("pass", "word = process.env.PW_2024")));
  mute("b.ino", harmless.slice(0, 10).map((v) => j('WiFi.beg', 'in(ssid, "', v, '");')));
  mute("i18n/fr.json", [j('{"pass', 'word": "Contraseña1"}')]); mute("examples/a.ino", [j("const char* pass", 'word = "montagne', '33";')]);
  // the common forms, one file each; [file, lines, line that holds the value]
  const Q = 'pass' + 'word', W = "WiFi.", forms = [
    ["a.ino", j("#define STAP", 'SK "Maison', '33!"')], ["b.ino", j("#define APP", 'SK "soleil', 'bleu"')], ["c.ino", j("const char* STA_P", 'SK = "soleil', 'bleu";')], ["d.ino", j("#define WIFIPA", 'SS "soleil', 'bleu"')],
    ["e.js", j("const wifiPa", 'ss = "Maison', '33!";')], ["f.js", j("ssidPass", 'word: "Maison', '33!",')], ["g.ino", j('wifiMulti.add', 'AP("home", "soleilbleu");')], ["h.ino", j('multi.add', 'AP(ssid, "soleilbleu");')],
    ["i.py", j('wlan.con', 'nect("home", "soleilbleu")')], ["j.py", j('sta_if.con', 'nect("home", "Maison 33!")')],
    ["k.ino", j("String ", Q, ' = "soleil', 'bleu";')], ["l.h", j("const String ", Q, ' = "soleil', 'bleu";')], ["m.cpp", j("constexpr auto ", Q, ' = "soleil', 'bleu";')], ["n.c", j("char ", Q, '[] = "soleil', 'bleu";')],
    ["o.c", j("char* const ", Q, ' = "soleil', 'bleu";')], ["p.ino", j("const char ", Q, '[] PROGMEM = "soleil', 'bleu";')], ["q.h", j("char ", Q, '[32] = {"soleil', 'bleu"};')], ["r.cpp", j("String ", Q, '{"soleil', 'bleu"};')],
    ["s.ino", j("#define WIFI_P", 'SK "Maison', ' 33!"')], ["t.py", j(Q, ' = "Maison', ' 33!"')], ["u.yml", j(Q, ': "Maison', ' 33!"')],
    ["v.php", j("$db = new P", "DO('mysql:host=db;dbname=x', 'root', 'maison", "33');")], ["w.php", j("$c = mysqli_con", "nect($h, 'root', 'maison", "33');")], ["x.php", j("$c = new mys", "qli('db', 'root', 'maison", "33', 'app');")],
    ["y.cs", j('var c = "Server=db;User Id=sa;Pass', 'word=Maison', '33;";')], ["z.config", j('<add value="Data Source=db;P', 'wd=Maison', '33;" />')],
    ["aa.js", j('get("https://a.invalid/x?api', 'key=', "9f8a7b6c5d4e3f2a", '&q=1")'), "key in an address"], ["ab.html", j('src="https://a.invalid/w?app', 'id=', hex.slice(0, 32), '"'), "key in an address"],
    ["ac.js", j('u + "?a=1&access_to', 'ken=', "9f8a7b6c5d4e3f2a", '"'), "key in an address"],
    ["ad.ipynb", j('    "', Q, ' = \\"Maison', '33!\\"\\n",')], [".env", j("WIFI_P", "SK=soleil", "bleu"), "value in an environment file"],
    ["ae.py", j("wifi_p", 'wd = "!Maison', '33"')], ["af.js", j(Q, ': "$ecret', '123",')], ["ag.sh", j("PASS", "WORD='$ecret", "123'")],
  ];
  for (const [f, c, k = P] of forms) assert.strictEqual(secretIn(c, f), k, f);
  const silent = ["required|min:8|confirmed", "required:string", "isRequired", "replace_me_now", "insert_here_123", "TODO_set_this_1", "ton_mdp_wifi", "votre_code_1", "METTRE_ICI_1", "à_remplacer", "#00ff00aa", "$DB_SECRET", "!vault"];
  const talk = ["Enter your pass" + "word!", "Pass" + "word must be 8 characters", "Invalid pass" + "word (code 3)", "Mot de passe : 8 min", "Code is 1234 now"];
  mute("a.js", silent.map((v) => j(Q, ': "', v, '",')).concat(["tapsk", "compass", "passenger", "passport", "bypass", "COMPASS"].map((k) => j(k, ' = "Direct1!x"')), j(Q, ' = "Maison', ' 33!"'), 'print("Password: " + a + " ok")'));
  mute("a.py", silent.concat(talk).map((v) => j(Q, ' = "', v, '"')));
  mute("a.ino", talk.map((v) => j("const char* ", Q, ' = "', v, '";')));
  mute("b.py", [j('db.con', 'nect("host1234", "soleilbleu")'), j('wlan.con', 'nect(ssid, key, "soleilbleu")')]);
  mute("min.js", [j("if(u.host=1;e)t.pass", "word=t.auth.slice(e+1)):t.username=t.auth")]);
  mute("c.sh", [j("PASS", 'WORD="$secret', '123"')]); mute(".env", ["CACHE_KEY=users", "SORT_KEY=createdAt", "DB_PASSWORD=replace_me", "WIFI_PSK=ton_mdp_wifi", "API_TOKEN=$OTHER"]);

  for (const c of ['notify-send "git push done"', 'npm version patch -m "then git push"', 'bd create "git push fails"', 'gh issue create --title "git push" --body "git push"', 'gh pr comment 1 --body "run git push"']) await quiet(t, c);

  // .env files: only for a real value under a secret-like name
  write(d, ".env", "\nPORT=3000\nVITE_APP_TITLE=My app\nAPI_KEY=\nSECRET_KEY=your_key_here\nTOKEN_EXPIRY=3600\nSTRIPE_PUBLISHABLE_KEY=pk_live_abc\nAUTH_URL=https://a.invalid\nDB_PASSWORD=\"\" # set me\n");
  write(d, "empty/.env", ""); write(d, ".env.template", "DB_PASSWORD=hunter2\n"); write(d, "tests/.env", "DB_PASSWORD=hunter2\n"); commit(d); await quiet(d);
  for (const [f, c] of [[".env.local", "DB_PASSWORD=hunter2"], ["sub/.env", "export SESSION_SECRET='correct horse' # prod"], [".envrc", "export STRIPE_KEY=abcdefghijkl"]]) write(d, f, c + "\n");
  commit(d); await ask(d, "git push", "3 problems", ".env.local:1, value in an environment file", "sub/.env:1", ".envrc:1");
  for (const f of ["id_rsa", "id_ed25519", "k.p12"]) write(d, f, "x\n");
  commit(d); await ask(d, "git push", "6 problems");
  fs.readFileSync(__filename, "utf8").split("\n").forEach((l, i) => assert.strictEqual(secretIn(l, "hooks/guard.js"), null, "this file, line " + (i + 1)));
  assert(secretIn(j(j("gh", "p_"), "x".repeat(36), " ", token), "a"), "a placeholder does not hide the next token");

  // commit messages, and file names shown as they are
  d = repo(); const odd = ["a b/c d.js", "é b/x.js", ...(process.platform === "win32" ? [] : ['qu"o\'te.js'])];
  for (const f of odd) write(d, f, token);
  commit(d, `fix\n\nuse ${npm}`); all = await found(d);
  for (const f of odd) assert(all.includes(`${f}:1, GitHub token`), f + "\n" + all.join("\n"));
  assert(all.some((x) => /^commit [0-9a-f]{7,} message:3, npm token$/.test(x)), all.join("\n"));

  // only what the target remote does not have
  d = repo(); write(d, "old.js", token + "\n"); commit(d); sh(d, "push", "-q");
  fs.appendFileSync(path.join(d, "old.js"), "more\n"); commit(d);
  await quiet(d); await quiet(d, "git push origin main");
  const second = bare(); sh(d, "remote", "add", "other", second);
  for (const c of [`git push ${second} main`, "git push --repo=other"]) await ask(d, c, "old.js:1, GitHub token");
  sh(d, "config", "remote.origin.pushurl", second); await ask(d, "git push", "old.js:1"); sh(d, "config", "--unset", "remote.origin.pushurl");
  write(d, "tmp.js", npm); commit(d); fs.rmSync(path.join(d, "tmp.js")); commit(d);
  await ask(d, "git push", "tmp.js:1, npm token");

  // only what the target really has: tracking refs can be out of date
  d = repo(); write(d, "old.js", token + "\n"); commit(d); sh(d, "push", "-q"); await quiet(d);
  const origin = slashes(sh(d, "remote", "get-url", "origin").trim()), empty = bare();
  sh(d, "remote", "set-url", "origin", empty); await ask(d, "git push", "old.js:1");
  sh(d, "remote", "set-url", "origin", origin); await quiet(d);
  sh(d, "config", `url.${empty}.pushInsteadOf`, origin);
  for (const c of ["git push", `git push ${origin} main`]) await ask(d, c, "old.js:1");
  sh(d, "config", "--unset", `url.${empty}.pushInsteadOf`); await quiet(d, `git push ${origin} main`);
  sh(d, "remote", "set-url", "origin", path.join(t, "gone.git")); await ask(d, "git push", "old.js:1"); // no answer: nothing excluded
  Object.assign(process.env, { GIT_SSH_COMMAND: "sh -c 'sleep 30' x" }); sh(d, "remote", "set-url", "origin", "ssh://nowhere.invalid/x.git");
  limit.remote = 300; let s = Date.now(); await ask(d, "git push", "old.js:1"); assert(Date.now() - s < 3000, "ls-remote cut short"); limit.remote = 5000; delete process.env.GIT_SSH_COMMAND;

  // matching branches
  d = repo(); sh(d, "checkout", "-q", "-b", "side"); sh(d, "push", "-q", "origin", "side"); write(d, "m.js", token); commit(d); sh(d, "checkout", "-q", "main");
  await quiet(d); for (const c of ["git push origin :", "git push origin +:"]) await ask(d, c, "m.js:1");

  // annotated tags: their message, also on a commit already there
  d = repo(); sh(d, "tag", "-a", "v1", "-m", `release\n\n${npm}`);
  await quiet(d); for (const c of ["git push origin tag v1", "git push --tags", "git push --follow-tags"]) await ask(d, c, "tag v1 message:3, npm token");
  sh(d, "config", "push.followTags", "true"); await ask(d, "git push", "tag v1 message"); await quiet(d, "git push --no-follow-tags"); sh(d, "config", "--unset", "push.followTags");

  // known shapes, more names, API keys; [file, line, label]
  const K = "password or key written in clear", bot = j(Buffer.from("123456789012345678").toString("base64"), ".GaB1c2.", r.slice(0, 30));
  const more = [
    ["a.md", j("ai", "o_", r.slice(0, 28)), "Adafruit IO key"], ["a.md", bot, "Discord bot token"],
    ["a.ino", j('#define WIFI_P', 'W "soleil', '42"')], ["a.js", j('const wifiP', 'w = "Maison', '33!";')], ["a.yml", j("mqtt_p", "w: Maison", "33!")], ["b.yml", j("db_passw", "ord: hunt", "er#42!x  # prod")], ["app.ini", j("api_k", "ey = a1b2#c3d4", "e5f6g7h8")], ["app.properties", j("db.passw", "ord=#Summer", "2024!xyz")], ["b.ini", j("passw", "ord = #Summer", "2024!xyz")], [".env.prod", j("DB_PASSW", "ORD=#Summer", "2024!xyz")], [".env", j("DB_P", "W=soleil", "bleu"), "value in an environment file"],
    ["a.ino", j('#define WIFI_K', 'EY "soleil', '42"')], ["a.js", j('wifiK', 'ey: "Maison', '33!",')], ["a.py", j('wlan_k', 'ey = "Maison', '33!"')], ["a.h", j('const char* NETWORK_K', 'EY = "soleil', 'bleu";')],
    ["a.ino", j('WiFi.beg', 'in(F("home"), F("soleil', 'bleu"));')], ["a.ino", j('client.con', 'nect("id", "user", "soleil', 'bleu");')], ["a.cpp", j('if (mqttClient.con', 'nect(id.c_str(), mqttUser, "Maison', '33!")) {')],
    ["a.ino", j('const char * myWriteAPIK', 'ey = "A1B2C3D4', 'E5F6G7H8";')], ["a.js", j('apik', 'ey: "a1b2c3d4', 'e5f6g7h8",')], ["a.py", j('AUTH_TO', 'KEN = "a1b2c3d4', 'e5f6g7h8"')], ["a.py", j('JWT_SEC', 'RET = "a1b2c3', 'd4e5f6"')],
    ["a.js", j('clientSec', 'ret: "a1b2c3', 'd4e5f6",')], ["a.ino", j('char au', 'th[] = "a1b2c3d4', 'e5f6g7h8";')], ["a.yml", j("api_k", "ey: a1b2c3d4", "e5f6g7h8")],
  ];
  for (const [f, c, k = K] of more) assert.strictEqual(secretIn(c, f), k, f + ": " + c);
  mute("a.yml", ['token_color: #ff00aa11bb22', 'password: # set it in the vault, not here', 'secret: #a1b2c3d4e5f6g7h8']);
  mute("a.ino", [j('client.con', 'nect("id", willTopic, 1, true, "offline-now");'), 'byte pw = 3; const char* newPw = "Maison33!";']);
  mute("a.js", ['primaryKey: "user_id_2024"', 'key: "a1b2c3d4e5f6g7h8",', j('api_k', 'ey_id: "a1b2c3d4e5f6g7h8"'), j('to', 'kenHash: "a1b2c3d4e5f6g7h8"'), j('apiK', 'eyVersion: "a1b2c3d4e5f6g7h8"'), j('to', 'ken: "a1b2c3d4e5f6g7h8"'), j('db.con', 'nect("id", "user", "soleilbleu")')]);
  for (const long of ["password".repeat(20000), "password".repeat(300000), 'password="'.repeat(20000)]) {
    const t1 = Date.now(); secretIn(long, "a.js"); assert(Date.now() - t1 < 2000, "long line: " + (Date.now() - t1) + " ms");
  }
  assert.throws(() => secretIn("a ".repeat(CHUNK), "a.js", () => { throw new Error("time"); }), /time/);

  // a tag on a file or a folder; a ref that cannot be read
  write(d, "k/s.js", token + "\n"); sh(d, "add", "-A"); const tree = sh(d, "write-tree").trim(); sh(d, "reset", "-q"); fs.rmSync(path.join(d, "k"), { recursive: true });
  write(d, "one.js", npm); const file = sh(d, "hash-object", "-w", "one.js").trim(); fs.rmSync(path.join(d, "one.js"));
  sh(d, "tag", "onblob", file); sh(d, "tag", "-a", "ontree", "-m", "t", tree);
  await ask(d, "git push --tags origin onblob ontree nothing", "onblob:1, npm token", "k/s.js:1, GitHub token", "could not check nothing");

  // submodules pushed along
  d = repo(); write(d, ".gitmodules", ""); commit(d);
  const denied = async (c) => assert((await hook(d, c)).permissionDecisionReason.includes("submodules"), c);
  for (const c of ["git push --recurse-submodules=on-demand", "git push --recurse-submodules on-demand", "git push --recurse-sub=only", "git push --recurse-s on-demand origin main"]) await denied(c);
  for (const c of ["git push --recurse-submodules=check", "git push --recurse-submodules check origin main", "git push --no-recurse-submodules"]) await quiet(d, c);
  for (const [k, v] of [["push.recurseSubmodules", "on-demand"], ["submodule.recurse", "true"]]) {
    sh(d, "config", k, v); await denied("git push"); await quiet(d, "git push --recurse-submodules=no"); sh(d, "config", "--unset", k);
  }
  sh(d, "config", "push.recurseSubmodules", "check"); await quiet(d);

  // merge: what came from the remote is not new, a secret typed while solving the conflict is
  d = repo(); sh(d, "checkout", "-q", "-b", "other"); write(d, "readme.txt", "theirs\n"); write(d, "old.js", token); commit(d); sh(d, "push", "-q", "origin", "other");
  sh(d, "checkout", "-q", "main"); write(d, "readme.txt", "ours\n"); commit(d);
  assert.throws(() => sh(d, "merge", "other")); write(d, "readme.txt", "solved\n"); commit(d); await quiet(d);
  write(d, "readme.txt", npm + "\n"); sh(d, "add", "-A"); sh(d, "commit", "-q", "--amend", "--no-edit");
  await ask(d, "git push", "readme.txt:1, npm token");

  // the one plain form is read
  d = repo(); write(d, "k.js", token); commit(d);
  const up = path.dirname(d), b = path.basename(d);
  for (const c of ["git push", "git.exe push -u origin HEAD", "git -c a.b=c push --force-with-lease origin +main:main", `cd "${d}"; git push 2>&1 | tail -3`, `cd ${b}\ngit push --all`,
    `git -C ${b} push | head -n 5; echo "done $?"`, "git push 2>&1 | Select-Object -Last 5", "git push | select-object -First 3 | Out-String", "git push && echo done",
`git -C "${b}" push origin main 2>/dev/null && git status && git rev-parse HEAD && git log --oneline && git fetch`])
    await ask(c.includes(b) ? up : d, c, "k.js:1");
  assert.strictEqual((await hook(up, `cd .\\${b}; git push`.replace("\\", path.sep), "PowerShell")).permissionDecision, "ask", "PowerShell");

  // anything else that may push is refused
  sh(d, "config", "alias.pp", "push"); sh(d, "config", "alias.up", "pp origin main"); sh(d, "config", "alias.sh", "!git push origin"); sh(d, "config", "alias.st", "status");
  for (const c of ["git add -A && git commit -m x && git push", "git commit -m x; git push", `cd ${b} && git add . && git push`, "git status && git push", "git push || echo failed", "git push && rm -rf x",
    "git push | tee log", "git push | Select-Object { rm x }", "git push && echo x | bash", "git push | bash", "(git push)", "if true; then git push; fi", "{ git push; }", "GIT_TRACE=0 git push", "env -u X git push", "nice git push", "sudo -u bob git push", "timeout -s KILL 10 git push",
    "command git push", "echo origin | xargs git push", "echo push | xargs git", "xargs -I {} git push origin {}", 'eval "git push"', 'bash -c "git push"', "sh -ec 'cd x && git push'", "bash <<EOF\ngit push\nEOF",
    "cat <<EOF | sh\ngit push\nEOF", 'echo "git push" | bash', 'bash <<< "git push"', 'ssh host "cd repo && git push"', "find . -name .git -execdir git push \\;", "g=git; $g push", '"$GIT" push', "$(which git) push",
    "`which git` push", 'c="git push"; $c', "v=push; git $v", "git push origin $(git branch --show-current)", "git push $REMOTE", 'out="$(git push 2>&1)"', 'echo "$(git push)"', 'git commit -m "`git push`"',
    "git -c remote.origin.url=../x push", "git --git-dir=.git push", "python3 -c \"import os; os.system('git push')\"", "python3 -c \"import os; os.execvp('git', ['git', 'push'])\"", "ruby -e 'c = \"git push\"; system c'", "python3 -c \"from os import system as s; s('git push')\"", "python3 - <<EOF\nimport subprocess\nsubprocess.run(['git', 'push'])\nEOF",
    "node -e \"require('child_process').execSync('git push')\"",
    "node -e \"require('child_process').spawnSync('git',['push'])\"", "python3 -c 'import subprocess;subprocess.run([\"git\",\"push\"])'", "awk 'BEGIN{system(\"git push\")}'", "perl -e '`git push`'", "find . -exec sh -c 'git push' \\;", "git subtree push --prefix=lib origin main", "git send-pack ../x.git main", "git lfs push --all origin", "git submodule foreach git push",
    "git submodule foreach 'git push'", "git rebase -x 'git push' main", "git pp", "git up", "git sh", "git -c alias.zz=push zz", "git config alias.yy push && git yy", "git push --recurse-submodules=on-demand", "git push --recurse-submodules=only"])
    assert.strictEqual((await hook(d, c)).permissionDecision, "deny", c);
  assert((await hook(d, "gh repo create me/x --private --source=. --push")).permissionDecisionReason.includes("without --push"));
  assert.strictEqual((await hook(d, "git add .; git push")).permissionDecisionReason, ALONE);
  assert(ALONE.endsWith("write the text to a file or rephrase it."));
  for (const c of ["git add . ; if ($?) { git push }", "& git push", "$g = 'git'; & $g push", "@'\ngit push\n'@ | iex", 'Start-Process git -ArgumentList "push origin main"', "Start-Process -FilePath git -ArgumentList 'push','origin'", "Start-Process git -ArgumentList @('push')"]) assert.strictEqual((await hook(d, c, "PowerShell")).permissionDecision, "deny", c);

  // ordinary commands with the word pass
  for (const c of ['git commit -m "add push notifications"', 'git add . && git commit -m "then git push"', 'grep -rn "git push" docs', "rg 'git push' . | head", "echo 'git push'", "echo git push", "ls # git push",
    "git commit -m \"$(cat <<'EOF'\nfix: \"quote\ngit push\nEOF\n)\"", "git commit -F - <<EOF\ngit push\nEOF", "cat > deploy.md <<EOF\nRun git push.\nEOF", "tee -a notes <<'EOF'\ngit push\nEOF",
    "cat <<EOF > a.sh\ngit push\nEOF", "python3 - <<EOF\nopen('a.md','w').write('then git push')\nEOF",
    "python3 - <<EOF\nd = {'operatingSystem': 'Linux', 'text': 'executed before a git push'}\nEOF", "npm run push-icons", "docker push me/app", "docker push $IMAGE", "git stash push", "git stash push -m 'git push'",
    "awk '/git push/ {print}' notes", "perl -ne 'print if /git push/' notes", 'npx jest -t "git push"', 'jest -t "git push"', 'npm test -- -t "git push"', 'psql -c "select \'git push\'"',
    'claude -p "explain git push"', 'find . -name "*.md" -exec grep -n "git push" {} \\;', "python3 -c \"print('git push')\"", "python3 - <<EOF\nopen('a.md','a').write('run `git push` after')\nEOF", "node -e \"console.log('git push')\"",
    "git push --help", "git push --dry-run", "git push -n origin main", "git push origin --delete main", "git push origin :main", "git push --tags", "git log --grep push", "git log --oneline | grep push", "git st", "git nothing",
    'gh pr create --title "git push" --body "run git push"', "gh repo create me/x --private", "git config --global push.default simple", "man git push", "git help push"])
    await quiet(d, c);
  await quiet(d, "git commit -m @'\ndon't git push\n'@", "PowerShell");
  sh(d, "tag", "v1"); await ask(d, "git push --tags", "k.js:1");

  // what cannot be checked is said
  await ask(t, "git push", "git could not list");
  limit.time = 1; await ask(d, "git push", "limit was reached"); limit.time = 15000;
  cfg.save({ level: "off" }); await quiet(d); await quiet(d, "git add . && git push"); cfg.save({ level: "low" }); await ask(d, "git push", "k.js"); cfg.save({ level: "full" });

  // (the heavy cases come last: a test process grown large starts git more slowly)

  // sizes, Git LFS
  const pointer = (mb, oid = "a".repeat(64)) => `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${mb * MB}\n`;
  d = repo(); write(d, "big.bin", Buffer.alloc(51 * MB)); commit(d); m = await ask(d, "git push", "big.bin, 51 MB", "1 problem in"); assert(!m.includes("Not checked"), m);
  d = repo(); write(d, "model.gguf", pointer(480)); commit(d); await ask(d, "git push", "model.gguf, 480 MB", "all files together, 480 MB");
  d = repo(); for (const i of [1, 2, 3]) write(d, `m${i}`, pointer(40 + i)); commit(d); await ask(d, "git push", "1 problem in", "all files together, 126 MB");
  d = repo(); const oid = "ab".repeat(32); write(d, ".git/lfs/objects/ab/ab/" + oid, token); write(d, "kept.js", pointer(0, oid)); commit(d); await ask(d, "git push", "kept.js:1, GitHub token");

  // long lines, big text, UTF-16, "-diff" files; beyond 20 MB it is said
  d = repo();
  write(d, "long.json", "a ".repeat(500000) + token + " b".repeat(500000)); write(d, "edge.js", "-".repeat(CHUNK - 10) + " " + token); write(d, "five.js", "line of text\n".repeat(400000) + token);
  write(d, "le.ps1", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`x\r\n${token}\r\n`, "utf16le")]));
  write(d, "be.js", Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(`x\n${token}\n`, "utf16le").swap16()]));
  const next = [["n1.ino", j(W, 'begin(ssid,\n  "soleil', 'bleu");'), 2], ["n2.ino", j(W, 'softAP(\n  "home",\n  "soleil', 'bleu");'), 3], ["n3.ino", j('wifiMulti.add', 'AP("home",\n "soleilbleu");'), 2], ["n4.ino", j("const char* ", Q, ' =\n    "soleil', 'bleu";'), 2]];
  for (const [f, c] of next) write(d, f, c + "\n");
  write(d, ".gitattributes", "*.dat -diff\n"); write(d, "k.dat", token); commit(d);
  all = (await found(d)).join("\n");
  for (const x of ["long.json:1", "edge.js:1", "five.js:400001", "le.ps1:2", "be.js:2", "k.dat:1"]) assert(all.includes(x + ", GitHub token"), x + "\n" + all);
  for (const [f, , at] of next) assert(all.includes(f + ":" + at + ", " + P), f + "\n" + all);
  sh(d, "push", "-q"); write(d, "le.ps1", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`x\r\n${token}\r\nmore\r\n`, "utf16le")])); commit(d); await quiet(d);
  d = repo(); write(d, "huge.js", "line of text\n".repeat(1700000)); write(d, "blob.bin", Buffer.alloc(21 * MB, 255)); commit(d); await ask(d, "git push", "could not check all", "huge.js: 21 MB, too large to read", "blob.bin: 21 MB, too large to read");

  // a target ahead of us: what we know of it is excluded, the rest is ignored
  const ahead = repo(), clone = path.join(t, "clone");
  execFileSync("git", ["clone", "-q", sh(ahead, "remote", "get-url", "origin").trim(), clone], { stdio: "ignore" });
  write(clone, "theirs.js", "1\n"); commit(clone); sh(clone, "push", "-q"); sh(clone, "tag", "-a", "t1", "-m", "t"); sh(clone, "push", "-q", "origin", "t1");
  sh(ahead, "checkout", "-q", "-b", "mine"); await quiet(ahead, "git push origin mine"); write(ahead, "new.js", token); commit(ahead); await ask(ahead, "git push origin mine", "1 problem in", "new.js:1");

  // a first push of 10,000 small files is read in full
  d = repo(false);
  for (let i = 0; i < 10000; i++) write(d, `d${i % 100}/f${i}.js`, `const v${i} = ${i};\n// line two of file ${i}\n`);
  write(d, "d99/f9999.js", `const k = "${token}";\n`); commit(d);
  s = Date.now(); m = await ask(d, "git push -u origin main", "d99/f9999.js:1, GitHub token", "1 problem in"); const first10k = Date.now() - s;
  assert(!m.includes("Not checked"), m);

  // as the hook runs it, and time
  const spawned = (input) => spawnSync(process.execPath, [__filename], { input, encoding: "utf8" });
  let x = spawned(JSON.stringify({ tool_name: "Bash", cwd: d, tool_input: { command: "git push" } }));
  assert(x.status === 0 && JSON.parse(x.stdout).hookSpecificOutput.permissionDecision === "ask" && !x.stderr, x.stderr);
  x = spawned("not json"); assert(x.status === 0 && !x.stdout && !x.stderr);
  const t0 = process.hrtime.bigint(); for (let i = 0; i < 1000; i++) await hook(d, "ls -la && git status && git log --oneline | head -3");
  const each = Number(process.hrtime.bigint() - t0) / 1e9;
  assert(each < 1, "ordinary command: " + each + " ms");
  s = Date.now(); spawned(JSON.stringify({ tool_name: "Bash", cwd: d, tool_input: { command: "ls" } })); const node = Date.now() - s;
  console.log(`OK guard (ordinary command ${each.toFixed(3)} ms, ${node} ms with node start; first push of 10,000 files ${first10k} ms)`);
}

module.exports = { statements };

if (require.main === module) {
  if (process.argv[2] === "--test") test().catch((err) => { console.error(err.message); process.exitCode = 1; });
  else {
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (x) => (s += x));
    process.stdin.on("end", () => {
      let e;
      try { e = JSON.parse(s); } catch (_) { return; }
      handle(e).then((o) => { if (o) process.stdout.write(JSON.stringify(o)); }).catch(() => {});
    });
  }
}
