import { Invoice, InvoiceSettings, InvoiceLineItem } from '@/lib/supabase/types'

type Theme = 'black' | 'white'

const RED = '#EA333C'
const FONT_URL = 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;900&display=swap'

function fmt(currency: string, amount: number) {
  return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
}

export function InvoicePrintTemplate({
  invoice,
  lineItems,
  settings,
  theme,
  documentType,
  linkedInvoiceNumber,
  linkedInvoiceDate,
}: {
  invoice: Invoice
  lineItems: InvoiceLineItem[]
  settings: InvoiceSettings
  theme: Theme
  documentType?: 'invoice' | 'credit_note'
  linkedInvoiceNumber?: string
  linkedInvoiceDate?: string
}) {
  const dark = theme === 'black'
  const isCreditNote = documentType === 'credit_note'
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
  const tableHeaderText = '#FFFFFF'
  const footerBg = '#000000'
  const footerText = dark ? '#5C5C5C' : '#A3A3A3'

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

  const css = `
    @import url('${FONT_URL}');
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4; margin: 0; }
    html, body { background: ${bg}; font-family: 'Inter', Helvetica, Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .print-bar { display: flex; align-items: center; gap: 12px; padding: 10px 20px; background: #1a1a1a; color: #fff; font-family: 'Inter', sans-serif; font-size: 13px; position: sticky; top: 0; z-index: 100; }
    .print-bar button { background: ${RED}; color: #fff; border: none; padding: 7px 16px; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; }
    .print-bar button:hover { background: #c92a32; }
    .print-bar .note { font-size: 11px; color: #A3A3A3; }
    @media print { .print-bar { display: none; } }
    .invoice { width: 210mm; min-height: 297mm; background: ${bg}; color: ${text}; position: relative; overflow: hidden; display: flex; flex-direction: column; }
    @media screen { .invoice { margin: 0 auto; box-shadow: 0 0 40px rgba(0,0,0,0.3); } }
    @media print { .invoice { box-shadow: none; } }
    .label { font-size: 7pt; font-weight: 600; letter-spacing: 0.08em; color: ${dim}; text-transform: uppercase; margin-bottom: 5px; }
    table { border-collapse: collapse; width: 100%; }
    td, th { padding: 0; }
  `

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{docLabel} {invoice.invoice_number}</title>
        <style dangerouslySetInnerHTML={{ __html: css }} />
      </head>
      <body>
        {/* Print bar — hidden when printing */}
        <div className="print-bar">
          <button onClick={() => { if (typeof window !== 'undefined') window.print() }}>
            Save as PDF
          </button>
          <span className="note">
            {dark ? 'Black version — enable "Background graphics" in print settings' : 'White version — ready to print'}
          </span>
        </div>

        <div className="invoice">
          {/* ── HEADER ── */}
          <div style={{ padding: '28px 44px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
            {/* Logo */}
            <img
              src="/mc-logo.jpg"
              alt="MC"
              style={{ height: '28px', width: 'auto', filter: dark ? 'invert(1)' : 'none', display: 'block' }}
            />
            {/* Company info */}
            <div style={{ textAlign: 'right', fontSize: '7.5pt', fontWeight: 500, letterSpacing: '0.05em', color: muted, lineHeight: 1.7 }}>
              <div>MORECREATIVE FZCO</div>
              <div>DMCC, DUBAI, UAE</div>
              <div>{(settings.company_website ?? 'THEMORECREATIVE.COM').toUpperCase()}</div>
            </div>
          </div>

          {/* ── LARGE INVOICE TEXT ── */}
          <div style={{
            fontSize: '118pt',
            fontWeight: 900,
            lineHeight: 0.88,
            color: invoiceDisplayColor,
            padding: '4px 36px 0',
            letterSpacing: '-0.02em',
            overflow: 'hidden',
            flexShrink: 0,
          }}>
            {docLabel}
          </div>

          {/* ── META ROW (Invoice No / Issue Date / Due Date) ── */}
          <div style={{ margin: '0 44px', borderTop: `1px solid ${border}`, borderBottom: `1px solid ${border}`, padding: '12px 0', display: 'flex', gap: '44px', flexShrink: 0 }}>
            <div>
              <div className="label">{isCreditNote ? 'Credit Note No.' : 'Invoice No.'}</div>
              <div style={{ fontSize: '10pt', fontWeight: 600, color: text }}>{invoice.invoice_number}</div>
            </div>
            <div>
              <div className="label">Issue Date</div>
              <div style={{ fontSize: '9.5pt', color: text }}>{fmtDate(invoice.issue_date)}</div>
            </div>
            <div>
              <div className="label">Due Date</div>
              <div style={{ fontSize: '9.5pt', color: text }}>{fmtDate(invoice.due_date)}</div>
            </div>
          </div>

          {/* ── FROM / BILLED TO ── */}
          <div style={{ margin: '0 44px', padding: '16px 0', display: 'flex', gap: '24px', borderBottom: `1px solid ${border}`, flexShrink: 0 }}>
            {/* FROM */}
            <div style={{ flex: 1 }}>
              <div className="label">From</div>
              <div style={{ fontSize: '9.5pt', fontWeight: 700, color: text, marginBottom: '3px' }}>MoreCreative FZCO</div>
              <div style={{ fontSize: '8.5pt', color: muted, lineHeight: 1.75 }}>
                DMCC Free Zone, Dubai, UAE<br />
                {settings.company_licence ? <>Licence No. {settings.company_licence}<br /></> : null}
                {settings.company_email ? <>{settings.company_email}<br /></> : null}
                {settings.company_vat_number ? <>TRN: {settings.company_vat_number}</> : <span style={{ color: dim }}>TRN</span>}
              </div>
            </div>
            {/* BILLED TO */}
            <div style={{ flex: 1 }}>
              <div className="label">{isCreditNote ? 'Issued To' : 'Billed To'}</div>
              {invoice.billed_to_company
                ? <div style={{ fontSize: '9.5pt', fontWeight: 700, color: text, marginBottom: '3px' }}>{invoice.billed_to_company}</div>
                : <div style={{ fontSize: '9.5pt', color: dim, fontStyle: 'italic', marginBottom: '3px' }}>[Client company name]</div>
              }
              <div style={{ fontSize: '8.5pt', color: muted, lineHeight: 1.75 }}>
                {invoice.billed_to_name ? <>{invoice.billed_to_name}<br /></> : null}
                {invoice.billed_to_address
                  ? <>{invoice.billed_to_address.split('\n').map((l, i) => <span key={i}>{l}<br /></span>)}</>
                  : null
                }
                {invoice.billed_to_trn ? <>TRN / VAT No.: {invoice.billed_to_trn}<br /></> : null}
                {invoice.billed_to_email ? <>{invoice.billed_to_email}</> : null}
              </div>
            </div>
          </div>

          {/* ── PROJECT / REFERENCE ── */}
          <div style={{ margin: '0 44px', padding: '10px 0', borderBottom: `1px solid ${border}`, flexShrink: 0 }}>
            <div className="label" style={{ marginBottom: '4px' }}>Project / Reference</div>
            <div style={{ fontSize: '9pt', color: invoice.project?.name || invoice.po_reference ? text : dim, fontStyle: invoice.project?.name || invoice.po_reference ? 'normal' : 'italic' }}>
              {invoice.project?.name && invoice.po_reference
                ? `${invoice.project.name}  ·  ${invoice.po_reference}`
                : invoice.project?.name || invoice.po_reference || '[Project or campaign name]  ·  PO / reference: [number]'
              }
            </div>
          </div>

          {/* ── SERVICES TABLE ── */}
          <div style={{ margin: '16px 44px', background: sectionBg, border: `1px solid ${sectionBorder}`, flexShrink: 0 }}>
            <div style={{ padding: '12px 16px', borderBottom: `1px solid ${sectionBorder}` }}>
              <span style={{ fontSize: '10pt', fontWeight: 700, color: text }}>Services</span>
            </div>
            <table>
              <thead>
                <tr style={{ background: tableHeaderBg }}>
                  <th style={{ padding: '7px 16px', textAlign: 'left', fontSize: '7pt', fontWeight: 600, letterSpacing: '0.07em', color: tableHeaderText, width: '36px' }}>NO.</th>
                  <th style={{ padding: '7px 8px', textAlign: 'left', fontSize: '7pt', fontWeight: 600, letterSpacing: '0.07em', color: tableHeaderText }}>DESCRIPTION</th>
                  <th style={{ padding: '7px 8px', textAlign: 'center', fontSize: '7pt', fontWeight: 600, letterSpacing: '0.07em', color: tableHeaderText, width: '52px' }}>QTY</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right', fontSize: '7pt', fontWeight: 600, letterSpacing: '0.07em', color: tableHeaderText, width: '100px' }}>RATE</th>
                  <th style={{ padding: '7px 16px', textAlign: 'right', fontSize: '7pt', fontWeight: 600, letterSpacing: '0.07em', color: tableHeaderText, width: '110px' }}>AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                {lineItems.length > 0 ? lineItems.map((item, i) => {
                  const [name, ...rest] = item.description.split('\n')
                  const desc = rest.join('\n').trim()
                  return (
                    <tr key={item.id} style={{ borderTop: `1px solid ${sectionBorder}` }}>
                      <td style={{ padding: '10px 16px', fontSize: '9pt', fontWeight: 700, color: dim, verticalAlign: 'top' }}>
                        {String(i + 1).padStart(2, '0')}
                      </td>
                      <td style={{ padding: '10px 8px', verticalAlign: 'top' }}>
                        <div style={{ fontSize: '9pt', fontWeight: 600, color: text }}>{name}</div>
                        {desc && <div style={{ fontSize: '8pt', color: muted, marginTop: '2px' }}>{desc}</div>}
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'center', fontSize: '9pt', color: text, verticalAlign: 'top' }}>
                        {item.qty % 1 === 0 ? item.qty.toFixed(0) : item.qty.toString()}
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', fontSize: '9pt', color: text, verticalAlign: 'top' }}>
                        {fmt(currency, item.rate)}
                      </td>
                      <td style={{ padding: '10px 16px', textAlign: 'right', fontSize: '9pt', color: text, verticalAlign: 'top' }}>
                        {fmt(currency, item.rate * item.qty)}
                      </td>
                    </tr>
                  )
                }) : (
                  // Show 5 empty placeholder rows on blank template
                  [1,2,3,4,5].map(n => (
                    <tr key={n} style={{ borderTop: `1px solid ${sectionBorder}` }}>
                      <td style={{ padding: '12px 16px', fontSize: '9pt', fontWeight: 700, color: dim }}>{String(n).padStart(2, '0')}</td>
                      <td style={{ padding: '12px 8px' }} />
                      <td style={{ padding: '12px 8px' }} />
                      <td style={{ padding: '12px 8px' }} />
                      <td style={{ padding: '12px 16px' }} />
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* ── PAYMENT DETAILS + TOTALS ── */}
          <div style={{ margin: '0 44px', display: 'flex', gap: '16px', alignItems: 'flex-start', flexShrink: 0 }}>
            {/* Payment details box */}
            <div style={{ flex: 1, background: sectionBg, border: `1px solid ${sectionBorder}`, padding: '14px 16px' }}>
              <div style={{ fontSize: '10pt', fontWeight: 700, color: text, marginBottom: '10px' }}>Payment details</div>
              <div style={{ fontSize: '8.5pt', color: muted, lineHeight: 2 }}>
                {bank.holder && <div>Account name&nbsp;&nbsp;<span style={{ color: text, fontWeight: 500 }}>{bank.holder}</span></div>}
                {bank.name && <div>Bank&nbsp;&nbsp;<span style={{ color: text, fontWeight: 500 }}>{bank.name}</span></div>}
                {bank.iban && <div>IBAN&nbsp;&nbsp;<span style={{ color: text, fontWeight: 500 }}>{bank.iban}</span></div>}
                {bank.swift && <div>SWIFT&nbsp;&nbsp;<span style={{ color: text, fontWeight: 500 }}>{bank.swift}</span></div>}
                <div>Currency&nbsp;&nbsp;<span style={{ color: text, fontWeight: 500 }}>{currency}</span></div>
              </div>
            </div>
            {/* Totals */}
            <div style={{ flex: 1, padding: '14px 0', display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
              <div style={{ width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9pt', color: muted, padding: '4px 0', borderBottom: `1px solid ${border}` }}>
                  <span>Subtotal</span>
                  <span style={{ color: text }}>{fmt(currency, subtotal)}</span>
                </div>
                {invoice.apply_vat && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9pt', color: muted, padding: '4px 0', borderBottom: `1px solid ${border}` }}>
                    <span>VAT 5%</span>
                    <span style={{ color: text }}>{fmt(currency, tax)}</span>
                  </div>
                )}
                <div style={{ paddingTop: '10px' }}>
                  <div className="label" style={{ marginBottom: '4px' }}>Total Due</div>
                  <div style={{ fontSize: '30pt', fontWeight: 900, color: RED, letterSpacing: '-0.02em', lineHeight: 1 }}>
                    {fmt(currency, total)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ── TERMS ── */}
          <div style={{ margin: '14px 44px 0', padding: '10px 0', borderTop: `1px solid ${border}`, flexShrink: 0 }}>
            <div className="label" style={{ marginBottom: '4px' }}>Terms</div>
            <div style={{ fontSize: '8pt', color: muted, lineHeight: 1.6 }}>
              Please quote the invoice number with your transfer. Bank charges are borne by the payer.
              {invoice.notes ? <><br />{invoice.notes}</> : null}
            </div>
          </div>

          {/* Spacer to push footer down */}
          <div style={{ flex: 1 }} />

          {/* ── FOOTER ── */}
          <div style={{ background: footerBg, padding: '14px 44px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexShrink: 0 }}>
            <div style={{ fontSize: '7.5pt', color: footerText, lineHeight: 1.8 }}>
              <div>MoreCreative FZCO{settings.company_licence ? ` · Licence No. ${settings.company_licence}` : ''} · DMCC Free Zone, Dubai, UAE</div>
              {(settings.company_email || settings.company_website) && (
                <div>{[settings.company_email, settings.company_website].filter(Boolean).join(' · ')}</div>
              )}
            </div>
            <div style={{ fontSize: '11pt', color: '#FFFFFF', fontWeight: 300, whiteSpace: 'nowrap' }}>
              {"Let's make "}<strong style={{ fontWeight: 700 }}>it</strong>{' happen.'}
            </div>
          </div>
        </div>

        <script dangerouslySetInnerHTML={{ __html: `
          document.querySelectorAll('.print-bar button').forEach(function(btn) {
            btn.addEventListener('click', function() { window.print(); });
          });
        `}} />
      </body>
    </html>
  )
}
