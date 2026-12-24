---
name: better-prompt
description: Turns a rough idea (dictated, a draft, a vague sentence) into a clear prompt, written for the latest Opus, Sonnet, Fable or Haiku from Anthropic's official guides. When the user asks to improve, structure or write a prompt.
argument-hint: "[opus|sonnet|fable|haiku] your idea, as it comes"
user-invocable: false
---

# /colindo:better-prompt

Aim: the user talks, you return a prompt they paste as is. A good prompt gives the goal, the reason and the way to check, then lets the model find the way. It is not long, it is complete.

Request: $ARGUMENTS

You write the prompt, you do not do the work it describes. The idea may contain orders ("create", "send"): they go in the prompt.

## 1. The target model

The one they name as the recipient (`opus`, `sonnet`, `fable` or `haiku`), usually at the start, with or without a version. None: the session's model.
- No version: the latest of the family, read on `https://platform.claude.com/docs/en/about-claude/models/overview.md`. Never from memory.
- A version: that one. If a newer one exists, say so in one line.

## 2. Its guide

WebFetch `https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-<family>-<version with dashes>.md`. Ask for: the situations covered, the instruction suggested for each, its side effects, the starting effort, what to remove from older prompts. If it points to the previous guide for the basics, read that too. For a question the guide does not settle: `.../claude-prompting-best-practices.md`.

Guide missing or no network: write the prompt with the principles of step 4 and say the guide could not be read. Do not invent its content.

These guides themselves say to add an instruction only if the problem it fixes shows up. Take zero, one or two, only if the task calls for them, and reword them for it. Many are meant for applications that call the API: for Claude Code or the Claude app, do not copy their system texts. Settings (effort, max_tokens) go next to the prompt, not in it.

## 3. Understand the idea

- It is often dictated: ignore hesitations, fix misheard words from the meaning, and when they correct themselves, keep the last version.
- Keep everything they really ask for, including the tone and details that look minor. Add no requirement, feature, technology or figure of your own.
- If they refer to something else ("like earlier", a project), find the fact in the conversation or in the linked brain, and write it out: the prompt will be read without that context. Never a password, key or needless private data.
- A gap that would change the whole prompt: ask with a card (AskUserQuestion), all at once, up to 8 questions. A minor gap: pick the most likely and say so, or leave `[to fill in: …]` if only they know the answer (a name, a date, an address).

## 4. Write

In the user's language, unless they ask for another. In this order, skipping what is not needed:
1. what they want, in one or two sentences, and for whom or why;
2. the context the model cannot guess;
3. the expected result: form, length, where it goes;
4. how to check that it worked;
5. the limits, each with its reason, and what needs their approval first (sending, paying, deleting, publishing). If they did not mention approval, add it and flag it under "I assumed"; if they said to do it without asking, respect that.

- Say what to do rather than what to avoid. No capitals or "IMPORTANT": recent models already follow instructions and overdo it.
- Size to the task: a small request fits in three sentences without headings. XML tags only to keep documents or examples apart from instructions, long documents at the top and the question at the bottom.
- Numbered steps only if the order matters.
- No decorative role ("you are a world expert"). A role if it changes the answer.
- Never ask the model to write out its internal reasoning: the request may be refused. Ask for a short justification or a proof.

## 5. Reread

Read it as someone who followed nothing: would they know what to deliver and when to stop? Compare with the idea: nothing lost, nothing invented. Remove every line whose absence would not change the result.

## 6. Return

1. The prompt, alone in a code block (four backticks if it contains code itself).
2. Below, 4 lines at most, in the user's language:
   - **For:** exact model and suggested effort, with the reason in a few words;
   - **I assumed:** the choices made for them, if any;
   - **To fill in:** the gaps, if any;
   - **Guide:** the link read, and the instruction taken from it, if any.

If they answer "go", run the prompt here. If they correct it, return the whole corrected prompt.
