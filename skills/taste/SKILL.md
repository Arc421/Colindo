---
name: taste
description: Learns the user's visual taste (references, reactions, design systems) and applies it, so that a page, image, slide or interface looks like theirs and not like AI. On its own only if the Colindo method is in the context (level full or strict), before any new visual, and when the user reacts to one ("too AI", "love it"). Also when they give a reference to follow.
argument-hint: "[a link, an image, a reaction, or nothing to see the profiles]"
user-invocable: false
---

# /colindo:taste

Aim: what the user likes, applied without them having to say it again, nor to call this skill: running it is your job. Their taste, not yours and not the fashion of the day.

Given: $ARGUMENTS

## Where it is kept

One Markdown file per profile, on this machine: `node "${CLAUDE_PLUGIN_ROOT}/hooks/config.js" taste` gives the folder and the profiles, each with its `for:` line. A brain linked or connected: its note "Colindo taste" holds the same profiles, so that their other computers and cloud chats have them. Read both before the first visual of a conversation, the newer line wins, and write each lesson in both. In a cloud chat (`CLAUDE_CODE_REMOTE` is `true`) the folder disappears with the conversation: only the note counts, and without a brain say that the lesson will not last.

```markdown
---
name: night-brand
for: DJ site, event posters
---
## Likes
- 2026-12-23: black background, one object in the centre, photo realism (reference: ring photo)
## Rejects
- 2026-12-23: textured brown background, "too AI"
## System
- colours, typefaces, spacing, corners, motion: exact values, and where they come from
```

## First time: nothing learned yet, or a brain linked since and never read for taste

1. **Learn alone first.** A brain is linked or connected: read its note "Colindo taste" if there is one, then search for sites, brands, logos, colours, visual references, design systems, and what the user said they liked or refused. No brain: look at what the project already shows (theme, logo, existing pages).
2. **Look at the real thing.** A note names a site, an app or an image you can reach: open it and take a screenshot. It shows what exists, not what they like: it corrects facts in a note (colours, layout), never a refusal or a wish. Note and site disagree on taste, or the site is about to be redone: ask.
3. **Write the profiles**, one per use (brand, tool, personal site…), plus one `everywhere` for what comes back in all of them. Each line says where it comes from, with its date. A guess is marked "to confirm".
4. **Show it** in a few lines, then **ask** with AskUserQuestion, only what is still open: what you got wrong, the lines "to confirm", two directions to choose between, what they cannot stand. Nothing learned in steps 1 and 2: ask straight away what the visual is for, the mood, the background, what they hate.
5. **Ask for reference images**, on the same card: "Do you have two or three images, sites or screenshots you like?", with "I am sending them" and "Go without". Images cannot come through a card: on "I am sending them", save the other answers (step 6), then end your turn and wait.
6. **Save the answers** in the profiles straight away, in their words, and look at each reference as in "Learning". Clear the "to confirm" they settled. Asked once, never asked again.

Started on your own in the middle of a task: the same, only for the profile this task needs, on one card, before drawing anything. Nobody to answer (scheduled task): your best reading of what you found, the choices said at the end.

## Before a visual

1. Pick the profile whose `for:` fits the project. A design system in the project (tokens, theme, brand guide) comes first: the profile fills its gaps.
2. No profile at all: "First time" above. Profiles, but none that fits, and the visual will be seen: ask with a card for a reference (an image, a site, "like this other project of mine") and the background or mood wanted. "Surprise me": propose one clear direction, in one sentence, and go.
3. Say in one line which profile you follow, then make it. The words of the request always win over the profile.
4. Look at the result as an image before showing it, next to the reference if there is one. Fix what betrays it: decoration without a role, text that repeats, everything centred in cards, gradients and glows by default, several ideas competing. One strong idea, the rest quiet.

## Learning

- **A reference**, even an image dropped without a word outside a visual task (if it is clearly a piece of design, not a screenshot of a problem): look at it for real (open the image, take a screenshot of the site with `playwright-cli`). Several things can please in it: composition, type, colours, light, subject, mood. The user did not say which: ask in one card (multiple choice), and note only that, in the profile it belongs to, or `everywhere`. Put it in terms you can reuse: what dominates, where the eye goes, big against small, how the text sits, empty space, exact colours if colours are what they like. The spirit, never a copy of a logo, a character or a protected work.
- **A reaction**: note what it is about, in the user's words, with the date. "Too AI" about a background is a lesson about that background, not about everything. Unclear what they mean: ask in one question while fixing.
- **A design system**: note the values and the file that holds them, not a copy of it.
- Two tastes that do not go together, or a new brand: create another profile by yourself, named after what it is for, and say so in one line.
- A newer lesson replaces the one it contradicts. 15 lines at most per profile: merge beyond that. Only visual taste: nothing about the person.

Asked for nothing: no profile yet, do "First time"; otherwise show the profiles in a few lines and ask what to correct.

An agent that draws or codes the visual, or `colindo:critic` reviewing it, does not see the profile: put its lines in the brief. For the critic they are part of the goal.
