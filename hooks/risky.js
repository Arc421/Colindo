// risky.js: what a tool call would do that cannot be undone, for night mode (night.js): "push", "merge", "deploy", "message", "delete", "pay" or "".
// shortcut: it reads the words of commands and the names of connector tools, it runs nothing: a script that sends by itself, or a click in a browser, gets through. Claude Code's own permissions stay in charge.
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");
const { statements } = require("./guard.js");

const TMP = [os.tmpdir(), "/tmp", "/private/tmp", "/var/folders"].map((d) => path.resolve(d));
const inside = (p, root) => { const r = path.relative(root, p); return !!r && !path.isAbsolute(r) && r.split(path.sep)[0] !== ".."; }; // strictly
const PACKAGES = { "netlify-cli": "netlify", "firebase-tools": "firebase", "aws-cdk": "cdk", "eas-cli": "eas", awscli: "aws", "@railway/cli": "railway" }; // named otherwise than the command they bring
const program = (w) => { const n = (w || "").toLowerCase().replace(/(.)@[^@\\/]*$/, "$1"), p = n.replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|ps1)$/, ""); return PACKAGES[n] || PACKAGES[p] || p; }; // vercel@latest is vercel

const MADE = /^(node_modules|dist|build|out|target|coverage|bin|obj|tmp|temp|\.next|\.nuxt|\.svelte-kit|\.turbo|\.parcel-cache|\.cache|__pycache__|\.pytest_cache|\.mypy_cache|\.venv|venv|\.gradle|.*\.(log|pyc|tmp))$/i; // rebuilt by a command
const born = (f) => { try { const s = fs.lstatSync(f); return s.birthtimeMs || s.ctimeMs; } catch (_) { return Infinity; } };
const quietly = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000, windowsHide: true });

// Would deleting this path lose something? Outside the project (cwd; null once the command has left it) and the temporary folders: yes. In the project: git's own folder,
// and what was there before the night and git does not hold (a .env, data). What git holds, what tonight made and what a command rebuilds can go.
function loses(t, cwd, since) {
  const p = t.replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=$|[\\/])/i, () => os.homedir()).replace(/^(?:\$PWD|\$\{PWD\}|\$\(\))(?=$|[\\/])/, () => cwd || "/").replace(/^(?:\$TMPDIR|\$\{TMPDIR\}|\$env:TEMP|%TEMP%)(?=[\\/])/i, () => TMP[0]);
  if (/^[$%]/.test(p)) return true; // an unknown variable could be anywhere
  const ours = (d) => (cwd && (d === cwd || inside(d, cwd))) || TMP.some((x) => inside(d, x));
  if (/[*?[]/.test(p)) {
    const at = path.resolve(cwd || "/", p.slice(0, p.search(/[*?[]/)).replace(/[^\\/]*$/, "") || "."), last = path.basename(p);
    if (!ours(at)) return true;
    if (/[*?[]/.test(path.dirname(p)) || /^\*+$/.test(last)) return at === cwd || loses(at, cwd, since);
    const like = glob(last);
    let names = [];
    try { names = fs.readdirSync(at).filter((n) => like.test(n)); } catch (_) { /* nothing there */ }
    return names.some((n) => loses(path.join(at, n), cwd, since));
  }
  const full = path.resolve(cwd || "/", p);
  if (!cwd || !inside(full, cwd)) return !TMP.some((d) => inside(full, d));
  const parts = path.relative(cwd, full).split(path.sep);
  if (parts.includes(".git")) return true;
  if (parts.some((x) => MADE.test(x)) || born(full) >= since) return false;
  const l = loose(full, cwd, since);
  return !l || l.length > 0;
}
// What git does not hold in there, was there before the night and no command rebuilds. null without git: nothing would bring anything back.
function loose(full, cwd, since, kinds = /^(\?\?|!!) /) {
  try {
    const root = quietly(cwd, "rev-parse", "--show-toplevel").trim();
    return quietly(cwd, "status", "--porcelain", "--ignored", "-uall", "-z", "--", full).split("\0").filter((l) => kinds.test(l)).map((l) => l.slice(3).replace(/\/$/, ""))
      .filter((f) => !f.split("/").some((x) => MADE.test(x)) && born(path.join(root, f)) < since);
  } catch (_) { return null; }
}
// Changes of the user, never committed, in files not touched since the night began.
function pending(paths, cwd, since) {
  try {
    const root = quietly(cwd, "rev-parse", "--show-toplevel").trim();
    return quietly(cwd, "status", "--porcelain", "-uno", "-z", "--", ...(paths.length ? paths : [root])).split("\0").some((l) => { try { return fs.statSync(path.join(root, l.slice(3))).mtimeMs < since; } catch (_) { return false; } });
  } catch (_) { return false; }
}
const glob = (g) => new RegExp("^" + g.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");

const WRAPS = { sudo: /^-[ugCDhpRrT]$/, doas: /^-[uC]$/, timeout: /^-[ks]$/, env: /^-[uCS]$/, nice: /^-n$/, ionice: /^-[cn]$/, stdbuf: /^-[ioe]$/, xargs: /^-[adEILnPs]$/, watch: /^-n$/, time: /^$/, nohup: /^$/, exec: /^$/, command: /^$/, builtin: /^$/, start: /^$/,
  npx: /^(-p|--package|-c)$/, bunx: /^$/, pnpx: /^$/, uvx: /^--from$/, caffeinate: /^-[tw]$/, wsl: /^(-d|-u|--cd)$/, setsid: /^$/, corepack: /^$/, "cross-env": /^$/, flock: /^-[wE]$/, "systemd-inhibit": /^$/, then: /^$/, do: /^$/, else: /^$/, if: /^$/, while: /^$/, until: /^$/, "!": /^$/, "&": /^$/, ".": /^$/ };
// The program really started, once what only wraps it is taken off: `sudo -u me timeout 60 npx --yes vercel --prod` is vercel.
function unwrap(w) {
  w = w.slice();
  for (let n = 0; n < 12 && w.length; n++) {
    if (/^\w+=/.test(w[0])) { w.shift(); continue; }
    const p = program(w[0]);
    if (/^(pnpm|yarn|npm|bun)$/.test(p)) while (/^(-C|--cwd|--dir|--filter|-F|--prefix|-w|--workspace)$/.test(w[1])) w.splice(1, 2); // yarn --cwd app vercel
    if (/^(dotenv|dotenvx|doppler|op|mise|volta|infisical|aws-vault|direnv)$/.test(p) && w.length > 1) { const i = w.indexOf("--"); if (i > 0) { w.splice(0, i + 1); continue; } if (/^(run|exec|x)$/.test(w[1])) { w.splice(0, 2); continue; } }
    if (/^(pnpm|yarn|npm|bun|uv|poetry|pipenv|bundle)$/.test(p) && /^(dlx|exec|x|run)$/.test(w[1]) && !(w[1] === "run" && /^(pnpm|yarn|npm|bun)$/.test(p))) w.splice(0, 2);
    else if (/^(pnpm|yarn|bun)$/.test(p) && (CLOUD.test(program(w[1])) || (w[1] === "run" && CLOUD.test(program(w[2]))))) w.splice(0, w[1] === "run" ? 2 : 1); // yarn vercel --prod
    else if (/^(python[\d.]*|py)$/.test(p) && w[1] === "-m") w.splice(0, 2);
    else if (/^(python[\d.]*|py|php)$/.test(p) && /^(manage\.py|artisan)$/.test(program(w[1]))) w.shift();
    else if (p in WRAPS) w.shift();
    else break;
    while (/^-/.test(w[0] || "")) w.splice(0, WRAPS[p] && WRAPS[p].test(w[0]) ? 2 : 1);
    if (p === "timeout" || p === "flock") w.shift();
  }
  const p = program(w[0]);
  if (/^(gh|glab|hub|docker|podman|stripe)$/.test(p) || CLOUD.test(p)) while (/^-/.test(w[1] || "") && !w[1].includes("=") && VALUED.test(w[1]) && w.length > 2) w.splice(1, 2); // gh -R o/r pr merge 3: "o/r" is not what it does
  if (/^(gh|glab)$/.test(p)) for (let i; (i = w.findIndex((x) => /^(-R|--repo)$/.test(x))) > 0;) w.splice(i, 2);
  return [p, ...w.slice(1)];
}
const VALUED = /^(-R|--repo|--hostname|--profile|--region|--endpoint-url|--output|--context|--cluster|--kubeconfig|--kube-context|--namespace|-n|--server|-H|--host|-c|--config|--configuration|--account|--project|-P|--subscription|--cwd|--chdir|--scope|-S|--token|-t|--org|-o|--app|-a|--site|--env|-e|--stack|-s|--log-level|-l|--api-key)$/;

const SQL = /\b(drop\s+(table|database|schema|view|index|column|user|role|collection|function|type)|truncate|delete\s+from|flushall|flushdb|deleteMany|dropDatabase)\b/i;
const words = (l) => new RegExp(`^(${l})$`);
const GH = words("create|merge|close|delete|edit|comment|review|run|set|upload|fork|rename|archive|reopen|ready|sync|enable|disable|cancel|rerun|lock|transfer|pin");
const CLOUD = words("aws|gcloud|az|gsutil|vercel|netlify|firebase|wrangler|fly|flyctl|railway|surge|eas|serverless|sls|sst|cdk|heroku|doctl|hostinger|terraform|tofu|pulumi|kubectl|helm|ansible-playbook|supabase|render|amplify|cap|kamal|gh-pages|dokku|convex|expo|bq|sam|hugo|hexo|mkdocs");
const LOCAL = /^(https?:\/\/)?(localhost|127(\.\d+){1,3}|0\.0\.0\.0|\[::1\]|[\w-]+\.(test|localhost|local))(?=[:/]|$)/i;

function statement(s, cwd, ps, depth, since) {
  const [p, ...a] = unwrap(s.w), args = a.filter((x) => !x.startsWith("-")), has = (r) => a.some((x) => r.test(x)), sub = args[0] || "";
  if (!p || has(/^(--dry-run(=.*)?|--help)$/)) return "";
  const nested = (t) => shell(t, cwd, ps, since, depth + 1);
  if (!has(/^(-n|--check)$/) && [p, ...(/^(bash|sh|zsh|pwsh|powershell|node|bun|deno|tsx|ts-node|python[\d.]*|py|ruby|perl|php|source)$/.test(p) ? [program(sub)] : [])].some((x) => /^(deploy|publish|release)([-_.](?!.*(test|spec|notes|config|check)).*)?$/.test(x))) return "deploy"; // ./deploy.sh, node publish.js
  if (/^(bash|sh|zsh|dash|ksh|fish|pwsh|powershell|cmd|su|ssh)$/.test(p) && p !== "ssh") { const i = a.findIndex((x) => /^(-\w*c|-command|\/c)$/i.test(x)); return i >= 0 ? nested(/^cmd$|^p/.test(p) ? a.slice(i + 1).join(" ") : a[i + 1] || "") : s.doc.map(nested).find(Boolean) || ""; }
  if (/^(docker|docker-compose|podman|kubectl)$/.test(p) && args.slice(0, 3).includes("exec")) { const i = a.findIndex((x) => /^(psql|mysql|mariadb|mongosh?|redis-cli|dropdb|sqlcmd|php|python[\d.]*|rails|sh|bash)$/.test(program(x))); return i < 0 ? "" : statement({ ...s, w: a.slice(i) }, cwd, ps, depth + 1, since); }
  if (/^(start-process|saps)$/.test(p)) return nested(a.filter((x) => !/^-/.test(x)).join(" ").replace(/['",]+/g, " "));
  if (/^(eval|iex|invoke-expression)$/.test(p)) return nested(a.join(" "));
  if (p === "git") {
    let i = 0; while (i < a.length && a[i].startsWith("-")) i += /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(a[i]) ? 2 : 1;
    const v = a[i], r = a.slice(i + 1), flag = (l) => r.some((x) => new RegExp(`^(${l})$`).test(x));
    if (v === "push") return flag("--force.*|--mirror|--prune|--delete|-[a-zA-Z]*[fd][a-zA-Z]*") || r.some((x) => /^[+:]./.test(x)) ? "delete" : "push"; // rewriting or removing a remote branch is not adding to it
    if (/^(send-pack|send-email)$/.test(v) || (/^(subtree|lfs|ftp)$/.test(v) && r[0] === "push")) return "push";
    const files = r.filter((x) => !x.startsWith("-") && fs.existsSync(path.resolve(cwd || "/", x)));
    if (cwd && ((v === "reset" && flag("--hard")) || (/^(checkout|switch)$/.test(v) && (files.length || flag("--force|-f|--discard-changes"))) || (v === "restore" && (!flag("--staged|-S") || flag("--worktree|-W")))) && pending(files, cwd, since)) return "delete"; // work from before the night, in no commit
    if (v === "clean" && flag("--force|-[a-zA-Z]*f[a-zA-Z]*") && !flag("-[a-zA-Z]*n[a-zA-Z]*") && (!cwd || a.slice(0, i).includes("-C") || (loose(cwd, cwd, since, /^\?\? /) || []).length)) return "delete"; // a file from before the night that git does not hold
    if ((v === "clean" && flag("-[a-zA-Z]*[xX][a-zA-Z]*")) || (v === "stash" && /^(drop|clear)$/.test(r[0])) || (v === "reflog" && /^(expire|delete)$/.test(r[0])) || /^filter-(branch|repo)$/.test(v) || (v === "gc" && flag("--prune=(now|all)")) || (v === "update-ref" && flag("-d"))) return "delete";
    return v === "branch" && flag("-[a-z]*[dD][a-z]*|--delete") && r.some((x) => !x.startsWith("-") && !x.startsWith("night/")) ? "delete" : "";
  }
  if (/^(rails|rake|artisan|manage\.py|typeorm|sequelize(-cli)?)$/.test(p) && has(/^(db:(drop|reset)|migrate:(fresh|reset)|schema:drop|flush|reset_db)$/)) return "delete";
  if (/^(dotnet|nuget)$/.test(p)) return args.includes("push") ? "deploy" : ""; // `dotnet publish` only builds
  if (/^(npm|pnpm|yarn)$/.test(p) && args.includes("unpublish")) return "delete";
  if (p === "npm" && (sub === "deprecate" || (sub === "dist-tag" && args[1] !== "ls"))) return "deploy";
  if (p === "stripe") return has(/^--live$/) && !args.some((x) => /^(list|retrieve|search|listen|logs)$/.test(x)) ? "pay" : "";
  if (p === "gh" || p === "glab" || p === "hub") {
    if (sub === "api") return /(-X|--method)[ =]?delete\b/i.test(a.join(" ")) ? "delete" : args.some((x) => /\/merge$/.test(x)) ? "merge" : has(/^(-f|-F|--field|--raw-field|--input)$/) || /(-X|--method)[ =]?(post|put|patch)\b/i.test(a.join(" ")) ? "push" : "";
    if (args[1] === "merge") return "merge";
    if (/^(delete.*|transfer|archive|rename)$/.test(args[1])) return "delete";
    return !GH.test(args[1] || "") ? "" : sub === "release" ? "deploy" : "push";
  }
  if (/^(npm|pnpm|yarn|bun|cargo|poetry|gem|flit|hatch|ng|turbo|vsce|ovsx|uv|lerna|nx|changeset|twine|docker|podman|flutter|dart|mvn|gradle|gradlew|rake|make|just|task|composer|deno)$/.test(p)) {
    if (/^(docker|podman)$/.test(p) && ((sub === "volume" && /^(rm|remove|prune)$/.test(args[1])) || (args.includes("down") && has(/^(-v|--volumes)$/)) || (args.includes("prune") && has(/^--volumes$/)))) return "delete";
    if (args.some((x) => !/^(test|build|check|lint|dev|preview|pre|verify)|notes|log/i.test(x) && /^(publish|unpublish|deploy|release|upload)([:_-].*)?$|[:_-](publish|deploy|release|prod)$/i.test(x)) && !/^(add|install|i|remove|rm|uninstall|build|test)$/.test(sub)) return "deploy";
    return (/^(docker|podman|gem)$/.test(p) && sub === "push") || (/^(docker|podman)$/.test(p) && /^(compose|image|manifest)$/.test(sub) && args.includes("push")) || (/^(docker|podman)$/.test(p) && has(/^--push$/)) ? "deploy" : "";
  }
  if (/^(npm-publish|semantic-release|np|release-it|goreleaser|capistrano)$/.test(p)) return "deploy";
  if (p === "crontab" && has(/^-r$/)) return "delete";
  if (CLOUD.test(p)) {
    if (/^(config|configure|auth)$/.test(sub)) return ""; // the tool's own settings, on this computer
    if (SQL.test(a.join(" ")) && !has(/^--local$/)) return "delete";
    if (args.some((x) => /^(buy|purchase)$|:(buy|purchase)$|^register-domain$/.test(x))) return "pay";
    if (has(/^--(delete|delete-.*|prune)$/)) return "delete+deploy";
    if (args.some((x) => /^(rm|rb|delete|destroy|terminate|purge|remove|drop|disable|uninstall|teardown)$|:(rm|delete|destroy|terminate|purge|remove|drop|disable|reset)$|^(delete|terminate|remove|purge)-/.test(x)) || has(/^--?destroy$/) || (/^(railway|pulumi)$/.test(p) && sub === "down")) return "delete"; // before "put online": allowing one never allows the other
    if (/^(vercel|netlify)$/.test(p)) return !sub || !/^(dev|build|link|env|ls|list|logs|inspect|login|whoami|pull|status|init|help)$/.test(sub) ? (has(/^(--version|-v)$/) ? "" : "deploy") : "";
    if (/^(terraform|tofu|pulumi)$/.test(p)) return /^(apply|up|import)$/.test(sub) ? "deploy" : "";
    if (p === "supabase" && sub === "db" && args[1] === "reset") return "delete";
    if (p === "aws" && sub === "s3" && /^(cp|mv|sync)$/.test(args[1])) return /^s3:/.test(args[args.length - 1]) || /^s3:/.test(args[3] || "") ? "deploy" : "";
    if ((p === "gcloud" && sub === "storage" && /^(cp|mv|rsync)$/.test(args[1]) && /^gs:/.test(args[args.length - 1])) || (p === "az" && args.some((x) => /^upload/.test(x)))) return "deploy";
    if (p === "gsutil" && args.includes("rsync") && has(/^-[a-zA-Z]*d/)) return "delete+deploy";
    if (p === "gsutil") return /^(cp|mv|rsync)$/.test(sub) && /^gs:/.test(args[args.length - 1]) ? "deploy" : "";
    return args.some((x) => /^(deploy|publish|up|gh-deploy|submit|release|promote|apply|create|update|install|upgrade|rollback|push|scale|set|secret|migrate)$|:(deploy|publish|release|rollback|promote|set)$|^(put|create|update|publish|run|start|stop|send)-/.test(x)) || /^(surge|gh-pages|ansible-playbook|kamal|cap)$/.test(p) ? "deploy" : "";
  }
  if ((p === "ssh" && [...args.slice(1), ...s.doc].some((x) => /\s-delete\b|(^|[\s;&|(/])(rm|rmdir|unlink|shred|truncate|dropdb|mkfs)(\s|$)/.test(x) || SQL.test(x))) || (p === "rclone" && /^(sync|delete|purge)/.test(sub)) || (p === "lftp" && /--delete|\b(rm|mrm|rmdir)\s/.test([...a, ...s.doc].join(" ")))) return "delete+deploy"; // rclone sync removes there what is not here
  if (/^(ssh|scp|sftp|lftp|ftp|ncftpput|rclone)$/.test(p)) return p === "scp" && !args[args.length - 1].includes(":") ? "" : p === "rclone" && !/^(copy|sync|move)/.test(sub) ? "" : has(/^(-V|--version)$/) ? "" : "deploy";
  if (p === "rsync" && has(/^--(del|delete.*|remove-source-files)$/) && /^[^/\\]{2,}:/.test(args[args.length - 1] || "")) return "delete+deploy";
  if (p === "rsync") return /^[^/\\]{2,}:/.test(args[args.length - 1] || "") ? "deploy" : "";
  if (/^(curl|wget|http|https|xh|invoke-webrequest|invoke-restmethod|iwr|irm)$/.test(p)) {
    const line = a.join(" "), url = args.find((x) => /^[a-z][a-z\d+.-]*:\/\/|^[\w-]+(\.[\w-]+)+|^\$/i.test(x)) || "";
    if (args.some((x) => LOCAL.test(x))) return "";
    if (/(^|\s)(-X\s?|--request[ =]|--method[ =]|-Method\s)?DELETE(\s|$)/.test(line) || /(-X\s?|--request[ =]|--method[ =]|-Method\s)delete(\s|$)/i.test(line)) return "delete";
    if (has(/^(-G|--get)$/)) return "";
    return url && (/(^|\s)(-X\s?|--request[ =]|--method[ =]|-Method\s)?(POST|PUT|PATCH)(\s|$)/i.test(line) || has(/^(--data.*|--json|--form.*|--upload-file|--post-.*|-Body|-InFile)$/i) || (p === "curl" && has(/^-[sSfkLivgN#]*[dFT]/))) ? "message" : "";
  }
  if (/^(sendmail|mail|mailx|mutt|msmtp|swaks|send-mailmessage)$/.test(p)) return "message";
  if (/^(psql|mysql|mariadb|mongosh?|sqlcmd|redis-cli|sqlite3|duckdb)$/.test(p)) return (SQL.test([...a, ...s.doc, s.piped || ""].join(" ")) || (/^mongo/.test(p) && /\.(drop|remove)\(/.test([...a, ...s.doc].join(" ")))) && !(/^(sqlite3|duckdb)$/.test(p) && args[0] && !loses(args[0], cwd, since)) ? "delete" : "";
  if (p === "prisma") return (sub === "migrate" && /^(reset|deploy)$/.test(args[1])) || (sub === "db" && has(/^--(force-reset|accept-data-loss)$/)) ? "delete" : "";
  if (ps && /^(remove-item|ri|rm|del|erase|rd|rmdir)$/.test(p) && !args.some((x) => !/^(SilentlyContinue|Stop)$/i.test(x)) && s.piped) { const from = /\b(?:get-childitem|gci|get-item|gi|ls|dir)\s+(?:-\w+\s+)*("[^"]+"|'[^']+'|[^\s|]+)/i.exec(s.piped); return !from || loses(from[1].replace(/^["']|["']$/g, ""), cwd, since) ? "delete" : ""; } // Get-ChildItem x | Remove-Item
  if (/^(clear-recyclebin|clear-disk|format-volume|remove-partition)$/.test(p)) return "delete";
  if (/^publish-(module|script|psresource)$/.test(p)) return "deploy";
  if (p === "invoke-sqlcmd") return SQL.test(a.join(" ")) ? "delete" : "";
  if (/^(rm|unlink|shred)$/.test(p) && !args.length && s.w.some((x) => program(x) === "xargs")) return "delete"; // the list comes from elsewhere
  if (/^(rm|rmdir|rd|del|erase|remove-item|ri|trash|unlink)$/.test(p)) return a.filter((t) => !/^-|^\/[a-z]$/i.test(t) && !/^(SilentlyContinue|Stop)$/.test(t)).some((t) => loses(t, cwd, since)) ? "delete" : "";
  const away = (t) => { const f = path.resolve(cwd || "/", t.replace(/^~/, os.homedir())); return f !== cwd && ![cwd, ...TMP].some((d) => d && inside(f, d)); };
  const toTemp = (t) => { const f = path.resolve(cwd || "/", t || "."); return !!cwd && !TMP.some((d) => inside(cwd, d)) && TMP.some((d) => f === d || inside(f, d)); }; // the temporary folder is emptied one day
  const over = (t) => { try { return fs.statSync(path.resolve(cwd || "/", t)).isFile() && loses(t, cwd, since); } catch (_) { return false; } }; // an existing file about to be overwritten
  if (/^(dropdb|mkfs(\..*)?|dd|diskpart|format|wipefs|shred)$/.test(p)) return p === "dd" && !has(/^of=\/dev\/(?!null)/) && !a.some((x) => /^of=/.test(x) && over(x.slice(3))) ? "" : p === "shred" && !args.some((t) => loses(t, cwd, since)) ? "" : "delete";
  if (/^(clear-content|clc|set-content|sc|out-file)$/.test(p) && !has(/^-append$/i)) return args.some(over) ? "delete" : "";
  if (p === "truncate" || (/^(cp|copy|copy-item|tee)$/.test(p) && !has(/^(-a|--append)$/))) return (p === "truncate" || p === "tee" ? args : args.slice(-1)).some(over) ? "delete" : "";
  if (/^(mv|move|move-item)$/.test(p)) return args[args.length - 1] === "/dev/null" || args.slice(0, -1).some(away) || (toTemp(args[args.length - 1]) && args.slice(0, -1).some((t) => loses(t, cwd, since))) || args.slice(-1).some(over) ? "delete" : ""; // taking the user's own files away
  if (p === "find") { const j = a.findIndex((x) => /^-(exec|execdir|ok)$/.test(x)); if (j >= 0 && !/^(rm|unlink|shred)$/.test(program(a[j + 1]))) return statement({ ...s, w: a.slice(j + 1).filter((x) => !/^(\{\}|\\?;|\+)$/.test(x)) }, cwd, ps, depth + 1, since); }
  if (p === "find") { const i = a.findIndex((x) => /^-(delete|exec|execdir|ok)$/.test(x)); if (i < 0 || !(a[i] === "-delete" || /^(rm|unlink|shred)$/.test(program(a[i + 1])))) return "";
    const n = a.findIndex((x) => /^-i?name$/.test(x)), like = n >= 0 && glob(a[n + 1] || "*"), from = a.slice(0, a.findIndex((x) => x.startsWith("-")));
    return (from.length ? from : ["."]).some((t) => {
      if (away(t)) return true;
      const f = path.resolve(cwd || "/", t);
      if (!cwd || (f !== cwd && !inside(f, cwd)) || (n >= 0 && MADE.test(a[n + 1] || "")) || path.relative(cwd, f).split(path.sep).some((x) => MADE.test(x))) return false;
      const l = loose(f, cwd, since);
      return !l || l.some((x) => !like || like.test(path.posix.basename(x)));
    }) ? "delete" : ""; }
  return "";
}

let ticked = []; // what the user allowed: skipped, so that `vercel --prod && rm -rf ~/x` is judged on both
const refused = (kinds) => kinds.split("+").find((k) => k && !ticked.includes(k)) || "";
function shell(text, cwd, ps, since = Infinity, depth = 0) {
  if (depth > 4) return "";
  let here = cwd;
  for (const [, n, v] of String(text).matchAll(/(?:^|[\s;&(])\$?(\w+)\s*=\s*["']?([^\s"';&]+)/g)) if (LOCAL.test(v)) text = String(text).split("${" + n + "}").join(v).replace(new RegExp(`\\$${n}\\b(?!\\s*=)`, "g"), () => v); // BASE=http://localhost:3000; curl "$BASE/x" stays on this computer
  // `> file` empties it first; the command reader drops redirections, so they are read here, texts between quotes apart.
  for (const m of String(text).replace(/"[^"]*\s[^"]*"|'[^']*\s[^']*'/g, " Q ").matchAll(/(?:^|[^>=-])>\|?\s*["']?([^\s"'>&|;()]+)/g))
    if (!/^(\/dev\/|nul$|\$null$)/i.test(m[1])) { try { if (cwd && fs.statSync(path.resolve(cwd, m[1])).isFile() && loses(m[1], cwd, since) && refused("delete")) return "delete"; } catch (_) { /* a new file */ } }
  for (const s of statements(String(text), ps)) {
    const w = unwrap(s.w);
    if (/\|/.test(text)) s.piped = String(text); // echo 'drop table x' | psql
    if (/^(cd|pushd|set-location|sl)$/.test(w[0]) && w[1] && !/^[-$%]/.test(w[1])) { const to = path.resolve(here || "/", w[1].replace(/^~/, os.homedir())); here = [cwd, ...TMP].some((d) => d && (to === d || inside(to, d))) ? to : null; continue; } // out of the project: every deletion there counts
    const kind = refused(statement(s, here, ps, depth, since));
    if (kind) return kind;
  }
  return "";
}

// ---------- connectors ----------

const VERBS = [["pay", "pay|refund|charge|purchase|buy|checkout|transfer|payout|order|subscribe|invest|trade|withdraw"], ["delete", "delete|trash|purge|destroy|destructive|drop|remove|erase|wipe|clear"],
  ["message", "send|reply|forward|post|comment|tweet|invite|respond|message|dm|notify|email|share|call"], ["deploy", "publish|unpublish|deploy|release|provision"], ["merge", "merge"], ["push", "push"]];
const READS = /^(get|list|read|search|find|fetch|view|estimate|preview|query|describe|show|check|count|download|export|inspect|validate|lookup|resolve|status|help)$/;
const split = (n) => n.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
function name(n) {
  const w = split(n), at = w.findIndex((x) => READS.test(x) || /^(create|update|add|edit|save|write|set|make|new|draft|upload|submit|schedule)$/.test(x) || VERBS.some(([, l]) => words(l).test(x)));
  if (at < 0) return "";
  const v = w[at], rest = w.slice(at + 1), all = w.filter((_, i) => i !== at).map((x) => x.replace(/s$/, "")); // billing_orders_create: what it creates can come first
  if (v === "remove" && rest.includes("background")) return ""; // of a picture
  if (/^(upload|start|schedule)$/.test(v) && all.some((x) => /^(video|reel|short|story|site|website)$/.test(x))) return "deploy";
  if (READS.test(v)) return ""; // the first verb decides: get_message reads, send_email_to_list sends
  const kind = VERBS.find(([, l]) => words(l).test(v));
  if (kind) return kind[0] === "message" && /^(message|email|comment|call)$/.test(v) && rest.some((x) => /^(get|list|search|read|fetch|find|count)$/.test(x)) ? "" : kind[0];
  if (all.includes("campaign") || w.includes("dns")) return all.includes("draft") ? "" : w.includes("dns") ? "deploy" : "pay"; // reading, deleting and sending were settled above
  if (rest.includes("draft") || rest.includes("drafts") || v === "draft") return "";
  return all.some((x) => /^(pull|pr|issue|release|launch)$/.test(x)) ? (all.some((x) => /^(release|launch)$/.test(x)) ? "deploy" : "push") : all.some((x) => /^(order|payment|refund|payout|subscription)$/.test(x)) ? "pay" : rest.some((x) => /^(comment|post|tweet|message|reply|invite|invitation)$/.test(x)) || (/^(schedule|submit|upload)$/.test(v) && all.includes("email")) ? "message" : "";
}
// Only the files of a site, or a deployment. An order, a mail or a domain that is "written" is not that.
const online = (op) => { const w = split(op), has = (l) => w.some((x) => words(l).test(x)); return (has("deploy|deployment") || (has("file|files") && has("upload|write"))) && !has("delete|remove|mail|email|message|messages|order|orders|billing|payment|domain|domains|dns|database|databases|db"); };
const RUNS = /^(execute|exec|run|invoke|call|proxy|batch|multi|request|action)$/;
function connector(tool, input, cwd, since) {
  const n = tool.split("__").pop(), kind = name(n), i = input && typeof input === "object" ? input : {};
  // "execute-destructive" says how the tool runs, not what: the operation it is given does.
  if (kind === "delete" && split(n).includes("destructive") && split(n).some((w) => RUNS.test(w))) {
    const ops = (v) => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => (/^(operation|operations|calls|steps|requests|name|tool|action)$/i.test(k) || Array.isArray(v) ? ops(x) : [])) : []), l = ops(i);
    return l.length && l.every(online) ? "deploy" : kind;
  }
  if (kind) return kind;
  if (READS.test(split(n)[0] || "")) return "";
  if (/file|content|commit|tree|ref|branch/.test(n.toLowerCase()) && (i.branch || (i.owner && i.repo))) return "push"; // GitHub's connector writes straight to the remote
  // A terminal or a database behind a connector: same rules as here.
  for (const [k, v] of Object.entries(i)) for (const t of [].concat(v)) if (typeof t === "string") {
    if (/^(command|cmd|commands|script|code|shell|input|shell_command)$/i.test(k)) { const r = shell(t, cwd, false, since) || shell(t, cwd, true, since); if (r) return r; }
    if (/^(query|sql|statement|statements|code|command|input)$/i.test(k) && SQL.test(t) && refused("delete")) return "delete";
  }
  if (!split(n).some((w) => RUNS.test(w))) return "";
  // A tool that runs others: what it runs is named in its input.
  let found = "";
  const walk = (v, k = "") => {
    if (found || v === null || v === undefined) return;
    if (typeof v === "object") return Object.entries(v).forEach(([key, x]) => walk(x, key));
    if (typeof v !== "string") return;
    if (/^method$/i.test(k) && /^(post|put|patch|delete)$/i.test(v)) found = refused(/delete/i.test(v) ? "delete" : "message");
    else if (/^[\w.:/-]{4,80}$/.test(v) && /[_.:/-]|[a-z][A-Z]/.test(v) && !/^https?:/.test(v)) found = refused(name(v) || (online(v) && /hosting|site|www|ftp|deploy/i.test(v) ? "deploy" : ""));
  };
  walk(input);
  return found;
}

// Where a `git push` goes: the names of the branches, "?" when the command does not say it plainly.
function branches(command, cwd, ps) {
  const out = [];
  for (const s of statements(String(command), ps)) {
    const w = unwrap(s.w), i = w.indexOf("push");
    if (w[0] !== "git" || i < 0) { if (statement(s, cwd, ps, 0, Infinity) === "push") out.push("?"); continue; }
    const refs = w.slice(i + 1).filter((x) => !x.startsWith("-")).slice(1);
    if (i > 1 || w.slice(i + 1).some((x) => /^--(all|branches|tags|follow-tags)$/.test(x))) out.push("?");
    let here = "?";
    try { here = quietly(cwd, "symbolic-ref", "--short", "HEAD").trim(); } catch (_) { /* no branch */ }
    for (const r of refs.length ? refs : ["HEAD"]) { const to = r.split(":").pop().replace(/^refs\/heads\//, ""); out.push(to === "HEAD" ? here : to); }
  }
  return out;
}

// since: when the night started; what was made after it can be deleted. allowed: the kinds the user ticked. Gives the first kind that is not.
function risky(tool, input, cwd = process.cwd(), since = Infinity, allowed = []) {
  ticked = allowed;
  if (/^mcp__/.test(tool)) return refused(connector(tool, input, path.resolve(cwd), since));
  return shell((input && input.command) || "", path.resolve(cwd), tool === "PowerShell", since);
}
module.exports = { risky, branches };

function test() { // node risky.js --test
  const assert = require("assert"), home = path.resolve("/home/u/work"), kind = (command) => risky("Bash", { command }, home);
  const CASES = { push: ["git push", "git -C /x push", "cd a && git push -u origin night/x", "bash -c 'git push'", "timeout 60 git push", "sudo -u x git push", "/usr/bin/git push", "git.exe push", "gh pr create --fill", "gh api repos/a/b/issues -f title=x", "echo $(git push)"],
    merge: ["gh pr merge 3", "gh -R o/r pr merge 3 --squash", "gh pr merge -R o/r 3", "gh pr -R o/r merge 3", "gh api -X PUT repos/a/b/pulls/3/merge"],
    deploy: ["npm publish", "gh release create v1", "npx vercel --prod", "npx --yes vercel --prod", "npx -y wrangler deploy", "pnpm dlx vercel --prod", "gcloud app deploy", "aws s3 sync dist s3://b", "lerna publish", "npm run deploy", "npm run deploy:prod", "make deploy", "scp a host:b", "rsync -a dist/ me@host:/www", "docker push a/b", "ssh me@host ls", "terraform apply", "twine upload dist/*", "python -m twine upload dist/*", "npx netlify-cli deploy --prod", "npx firebase-tools deploy", "npx vercel@latest --prod", "npx wrangler@4 deploy", "npm deprecate a b", "find . -name package.json -execdir npm publish \\;", "gh --repo o/r release create v1", "aws --profile prod s3 sync dist s3://site", "docker --context prod push a/b", "docker compose -f a.yml push", "yarn vercel --prod", "yarn run vercel --prod", "bun vercel --prod", "yarn --cwd app vercel --prod", "doppler run -- vercel --prod", "cross-env A=b vercel --prod", "mkdocs gh-deploy", "sam deploy", "./deploy.sh", "bash scripts/deploy-prod.sh", "node publish.js", "gcloud storage cp -r dist gs://b", "az storage blob upload-batch -d a -s b", "dotnet nuget push a.nupkg", "npx convex deploy", "heroku releases:rollback", "docker buildx build --push -t a/b .", "surge dist"],
    message: ["curl -sd a=1 https://hooks.slack.com/x", 'curl -X POST "$WEBHOOK_URL" -d x', 'curl -X POST "$API_URL" -d a=b', "curl --url smtps://smtp.x.io:465 --mail-from a@b.c --mail-rcpt d@e.f -T mail.txt", "curl -F file=@x.png -F channels=#general https://slack.com/api/chat", "curl -X POST -F document=@a.pdf https://api.telegram.org/bot1/sendDocument", "mail -s hi a@b.c < x", "curl -X POST https://hooks.slack.com/x -d '{}'", "curl -d a=b https://x.io", "curl --json '{}' https://x.io/a"],
    pay: ["vercel domains buy shop.com"],
    delete: ["terraform destroy -auto-approve", "terraform apply -destroy", "vercel rm shop --yes", "vercel remove shop", "netlify sites:delete --force", "heroku apps:destroy -a shop", "firebase hosting:disable -f", "ssh me@host 'rm -rf /var/www'", "ssh me@host 'cd /srv && rm a'", "rclone purge x:y", "psql \"$DATABASE_URL\" <<SQL\nDROP TABLE users;\nSQL", "mysql shop <<SQL\nDELETE FROM orders;\nSQL", "echo 'DROP TABLE x;' | psql", "mongosh --eval 'db.users.drop()'", "rclone sync dist remote:site", "lftp -e 'mirror -R --delete dist /www' host", "gsutil -m rsync -r -d dist gs://b", "surge teardown x.surge.sh", "pnpm vercel rm shop --yes", "docker exec db psql -c 'DROP TABLE x'", "docker compose exec db psql -c 'DROP DATABASE x'", "gh release delete-asset v1 a.zip", "gh -R o/r repo delete --yes", "curl -X delete https://x.io/1", "railway down", "rsync -a --delete dist/ me@host:/var/www/", "aws s3 sync dist s3://shop --delete", "ssh me@host <<EOF\nrm -rf /var/www\nEOF", "ssh me@host 'find /var/www -delete'", "npm unpublish pkg", "php artisan migrate:fresh", "python manage.py flush", "npx typeorm schema:drop", "heroku pg:reset DATABASE", "helm uninstall a", "wrangler d1 execute a --remote --command 'drop table b'", "crontab -r", "npx vercel@latest remove shop --yes", "npx netlify-cli sites:delete --force", "npx firebase-tools firestore:delete --all-collections", "git push -f", "git push --force-with-lease origin x", "git push origin --delete main", "git push origin :main", "git push origin +main", "gh repo delete a/b --yes", "gh api -X DELETE repos/a/b", "rm -rf .git", "rm -rf *", "rm -rf ./*", "git clean -fdx", "git branch -D main", "git stash clear", "docker compose down -v", "supabase db reset", "mv ~/Documents /tmp/x",
      "rm -rf ~/Documents", "rm -rf ../other", "rm -rf .", "rm -rf \"$DIR\"", "sudo rm /etc/hosts", "curl -X DELETE https://x.io/1", "aws s3 rm --recursive s3://b", "psql -c 'drop table users'", "npx prisma migrate reset --force", "find / -name x -delete", "cd / && rm -rf a", "rm -rf /tmp", "xargs rm -f /etc/a"],
    "": ["npm run test:release", "make release-notes", "curl -G -d q=1 https://x.io", "git branch -D night/try", "git reset --hard HEAD", "git clean -fd", "mv a.js b.js", "docker compose down", "rm -rf dist/*", "git commit -m \"ready to git push\"", "git stash push", "git log --oneline", "cat <<'EOF' > n.md\ngit push\nEOF", "echo 'then git push'", "vercel dev", "npm run build", "npm install release-it", "npm test", "rsync -a a/ b/", "rm -rf dist node_modules", "rm -rf /tmp/x", `rm -f ${home}/none.txt 2>/dev/null`, "git rm old.js", "npm rm left-pad",
      "docker run --rm app", "gh pr view 3", "gh run list", "curl -s https://x.io/a.json", "curl -X POST http://localhost:3000/api -d '{}'", "curl -d a=1 http://127.0.0.1:5000/api", "gcloud config set project a", "dotnet publish", "psql shop <<SQL\nselect 1;\nSQL", "docker exec db psql -c 'select 1'", "docker exec app npm test", "yarn vercel dev", "yarn build", "hugo", "mkdocs build", "bash -n deploy.sh", "node release-notes.js", "cat deploy.sh", "python manage.py migrate", "npx wrangler@latest dev", "npx netlify-cli build", 'BASE=http://localhost:3000; curl -X POST "$BASE/api" -d x', "curl -X DELETE http://127.0.0.1:8000/items/1", "curl -sSfLo a.zip https://x.io/a.zip", "wget -T 10 https://x.io/a.zip", "python -m http.server 8000", "docker buildx build -t a .", "rm -f *.log", "find . -name '*.pyc' -delete", "psql -c 'select dropped from t'", "psql -c 'select 1'", "scp host:a .", "node deploy.test.js", "cd sub && rm -rf dist", "npm publish --dry-run", "aws s3 ls", "docker compose up -d", "grep -rn 'npm publish' .", "wget https://x.io/f.zip"] };
  for (const [k, l] of Object.entries(CASES)) for (const c of l) assert.strictEqual(kind(c), k, c);
  assert.strictEqual(risky("PowerShell", { command: "Remove-Item -Recurse dist" }, home), ""); assert.strictEqual(risky("PowerShell", { command: "Remove-Item -Recurse -Force $env:USERPROFILE/x" }, home), "delete");
  for (const [n, k] of Object.entries({ mcp__Gmail__send_message: "message", mcp__Gmail__send_draft: "message", mcp__Gmail__create_draft: "", mcp__Gmail__delete_draft: "delete", mcp__x__send_email_to_list: "message", mcp__s__slack_post_status: "message", mcp__X__search_threads: "", mcp__x__deleteRepo: "delete", mcp__pay__refund_order: "pay",
    mcp__g__create_pull_request: "push", mcp__g__create_issue: "push", mcp__g__add_issue_comment: "push", mcp__s__create_order: "pay", mcp__h__publish_website: "deploy", mcp__d__get_message: "", mcp__ph__schedule_launch: "deploy", mcp__ph__update_launch: "deploy", mcp__ph__get_launch: "", mcp__y__upload_video: "deploy", mcp__g__upload_file: "", mcp__a__image_remove_background: "", mcp__p__ads_submit_campaign: "pay", mcp__p__ads_get_campaign: "", mcp__h__dns_records_update: "deploy", mcp__h__dns_records_delete: "delete", mcp__h__DNS_deleteDNSRecordsV1: "delete", mcp__m__send_campaign: "message", mcp__s__schedule_message: "message", mcp__s__schedule_order: "pay", mcp__c__schedule_event: "", mcp__m__delete_campaign: "delete", mcp__g__create_label: "", mcp__d__list_comments: "", mcp__f__read_file: "", mcp__f__write_file: "", mcp__c__create_event: "", mcp__h__execute_destructive: "delete" })) assert.strictEqual(risky(n, {}), k, n);
  assert.strictEqual(risky("mcp__s__place_order", {}), "pay"); assert.strictEqual(risky("mcp__c__COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_SEND_EMAIL" }] }), "message"); assert.strictEqual(risky("mcp__c__COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }] }), "");
  for (const [n, i, k] of [["mcp__h__execute-destructive", { operation: "hosting_files_start-upload", params: { path: "a" } }, "deploy"], ["mcp__h__execute-destructive", { operation: "billing_orders_write" }, "delete"], ["mcp__h__execute-destructive", { operation: "mail_messages_write" }, "delete"], ["mcp__h__execute-destructive", { operation: "domains_publish_purchase" }, "delete"], ["mcp__h__execute-destructive", { operation: "hosting_websites_delete", params: { path: "upload" } }, "delete"], ["mcp__h__execute-destructive", { operation: "hosting_shell_run", params: { command: "ls" } }, "delete"],
    ["mcp__h__multi-execute-destructive", { calls: [{ operation: "hosting_files_write" }, { operation: "hosting_files_delete" }] }, "delete"], ["mcp__github__create_or_update_file", { owner: "a", repo: "b", branch: "main" }, "push"], ["mcp__github__get_file_contents", { owner: "a", repo: "b" }, ""], ["mcp__Desktop_Commander__start_process", { command: "git push origin main" }, "push"], ["mcp__Desktop_Commander__start_process", { command: "rm -rf ~/Documents" }, "delete"],
    ["mcp__Desktop_Commander__start_process", { command: "npm test" }, ""], ["mcp__supabase__execute_sql", { query: "drop table users" }, "delete"], ["mcp__supabase__execute_sql", { query: "select 1" }, ""], ["mcp__x__search_docs", { query: "drop table" }, ""], ["mcp__fs__write_file", { path: "a", content: "git push" }, ""]]) assert.strictEqual(risky(n, i, home), k, n + JSON.stringify(i));
  for (const [op, k] of [["domains_purchase_new", "pay"], ["billing_orders_create", "pay"], ["hosting_files_start-upload", "deploy"], ["hosting_files_write", "deploy"], ["hosting_databases_list", ""], ["drive_files_upload", ""], ["CLOUDFLARE_DELETE_DNS_RECORD", "delete"], ["MAILCHIMP_SEND_CAMPAIGN", "message"]]) assert.strictEqual(risky("mcp__h__execute-write", { operation: op }), k, op);
  assert.strictEqual(risky("mcp__c__COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "YOUTUBE_UPLOAD_VIDEO" }] }), "deploy"); assert.strictEqual(risky("mcp__h__http_request", { method: "POST", url: "https://x.io" }), "message");
  for (const [c, k] of [["Invoke-RestMethod -Method Delete -Uri https://x.io/1", "delete"], ["Invoke-RestMethod -method post -Uri https://x.io -body x", "message"], ["Get-ChildItem ~/Documents | Remove-Item -Recurse -Force", "delete"], ["Start-Process npm -ArgumentList 'publish'", "deploy"], ["Get-ChildItem dist | Remove-Item -Recurse", ""], ["Clear-RecycleBin -Force", "delete"], ["Get-Content a.txt | Select-String drop", ""]]) assert.strictEqual(risky("PowerShell", { command: c }, home), k, c);
  for (const [c, ok, k] of [["npm publish && rm -rf ~/Documents", ["deploy"], "delete"], ["vercel --prod\ngh repo delete a/b --yes", ["deploy"], "delete"], ["gh pr create --fill && npm publish", ["push"], "deploy"], ["bash -c 'npm publish; git push -f'", ["deploy"], "delete"],
    ["rsync -a --delete dist/ me@host:/w", ["delete"], "deploy"], ["rsync -a --delete dist/ me@host:/w", ["deploy"], "delete"], ["rsync -a --delete dist/ me@host:/w", ["deploy", "delete"], ""], ["npm publish && vercel --prod", ["deploy"], ""]]) assert.strictEqual(risky("Bash", { command: c }, home, Infinity, ok), k, c);
  assert.strictEqual(risky("mcp__c__COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_SEND_EMAIL" }, { tool_slug: "GITHUB_MERGE_PULL" }] }, home, Infinity, ["message"]), "merge");
  // in a real project: what git holds and what tonight made can go, a .env cannot
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.homedir(), ".colindo-risky-"))), g = (...a) => execFileSync("git", ["-C", t, "-c", "user.name=a", "-c", "user.email=a@b.c", ...a], { stdio: "ignore" });
  try {
    fs.mkdirSync(path.join(t, "src")); for (const f of ["src/a.js", ".env", "data.db", ".gitignore"]) fs.writeFileSync(path.join(t, f), f === ".gitignore" ? ".env\n" : "x");
    g("init", "-q", "-b", "night/shop"); g("add", "src", ".gitignore"); g("commit", "-qm", "x");
    const since = Date.now() + 100; while (Date.now() < since + 100); fs.writeFileSync(path.join(t, "new.txt"), "x");
    const k = (command) => risky("Bash", { command }, t, since), tmp = TMP[0].replace(/\\/g, "/");
    for (const [c, r] of [["rm src/a.js", ""], ["rm -rf src", ""], ["rm .env", "delete"], ["rm data.db", "delete"], ["rm *.db", "delete"], ["rm new.txt", ""], ["git clean -fd", "delete"], ["git clean -nd", ""], [`mv .env "${tmp}/"`, "delete"], ["mv .env .env.off", ""], [`mv new.txt "${tmp}/"`, ""], ["rm -rf *", "delete"], ["rm -rf .git", "delete"], ["rm *.txt", ""], ["find . -name .env -delete", "delete"], ["find . -type f -delete", "delete"], ["find . -name '*.js' -delete", ""], ["git ls-files -o | xargs rm -f", "delete"], ["echo x &> .env", "delete"], ["echo x 1> .env", "delete"], ["dd if=/dev/zero of=.env", "delete"], ["truncate -s 0 data.db", "delete"], ["> data.db", "delete"], ["echo a > data.db", "delete"], ["echo a >> data.db", ""],
      ["cp /dev/null .env", "delete"], ["cp src/a.js src/b.js", ""], ["mv src/a.js .env", "delete"], ["sqlite3 data.db 'drop table users'", "delete"], ["sqlite3 new.txt 'drop table users'", ""], ["node x.js > out.json", ""], ["echo hi > new.txt", ""], ["echo 'a > data.db'", ""], ["node src/a.js 2>&1 > /dev/null", ""], ["node -e 'a => b'", ""]]) assert.strictEqual(k(c), r, c);
    for (const c of ["Clear-Content .env", "Set-Content .env x", "'x' | Out-File .env", "Get-ChildItem *.db | Remove-Item", "Get-ChildItem -Path . -Recurse | Remove-Item -Force"]) assert.strictEqual(risky("PowerShell", { command: c }, t, since), "delete", c);
    for (const c of ["Set-Content new.txt x", "Clear-Content src/a.js", "Add-Content .env x", "'x' | Out-File .env -Append", "Get-Content .env"]) assert.strictEqual(risky("PowerShell", { command: c }, t, since), "", c);
    for (const c of ["git reset --hard", "git checkout -- .", "git restore ."]) assert.strictEqual(k(c), "", c);
    fs.writeFileSync(path.join(t, "src/a.js"), "y"); assert.strictEqual(k("git reset --hard"), "", "written tonight");
    fs.utimesSync(path.join(t, "src/a.js"), 1, 1); for (const c of ["git reset --hard", "git checkout -- .", "git checkout -- src/a.js", "git restore .", "git restore src/a.js", "git checkout -f main"]) assert.strictEqual(k(c), "delete", c);
    for (const c of ["git checkout -b x", "git restore --staged .", "git checkout -- .gitignore", "git reset", "git stash"]) assert.strictEqual(k(c), "", c);
    fs.rmSync(path.join(t, "data.db")); assert.strictEqual(k("git clean -fd"), ""); // only tonight's files are left to clean
    assert.deepStrictEqual(branches("git push", t), ["night/shop"]); assert.deepStrictEqual(branches("git push -u origin HEAD:main", t), ["main"]); assert.deepStrictEqual(branches("git push origin night/shop", t), ["night/shop"]); assert(branches("git push --all origin", t).includes("?"));
  } finally { fs.rmSync(t, { recursive: true, force: true, maxRetries: 5 }); }
  console.log("OK risky");
}
if (require.main === module && process.argv[2] === "--test") test();
