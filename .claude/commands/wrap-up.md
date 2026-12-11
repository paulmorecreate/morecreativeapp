---
description: Save session context to memory before closing — updates project, feedback, and user memories so the next session picks up cleanly.
allowed-tools: [Read, Write, Edit, Bash]
---

# Wrap-Up

The user is ending the session and wants context saved to memory so nothing important is lost.

## Memory directory

The memory directory for this project is at:
`/Users/paulwinick/.claude/projects/-Users-paulwinick-Documents-Projects-morecreative-app/memory/`

Always read `MEMORY.md` first to understand what already exists before writing anything.

## Steps

1. **Read `MEMORY.md`** to get the current memory index.

2. **Review the conversation** — look at what was built, decided, or discussed in this session. Focus on:
   - New features completed or in progress
   - Decisions made (architecture, design, approach)
   - Anything Paul corrected or redirected you on (feedback)
   - Changes to the roadmap or priorities
   - Any bugs found or outstanding issues

3. **Update or create memory files** as needed. Only save what is genuinely non-obvious or would be lost — do not duplicate things already in CLAUDE.md or derivable from the code. Use the correct memory type:
   - `project` — what was built, what's in progress, roadmap changes
   - `feedback` — corrections or confirmed approaches from this session
   - `user` — anything new learned about Paul's preferences or working style

4. **Update `MEMORY.md`** if any files were added or changed (keep entries under 150 chars each).

5. **Confirm** to Paul what was saved in 2–3 bullet points. Keep it short.

## Rules

- Never create memories about things already documented in CLAUDE.md
- Never create memories that are just a summary of code changes (the git log has that)
- If nothing meaningful happened, say so — don't manufacture memories
- Prefer updating an existing memory file over creating a new one
