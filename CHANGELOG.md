# Changelog

## 1.7.3 (beta), 2026-12

- Night mode: a yes given during the night now goes all the way. `allow` opened the lock, but when Claude Code then asked the user to confirm (a push to `main`, for example), night mode refused that window in their place, as if nobody were there. For ten minutes after their yes, the window reaches them, only for what they have just allowed. Everything else is still refused and left for the morning.

## 1.7.2 (beta), 2026-12

- In the Claude app, Colindo no longer heard the user. The app now puts a technical note (time zone, memory) in front of each message, and Colindo took the whole message for a machine's: night mode believed that nobody had written and refused to stop, and by day the questions first, `/colindo:level` and the offer of night mode did nothing. The note is now taken off and the message counts. A message that holds only such a note, a notification, or words from another agent or session still does not.
- Night mode: its own wake-up never counts as the user, nor does any other message that Claude scheduled for later, even before the night.
- Night mode: say yes while it works to something it held back, and `allow` adds it to the plan. Before, the night had to be stopped and prepared again. It opens only in the half hour after a message from you, and Claude is told to add only what you said yes to.

## 1.7.1 (beta), 2026-12

Found by giving 1.7.0 to agents that had never seen it.

- Guard: a password without quotes that holds a `#` (`password: hunt#...`) went through in `.yml`, `.ini` and `.properties` files. It is now stopped, and so is one that starts with it after a `=`.
- Night mode: its own lock refused the wake-up that its instructions ask for in cloud chats. That one message goes through; any other is still refused.
- Night mode: with "put online" allowed, it still refused a hosting connector whose tool is called "execute-destructive". It now reads the operation: the files of a site, or a deployment, go through; anything else is still refused. A mail sent with `curl` (`smtp://`) went through: it is now refused like any message. The same for what hosting tools delete or buy (`vercel rm`, `terraform destroy`, `heroku apps:destroy`, `vercel domains buy`, `ssh host 'rm …'`): "put online" no longer covers it. Requests to your own computer at `127.0.0.1` are no longer refused, and more ways to send, publish or erase are: `npx vercel@latest`, `npx netlify-cli`, `npx firebase-tools`, `python -m twine`, `docker build --push`, `php artisan migrate:fresh`, `curl -sd`, `./deploy.sh`, or an address kept in a variable. Allowing "put online" does not allow an upload that also deletes there (`rsync --delete`, `aws s3 sync --delete`), a command that chains several actions is judged on each of them, not only on the first (`npm publish && gh pr merge 3`), `psql shop <<SQL` with a `DROP TABLE` in it is seen, options before the action no longer hide it (`gh -R o/r pr merge 3`), PowerShell's own ways to empty or delete are known (`Clear-Content`, `Get-ChildItem … | Remove-Item`), and `git clean`, `git reset --hard`, `git checkout -- .` and `git restore` wait when they would erase work from before the night that is in no commit. Connectors: putting files on a site, a video or a launch online, or placing an order counts whatever the tool that runs it is called.
- Clear messages instead of raw errors for a damaged plan, receipt, brain folder, settings file or state file.
- Privacy and documentation: a dozen sentences made exact.

## 1.7.0 (beta), 2026-12

Install it, and that is all.

- Level `full` from the start: no more setup card, one line of welcome instead. If you had chosen a level, it stays.
- Questions come first: when something has to be made, the first file written without any question is refused, once per session. Colindo asks more than before, on purpose.
- The lock on "done": code or a page changed and nothing run since, Claude is sent back to try it, or to say plainly why it cannot.
- `/colindo:check`: is it really finished? A fresh agent tries to break the work, even work made before Colindo.
- Windows: the Power Options window could open by itself when the power status was read (#1).
- Night mode, from a first real trial on a laptop: after a restart or a cut, say how much time it has from now, and the plan goes on. If the computer slept (lid closed), the report says when. The checker no longer fails a task for something its proof never asked, and it types like somebody in a hurry: that is how `/colindo:check` found, on the page made that night, a wrong address that 21 checks had missed.
- The receipt: one page with what was tried, what was not, and what Colindo saw run.
- Five commands in the menu instead of seventeen: `check`, `night`, `ask-me`, `level`, `doctor`. The others still work, by themselves or when you ask in your own words, but typing their command no longer does. `link-brain` and `create-brain` are now one, and `setup` is gone.

## 1.6.1 (beta), 2026-12

Learned from a real 13-hour night, run with the same method.

- Night mode: write while it works and ask for more, `add` puts it in the plan with its own proof.
- A cloud chat that works on your computer from a distance: it asks for that computer to stay awake, and plans for when it does not answer.

## 1.6.0 (beta), 2026-12

- Night mode, `/colindo:night`: long work with nobody watching. Colindo asks everything before you leave, shows each task with its proof, then works alone. At levels `full` and `strict` it starts by itself when you say you are leaving.
  - A task is done only when a new agent, `colindo:checker`, has proved it. The verdict is read from its report by a hook, not taken from Claude's word. At the end, the whole is checked again, then judged by the critic.
  - Claude cannot stop while something is left. Questions and permission requests, which nobody could answer, are refused and noted for the morning. What cannot be undone (push, put online, send, delete, pay) goes through only if you ticked it.
  - The computer stays awake (Windows, macOS, Linux). Screen off, sleep or shutdown at the end if you want.
  - A share of the week's usage can be kept, where Claude Code gives the figure.

## 1.5.71 (beta), 2026-12

- The check before a push no longer stops a Python or Node script that only mentions a push in a text.
- A web page: [colindo.arc421.fr](https://colindo.arc421.fr).

## 1.5.70 (beta), 2026-12

First public version.

- Levels `off`, `low`, `medium`, `full`, `strict`.
- Lighter sub-agents, and an independent critic that sees only the goal and the result.
- Your requests, choices and refusals brought back after a compaction.
- Large outputs kept out of the conversation.
- A check for secrets and large files before a `git push`.
- Skills to clarify a request, write a prompt, test a page, find images, hand work over and audit your setup.
- Optional notes of your own ("brain") and visual taste profiles.
