#!/usr/bin/env node
// Render a MoreCreative invoice to PDF.
// Usage: node render.js samples/invoice-2026-0076.json output/invoice-2026-0076.pdf
// Env: CHROME_PATH=/path/to/chrome (optional; otherwise Puppeteer's bundled Chrome is used)
const fs = require("fs");
const path = require("path");
const Handlebars = require("handlebars");
const puppeteer = require("puppeteer");

const DIR = __dirname;

// Build a self-contained HTML string: fonts + header image inlined as data URIs,
// so it works with page.setContent() on a server/serverless function (no file paths needed).
function buildHtml(data) {
  const tpl = fs.readFileSync(path.join(DIR, "invoice.html"), "utf8");
  let css = fs.readFileSync(path.join(DIR, "invoice.css"), "utf8");
  css = css.replace(/url\("fonts\/([^"]+)"\)/g, (_, f) =>
    'url("data:font/ttf;base64,' + fs.readFileSync(path.join(DIR, "fonts", f)).toString("base64") + '")');
  // theme: "dark" (default) or "light". Anything else falls back to dark.
  const theme = data && data.theme === "light" ? "light" : "dark";
  const headerFile = theme === "light" ? "header-light.png" : "header.png";
  const header = "data:image/png;base64," + fs.readFileSync(path.join(DIR, "img", headerFile)).toString("base64");
  const html = Handlebars.compile(tpl)({ ...data, theme, header_file: headerFile })
    .replace('<link rel="stylesheet" href="invoice.css">', "<style>" + css + "</style>")
    .replace('src="img/' + headerFile + '"', 'src="' + header + '"');
  return html;
}

async function renderPdf(data, outFile) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--no-sandbox", "--font-render-hinting=none"],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(buildHtml(data), { waitUntil: "load" });
    await page.waitForFunction("window.__invoiceReady === true", { timeout: 15000 });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    if (outFile) fs.writeFileSync(outFile, pdf);
    return pdf;
  } finally {
    await browser.close();
  }
}

module.exports = { buildHtml, renderPdf };

if (require.main === module) {
  const [inFile, outFile] = process.argv.slice(2);
  if (!inFile || !outFile) { console.error("usage: node render.js data.json out.pdf"); process.exit(1); }
  const data = JSON.parse(fs.readFileSync(inFile, "utf8"));
  renderPdf(data, outFile).then(() => console.log("wrote", outFile)).catch(e => { console.error(e); process.exit(1); });
}
