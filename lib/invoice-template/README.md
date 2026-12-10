# MoreCreative invoice template (print-accurate)

This is an HTML/CSS template that turns into an A4 PDF matching Nima's Photoshop design. It's built to be printed with headless Chrome (Puppeteer or Playwright). **The PDF is the target, not the browser view.**

## Folder contents

| Path | What it is |
|---|---|
| `invoice.html` | Handlebars template, plus a small inline `paginate()` script for invoices longer than one page |
| `invoice.css` | All styling. Units are pt, so 1 CSS pt equals 1 PDF pt |
| `fonts/manrope-{300,400,600,700,800}.ttf` | Static Manrope files, one per weight (Light, Regular, SemiBold, Bold, ExtraBold). No variable font is used |
| `img/header.png` | Dark theme header: MC logo, the "Invoice" word and the frosted panel top, exported from Nima's page 1 at 600 dpi |
| `img/header-light.png` | Light theme header, exported the same way from Nima's page 3 |
| `render.js` | `buildHtml(data)` returns self-contained HTML (fonts and image inlined as data URIs). `renderPdf(data, outFile)` returns a PDF Buffer |
| `samples/*.json` | Example data. Dark: `nima-placeholder`, `invoice-2026-0076`, `six-rows`, `eighteen-rows-stress`. Light: `light-placeholder`, `invoice-2026-0076-light`, `six-rows-light`, `eighteen-rows-stress-light` (identical data plus `"theme": "light"`) |
| `output/` | Rendered PDFs and side-by-side comparison PNGs |

## Run it

```bash
npm install                  # installs handlebars + puppeteer (downloads Chrome)
node render.js samples/invoice-2026-0076.json output/invoice-2026-0076.pdf
# Optional: use an existing Chrome instead of Puppeteer's download
CHROME_PATH=/usr/bin/google-chrome node render.js samples/six-rows.json output/six-rows.pdf
```

## Why the header is an image

The frosted blur over the lower half of "Invoice" is a CSS `backdrop-filter` effect, and Chrome doesn't print that reliably to PDF. So the logo, the word and the top of the first panel (with its blur, border and fill) are one image cut from Nima's own file. The variable text sits on top of it as live text, and the first panel's CSS border and gradient continue seamlessly below it.

**Don't replace the header with CSS blur or `backdrop-filter`.**

## Themes (dark / light)

One template, two looks. Set the top-level `theme` field in the data:

| `theme` | Look | Header image |
|---|---|---|
| `"dark"` (default, also used when the field is missing or unrecognised) | black page, dark panels, red total (Nima's page 1) | `img/header.png` |
| `"light"` | white page, red "Invoice", light grey panels, black total (Nima's page 3) | `img/header-light.png` |

`buildHtml(data)` in `render.js` does the switching: it puts `class="theme-dark|light"` on `<html>`, picks the header image and inlines it. Every light-theme rule in `invoice.css` lives under `.theme-light`, so dark invoices render exactly as before. Layout, placeholders, data shape and pagination are identical in both themes.

If you ever build HTML without `render.js`, pass `theme` and `header_file` (`header.png` or `header-light.png`) to the Handlebars template yourself.

## Data fields

Pass all money values **pre-formatted as strings** (for example `(1234.5).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})` gives `"1,234.50"`). The template adds the currency code only to the subtotal, VAT and total. Line items show plain numbers, as in the design.

| Field | Example | Where it shows |
|---|---|---|
| `theme` | `light` | Optional. `"dark"` (default) or `"light"` |
| `invoice_number` | `2026-0076` | Invoice no. (and the HTML title) |
| `issue_date` | `30 November 2026` | Issue date |
| `due_date` | `02 December 2026` | Due date |
| `company.name` | `MoreCreative FZCO` | Top-right line 1 (shown in uppercase) |
| `company.city_line` | `DMCC, Dubai, UAE` | Top-right line 2 |
| `company.website` | `themorecreative.com` | Top-right line 3 |
| `company.legal_name` | `MoreCreative FZCO` | From, bold first line |
| `company.address_lines[]` | `["DMCC Free Zone, Dubai, UAE","Licence No. DMCC-971194","TRN: 105217615100003","info@themorecreative.com"]` | From, grey lines (any number) |
| `company.footer_line_1` / `footer_line_2` | `MoreCreative FZCO · Licence No. DMCC-971194 · DMCC Free Zone, Dubai, UAE` | Footer, left |
| `client.company` | `Annex Riviera for Restaurants Management L.L.C` | Billed to, bold first line (wraps if long) |
| `client.lines[]` | `["Alain Al Hajj Zain","Office B-71, Al Muhaisnah 4, Dubai, UAE","Licence No. 1581361 · Register No. 2767989"]` | Billed to, grey lines (contact, address, TRN, email: any number) |
| `project_label` | `Project` or `Project / reference` | Small label above the project |
| `project` | `ANNEX - Nicole Scherzinger` | Project line |
| `items[]` | see below | Services table: one row per item, and the box grows |
| `items[].no` | `01` | Bold white row number |
| `items[].name` | `Artist booking and appearance services – …` | Description, main line (wraps inside the column) |
| `items[].description` | `Second and final instalment (50%) …` | Optional small grey line under the name |
| `items[].qty` / `rate` / `amount` | `1` / `299,108.70` / `299,108.70` | Plain numbers that never wrap |
| `currency` | `AED` | Before subtotal, VAT and total, and in the "Currency" bank line |
| `subtotal` | `299,108.70` | Subtotal |
| `vat_label` | `VAT 5%` | VAT row label |
| `vat_amount` | `14,955.44` | VAT amount |
| `total` | `314,064.14` | Big red total |
| `bank.account_name` / `bank_name` / `iban` / `swift` | `MORECREATIVE FZCO` / `Abu Dhabi Commercial Bank PJSC` / `AE57…` / `ADCBAEAA` | Payment details |
| `terms` | `Please quote the invoice number…` | Terms paragraph |

## Long invoices

- **One page (about 1 to 4 lines):** the Services box stretches so the Payment box and footer sit where the design has them.
- **More rows than fit:** the inline `paginate()` script moves the overflow rows to a second page under "Services (continued)", in the same panel style with a 15 mm top inset. The Payment box and footer go on the last page, and the last row is always carried over so Payment never sits on a page alone.
- **When it's done:** the script sets `window.__invoiceReady = true`. Always wait for that before calling `page.pdf()`.

## Paste-ready instruction for Claude Code

> Replace the current invoice HTML/PDF generation with the template in `morecreative-invoice-template/` (copy the whole folder into the repo, e.g. `lib/invoice-template/`). Do not restyle it or rebuild the header in CSS; the frosted "Invoice" header is deliberately a baked image (`img/header.png`) because `backdrop-filter` does not print to PDF.
>
> 1. `npm i handlebars puppeteer` (on Vercel/serverless use `puppeteer-core` + `@sparticuz/chromium` and pass `executablePath: await chromium.executablePath()`, `args: chromium.args`). Make sure the template folder (html, css, fonts/*.ttf, img/header.png) is included in the server bundle, e.g. `outputFileTracingIncludes: { '/api/invoices/[id]/pdf': ['./lib/invoice-template/**'] }` in `next.config.js`.
> 2. Create a Node-runtime route (`export const runtime = 'nodejs'`), e.g. `app/api/invoices/[id]/pdf/route.ts`. Load the invoice from Supabase, map it to the JSON shape in `samples/invoice-2026-0076.json` (money as pre-formatted strings like `"299,108.70"`, items[].no as `"01"`, `"02"`…), then call `buildHtml(data)` from `render.js` (it inlines the fonts and header image as data URIs so `page.setContent` works without file URLs).
> 3. Render exactly like `render.js`: `await page.setContent(html, { waitUntil: 'load' })`; `await page.waitForFunction('window.__invoiceReady === true')`; `await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } })`. The CSS already sets `@page { size: A4; margin: 0 }`. Return the Buffer with `Content-Type: application/pdf`.
> 4. Keep JavaScript enabled in the page (the inline paginate script handles invoices longer than one page). Do not add opacity, filters, or a variable Manrope font to text; the template uses the static Manrope TTFs so text embeds as real fonts (check with `pdffonts`: you should see Manrope-Regular/SemiBold/Bold/ExtraBold/Light as CID TrueType, no Type 3).
> 5. For an on-screen preview, render the same `buildHtml(data)` output in an iframe (`srcDoc`) so preview and PDF are identical.
> 6. Theme: if the invoice data has `theme: "light"`, pass it through unchanged (the template switches look and header image). Missing or anything else means dark.
> 7. Acceptance test: render `samples/nima-placeholder.json` and compare against `output/nima-placeholder.pdf` / `output/side-by-side.png`; they should be indistinguishable. For the light theme compare `samples/light-placeholder.json` with `output/light-placeholder.pdf` / `output/side-by-side-light.png`.

## Light theme: grey box in the downloaded PDF (fixed 10 Dec 2026)

The light theme used to draw a soft drop shadow behind each panel with CSS box-shadow (on .panel::before). In the browser that looks fine, but when Chrome writes the PDF it stores that shadow as a transparency soft mask. Some PDF viewers ignore the mask and paint the shadow's bounding box as a solid grey rectangle. That rectangle starts below the first box, sits behind the Services and Payment panels, and reaches down over the footer ("Let's make it happen" / MoreCreative lines).

The fix: the light-theme drop shadow was removed from invoice.css. Don't add box-shadow, drop-shadow filters or backdrop-filter to the light theme again, because Chrome turns all of them into soft masks in the PDF. The dark theme never had this shadow and is unchanged.
