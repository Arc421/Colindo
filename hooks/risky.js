// risky.js: what a tool call would do that cannot be undone, for night mode (night.js): "push", "deploy", "message", "delete", "pay" or "".
// shortcut: it reads the words of commands and the names of connector tools, it runs nothing: a script that sends by itself, or a click in a browser, gets through. Claude Code's own permissions stay in charge.
const path = require("path"), os = require("os");
const { statements } = require("./guard.js");

const TMP = [os.tmpdir(), "/tmp", "/private/tmp", "/var/folders"].map((d) => path.resolve(d));
const inside = (p, root) => { const r = path.relative(root, p); return !!r && !path.isAbsolute(r) && r.split(path.sep)[0] !== ".."; }; // strictly
const program = (w) => (w || "").replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|ps1)$/i, "").toLowerCase();

// A path that a deletion must not touch: neither in the project (cwd; null once the command has left it) nor in a temporary folder. An unknown variable could be anywhere.
function far(t, cwd) {
  const p = t.replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=$|[\\/])/i, os.homedir().replace(/\$/g, "$$$$")).replace(/^(?:\$PWD|\$\{PWD\}|\$\(\))(?=$|[\\/])/, cwd || "/").replace(/^(?:\$TMPDIR|\$\{TMPDIR\}|\$env:TEMP|%TEMP%)(?=[\\/])/i, TMP[0]);
  if (/^[$%]/.test(p)) return true;
  const full = path.resolve(cwd || "/", p.replace(/[\\/]?\*.*$/, "") || (p.startsWith("*") ? "x" : p));
  return ![cwd, ...TMP].some((d) => d && inside(full, d));
}

const WRAPS = { sudo: /^-[ugCDhpRrT]$/, doas: /^-[uC]$/, timeout: /^-[ks]$/, env: /^-[uCS]$/, nice: /^-n$/, ionice: /^-[cn]$/, stdbuf: /^-[ioe]$/, xargs: /^-[adEILnPs]$/, watch: /^-n$/, time: /^$/, nohup: /^$/, exec: /^$/, command: /^$/, builtin: /^$/, start: /^$/,
  npx: /^(-p|--package|-c)$/, bunx: /^$/, pnpx: /^$/, uvx: /^--from$/, caffeinate: /^-[tw]$/, "systemd-inhibit": /^$/, then: /^$/, do: /^$/, else: /^$/, if: /^$/, while: /^$/, until: /^$/, "!": /^$/, "&": /^$/, ".": /^$/ };
// The program really started, once what only wraps it is taken off: `sudo -u me timeout 60 npx --yes vercel --prod` is vercel.
function unwrap(w) {
  w = w.slice();
  for (let n = 0; n < 12 && w.length; n++) {
    if (/^\w+=/.test(w[0])) { w.shift(); continue; }
    const p = program(w[0]);
    if (/^(pnpm|yarn|npm|bun|uv|poetry|pipenv|bundle)$/.test(p) && /^(dlx|exec|x|run)$/.test(w[1]) && !(w[1] === "run" && /^(pnpm|yarn|npm|bun)$/.test(p))) w.splice(0, 2);
    else if (p in WRAPS) w.shift();
    else break;
    while (/^-/.test(w[0] || "")) w.splice(0, WRAPS[p] && WRAPS[p].test(w[0]) ? 2 : 1);
    if (p === "timeout") w.shift();
  }
  return [program(w[0]), ...w.slice(1)];
}

const words = (l) => new RegExp(`^(${l})$`);
const GH = words("create|merge|close|delete|edit|comment|review|run|set|upload|fork|rename|archive|reopen|ready|sync|enable|disable|cancel|rerun|lock|transfer|pin");
const CLOUD = words("aws|gcloud|az|gsutil|vercel|netlify|firebase|wrangler|fly|flyctl|railway|surge|eas|serverless|sls|sst|cdk|heroku|doctl|hostinger|terraform|tofu|pulumi|kubectl|helm|ansible-playbook|supabase|render|amplify|cap|kamal|gh-pages|dokku");
const LOCAL = /^(https?:\/\/)?(localhost|127\.|0\.0\.0\.0|\[::1\]|[\w-]+\.(test|localhost|local))(?=[:/]|$)/i;

function statement(s, cwd, ps, depth) {
  const [p, ...a] = unwrap(s.w), args = a.filter((x) => !x.startsWith("-")), has = (r) => a.some((x) => r.test(x)), sub = args[0] || "";
  if (!p || has(/^(--dry-run(=.*)?|--help)$/)) return "";
  const nested = (t) => shell(t, cwd, ps, depth + 1);
  if (/^(bash|sh|zsh|dash|ksh|fish|pwsh|powershell|cmd|su|ssh)$/.test(p) && p !== "ssh") { const i = a.findIndex((x) => /^(-\w*c|-command|\/c)$/i.test(x)); return i >= 0 ? nested(/^cmd$|^p/.test(p) ? a.slice(i + 1).join(" ") : a[i + 1] || "") : s.doc.map(nested).find(Boolean) || ""; }
  if (/^(eval|iex|invoke-expression)$/.test(p)) return nested(a.join(" "));
  if (p === "git") {
    let i = 0; while (i < a.length && a[i].startsWith("-")) i += /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(a[i]) ? 2 : 1;
    return /^(push|send-pack|send-email)$/.test(a[i]) || (a[i] === "subtree" && a[i + 1] === "push") || (a[i] === "lfs" && a[i + 1] === "push") ? "push" : "";
  }
  if (p === "gh" || p === "glab") {
    if (sub === "api") return has(/^(-f|-F|--field|--raw-field|--input)$/) || /(-X|--method)[ =]?(post|put|patch|delete)\b/i.test(a.join(" ")) ? "push" : "";
    return GH.test(args[1] || "") ? "push" : "";
  }
  if (/^(npm|pnpm|yarn|bun|cargo|poetry|gem|vsce|ovsx|uv|lerna|nx|changeset|twine|docker|podman|flutter|dart|mvn|gradle|gradlew|rake|make|just|task|composer|deno)$/.test(p)) {
    if (args.some((x) => /^(publish|unpublish|deploy|release|upload)([:_-].*)?$|[:_-](publish|deploy|release|prod)$/i.test(x)) && !/^(add|install|i|remove|rm|uninstall|build|test)$/.test(sub)) return "deploy";
    return (/^(docker|podman|gem)$/.test(p) && sub === "push") || (p === "docker" && sub === "compose" && args[1] === "push") ? "deploy" : "";
  }
  if (/^(npm-publish|semantic-release|np|release-it|goreleaser|capistrano)$/.test(p)) return "deploy";
  if (CLOUD.test(p)) {
    if (/^(vercel|netlify)$/.test(p)) return !sub || !/^(dev|build|link|env|ls|list|logs|inspect|login|whoami|pull|status|init|help)$/.test(sub) ? (has(/^(--version|-v)$/) ? "" : "deploy") : "";
    if (/^(terraform|tofu|pulumi)$/.test(p)) return /^(apply|destroy|up|import)$/.test(sub) ? "deploy" : "";
    if (args.some((x) => /^(rm|rb|delete|destroy|terminate|purge|remove|drop)$|^(delete|terminate|remove|purge)-/.test(x))) return "delete";
    if (p === "aws" && sub === "s3" && /^(cp|mv|sync)$/.test(args[1])) return /^s3:/.test(args[args.length - 1]) || /^s3:/.test(args[3] || "") ? "deploy" : "";
    if (p === "gsutil") return /^(cp|mv|rsync)$/.test(sub) && /^gs:/.test(args[args.length - 1]) ? "deploy" : "";
    return args.some((x) => /^(deploy|publish|up|submit|release|promote|apply|create|update|install|upgrade|rollback|push|scale|set|secret|migrate)$|^(put|create|update|publish|run|start|stop|send)-/.test(x)) || /^(surge|gh-pages|ansible-playbook|kamal|cap)$/.test(p) ? "deploy" : "";
  }
  if (/^(ssh|scp|sftp|lftp|ftp|ncftpput|rclone)$/.test(p)) return p === "scp" && !args[args.length - 1].includes(":") ? "" : p === "rclone" && !/^(copy|sync|move|delete|purge)/.test(sub) ? "" : has(/^(-V|--version)$/) ? "" : "deploy";
  if (p === "rsync") return /^[^/\\]{2,}:/.test(args[args.length - 1] || "") ? "deploy" : "";
  if (/^(curl|wget|http|https|xh|invoke-webrequest|invoke-restmethod|iwr|irm)$/.test(p)) {
    const line = a.join(" "), url = args.find((x) => /^https?:|^[\w-]+(\.[\w-]+)+/.test(x)) || "";
    if (args.some((x) => LOCAL.test(x))) return "";
    if (/(^|\s)(-X\s?|--request[ =]|--method[ =]|-Method\s)?DELETE(\s|$)/.test(line)) return "delete";
    return url && (/(^|\s)(-X\s?|--request[ =]|--method[ =]|-Method\s)?(POST|PUT|PATCH)(\s|$)/i.test(line) || has(/^(-d|-F|-T|--data.*|--json|--form.*|--upload-file|--post-.*|-Body|-InFile)$/) || has(/^-[dF]./)) ? "message" : "";
  }
  if (/^(sendmail|mail|mailx|mutt|msmtp|swaks|send-mailmessage)$/.test(p)) return "message";
  if (/^(psql|mysql|mariadb|mongosh?|sqlcmd|redis-cli)$/.test(p)) return /\b(drop|truncate|delete\s+from|flushall|flushdb|deleteMany|dropDatabase)\b/i.test(a.join(" ") + s.doc.join(" ")) ? "delete" : "";
  if (p === "prisma") return (sub === "migrate" && /^(reset|deploy)$/.test(args[1])) || (sub === "db" && has(/^--(force-reset|accept-data-loss)$/)) ? "delete" : "";
  if (/^(rails|rake|artisan)$/.test(p) && has(/^db:(drop|reset)$|^migrate:(fresh|reset)$/)) return "delete";
  if (/^(dropdb|mkfs(\..*)?|dd|diskpart|format|wipefs|shred)$/.test(p)) return p === "dd" && !has(/^of=\/dev\/(?!null)/) ? "" : p === "shred" && !args.some((t) => far(t, cwd)) ? "" : "delete";
  if (/^(rm|rmdir|rd|del|erase|remove-item|ri|trash|unlink)$/.test(p)) return a.filter((t) => !/^-|^\/[a-z]$/i.test(t) && !/^(SilentlyContinue|Stop)$/.test(t)).some((t) => far(t, cwd)) ? "delete" : "";
  if (p === "find") { const i = a.findIndex((x) => /^-(delete|exec|execdir|ok)$/.test(x)); return i >= 0 && (a[i] === "-delete" || /^(rm|unlink|shred)$/.test(program(a[i + 1]))) && args.slice(0, Math.max(1, a.findIndex((x) => x.startsWith("-")))).some((t) => far(t, cwd) && !(cwd && path.resolve(cwd, t) === cwd)) ? "delete" : ""; }
  return "";
}

function shell(text, cwd, ps, depth = 0) {
  if (depth > 4) return "";
  let here = cwd;
  for (const s of statements(String(text), ps)) {
    const w = unwrap(s.w);
    if (/^(cd|pushd|set-location|sl)$/.test(w[0]) && w[1] && !/^[-$%]/.test(w[1])) { const to = path.resolve(here || "/", w[1].replace(/^~/, os.homedir())); here = [cwd, ...TMP].some((d) => d && (to === d || inside(to, d))) ? to : null; continue; } // out of the project: every deletion there counts
    const kind = statement(s, here, ps, depth);
    if (kind) return kind;
  }
  return "";
}

// ---------- connectors ----------

const VERBS = [["pay", "pay|refund|charge|purchase|buy|checkout|transfer|payout|order|subscribe|invest|trade|withdraw"], ["delete", "delete|trash|purge|destroy|destructive|drop|remove|erase|wipe|clear"],
  ["message", "send|reply|forward|post|comment|tweet|invite|respond|message|dm|notify|email|share|call"], ["deploy", "publish|unpublish|deploy|release|provision"], ["push", "push|merge"]];
const READS = /^(get|list|read|search|find|fetch|view|estimate|preview|query|describe|show|check|count|download|export|inspect|validate|lookup|resolve|status|help)$/;
const split = (n) => n.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
function name(n) {
  const w = split(n), at = w.findIndex((x) => READS.test(x) || /^(create|update|add|edit|save|write|set|make|new|draft)$/.test(x) || VERBS.some(([, l]) => words(l).test(x)));
  if (at < 0) return "";
  const v = w[at], rest = w.slice(at + 1);
  if (READS.test(v)) return ""; // the first verb decides: get_message reads, send_email_to_list sends
  const kind = VERBS.find(([, l]) => words(l).test(v));
  if (kind) return kind[0] === "message" && /^(message|email|comment|call)$/.test(v) && rest.some((x) => /^(get|list|search|read|fetch|find|count)$/.test(x)) ? "" : kind[0];
  if (rest.includes("draft") || rest.includes("drafts") || v === "draft") return "";
  return rest.some((x) => /^(pull|pr|issue|release)$/.test(x)) ? (rest.includes("release") ? "deploy" : "push") : rest.some((x) => /^(order|payment|refund|payout|subscription)$/.test(x)) ? "pay" : rest.some((x) => /^(comment|post|tweet|message|reply|invite|invitation)$/.test(x)) ? "message" : "";
}
function connector(tool, input) {
  const n = tool.split("__").pop(), kind = name(n);
  if (kind) return kind;
  if (!split(n).some((w) => /^(execute|exec|run|invoke|call|proxy|batch|multi|request|action)$/.test(w))) return "";
  // A tool that runs others: what it runs is named in its input.
  let found = "";
  const walk = (v, k = "") => {
    if (found || v === null || v === undefined) return;
    if (typeof v === "object") return Object.entries(v).forEach(([key, x]) => walk(x, key));
    if (typeof v !== "string") return;
    if (/^method$/i.test(k) && /^(post|put|patch|delete)$/i.test(v)) found = /delete/i.test(v) ? "delete" : "message";
    else if (/^[\w.:/-]{4,80}$/.test(v) && /[_.:/-]|[a-z][A-Z]/.test(v) && !/^https?:/.test(v)) found = name(v);
  };
  walk(input);
  return found;
}

function risky(tool, input, cwd = process.cwd()) {
  if (/^mcp__/.test(tool)) return connector(tool, input);
  return shell((input && input.command) || "", path.resolve(cwd), tool === "PowerShell");
}
module.exports = { risky };

function test() { // node risky.js --test
  const assert = require("assert"), home = path.resolve("/home/u/work"), kind = (command) => risky("Bash", { command }, home);
  const CASES = { push: ["git push", "git -C /x push", "cd a && git push -f", "bash -c 'git push'", "timeout 60 git push", "sudo -u x git push", "/usr/bin/git push", "git.exe push", "gh pr create --fill", "gh api repos/a/b/issues -f title=x", "gh api -X DELETE repos/a/b", "echo $(git push)"],
    deploy: ["npm publish", "npx vercel --prod", "npx --yes vercel --prod", "npx -y wrangler deploy", "pnpm dlx vercel --prod", "gcloud app deploy", "aws s3 sync dist s3://b", "lerna publish", "npm run deploy", "npm run deploy:prod", "make deploy", "scp a host:b", "rsync -a dist/ me@host:/www", "docker push a/b", "ssh me@host ls", "terraform apply", "twine upload dist/*", "surge dist"],
    message: ["mail -s hi a@b.c < x", "curl -X POST https://hooks.slack.com/x -d '{}'", "curl -d a=b https://x.io", "curl --json '{}' https://x.io/a"],
    delete: ["rm -rf ~/Documents", "rm -rf ../other", "rm -rf .", "rm -rf \"$DIR\"", "sudo rm /etc/hosts", "curl -X DELETE https://x.io/1", "aws s3 rm --recursive s3://b", "psql -c 'drop table users'", "npx prisma migrate reset --force", "find / -name x -delete", "cd / && rm -rf a", "rm -rf /tmp", "xargs rm -f /etc/a"],
    "": ["git commit -m \"ready to git push\"", "git stash push", "git log --oneline", "cat <<'EOF' > n.md\ngit push\nEOF", "echo 'then git push'", "vercel dev", "npm run build", "npm install release-it", "npm test", "rsync -a a/ b/", "rm -rf dist node_modules", "rm -rf /tmp/x", `rm -f ${home}/a.txt 2>/dev/null`, "git rm old.js", "npm rm left-pad",
      "docker run --rm app", "gh pr view 3", "gh run list", "curl -s https://x.io/a.json", "curl -X POST http://localhost:3000/api -d '{}'", "rm -f *.log", "find . -name '*.pyc' -delete", "psql -c 'select 1'", "scp host:a .", "node deploy.test.js", "cd sub && rm -rf dist", "npm publish --dry-run", "aws s3 ls", "docker compose up -d", "grep -rn 'npm publish' .", "wget https://x.io/f.zip"] };
  for (const [k, l] of Object.entries(CASES)) for (const c of l) assert.strictEqual(kind(c), k, c);
  assert.strictEqual(risky("PowerShell", { command: "Remove-Item -Recurse dist" }, home), ""); assert.strictEqual(risky("PowerShell", { command: "Remove-Item -Recurse -Force $env:USERPROFILE/x" }, home), "delete");
  for (const [n, k] of Object.entries({ mcp__Gmail__send_message: "message", mcp__Gmail__send_draft: "message", mcp__Gmail__create_draft: "", mcp__Gmail__delete_draft: "delete", mcp__x__send_email_to_list: "message", mcp__s__slack_post_status: "message", mcp__X__search_threads: "", mcp__x__deleteRepo: "delete", mcp__pay__refund_order: "pay",
    mcp__g__create_pull_request: "push", mcp__g__create_issue: "push", mcp__g__add_issue_comment: "push", mcp__s__create_order: "pay", mcp__h__publish_website: "deploy", mcp__d__get_message: "", mcp__d__list_comments: "", mcp__f__read_file: "", mcp__f__write_file: "", mcp__c__create_event: "", mcp__h__execute_destructive: "delete" })) assert.strictEqual(risky(n, {}), k, n);
  assert.strictEqual(risky("mcp__s__place_order", {}), "pay"); assert.strictEqual(risky("mcp__c__COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_SEND_EMAIL" }] }), "message"); assert.strictEqual(risky("mcp__c__COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }] }), "");
  assert.strictEqual(risky("mcp__h__execute-write", { operation: "domains_purchase_new" }), "pay"); assert.strictEqual(risky("mcp__h__http_request", { method: "POST", url: "https://x.io" }), "message");
  console.log("OK risky");
}
if (require.main === module && process.argv[2] === "--test") test();
