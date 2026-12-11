export const runtime = 'nodejs'

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import path from 'path'
import fs from 'fs'
import Handlebars from 'handlebars'

// Re-implementation of render.js buildHtml() — same logic, no puppeteer dependency here
function buildHtml(data: Record<string, unknown>): string {
  const dir = path.join(process.cwd(), 'lib/invoice-template')
  const tpl = fs.readFileSync(path.join(dir, 'invoice.html'), 'utf8')
  let css = fs.readFileSync(path.join(dir, 'invoice.css'), 'utf8')
  css = css.replace(/url\("fonts\/([^"]+)"\)/g, (_: string, f: string) =>
    'url("data:font/ttf;base64,' + fs.readFileSync(path.join(dir, 'fonts', f)).toString('base64') + '")')
  const theme = data.theme === 'light' ? 'light' : 'dark'
  const isCN = !!data.is_credit_note
  const headerFile = isCN
    ? (theme === 'light' ? 'header-credit-note-light.png' : 'header-credit-note.png')
    : (theme === 'light' ? 'header-light.png' : 'header.png')
  const header = 'data:image/png;base64,' + fs.readFileSync(path.join(dir, 'img', headerFile)).toString('base64')
  return Handlebars.compile(tpl)({ ...data, theme, header_file: headerFile })
    .replace('<link rel="stylesheet" href="invoice.css">', '<style>' + css + '</style>')
    .replace('src="img/' + headerFile + '"', 'src="' + header + '"')
}

function fmt(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtDate(d: string | null): string {
  if (!d) return '—'
  // Parse as local date to avoid UTC-offset day shifts
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return await generatePdf(req, params)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.stack ?? err.message : String(err)
    console.error('[pdf-route]', message)
    return new NextResponse(`PDF generation failed:\n\n${message}`, { status: 500, headers: { 'Content-Type': 'text/plain' } })
  }
}

async function generatePdf(req: NextRequest, params: Promise<{ id: string }>) {
  const { id } = await params
  const theme = req.nextUrl.searchParams.get('theme') === 'light' ? 'light' : 'dark'
  const supabase = await createClient()

  const [{ data: invoice }, { data: lineItems }, { data: settings }] = await Promise.all([
    supabase.from('invoices').select('*, project:events(id, name)').eq('id', id).single(),
    supabase.from('invoice_line_items').select('*').eq('invoice_id', id).order('sort_order'),
    supabase.from('invoice_settings').select('*').limit(1).single(),
  ])

  if (!invoice || !settings) {
    return new NextResponse('Invoice not found', { status: 404 })
  }

  const isCreditNote = invoice.document_type === 'credit_note'
  let linkedInvoiceNumber: string | undefined
  let linkedInvoiceDate: string | undefined
  if (isCreditNote && (invoice as any).linked_invoice_id) {
    const { data: linked } = await supabase
      .from('invoices')
      .select('invoice_number, issue_date')
      .eq('id', (invoice as any).linked_invoice_id)
      .single()
    linkedInvoiceNumber = linked?.invoice_number ?? undefined
    linkedInvoiceDate = linked?.issue_date ? fmtDate(linked.issue_date) : undefined
  }

  const currency: string = invoice.currency
  const items = (lineItems ?? [])
  const subtotal = items.reduce((s: number, l: any) => s + l.rate * l.qty, 0)
  const tax = invoice.apply_vat ? subtotal * 0.05 : 0
  const total = subtotal + tax

  // Bank details by currency
  const bank = currency === 'EUR' ? {
    account_name: settings.eur_bank_account_holder ?? '',
    bank_name: settings.eur_bank_name ?? '',
    iban: settings.eur_bank_iban ?? '',
    swift: settings.eur_bank_swift ?? '',
  } : currency === 'USD' ? {
    account_name: settings.usd_bank_account_holder ?? '',
    bank_name: settings.usd_bank_name ?? '',
    iban: settings.usd_bank_iban ?? '',
    swift: settings.usd_bank_swift ?? '',
  } : {
    account_name: settings.bank_account_holder ?? '',
    bank_name: settings.bank_name ?? '',
    iban: settings.bank_iban ?? '',
    swift: settings.bank_swift ?? '',
  }

  // Billed-to lines (contact, address, TRN, email)
  const clientLines: string[] = []
  if (invoice.billed_to_name) clientLines.push(invoice.billed_to_name)
  if (invoice.billed_to_address) clientLines.push(...invoice.billed_to_address.split('\n').filter(Boolean))
  if (invoice.billed_to_trn) clientLines.push(`TRN / VAT No.: ${invoice.billed_to_trn}`)
  if (invoice.billed_to_email) clientLines.push(invoice.billed_to_email)

  // Company address lines for the From section
  const addressLines: string[] = [
    'DMCC Free Zone, Dubai, UAE',
    `Licence No. ${settings.company_licence ?? 'DMCC-971194'}`,
    settings.company_vat_number ? `TRN: ${settings.company_vat_number}` : 'TRN: [tax registration number]',
    settings.company_email ?? 'info@themorecreative.com',
  ]

  // Project label & value
  const hasProject = !!invoice.project?.name
  const hasPo = !!invoice.po_reference
  const projectLabel = hasProject && hasPo ? 'Project / reference' : hasProject ? 'Project' : hasPo ? 'Reference' : 'Project'
  const project = [invoice.project?.name, invoice.po_reference].filter(Boolean).join('  ·  ') || '[Project or campaign name]'

  // Footer lines
  const footerLine1 = [
    'MoreCreative FZCO',
    `Licence No. ${settings.company_licence ?? 'DMCC-971194'}`,
    'DMCC Free Zone, Dubai, UAE',
  ].join(' · ')
  const footerLine2 = [
    settings.company_email ?? 'info@themorecreative.com',
    settings.company_website ?? 'themorecreative.com',
  ].join(' · ')

  const data = {
    theme,
    is_credit_note: isCreditNote,
    linked_invoice_number: linkedInvoiceNumber,
    linked_invoice_date: linkedInvoiceDate,
    notes: (invoice as any).notes ?? '',
    invoice_number: invoice.invoice_number,
    issue_date: fmtDate(invoice.issue_date),
    due_date: fmtDate(invoice.due_date),
    company: {
      name: 'MoreCreative FZCO',
      city_line: 'DMCC, Dubai, UAE',
      website: settings.company_website ?? 'themorecreative.com',
      legal_name: 'MoreCreative FZCO',
      address_lines: addressLines,
      footer_line_1: footerLine1,
      footer_line_2: footerLine2,
    },
    client: {
      company: invoice.billed_to_company ?? '[Client company name]',
      lines: clientLines,
    },
    project_label: projectLabel,
    project,
    items: items.map((item: any, i: number) => {
      const lines: string[] = item.description.split('\n')
      return {
        no: String(i + 1).padStart(2, '0'),
        name: lines[0],
        description: lines.slice(1).join('\n').trim() || undefined,
        qty: item.qty % 1 === 0 ? item.qty.toFixed(0) : String(item.qty),
        rate: fmt(item.rate),
        amount: fmt(item.rate * item.qty),
      }
    }),
    currency,
    subtotal: fmt(subtotal),
    vat_label: 'VAT 5%',
    vat_amount: fmt(tax),
    total: fmt(total),
    bank,
    terms: invoice.notes ?? 'Please quote the invoice number with your transfer. Bank charges are borne by the payer.',
  }

  const html = buildHtml(data)

  // Launch Puppeteer
  // Priority: CHROME_PATH env var → macOS system Chrome → @sparticuz/chromium (Vercel/Linux)
  const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  let executablePath: string
  let launchArgs: string[]
  if (process.env.CHROME_PATH) {
    executablePath = process.env.CHROME_PATH
    launchArgs = ['--no-sandbox', '--font-render-hinting=none']
  } else if (process.platform === 'darwin' && fs.existsSync(MAC_CHROME)) {
    executablePath = MAC_CHROME
    launchArgs = ['--no-sandbox', '--font-render-hinting=none']
  } else {
    const chromium = (await import('@sparticuz/chromium')).default
    executablePath = await chromium.executablePath()
    launchArgs = chromium.args
  }

  const puppeteer = (await import('puppeteer-core')).default
  const browser = await puppeteer.launch({
    executablePath,
    args: launchArgs,
    headless: true,
  })

  try {
    const page = await browser.newPage()
    await page.setContent(html, { waitUntil: 'load' })
    await page.waitForFunction('window.__invoiceReady === true', { timeout: 15000 })
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    })
    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${isCreditNote ? `credit-note-${invoice.invoice_number.replace(/^CN-/i, '')}` : invoice.invoice_number}.pdf"`,
      },
    })
  } finally {
    await browser.close()
  }
}
