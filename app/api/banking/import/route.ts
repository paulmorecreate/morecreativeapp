import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import * as XLSX from 'xlsx'
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'

// Point worker to local file — required for server-side Node.js usage
pdfjsLib.GlobalWorkerOptions.workerSrc = `file://${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs`

// ── Value parsers ─────────────────────────────────────────────────────────────

function parseAmount(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0
  if (typeof val === 'number') return Math.abs(val)
  const s = String(val).replace(/[+,\s]/g, '').replace(/^-/, '')
  const n = parseFloat(s)
  return isNaN(n) ? 0 : n
}

// Preserves sign — used for AED equivalent column in master spreadsheet
function parseSigned(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  if (typeof val === 'number') return val
  const s = String(val).replace(/,/g, '').trim()
  const n = parseFloat(s)
  return isNaN(n) ? null : n
}

const MONTH_MAP: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
}

function parseDate(val: unknown): string | null {
  if (!val) return null
  // xlsx Date objects are UTC midnight — use UTC getters to avoid timezone shift
  if (val instanceof Date) {
    const y = val.getUTCFullYear()
    const m = String(val.getUTCMonth() + 1).padStart(2, '0')
    const d = String(val.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  const s = String(val).trim()
  // "DD MMM YYYY" format from ENBD exports
  const parts = s.split(' ')
  if (parts.length === 3 && MONTH_MAP[parts[1]]) {
    return `${parts[2]}-${MONTH_MAP[parts[1]]}-${parts[0].padStart(2, '0')}`
  }
  // "DD-Mon-YYYY" or "DD-Mon-YYYY HH:MM:SS" format from ADCB exports
  const hparts = s.split('-')
  if (hparts.length === 3 && MONTH_MAP[hparts[1]]) {
    const year = hparts[2].split(/[\sT]/)[0]  // strip any trailing time component
    return `${year}-${MONTH_MAP[hparts[1]]}-${hparts[0].padStart(2, '0')}`
  }
  // Fallback: force UTC parse to avoid timezone shift
  const d = new Date(s + 'T00:00:00Z')
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10)
  return null
}

function parseBalance(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  if (typeof val === 'number') return val
  const s = String(val).replace(/,/g, '')
  const n = parseFloat(s)
  return isNaN(n) ? null : n
}

function str(val: unknown): string {
  return String(val ?? '').trim()
}

// ── Format detection ──────────────────────────────────────────────────────────

// Master spreadsheet: row 0 = header with 'Date', 'Currency', 'Accounting Category'
// Raw bank export: row 0 is part of the metadata block (first cell is null)
function isMasterFormat(rows: unknown[][]): boolean {
  if (rows.length < 2) return false
  const h = rows[0]
  return str(h[0]) === 'Date' && str(h[2]) === 'Currency' && str(h[10]) === 'Accounting Category'
}

// ADCB format: row 3 = "Customer Account Statement", row 15 = column headers starting with "Sr.No"
function isAdcbFormat(rows: unknown[][]): boolean {
  return rows.length >= 16 && str(rows[3][0]) === 'Customer Account Statement' && str(rows[15][0]) === 'Sr.No'
}

// ── Auto-categorization rules (for raw bank imports) ─────────────────────────

type AutoCat = { accounting_category: string; transaction_type: string; document_required: string }

const RULES: Array<{ match: (desc: string, credit: number, debit: number) => boolean; result: AutoCat }> = [
  // Own-account transfers (check before anything else)
  {
    match: d => /acct to acct transfer/i.test(d),
    result: { accounting_category: 'Own-account transfer', transaction_type: 'Own-account transfer', document_required: 'Bank statement' },
  },
  // ADCB: inward SWIFT / B/O transfers (credits = client receipts)
  {
    match: (d, crd) => crd > 0 && /^B\/O_/i.test(d),
    result: { accounting_category: 'Client receipts - review invoice', transaction_type: 'Receipt - review', document_required: 'Sales invoice / contract' },
  },
  // ADCB: CDM cash deposits
  {
    match: d => /CDM.Cash Deposit/i.test(d),
    result: { accounting_category: 'Own-account transfer', transaction_type: 'Own-account transfer', document_required: 'Bank statement' },
  },
  // ADCB: outward TT processing + correspondent charges
  {
    match: d => /O\/W TT (PROC )?CHGS/i.test(d) || /CORESP TT CHGS/i.test(d),
    result: { accounting_category: 'Bank charges', transaction_type: 'Expense', document_required: 'Not required' },
  },
  // Salaries via WPS
  {
    match: (d, _c, dbt) => dbt > 0 && (/wps sif posting/i.test(d) || /salary\s+(wps|fund transfer)/i.test(d) || /^salary\s+/i.test(d)),
    result: { accounting_category: 'Salaries and wages', transaction_type: 'Expense', document_required: 'WPS / payroll support' },
  },
  // Inward remittances → client receipts
  {
    match: (d, crd) => crd > 0 && /inward remittance/i.test(d),
    result: { accounting_category: 'Client receipts - review invoice', transaction_type: 'Receipt - review', document_required: 'Sales invoice / contract' },
  },
  // IPP transfers (incoming) → client receipts
  {
    match: (d, crd) => crd > 0 && /ipp transfer/i.test(d),
    result: { accounting_category: 'Client receipts - review invoice', transaction_type: 'Receipt - review', document_required: 'Sales invoice / contract' },
  },
  // VAT / bank charges
  {
    match: d => /value added tax/i.test(d) || /vat (output|reversal|input)/i.test(d),
    result: { accounting_category: 'Bank charges', transaction_type: 'Expense', document_required: 'Not required' },
  },
  // Transfer fees / correspondent charges
  {
    match: d => /funds transfer charges/i.test(d) || /corr\.?bank/i.test(d) || /fbf fee/i.test(d) || /salaam adv/i.test(d),
    result: { accounting_category: 'Bank charges', transaction_type: 'Expense', document_required: 'Not required' },
  },
  // Visa card purchases → shareholder personal expenses
  {
    match: (d, _c, dbt) => dbt > 0 && /visa purchase/i.test(d),
    result: { accounting_category: 'Shareholder/Director Personal Expenses', transaction_type: 'Expense / payment - review', document_required: 'Supplier invoice / receipt / contract' },
  },
  // International wire with personal reference → shareholder current account
  {
    match: (d, _c, dbt) =>
      dbt > 0 &&
      /online international money transfer/i.test(d) &&
      /\b(bonus|travel expenses|salary advance)\b/i.test(d),
    result: { accounting_category: "Shareholder's Current Account", transaction_type: 'Shareholder / director payment', document_required: 'Bank statement' },
  },
  // International / local wire for professional services
  {
    match: (d, _c, dbt) =>
      dbt > 0 &&
      /(online (international|local) (money transfer|fund transfer))/i.test(d) &&
      /payment for (professional|business) services/i.test(d),
    result: { accounting_category: 'Professional / consultancy fees', transaction_type: 'Expense / payment - review', document_required: 'Supplier invoice / receipt / contract' },
  },
  // Marketing / advertising
  {
    match: (d, _c, dbt) => dbt > 0 && /(marketing|advertising|advertisement)/i.test(d),
    result: { accounting_category: 'Advertising/Marketing', transaction_type: 'Expense / payment - review', document_required: 'Supplier invoice / receipt / contract' },
  },
]

function autoCategorize(
  description: string,
  credit: number,
  debit: number,
  userRules: Array<{ pattern: string; accounting_category: string; transaction_type: string | null; document_required: string | null }>
): AutoCat | null {
  // User-defined rules run first (more specific, learned from history)
  const lower = description.toLowerCase()
  for (const rule of userRules) {
    if (lower.includes(rule.pattern.toLowerCase())) {
      return {
        accounting_category: rule.accounting_category,
        transaction_type: rule.transaction_type ?? '',
        document_required: rule.document_required ?? '',
      }
    }
  }
  // Hardcoded rules as fallback
  for (const rule of RULES) {
    if (rule.match(description, credit, debit)) return rule.result
  }
  return null
}

// ── ADCB Credit Card PDF parser ───────────────────────────────────────────────

async function parseAdcbCcPdf(buffer: Buffer): Promise<{
  accountNumber: string
  openingBalance: number | null
  closingBalance: number | null
  rows: Array<{ date: string; description: string; credit: number; debit: number; seq: number }>
} | { error: string }> {
  const data = new Uint8Array(buffer)
  const pdfDoc = await pdfjsLib.getDocument({ data }).promise

  // Collect all text items from all pages, tagged with page number.
  // Y coords are relative to each page's own origin — same range on every page — so sorting
  // by Y alone mixes page 2 tokens into page 1's stream. Sort by page first.
  const allItems: Array<{ str: string; x: number; y: number; page: number }> = []
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p)
    const content = await page.getTextContent()
    for (const item of content.items as Array<{ str: string; transform: number[] }>) {
      if (!item.str.trim()) continue
      allItems.push({ str: item.str.trim(), x: item.transform[4], y: item.transform[5], page: p })
    }
  }

  // page asc → y desc (top→bottom within page) → x asc (left→right within line)
  allItems.sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)
  const tokens = allItems.map(i => i.str)

  // Extract masked card number: e.g. "5552XXXXXXXX7823"
  const fullText = tokens.join(' ')
  const cardMatch = fullText.match(/Primary Card Number[:\s]+(\S+)\s+-\s+ADCB/i)
  const accountNumber = cardMatch ? cardMatch[1] : 'CC-UNKNOWN'

  // Find where the transaction data starts — after "Amount in AED" column header
  const headerIdx = tokens.findIndex(t => /Amount in AED/i.test(t))
  if (headerIdx === -1) return { error: 'Could not find transaction table in PDF' }

  // Extract opening / closing balances from the header section
  const headerText = tokens.slice(0, headerIdx + 1).join(' ')
  function extractBalance(text: string, ...labels: string[]): number | null {
    for (const label of labels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const m = text.match(new RegExp(escaped + '[:\\s]+(?:DR|CR)?\\s*([\\d,]+\\.\\d{1,2})', 'i'))
      if (m) return parseFloat(m[1].replace(/,/g, ''))
    }
    return null
  }
  const openingBalance = extractBalance(headerText,
    'Opening Balance', 'Previous Statement Balance', 'Previous Balance', 'Balance Forward')
  const closingBalance = extractBalance(headerText,
    'Closing Balance', 'Current Balance Due', 'Current Balance', 'Total Amount Due', 'Amount Due', 'Total Due')

  const dataTokens = tokens.slice(headerIdx + 1)

  // Token-based row parser: date anchors each row, description runs until DR/CR, amount follows
  const rows: Array<{ date: string; description: string; credit: number; debit: number; seq: number }> = []
  let seq = 0
  let cur: { dateStr: string; descParts: string[]; crdr: string | null } | null = null

  function flushRow(amount: number) {
    if (!cur || cur.crdr === null) return
    const [d, m, y] = cur.dateStr.split('/')
    const isoDate = `${y}-${m}-${d}`
    const description = cur.descParts.join(' ')
    seq++
    rows.push({
      date: isoDate,
      description,
      debit: cur.crdr === 'DR' ? amount : 0,
      credit: cur.crdr === 'CR' ? amount : 0,
      seq,
    })
    cur = null
  }

  for (const token of dataTokens) {
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(token)) {
      // New row — flush previous if any (but we need the amount first, so store pending)
      // Amount comes right after DR/CR so flushing happens in the amount branch below
      if (cur && cur.crdr !== null) {
        // Shouldn't happen in normal flow — guard only
      }
      cur = { dateStr: token, descParts: [], crdr: null }
    } else if (cur) {
      if (/^(DR|CR)$/.test(token)) {
        cur.crdr = token
      } else if (cur.crdr !== null && /^[\d,]+\.\d{1,2}$/.test(token)) {
        const amount = parseFloat(token.replace(/,/g, ''))
        flushRow(amount)
      } else if (cur.crdr === null) {
        cur.descParts.push(token)
      }
      // Tokens after the amount (before the next date) are ignored
    }
  }

  if (rows.length === 0) return { error: 'No transactions found in credit card PDF' }
  return { accountNumber, openingBalance, closingBalance, rows }
}

// ── Main handler ──────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    const supabase = createAdminClient()

    const formData = await req.formData()
    const file = formData.get('file') as File | null
    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    const uploadAccountType = (formData.get('account_type') as string | null) === 'credit_card' ? 'credit_card' : 'bank'

    const buffer = Buffer.from(await file.arrayBuffer())

    // ── ADCB Credit Card PDF ─────────────────────────────────────────────────
    if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
      const parsed = await parseAdcbCcPdf(buffer)
      if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 422 })

      const { accountNumber, openingBalance, closingBalance, rows } = parsed
      const { data: userRules } = await supabase
        .from('bank_categorisation_rules')
        .select('pattern,accounting_category,transaction_type,document_required')

      const toInsert: Record<string, unknown>[] = []
      let autoCatCount = 0
      const now2 = new Date().toISOString()

      for (const row of rows) {
        const cat = autoCategorize(row.description, row.credit, row.debit, userRules ?? [])
        if (cat) autoCatCount++
        toInsert.push({
          date: row.date,
          value_date: null,
          currency: 'AED',
          account_number: accountNumber,
          account_type: 'credit_card',
          reference: 'CC',
          description: row.description,
          credit: row.credit,
          debit: row.debit,
          balance: 0,
          fx_rate_to_aed: 1,
          aed_equivalent: row.credit > 0 ? row.credit : -row.debit,
          transaction_type: cat?.transaction_type ?? null,
          accounting_category: cat?.accounting_category ?? null,
          document_required: cat?.document_required ?? null,
          document_status: 'Not Required',
          sort_order: row.seq,
          updated_at: now2,
        })
      }

      // Client-side dedup: fetch existing CC rows for this account so we can skip
      // already-imported transactions without relying solely on a DB unique constraint.
      // Count-aware so N identical charges (e.g. 3 × same subscription) are handled correctly.
      const { data: existingCcRows } = await supabase
        .from('bank_transactions')
        .select('date,credit,debit')
        .eq('account_type', 'credit_card')
        .eq('account_number', accountNumber)

      // Key on date+amounts only — CC PDF descriptions change between downloads
      const ccKey = (date: unknown, credit: unknown, debit: unknown) =>
        `${date}|${parseFloat(String(credit))}|${parseFloat(String(debit))}`

      const existingKeyCount = new Map<string, number>()
      for (const r of existingCcRows ?? []) {
        const k = ccKey(r.date, r.credit, r.debit)
        existingKeyCount.set(k, (existingKeyCount.get(k) ?? 0) + 1)
      }

      const batchKeyCount = new Map<string, number>()
      const toInsertFiltered: Record<string, unknown>[] = []
      for (const row of toInsert) {
        const k = ccKey(row.date, row.credit, row.debit)
        const inDb = existingKeyCount.get(k) ?? 0
        const inBatch = batchKeyCount.get(k) ?? 0
        batchKeyCount.set(k, inBatch + 1)
        if (inBatch < inDb) continue
        toInsertFiltered.push(row)
      }

      const { data: inserted, error } = await supabase
        .from('bank_transactions')
        .insert(toInsertFiltered)
        .select('id')

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })

      // Store the statement closing balance so the UI can display it directly
      if (closingBalance != null) {
        const { data: existingCcOb } = await supabase
          .from('bank_opening_balances')
          .select('id')
          .eq('is_credit_card', true)
          .single()
        if (existingCcOb) {
          await supabase
            .from('bank_opening_balances')
            .update({ debit_aed: closingBalance, updated_at: now2 })
            .eq('id', existingCcOb.id)
        } else {
          await supabase
            .from('bank_opening_balances')
            .insert({ account_name: 'CC Statement Balance', debit_aed: closingBalance, credit_aed: 0, sort_order: 999, is_credit_card: true })
        }
      }

      const importedDebits = toInsertFiltered.reduce((s, r) => s + (r.debit as number), 0)
      const importedCredits = toInsertFiltered.reduce((s, r) => s + (r.credit as number), 0)

      return NextResponse.json({
        format: 'cc_pdf',
        imported: inserted?.length ?? 0,
        skipped: toInsert.length - toInsertFiltered.length,
        total: toInsert.length,
        autoCategorized: autoCatCount,
        needsReview: toInsertFiltered.length - autoCatCount,
        account: accountNumber,
        currency: 'AED',
        openingBalance,
        closingBalance,
        importedDebits: Math.round(importedDebits * 100) / 100,
        importedCredits: Math.round(importedCredits * 100) / 100,
      })
    }

    // ── Excel formats ─────────────────────────────────────────────────────────
    const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true })
    const ws = wb.Sheets[wb.SheetNames[0]]
    const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      raw: false,
      defval: null,
    }) as unknown[][]

    const now = new Date().toISOString()

    // ── Master spreadsheet format ─────────────────────────────────────────────
    if (isMasterFormat(rows)) {
      const toUpsert: Record<string, unknown>[] = []

      const skippedRows: Array<{ row: number; reason: string }> = []

      let masterSeq = 0
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i]
        if (!row || row.every(v => v === null || v === '')) { skippedRows.push({ row: i + 1, reason: 'blank row' }); continue }

        const dateStr = parseDate(row[0])
        if (!dateStr) { skippedRows.push({ row: i + 1, reason: `no date (value: ${JSON.stringify(row[0])})` }); continue }
        const reference = str(row[4])
        const description = str(row[5])
        if (!reference || !description) { skippedRows.push({ row: i + 1, reason: `missing reference or description (ref: "${reference}", desc: "${description}")` }); continue }
        masterSeq++

        const credit = parseAmount(row[6])
        const debit = parseAmount(row[7])
        const balance = parseBalance(row[8]) ?? 0
        const fxRate = parseAmount(row[11]) || 1
        const aedEquivalent = parseSigned(row[12])

        toUpsert.push({
          date: dateStr,
          value_date: parseDate(row[1]),
          currency: str(row[2]) || 'AED',
          account_number: str(row[3]),
          account_type: uploadAccountType,
          reference,
          description,
          credit,
          debit,
          balance,
          transaction_type: str(row[9]) || null,
          accounting_category: str(row[10]) || null,
          fx_rate_to_aed: fxRate,
          aed_equivalent: aedEquivalent,
          document_required: str(row[13]) || null,
          document_status: str(row[14]) || 'Missing',
          notes: str(row[15]) || null,
          sort_order: masterSeq,
          updated_at: now,
        })
      }

      if (toUpsert.length === 0) {
        return NextResponse.json({ error: 'No transactions found in file' }, { status: 422 })
      }

      // Deduplicate within the file itself — keep last occurrence of each composite key
      const dedupMap = new Map<string, Record<string, unknown>>()
      for (const row of toUpsert) {
        const key = `${row.date}|${row.account_number}|${row.reference}|${row.description}|${row.credit}|${row.debit}|${row.balance ?? 0}`
        dedupMap.set(key, row)
      }
      const deduped = Array.from(dedupMap.values())

      // Master data overwrites raw imports: delete any existing rows with matching keys, then insert fresh.
      const accountNumbers = [...new Set(deduped.map(r => r.account_number as string))]
      const { data: existingMaster } = await supabase
        .from('bank_transactions')
        .select('id,date,account_number,reference,description,credit,debit,balance')
        .in('account_number', accountNumbers)

      const masterKeyToId = new Map<string, string>()
      for (const r of existingMaster ?? []) {
        const k = `${r.date}|${r.account_number}|${r.reference}|${r.description}|${r.credit}|${r.debit}|${r.balance}`
        masterKeyToId.set(k, r.id)
      }

      const matchedIds = deduped
        .map(r => masterKeyToId.get(`${r.date}|${r.account_number}|${r.reference}|${r.description}|${r.credit}|${r.debit}|${r.balance ?? 0}`))
        .filter(Boolean) as string[]

      if (matchedIds.length > 0) {
        await supabase.from('bank_transactions').delete().in('id', matchedIds)
      }

      const { data: upserted, error } = await supabase
        .from('bank_transactions')
        .insert(deduped)
        .select('id')

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })

      const accounts = [...new Set(deduped.map(r => r.account_number as string))]
      const currencies = [...new Set(deduped.map(r => r.currency as string))]
      const categorized = deduped.filter(r => r.accounting_category).length
      const duplicatesInFile = toUpsert.length - deduped.length

      if (skippedRows.length > 0) {
        console.log(`[banking/import] Skipped ${skippedRows.length} rows:`, skippedRows)
      }

      return NextResponse.json({
        format: 'master',
        imported: upserted?.length ?? 0,
        total: deduped.length,
        duplicatesInFile,
        skippedRows: skippedRows.length,
        skippedDetail: skippedRows,
        categorized,
        accounts: accounts.join(', '),
        currencies: currencies.join(' + '),
      })
    }

    // ── ADCB bank export format ───────────────────────────────────────────────

    if (isAdcbFormat(rows)) {
      // Account No is in row 5 (index 5), cell E (index 4): e.g. "14687710920001-AED"
      const accountCell = str(rows[5][4])
      const lastDash = accountCell.lastIndexOf('-')
      const currency = lastDash !== -1 ? accountCell.slice(lastDash + 1).toUpperCase() : 'AED'
      const accountNumber = lastDash !== -1 ? accountCell.slice(0, lastDash) : accountCell

      if (!accountNumber) {
        return NextResponse.json({ error: 'Could not detect ADCB account number from file.' }, { status: 422 })
      }

      const [{ data: fxRates }, { data: userRules }] = await Promise.all([
        supabase.from('monthly_fx_rates').select('*'),
        supabase.from('bank_categorisation_rules').select('pattern,accounting_category,transaction_type,document_required'),
      ])
      const fxMap = new Map<string, number>()
      for (const r of fxRates ?? []) fxMap.set(`${r.year}-${r.month}`, r.rate_to_aed)

      function getFxRate(dateStr: string): number {
        if (currency === 'AED') return 1
        const d = new Date(dateStr)
        return fxMap.get(`${d.getFullYear()}-${d.getMonth() + 1}`) ?? 1
      }

      const toInsert: Record<string, unknown>[] = []
      let autoCatCount = 0

      // Read column positions from the header row (row 15) — ADCB has added/shifted columns over time
      const adcbHeader = (rows[15] as unknown[]).map(h => str(h).toLowerCase().trim())
      const col = (name: string) => adcbHeader.findIndex(h => h.includes(name))
      const colDate     = col('transaction date')
      const colValueDate = col('posting date')    // "Posting Date and Time" or fall back to value date
      const colRef      = col('bank reference')
      const colDesc     = col('description')
      const colDebit    = col('debit amount')
      const colCredit   = col('credit amount')
      const colBalance  = col('running balance')

      if (colDate === -1 || colRef === -1 || colDesc === -1 || colDebit === -1 || colCredit === -1) {
        return NextResponse.json({ error: 'Unrecognised ADCB column layout — please contact support.' }, { status: 422 })
      }

      // Data rows start at index 16 (row 17)
      for (let i = 16; i < rows.length; i++) {
        const row = rows[i]
        if (!row || row.every(v => v === null || v === '')) continue
        // Sr.No must be a number to be a data row
        const srNo = str(row[0])
        if (!srNo || isNaN(Number(srNo))) continue

        const dateStr = parseDate(row[colDate])
        const reference = str(row[colRef])
        const description = str(row[colDesc])
        if (!dateStr || !reference || !description) continue

        const debit = parseAmount(row[colDebit])
        const credit = parseAmount(row[colCredit])
        const balance = colBalance !== -1 ? (parseBalance(row[colBalance]) ?? 0) : 0
        const fxRate = getFxRate(dateStr)
        const aedEquivalent = credit > 0 ? credit * fxRate : debit > 0 ? -(debit * fxRate) : 0

        const cat = autoCategorize(description, credit, debit, userRules ?? [])
        if (cat) autoCatCount++

        toInsert.push({
          date: dateStr,
          value_date: colValueDate !== -1 ? parseDate(row[colValueDate]) : null,
          currency,
          account_number: accountNumber,
          account_type: uploadAccountType,
          reference,
          description,
          credit,
          debit,
          balance,
          fx_rate_to_aed: fxRate,
          aed_equivalent: aedEquivalent,
          transaction_type: cat?.transaction_type ?? null,
          accounting_category: cat?.accounting_category ?? null,
          document_required: cat?.document_required ?? null,
          document_status: cat?.accounting_category === 'Bank charges' || cat?.accounting_category === 'Own-account transfer' ? 'Not Required' : 'Missing',
          sort_order: Number(srNo),
          updated_at: now,
        })
      }

      if (toInsert.length === 0) {
        return NextResponse.json({ error: 'No transactions found in ADCB file.' }, { status: 422 })
      }

      const { data: existingAdcb } = await supabase
        .from('bank_transactions')
        .select('date,reference,description,credit,debit,balance')
        .eq('account_number', accountNumber)

      const adcbExistingKeys = new Set((existingAdcb ?? []).map(r =>
        `${r.date}|${r.reference}|${r.description}|${r.credit}|${r.debit}|${r.balance}`
      ))
      const toInsertFiltered = toInsert.filter(r =>
        !adcbExistingKeys.has(`${r.date}|${r.reference}|${r.description}|${r.credit}|${r.debit}|${r.balance}`)
      )

      const { data: inserted, error } = await supabase
        .from('bank_transactions')
        .insert(toInsertFiltered)
        .select('id')

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })

      const importedCount = inserted?.length ?? 0
      const skippedCount = toInsert.length - toInsertFiltered.length

      return NextResponse.json({
        format: 'raw',
        imported: importedCount,
        skipped: skippedCount,
        total: toInsert.length,
        autoCategorized: autoCatCount,
        needsReview: toInsert.length - autoCatCount,
        account: accountNumber,
        currency,
      })
    }

    // ── Raw bank export format (Mashreq / ENBD) ───────────────────────────────

    // Extract account metadata from header block
    let accountNumber = ''
    let currency = 'AED'
    for (const row of rows.slice(0, 11)) {
      const label = str(row[0])
      const value = str(row[1])
      if (label === 'Account Number') accountNumber = value
      if (label === 'Account Currency') currency = value.toUpperCase()
    }
    if (!accountNumber) {
      return NextResponse.json({ error: 'Could not detect account number. Make sure you are uploading a bank statement export.' }, { status: 422 })
    }

    // Find data start row
    let dataStartRow = -1
    for (let i = 0; i < rows.length; i++) {
      if (str(rows[i][0]).toLowerCase() === 'date') { dataStartRow = i + 1; break }
    }
    if (dataStartRow === -1) {
      return NextResponse.json({ error: 'Could not find transaction header row' }, { status: 422 })
    }

    // Load monthly FX rates and user-defined categorisation rules
    const [{ data: fxRates }, { data: userRules }] = await Promise.all([
      supabase.from('monthly_fx_rates').select('*'),
      supabase.from('bank_categorisation_rules').select('pattern,accounting_category,transaction_type,document_required'),
    ])
    const fxMap = new Map<string, number>()
    for (const r of fxRates ?? []) fxMap.set(`${r.year}-${r.month}`, r.rate_to_aed)

    function getFxRate(dateStr: string): number {
      if (currency === 'AED') return 1
      const d = new Date(dateStr)
      return fxMap.get(`${d.getFullYear()}-${d.getMonth() + 1}`) ?? 1
    }

    const toInsert: Record<string, unknown>[] = []
    let autoCatCount = 0
    let rawSeq = 0

    for (let i = dataStartRow; i < rows.length; i++) {
      const row = rows[i]
      if (!row || row.every(v => v === null || v === '')) continue

      const dateStr = parseDate(row[0])
      const reference = str(row[2])
      const description = str(row[3])
      if (!dateStr || !reference || !description) continue

      const credit = parseAmount(row[4])
      const debit = parseAmount(row[5])
      const balance = parseBalance(row[6]) ?? 0
      const fxRate = getFxRate(dateStr)
      const aedEquivalent = credit > 0 ? credit * fxRate : debit > 0 ? -debit * fxRate : 0

      const cat = autoCategorize(description, credit, debit, userRules ?? [])
      if (cat) autoCatCount++
      rawSeq++

      toInsert.push({
        date: dateStr,
        value_date: parseDate(row[1]),
        currency,
        account_number: accountNumber,
        account_type: uploadAccountType,
        reference,
        description,
        credit,
        debit,
        balance,
        fx_rate_to_aed: fxRate,
        aed_equivalent: aedEquivalent,
        transaction_type: cat?.transaction_type ?? null,
        accounting_category: cat?.accounting_category ?? null,
        document_required: cat?.document_required ?? null,
        document_status: cat?.accounting_category === 'Bank charges' || cat?.accounting_category === 'Own-account transfer' || /noon|apple\.com|apple|deliveroo|google|careem|medicina|supermarket|spinneys|kick|market|amazon|orbit|framer|anthropic|ev charging|osn|cooling|botim|sondos|lemon|polar|future link|pet corner|vox|higgsfield|adobe/i.test(description) ? 'Not Required' : 'Missing',
        sort_order: rawSeq,
        updated_at: now,
      })
    }

    if (toInsert.length === 0) {
      return NextResponse.json({ error: 'No transactions found in file' }, { status: 422 })
    }

    // Skip duplicates — never overwrite manually categorized transactions
    const { data: existingRaw } = await supabase
      .from('bank_transactions')
      .select('date,reference,description,credit,debit,balance')
      .eq('account_number', accountNumber)

    const rawExistingKeys = new Set((existingRaw ?? []).map(r =>
      `${r.date}|${r.reference}|${r.description}|${r.credit}|${r.debit}|${r.balance}`
    ))
    const toInsertFiltered = toInsert.filter(r =>
      !rawExistingKeys.has(`${r.date}|${r.reference}|${r.description}|${r.credit}|${r.debit}|${r.balance}`)
    )

    const { data: inserted, error } = await supabase
      .from('bank_transactions')
      .insert(toInsertFiltered)
      .select('id')

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const importedCount = inserted?.length ?? 0
    const skippedCount = toInsert.length - toInsertFiltered.length
    const needsReview = toInsert.length - autoCatCount

    return NextResponse.json({
      format: 'raw',
      imported: importedCount,
      skipped: skippedCount,
      total: toInsert.length,
      autoCategorized: autoCatCount,
      needsReview,
      account: accountNumber,
      currency,
    })
  } catch (err) {
    console.error('Banking import error:', err)
    return NextResponse.json({ error: 'Import failed' }, { status: 500 })
  }
}
