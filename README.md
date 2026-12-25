![A dark stone hand wearing a gold ring engraved COLINDO, on black](assets/hero.png)

# Colindo

**Claude does the work. Colindo makes sure it is done, checked, and not forgotten.**

A plugin for Claude Code. *Control, review and memory for agents.* `beta 1.7.1` · [MIT](LICENSE) · tested on Linux, Windows and macOS · [colindo.arc421.fr](https://colindo.arc421.fr)

## In short

You install it, and that is all. You ask Claude for something as usual, and it:

- **asks before guessing**, with a few cards, when your request leaves a real choice open;
- **is sent back when it says "done" without trying**: code changed, nothing run since, it has to try it, or tell you plainly why it cannot. An independent critic, who never saw its reasoning, judges what is big;
- **gives you a [receipt](#is-it-really-finished)**: what was tried, what was not, what really ran;
- **remembers** your decisions when a long conversation gets summarised;
- **stops before a leak**: a password or a huge file about to go to GitHub, and you are asked first;
- **starts lighter**, by sending the right small agent instead of one that loads everything;
- **works while you sleep**, and has every task proved by an agent that did not do it ([night mode](#night-mode)).

There is no command to learn, and nothing to set.

## Install

You need [Claude Code](https://code.claude.com/docs/en/setup), [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org) 18 or later. First time? [The guide](https://colindo.arc421.fr/guide/) goes step by step. In Claude Code, type:

```text
/plugin marketplace add Arc421/colindo
/plugin install colindo@colindo
```

Optional: [Python](https://www.python.org) 3.8 or later for the images and the audit. To test pages, Colindo offers to install a free browser tool by Microsoft, and asks first.

Then forget it. Everything described here is on. Too much, or too many questions? `/colindo:level medium` keeps the memory and the push guard, `/colindo:level off` stops everything.

Something wrong? `/colindo:doctor` says what, and how to fix it. Changed your mind? Say "uninstall Colindo": it lists what it stored, and removes it on your yes.

## Is it really finished?

```text
/colindo:check
```

On the work just done, or on any project, even one made long before Colindo. A fresh agent, who knows the goal and not how the work was made, uses it and tries to break it. Work of the day: what is wrong gets fixed, then checked again. Older work: you get the list, and nothing is touched without your yes.

It ends with a receipt, a page you can keep, print or send to a client. It says what was tried and how, what was not and why, and it carries a list that Claude does not write: the programs that really ran, noted by Colindo as they went by. Nobody chooses its title either: if nothing was seen running, or only a build, or if the last run failed, it reads "Done, says Claude". Big work gets its receipt without asking.

## Night mode

![The same stone hand, closed and at rest in the dark, its ring still glowing](assets/night.png)

```text
Finish the whole app tonight, I am going to bed
```

1. **Before you leave**, it asks everything it would have asked at 3 a.m., then shows each task with what will prove it. You say yes, and go.
2. **While you sleep**, it works alone and keeps the computer awake. If it stops halfway, it is sent back to work, and nobody is asked anything.
3. **After each task**, a fresh agent, who never saw how the work was done, tries to prove it wrong. No proof, not done.
4. **In the morning**, you read what is finished, what is not, what waits for your yes, and how to try it.

What cannot be undone (push, put online, send, delete, pay) waits for the morning, unless you ticked it before leaving. Claude is told so, and a lock refuses the commands it recognises. That lock is a net, not a wall: written another way, a command can get through. [The locks, and what they miss](docs/how-it-works.md#night-mode).

**It comes from a real night.** In the night of 23 to 24 December 2026, Claude was left with a 3D house to improve. It worked 13 hours, the last ten without anyone. An export had failed without a word: it noticed, and fixed it. That was the same method, given by hand, before it became a mode of Colindo.

It starts by itself at levels `full` and `strict` when you say you are leaving, or with `/colindo:night`. It needs auto mode and the charger. It is new: start with a couple of hours.

## Three things to try

```text
Make me a landing page for my bakery
```
It asks what matters, looks for real photos, builds the page, clicks through it like a visitor, and shows you the proof.

It also builds to your taste, once it knows it. In our own trial it already knew its author's: one strong idea, a plain background, heavy type. A new install starts from zero: show it a few pages you like, and it learns from there.

```text
I am switching to my other computer, get everything ready
```
It writes a note the other side can pick up without asking you anything again.

```text
Push this to GitHub
```
If a password is hiding in there, you hear about it before GitHub does.

## Choose how much it does

| `/colindo:level` | What runs on its own |
|---|---|
| `off` | nothing |
| `low` | advice on heavy agents, a reminder to split big requests, and the guard before a push |
| `medium` | low, plus memory after a summary, long outputs kept aside, and your notes |
| `full`, from the start | medium, plus the method: questions, the lock on "done", page tests, your taste, up-to-date docs, critic, receipt, night mode when you leave |
| `strict` | full, and agents that cost too much are refused, other plugins' too |

The level holds for every session on your machine. Where your version of Claude Code supports it, a line above the prompt shows it, and one click changes it.

---

## For developers

![The same hand held out above four rings of steel, copper, black and pale gold, floating in a circle](assets/agents.png)

**Four agents that load only what they need.** `colindo:worker` (Haiku) searches and sorts, `colindo:coder` (Sonnet) writes code, `colindo:tester` (Sonnet) uses a web page in a headless browser, `colindo:critic` (Opus) judges the result against the goal, without the reasoning (it may call the tester for a web page). A fifth, `colindo:checker` (Sonnet), tries to prove that finished work is not, for `/colindo:check` and at night.

| Measured on 22 December 2026 | Without | With |
|---|---|---|
| Starting an agent | 87,385 tokens | 16,307 |
| The same question, context at the end, average of 3 runs | 114,477 tokens | 45,334 |

Same model; the same right answers to the question; one account with many connectors: with few, the gap shrinks. [Method and limits](benchmarks/2026-12-22.md). Ask "what did Colindo save?" for your own figures.

**It stays out of the way.** Below `strict`, it refuses nothing another plugin starts. One exception, at every level but `off`: a push must be a plain `git push`, so that it can be read before it leaves.

**No telemetry, no dependency, readable code.** Plain Node and Python (the level band is a small TypeScript file), each hook with its own self-check. What it reads, keeps and sends is in [PRIVACY.md](PRIVACY.md). Read it: long outputs are kept for at least 7 days, on your machine only, secrets included if there were any.

**What goes online, besides your conversation with Claude:** `git ls-remote` to your own remote before a push; your search words and the downloads when it looks for images (the five sites named at the end of this page); Anthropic's public model page during an audit or an update; and the pages Claude opens to read documentation or to test your site. Nothing goes to the author.

**It is honest about its limits.** The method is an instruction, and Claude can stray from it; the lock on "done", the guard, the memory, the output storage and the locks of night mode are code. The lock knows that something ran, not that it is right: `/colindo:check` is there for that. The guard is a safety net, not a guarantee. [How it works, and what it misses](docs/how-it-works.md).

**Five commands, all optional:**

| Command | What it does |
|---|---|
| `/colindo:check` | is it really finished? A fresh agent tries, a receipt tells |
| `/colindo:night my project` | asks everything, then works alone until it is done and checked |
| `/colindo:ask-me my idea` | questions you until no choice is left open, then starts |
| `/colindo:level` | how much it does |
| `/colindo:doctor` | a check-up of Colindo itself |

<details>
<summary>The rest has no command: it runs by itself, or when you ask in your own words</summary>

| Say, for example | What it does |
|---|---|
| "test this page" | uses the page like a visitor and returns the proof |
| "here is a site I like" | learns your taste, from your notes, your sites and reference images |
| "find real photos of a dark concert crowd" | free photos, textures or 3D models, with their credits |
| "how does this library do it?" | reads the documentation of the version you have |
| "I am switching computer", "pick this up" | writes or resumes a handoff |
| "turn this into a good prompt" | a clear prompt for the latest model, from Anthropic's own guide |
| "link my notes", "make me a brain" | your own notes, linked or created |
| "audit my Claude setup" | finds what weighs it down; nothing is changed without your OK |
| "bring Colindo up to date with the new model" | adapts the method |
| "what did Colindo save?", "uninstall Colindo" | your figures, a clean exit |

</details>

To switch it off in one folder: an empty `.no-colindo` file. For one session: `COLINDO=off`.

## This is a beta

It has been used every day by one person. It needs others. [Open an issue](https://github.com/Arc421/colindo/issues) with the report from `/colindo:doctor`, and see [CONTRIBUTING.md](CONTRIBUTING.md). A security flaw goes through [SECURITY.md](SECURITY.md), not a public issue.

## Who

Made by [Arthur Blanc](https://cv.arc421.fr), electronics and robotics student, with Claude.

*Colindo* means "bearer" in Quenya, as in ring-bearer. Those who know, know.

`ask-me` is inspired by [grill-me](https://github.com/mattpocock/skills), by Matt Pocock. Images come from [Openverse](https://openverse.org), [Wikimedia Commons](https://commons.wikimedia.org), [Poly Haven](https://polyhaven.com), [ambientCG](https://ambientcg.com) and [Pexels](https://www.pexels.com). The hand is modelled from [MakeHuman](http://www.makehumancommunity.org)'s CC0 mesh. Not affiliated with Anthropic.
