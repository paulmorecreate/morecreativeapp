---
name: rebrand-status
description: "Status of MoreCreative brand rollout into the app — what's been done, what's pending"
metadata:
  type: project
---

# Brand Rollout Status

**Why:** Paul wants the internal ops portal to look and feel on-brand. Using the Opportunities module as a low-risk proof-of-concept before rolling out to the whole app.

## Done (2026-12-08)
- `/opportunities` list page — full brand treatment
- `/opportunities/[id]` detail page — full brand treatment
- Manrope font scoped via `next/font/google` + CSS variable in each `page.tsx`
- Brand colour palette applied (black, white, `#EA333C` red, full grey scale)
- Square corners, 1px borders, no shadows

## Pending (not yet started)
- Invoice template: Paul said he will provide a template to work from (mentioned 2026-12-08) — **wait for this before rebuilding invoice PDF**
- Full app rebrand: Paul wants to see the Opportunities result first before confirming to roll out everywhere
- Three rollout areas agreed in principle: (1) app UI rebrand, (2) invoice template redesign, (3) brand reference page under Admin

**How to apply:** When rolling out to other pages — load Manrope in that page's `page.tsx`, replace all Tailwind greys with brand hex values, strip `rounded-xl`/`rounded-lg` down to `rounded-sm` or nothing, one `#EA333C` element max per page (destructive actions only).
