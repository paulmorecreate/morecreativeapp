---
name: invoice-pdf-template
description: "Invoice PDF — Nima's Handlebars/Puppeteer template, route location, theme support, Vercel bundle config"
metadata:
  node_type: memory
  type: project
  originSessionId: e525ce35-f11b-46ec-8594-eb9d13855567
---

# Invoice PDF Template (Nima's design — v2)

## Approach

Replaced the old `lib/invoice-html.ts` / react-pdf approach with Nima's pre-designed Handlebars + Puppeteer template. The frosted "Invoice" header is a baked PNG (`img/header.png` / `img/header-light.png`) because `backdrop-filter` doesn't print to PDF.

## File locations

- **Template folder:** `lib/invoice-template/` — `invoice.html`, `invoice.css`, `fonts/*.ttf`, `img/header.png`, `img/header-light.png`, `render.js`, `samples/*.json`
- **Route:** `app/api/invoices/[id]/pdf/route.ts` — `export const runtime = 'nodejs'`; re-implements `buildHtml(data)` from render.js (no puppeteer dependency), reads `?theme=light` query param
- **Button on invoice page:** `app/(dashboard)/finance/[id]/client.tsx` — **PDF** (`/api/invoices/[id]/pdf`) and **PDF White** (`/api/invoices/[id]/pdf?theme=light`)
- **Old files (unused, still in repo):** `lib/invoice-html.ts`, `app/api/invoice-print/[id]/route.ts`, `components/invoice-pdf-original.tsx`, `components/invoice-print-template.tsx`

## Themes

| `theme` | Look | Header image |
|---|---|---|
| `dark` (default) | black page, white text, red total | `img/header.png` |
| `light` | white page, red "Invoice", light grey panels | `img/header-light.png` |

Pass `theme: 'light'` as a top-level field in the data object. `buildHtml()` picks the header file and sets `class="theme-light"` on `<html>`.

## Vercel bundle config (`next.config.ts`)

```ts
serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
outputFileTracingIncludes: {
  '/api/invoices/\\[id\\]/pdf': [          // brackets MUST be escaped for picomatch
    './lib/invoice-template/**/*',
    './node_modules/@sparticuz/chromium/**/*',
  ],
},
```

**Critical:** The route key uses `\\[id\\]` not `[id]` — unescaped brackets are picomatch character classes and the pattern silently never matches, so the chromium `bin/` directory gets stripped from the Vercel function bundle.

## Chrome detection (local vs Vercel)

```
CHROME_PATH env var → macOS system Chrome → @sparticuz/chromium (Vercel/Linux)
```

## Multi-page

Inline `paginate()` script in `invoice.html` handles row overflow to page 2+. Must `waitForFunction('window.__invoiceReady === true')` before calling `page.pdf()`.

## Supabase data mapping

Money values are pre-formatted strings (`fmt(n)` using `toLocaleString('en-US', {minimumFractionDigits:2})`). Dates formatted with `fmtDate()` parsing as local date to avoid UTC offset shifts. Items `no` field is zero-padded (`"01"`, `"02"`…).
