import { Invoice, InvoiceSettings, InvoiceLineItem } from './supabase/types'

type Theme = 'black' | 'white'

const RED = '#EA333C'

function fmt(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d: string | null): string {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
}

function esc(s: string | null | undefined): string {
  if (!s) return ''
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function buildInvoiceHTML({
  invoice,
  lineItems,
  settings,
  theme,
  linkedInvoiceNumber,
  linkedInvoiceDate,
}: {
  invoice: Invoice & { project?: { id: string; name: string } | null }
  lineItems: InvoiceLineItem[]
  settings: InvoiceSettings
  theme: Theme
  linkedInvoiceNumber?: string
  linkedInvoiceDate?: string
}): string {
  const dark = theme === 'black'
  const isCreditNote = invoice.document_type === 'credit_note'
  const docLabel = isCreditNote ? 'Credit Note' : 'Invoice'

  const bg = dark ? '#000000' : '#FFFFFF'
  const text = dark ? '#FFFFFF' : '#000000'
  const muted = dark ? '#A3A3A3' : '#5C5C5C'
  const dim = dark ? '#5C5C5C' : '#A3A3A3'
  const border = dark ? '#2E2E2E' : '#D4D4D4'
  const sectionBg = dark ? '#141414' : '#F4F4F4'
  const sectionBorder = dark ? '#2E2E2E' : '#E0E0E0'
  const invoiceDisplayColor = dark ? '#FFFFFF' : RED
  const tableHeaderBg = dark ? '#1F1F1F' : '#000000'
  const footerText = dark ? '#5C5C5C' : '#A3A3A3'
  const overlayBg = dark ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.22)'

  const currency = invoice.currency
  const subtotal = lineItems.reduce((s, l) => s + l.rate * l.qty, 0)
  const tax = invoice.apply_vat ? subtotal * 0.05 : 0
  const total = subtotal + tax

  const bank = currency === 'EUR' ? {
    holder: settings.eur_bank_account_holder,
    name: settings.eur_bank_name,
    iban: settings.eur_bank_iban,
    swift: settings.eur_bank_swift,
  } : currency === 'USD' ? {
    holder: settings.usd_bank_account_holder,
    name: settings.usd_bank_name,
    iban: settings.usd_bank_iban,
    swift: settings.usd_bank_swift,
  } : {
    holder: settings.bank_account_holder,
    name: settings.bank_name,
    iban: settings.bank_iban,
    swift: settings.bank_swift,
  }

  const lineItemRows = lineItems.length > 0
    ? lineItems.map((item, i) => {
        const lines = item.description.split('\n')
        const name = esc(lines[0])
        const desc = esc(lines.slice(1).join('\n').trim())
        const num = String(i + 1).padStart(2, '0')
        const qty = item.qty % 1 === 0 ? item.qty.toFixed(0) : item.qty.toString()
        return `
        <tr style="border-top:1px solid ${sectionBorder}">
          <td style="padding:10px 8px 10px 44px;font-size:9pt;font-weight:700;color:${dim};vertical-align:top">${num}</td>
          <td style="padding:10px 8px;vertical-align:top">
            <div style="font-size:9pt;font-weight:600;color:${text}">${name}</div>
            ${desc ? `<div style="font-size:8pt;color:${muted};margin-top:2px">${desc}</div>` : ''}
          </td>
          <td style="padding:10px 8px;text-align:center;font-size:9pt;color:${text};vertical-align:top">${esc(qty)}</td>
          <td style="padding:10px 8px;text-align:right;font-size:9pt;color:${text};vertical-align:top">${esc(fmt(currency, item.rate))}</td>
          <td style="padding:10px 44px 10px 8px;text-align:right;font-size:9pt;color:${text};vertical-align:top">${esc(fmt(currency, item.rate * item.qty))}</td>
        </tr>`
      }).join('')
    : [1,2,3,4,5].map(n => `
        <tr style="border-top:1px solid ${sectionBorder}">
          <td style="padding:12px 8px 12px 44px;font-size:9pt;font-weight:700;color:${dim}">${String(n).padStart(2, '0')}</td>
          <td style="padding:12px 8px"></td>
          <td style="padding:12px 8px"></td>
          <td style="padding:12px 8px"></td>
          <td style="padding:12px 44px 12px 8px"></td>
        </tr>`).join('')

  const billedToLines = [
    invoice.billed_to_name ? `<div style="font-size:8.5pt;color:${muted};line-height:1.75">${esc(invoice.billed_to_name)}</div>` : '',
    invoice.billed_to_address ? invoice.billed_to_address.split('\n').map(l => `<div style="font-size:8.5pt;color:${muted};line-height:1.75">${esc(l)}</div>`).join('') : '',
    invoice.billed_to_trn ? `<div style="font-size:8.5pt;color:${muted};line-height:1.75">TRN / VAT No.: ${esc(invoice.billed_to_trn)}</div>` : '',
    invoice.billed_to_email ? `<div style="font-size:8.5pt;color:${muted};line-height:1.75">${esc(invoice.billed_to_email)}</div>` : '',
  ].filter(Boolean).join('')

  const projectRef = [
    invoice.project?.name,
    invoice.po_reference,
  ].filter(Boolean).join('  ·  ')

  const bankLines = [
    bank.holder ? `<div style="font-size:8.5pt;color:${muted};line-height:2">Account name&nbsp;&nbsp;<span style="color:${text};font-weight:500">${esc(bank.holder)}</span></div>` : '',
    bank.name ? `<div style="font-size:8.5pt;color:${muted};line-height:2">Bank&nbsp;&nbsp;<span style="color:${text};font-weight:500">${esc(bank.name)}</span></div>` : '',
    bank.iban ? `<div style="font-size:8.5pt;color:${muted};line-height:2">IBAN&nbsp;&nbsp;<span style="color:${text};font-weight:500">${esc(bank.iban)}</span></div>` : '',
    bank.swift ? `<div style="font-size:8.5pt;color:${muted};line-height:2">SWIFT&nbsp;&nbsp;<span style="color:${text};font-weight:500">${esc(bank.swift)}</span></div>` : '',
    `<div style="font-size:8.5pt;color:${muted};line-height:2">Currency&nbsp;&nbsp;<span style="color:${text};font-weight:500">${esc(currency)}</span></div>`,
  ].filter(Boolean).join('')

  const vatRow = invoice.apply_vat ? `
    <div style="display:flex;justify-content:space-between;font-size:9pt;color:${muted};padding:4px 0;border-bottom:1px solid ${sectionBorder}">
      <span>VAT 5%</span>
      <span style="color:${text}">${esc(fmt(currency, tax))}</span>
    </div>` : ''

  const creditNoteBanner = isCreditNote && linkedInvoiceNumber ? `
    <div style="margin:0 44px 12px;padding:8px 12px;background:${dark ? '#1A0A00' : '#fff5f5'};border:1px solid ${RED}">
      <span style="font-size:8pt;color:${RED}">CREDIT NOTE — This document relates to Invoice ${esc(linkedInvoiceNumber)}${linkedInvoiceDate ? ` dated ${esc(fmtDate(linkedInvoiceDate))}` : ''}</span>
    </div>` : ''

  const logoFilter = dark ? 'filter:invert(1)' : ''

  const footerContact = [settings.company_email, settings.company_website].filter(Boolean).join(' · ')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${esc(docLabel)} ${esc(invoice.invoice_number)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@300;400;500;600;700;800&display=swap" rel="stylesheet"/>
  <style>
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    @page{size:A4;margin:0}
    html,body{background:${bg};font-family:'Manrope',Helvetica,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .print-bar{display:flex;align-items:center;gap:12px;padding:10px 20px;background:#1a1a1a;color:#fff;font-family:'Manrope',sans-serif;font-size:13px;position:sticky;top:0;z-index:100}
    .print-bar button{background:${RED};color:#fff;border:none;padding:7px 18px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;letter-spacing:0.02em}
    .print-bar button:hover{background:#c92a32}
    .note{font-size:11px;color:#A3A3A3}
    @media print{.print-bar{display:none}}
    .invoice{width:210mm;min-height:297mm;background:${bg};color:${text};position:relative;overflow:hidden;display:flex;flex-direction:column}
    @media screen{.invoice{margin:0 auto;box-shadow:0 0 60px rgba(0,0,0,0.4)}}
    @media print{.invoice{box-shadow:none;min-height:297mm}}
    .label{font-size:7pt;font-weight:600;letter-spacing:0.08em;color:${dim};text-transform:uppercase;margin-bottom:5px}
    table{border-collapse:collapse;width:100%}
  </style>
</head>
<body>

<div class="print-bar">
  <button onclick="window.print()">Save as PDF</button>
  <span class="note">${dark ? 'Black version — enable &ldquo;Background graphics&rdquo; in print settings' : 'White version — ready to print'}</span>
</div>

<div class="invoice">

  <!-- HEADER -->
  <div style="padding:28px 44px 0;display:flex;justify-content:space-between;align-items:flex-start;flex-shrink:0">
    <img src="/mc-logo.jpg" alt="MC" style="height:28px;width:auto;display:block;${logoFilter}"/>
    <div style="text-align:right;font-size:7.5pt;font-weight:500;letter-spacing:0.05em;color:${muted};line-height:1.75">
      <div>MORECREATIVE FZCO</div>
      <div>DMCC, DUBAI, UAE</div>
      <div>${esc((settings.company_website ?? 'THEMORECREATIVE.COM').toUpperCase())}</div>
    </div>
  </div>

  <!-- INVOICE HERO: giant text in background, overlay covers lower half -->
  <div style="position:relative;overflow:hidden;flex-shrink:0">
    <!-- Background: giant "Invoice" text — full width, edge to edge -->
    <div style="font-size:160pt;font-weight:800;line-height:0.88;color:${invoiceDisplayColor};padding:4px 0 0;letter-spacing:-0.02em;white-space:nowrap;font-family:'Manrope',Helvetica,Arial,sans-serif;pointer-events:none;user-select:none">
      ${esc(docLabel)}
    </div>

    <!-- Frosted glass box — full width, covering bottom half of letters; content padded 44px inside -->
    <div style="margin:-65px 0 0;background:${overlayBg};backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-top:1px solid ${border};border-bottom:1px solid ${border};position:relative;z-index:1;flex-shrink:0">

      ${creditNoteBanner}

      <!-- INVOICE NO / ISSUE DATE / DUE DATE -->
      <div style="display:flex;justify-content:space-between;padding:52px 44px 14px">
        <div>
          <div class="label">${isCreditNote ? 'Credit Note No.' : 'Invoice No.'}</div>
          <div style="font-size:10pt;font-weight:600;color:${text}">${esc(invoice.invoice_number)}</div>
        </div>
        <div>
          <div class="label">Issue Date</div>
          <div style="font-size:9.5pt;color:${text}">${esc(fmtDate(invoice.issue_date))}</div>
        </div>
        <div>
          <div class="label">Due Date</div>
          <div style="font-size:9.5pt;color:${text}">${esc(fmtDate(invoice.due_date))}</div>
        </div>
      </div>

      <!-- Inset separator -->
      <div style="height:1px;background:${border};margin:0 44px"></div>

      <!-- FROM / BILLED TO -->
      <div style="display:flex;gap:24px;padding:14px 44px">
        <div style="flex:0 0 38%">
          <div class="label">From</div>
          <div style="font-size:9.5pt;font-weight:700;color:${text};margin-bottom:3px">MoreCreative FZCO</div>
          <div style="font-size:8.5pt;color:${muted};line-height:1.75">
            DMCC Free Zone, Dubai, UAE<br/>
            Licence No. ${esc(settings.company_licence ?? 'DMCC-971194')}<br/>
            ${settings.company_vat_number ? `TRN: ${esc(settings.company_vat_number)}<br/>` : `<span style="color:${dim}">[tax registration number]</span><br/>`}
            ${esc(settings.company_email ?? 'info@themorecreative.com')}
          </div>
        </div>
        <div style="flex:1">
          <div class="label">${isCreditNote ? 'Issued To' : 'Billed To'}</div>
          ${invoice.billed_to_company
            ? `<div style="font-size:9.5pt;font-weight:700;color:${text};margin-bottom:3px">${esc(invoice.billed_to_company)}</div>`
            : `<div style="font-size:9.5pt;color:${dim};font-style:italic;margin-bottom:3px">[Client company name]</div>`
          }
          ${billedToLines}
        </div>
      </div>

      <!-- Inset separator -->
      <div style="height:1px;background:${border};margin:0 44px"></div>

      <!-- PROJECT / REFERENCE -->
      <div style="padding:10px 44px">
        <div class="label" style="margin-bottom:4px">Project / Reference</div>
        <div style="font-size:9pt;color:${projectRef ? text : dim};font-style:${projectRef ? 'normal' : 'italic'}">
          ${projectRef ? esc(projectRef) : '[Project or campaign name]  ·  PO / reference: [number]'}
        </div>
      </div>

    </div>
  </div>

  <!-- SERVICES TABLE -->
  <div style="margin:16px 0;background:${sectionBg};border:1px solid ${sectionBorder};flex-shrink:0">
    <div style="padding:12px 44px;border-bottom:1px solid ${sectionBorder}">
      <span style="font-size:10pt;font-weight:700;color:${text}">Services</span>
    </div>
    <table>
      <thead>
        <tr style="background:${tableHeaderBg}">
          <th style="padding:7px 8px 7px 44px;text-align:left;font-size:7pt;font-weight:600;letter-spacing:0.07em;color:#fff;width:36px">NO.</th>
          <th style="padding:7px 8px;text-align:left;font-size:7pt;font-weight:600;letter-spacing:0.07em;color:#fff">DESCRIPTION</th>
          <th style="padding:7px 8px;text-align:center;font-size:7pt;font-weight:600;letter-spacing:0.07em;color:#fff;width:52px">QTY</th>
          <th style="padding:7px 8px;text-align:right;font-size:7pt;font-weight:600;letter-spacing:0.07em;color:#fff;width:110px">RATE</th>
          <th style="padding:7px 44px 7px 8px;text-align:right;font-size:7pt;font-weight:600;letter-spacing:0.07em;color:#fff;width:120px">AMOUNT</th>
        </tr>
      </thead>
      <tbody>${lineItemRows}</tbody>
    </table>
  </div>

  <!-- PAYMENT DETAILS + TOTALS + TERMS (one box) -->
  <div style="margin:0;background:${sectionBg};border:1px solid ${sectionBorder};flex-shrink:0">
    <!-- Top row: payment details left, totals right — no vertical separator -->
    <div style="display:flex">
      <div style="flex:1;padding:14px 16px 14px 44px">
        <div style="font-size:10pt;font-weight:700;color:${text};margin-bottom:10px">Payment details</div>
        ${bankLines}
      </div>
      <div style="flex:1;padding:14px 44px 14px 16px">
        <div style="display:flex;justify-content:space-between;font-size:9pt;color:${muted};padding:4px 0;border-bottom:1px solid ${sectionBorder}">
          <span>Subtotal</span>
          <span style="color:${text}">${esc(fmt(currency, subtotal))}</span>
        </div>
        ${vatRow}
        <div style="padding-top:14px">
          <div style="text-align:right;font-size:7pt;font-weight:600;letter-spacing:0.08em;color:${dim};text-transform:uppercase;margin-bottom:4px">Total Due</div>
          <div style="text-align:right;font-size:28pt;font-weight:800;color:${RED};letter-spacing:-0.02em;line-height:1">${esc(fmt(currency, total))}</div>
        </div>
      </div>
    </div>
    <!-- Terms — inset separator, doesn't touch box edges -->
    <div style="padding:0 44px 12px">
      <div style="border-top:1px solid ${sectionBorder};padding-top:12px">
        <div style="font-size:7pt;font-weight:600;letter-spacing:0.08em;color:${dim};text-transform:uppercase;margin-bottom:4px">Terms</div>
        <div style="font-size:8pt;color:${muted};line-height:1.6">
          Please quote the invoice number with your transfer. Bank charges are borne by the payer.
          ${invoice.notes ? `<br/>${esc(invoice.notes)}` : ''}
        </div>
      </div>
    </div>
  </div>

  <!-- SPACER -->
  <div style="flex:1"></div>

  <!-- FOOTER -->
  <div style="background:#000000;padding:14px 44px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0">
    <div style="font-size:7.5pt;color:${footerText};line-height:1.8">
      <div>MoreCreative FZCO · Licence No. ${esc(settings.company_licence ?? 'DMCC-971194')} · DMCC Free Zone, Dubai, UAE</div>
      <div>${esc(settings.company_email ?? 'info@themorecreative.com')} · ${esc(settings.company_website ?? 'themorecreative.com')}</div>
    </div>
    <div style="font-size:11pt;color:#FFFFFF;white-space:nowrap">
      <span style="font-weight:700">Let&rsquo;s make </span><span style="font-weight:400">it happen.</span>
    </div>
  </div>

</div>
</body>
</html>`
}
