'use client'

import React, { useState, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronUp, ChevronDown, Pencil, X, Check, ExternalLink } from 'lucide-react'
import { BankTransaction, BankOpeningBalance, MonthlyFxRate, BankAccountingCategory, Invoice, PurchaseInvoice, CurrencyRate } from '@/lib/supabase/types'
import { VAT_TRN, VAT_FIRST_PERIOD, getQuarterKey, quarterLabel, vatDueDate, vatDueDateStr } from '@/lib/vat'
import { cn } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'

// ── Types ────────────────────────────────────────────────────────────────────

type Tab = 'expenses' | 'income' | 'shareholder' | 'monthly-pl' | 'trial-balance' | 'vat'

type SortDir = 'asc' | 'desc'

type InvoiceRow = Invoice & { line_items?: { rate: number; qty: number }[] }
type PurchaseInvoiceRow = PurchaseInvoice

type Props = {
  transactions: BankTransaction[]
  openingBalances: BankOpeningBalance[]
  fxRates: MonthlyFxRate[]
  categories: BankAccountingCategory[]
  invoices: InvoiceRow[]
  purchaseInvoices: PurchaseInvoiceRow[]
  currencyRates: CurrencyRate[]
  initialTab: Tab
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmtAed(n: number) {
  return `AED ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(s: string | null) {
  if (!s) return '—'
  return new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ── Inline editors ────────────────────────────────────────────────────────────

function SelectCell({ value, options, onChange }: {
  value: string | null
  options: string[]
  onChange: (v: string | null) => void
}) {
  const [editing, setEditing] = useState(false)
  if (!editing) {
    return (
      <button onClick={() => setEditing(true)} className="text-left w-full group/cell flex items-center gap-1">
        <span className={cn('text-xs', value ? 'text-gray-700' : 'text-gray-300')}>{value ?? '—'}</span>
        <Pencil className="w-2.5 h-2.5 text-gray-300 opacity-0 group-hover/cell:opacity-100 shrink-0" />
      </button>
    )
  }
  return (
    <div className="flex items-center gap-1">
      <select
        autoFocus
        value={value ?? ''}
        onChange={e => { onChange(e.target.value || null); setEditing(false) }}
        onBlur={() => setEditing(false)}
        className="text-xs border border-gray-300 rounded px-1.5 py-1 bg-white focus:outline-none focus:border-gray-500 max-w-[160px]"
      >
        <option value="">— clear —</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
      <button onClick={() => setEditing(false)} className="text-gray-400 hover:text-gray-600"><X className="w-3 h-3" /></button>
    </div>
  )
}

function TextCell({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')
  function save() { onChange(draft.trim() || null); setEditing(false) }
  if (!editing) {
    return (
      <button onClick={() => { setDraft(value ?? ''); setEditing(true) }} className="text-left w-full group/cell flex items-center gap-1">
        <span className={cn('text-xs', value ? 'text-gray-700' : 'text-gray-300')}>{value ?? '—'}</span>
        <Pencil className="w-2.5 h-2.5 text-gray-300 opacity-0 group-hover/cell:opacity-100 shrink-0" />
      </button>
    )
  }
  return (
    <div className="flex items-center gap-1">
      <input
        autoFocus value={draft} onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false) }}
        className="text-xs border border-gray-300 rounded px-1.5 py-1 focus:outline-none focus:border-gray-500 w-40"
      />
      <button onClick={save} className="text-green-600 hover:text-green-700"><Check className="w-3 h-3" /></button>
      <button onClick={() => setEditing(false)} className="text-gray-400 hover:text-gray-600"><X className="w-3 h-3" /></button>
    </div>
  )
}

const DOCUMENT_STATUSES = ['Available', 'Missing', 'Not Required', 'Review Required']

// ── Main component ───────────────────────────────────────────────────────────

export function AccountantClient({ transactions: initialTransactions, openingBalances: initialOpeningBalances, fxRates, categories, invoices, purchaseInvoices, currencyRates, initialTab }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [transactions, setTransactions] = useState<BankTransaction[]>(initialTransactions)
  const [openingBalances, setOpeningBalances] = useState<BankOpeningBalance[]>(initialOpeningBalances)
  const [tbYear, setTbYear] = useState(new Date().getFullYear())
  const [plYear, setPlYear] = useState(new Date().getFullYear())
  const [shrYear, setShrYear] = useState(new Date().getFullYear())
  const [ledgerYear, setLedgerYear] = useState(new Date().getFullYear())
  const [expSearch, setExpSearch] = useState('')
  const [expCategory, setExpCategory] = useState('all')
  const [expType, setExpType] = useState('all')
  const [incSearch, setIncSearch] = useState('')
  const [incCategory, setIncCategory] = useState('all')
  const [incType, setIncType] = useState('all')
  const [shrSearch, setShrSearch] = useState('')
  const [shrCategory, setShrCategory] = useState('all')
  const [shrType, setShrType] = useState('all')
  const [expandedVatQuarter, setExpandedVatQuarter] = useState<string | null>(null)
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null)
  const [txSortCol, setTxSortCol] = useState<'date' | 'description' | 'credit' | 'debit' | 'amount' | 'category' | 'doc_status' | 'notes'>('date')
  const [txSortDir, setTxSortDir] = useState<SortDir>('desc')
  const [editingOb, setEditingOb] = useState<BankOpeningBalance | null>(null)
  const [obDraft, setObDraft] = useState({ debit_aed: '', credit_aed: '' })
  const [obSaving, setObSaving] = useState(false)

  function switchTab(t: Tab) {
    setTab(t)
    router.replace(`/finance/accountant?tab=${t}`)
  }

  // ── Derived category sets ─────────────────────────────────────────────────

  const categoryNames = useMemo(() => categories.map(c => c.name), [categories])
  const expenseCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'expense').map(c => c.name)), [categories])
  const incomeCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'income').map(c => c.name)), [categories])
  const shareholderCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'shareholder').map(c => c.name)), [categories])
  const capitalCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'neutral').map(c => c.name)), [categories])

  // ── Sort ──────────────────────────────────────────────────────────────────

  function sortTx(list: BankTransaction[]) {
    return [...list].sort((a, b) => {
      let cmp = 0
      if (txSortCol === 'date') {
        cmp = a.date.localeCompare(b.date)
        if (cmp === 0) cmp = a.created_at.localeCompare(b.created_at)
      } else if (txSortCol === 'description') {
        cmp = a.description.localeCompare(b.description)
      } else if (txSortCol === 'credit') {
        cmp = a.credit - b.credit
      } else if (txSortCol === 'debit') {
        cmp = a.debit - b.debit
      } else if (txSortCol === 'amount') {
        cmp = Math.abs(a.aed_equivalent ?? 0) - Math.abs(b.aed_equivalent ?? 0)
      } else if (txSortCol === 'category') {
        cmp = (a.accounting_category ?? '').localeCompare(b.accounting_category ?? '')
      } else if (txSortCol === 'doc_status') {
        cmp = (a.document_status ?? '').localeCompare(b.document_status ?? '')
      } else if (txSortCol === 'notes') {
        cmp = (a.notes ?? '').localeCompare(b.notes ?? '')
      }
      return txSortDir === 'asc' ? cmp : -cmp
    })
  }

  function toggleSort(col: typeof txSortCol) {
    if (txSortCol === col) setTxSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setTxSortCol(col); setTxSortDir('desc') }
  }

  function SortIcon({ col }: { col: typeof txSortCol }) {
    if (txSortCol !== col) return null
    return txSortDir === 'asc' ? <ChevronUp className="w-3 h-3 inline ml-0.5" /> : <ChevronDown className="w-3 h-3 inline ml-0.5" />
  }

  // ── Computed views ────────────────────────────────────────────────────────

  const expenseTx = useMemo(() => sortTx(transactions.filter(t => t.debit > 0 && t.accounting_category !== 'Own-account transfer' && !shareholderCategorySet.has(t.accounting_category ?? ''))), [transactions, txSortCol, txSortDir, shareholderCategorySet])
  const incomeTx = useMemo(() => sortTx(transactions.filter(t => t.credit > 0 && t.accounting_category !== 'Own-account transfer' && !shareholderCategorySet.has(t.accounting_category ?? ''))), [transactions, txSortCol, txSortDir, shareholderCategorySet])
  const shareholderTx = useMemo(() => sortTx(transactions.filter(t => shareholderCategorySet.has(t.accounting_category ?? ''))), [transactions, txSortCol, txSortDir, shareholderCategorySet])

  function matchesType(t: BankTransaction, type: string) {
    if (type === 'AED') return t.currency === 'AED' && t.account_type !== 'credit_card'
    if (type === 'EUR') return t.currency !== 'AED' && t.account_type !== 'credit_card'
    if (type === 'CC') return t.account_type === 'credit_card'
    return true
  }

  const expCategoryOptions = useMemo(() => {
    const rows = transactions.filter(t =>
      t.debit > 0 && t.date.startsWith(String(ledgerYear)) &&
      t.accounting_category !== 'Own-account transfer' &&
      !shareholderCategorySet.has(t.accounting_category ?? '')
    )
    const named = [...new Set(rows.filter(t => t.accounting_category).map(t => t.accounting_category!))].sort()
    const hasNone = rows.some(t => !t.accounting_category)
    return { named, hasNone }
  }, [transactions, ledgerYear, shareholderCategorySet])

  const incCategoryOptions = useMemo(() => {
    const rows = transactions.filter(t =>
      t.credit > 0 && t.date.startsWith(String(ledgerYear)) &&
      t.accounting_category !== 'Own-account transfer' &&
      !shareholderCategorySet.has(t.accounting_category ?? '')
    )
    const named = [...new Set(rows.filter(t => t.accounting_category).map(t => t.accounting_category!))].sort()
    const hasNone = rows.some(t => !t.accounting_category)
    return { named, hasNone }
  }, [transactions, ledgerYear, shareholderCategorySet])

  const shrCategoryOptions = useMemo(() => {
    const named = [...new Set(
      transactions
        .filter(t => shareholderCategorySet.has(t.accounting_category ?? '') && t.date.startsWith(String(shrYear)) && t.accounting_category)
        .map(t => t.accounting_category!)
    )].sort()
    return named
  }, [transactions, shareholderCategorySet, shrYear])

  const expenseFiltered = useMemo(() => {
    const q = expSearch.toLowerCase()
    return sortTx(transactions.filter(t => {
      if (t.debit === 0) return false
      if (t.accounting_category === 'Own-account transfer') return false
      if (shareholderCategorySet.has(t.accounting_category ?? '')) return false
      if (!t.date.startsWith(String(ledgerYear))) return false
      if (!matchesType(t, expType)) return false
      if (expCategory === '__none__' && t.accounting_category) return false
      if (expCategory !== 'all' && expCategory !== '__none__' && t.accounting_category !== expCategory) return false
      if (q && !t.description.toLowerCase().includes(q) && !(t.notes ?? '').toLowerCase().includes(q) && !(t.accounting_category ?? '').toLowerCase().includes(q)) return false
      return true
    }))
  }, [transactions, shareholderCategorySet, ledgerYear, expSearch, expCategory, expType, txSortCol, txSortDir])

  const incomeFiltered = useMemo(() => {
    const q = incSearch.toLowerCase()
    return sortTx(transactions.filter(t => {
      if (t.credit === 0) return false
      if (t.accounting_category === 'Own-account transfer') return false
      if (shareholderCategorySet.has(t.accounting_category ?? '')) return false
      if (!t.date.startsWith(String(ledgerYear))) return false
      if (!matchesType(t, incType)) return false
      if (incCategory === '__none__' && t.accounting_category) return false
      if (incCategory !== 'all' && incCategory !== '__none__' && t.accounting_category !== incCategory) return false
      if (q && !t.description.toLowerCase().includes(q) && !(t.notes ?? '').toLowerCase().includes(q) && !(t.accounting_category ?? '').toLowerCase().includes(q)) return false
      return true
    }))
  }, [transactions, shareholderCategorySet, ledgerYear, incSearch, incCategory, incType, txSortCol, txSortDir])

  const shareholderYearTx = useMemo(() => {
    const q = shrSearch.toLowerCase()
    return [...transactions]
      .filter(t => {
        if (!shareholderCategorySet.has(t.accounting_category ?? '')) return false
        if (!t.date.startsWith(String(shrYear))) return false
        if (!matchesType(t, shrType)) return false
        if (shrCategory !== 'all' && t.accounting_category !== shrCategory) return false
        if (q && !t.description.toLowerCase().includes(q) && !(t.notes ?? '').toLowerCase().includes(q)) return false
        return true
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at))
  }, [transactions, shareholderCategorySet, shrYear, shrSearch, shrCategory, shrType])

  const shrOpeningBalance = useMemo(() => {
    if (shrYear === 2025) return 0
    return openingBalances
      .filter(b => !b.is_credit_card && /shareholder|salary.?advance/i.test(b.account_name))
      .reduce((sum, b) => sum + b.credit_aed - b.debit_aed, 0)
  }, [openingBalances, shrYear])

  const shrStats = useMemo(() => {
    let funded = 0
    let drawn = 0
    for (const t of shareholderYearTx) {
      const aed = t.aed_equivalent ?? 0
      if (aed > 0) funded += aed
      else drawn += Math.abs(aed)
    }
    return { funded, drawn, closing: shrOpeningBalance + funded - drawn }
  }, [shareholderYearTx, shrOpeningBalance])

  const shrTxWithBalance = useMemo(() => {
    let bal = shrOpeningBalance
    return shareholderYearTx.map(t => {
      bal += t.aed_equivalent ?? 0
      return { ...t, bal }
    })
  }, [shareholderYearTx, shrOpeningBalance])

  const trialBalance = useMemo(() => {
    const expenseMap = new Map<string, { debit: number; credit: number }>()
    const shareholderMap = new Map<string, { debit: number; credit: number }>()
    let incomeCredit = 0
    let capitalDebit = 0
    let capitalCredit = 0
    for (const t of transactions) {
      if (!t.date.startsWith(String(tbYear))) continue
      const cat = t.accounting_category
      if (!cat || cat === 'Own-account transfer') continue
      const aed = Math.abs(t.aed_equivalent ?? 0)
      if (expenseCategorySet.has(cat)) {
        const entry = expenseMap.get(cat) ?? { debit: 0, credit: 0 }
        if (t.debit > 0) entry.debit += aed
        else entry.credit += aed
        expenseMap.set(cat, entry)
      } else if (incomeCategorySet.has(cat)) {
        if (t.credit > 0) incomeCredit += aed
      } else if (shareholderCategorySet.has(cat)) {
        const entry = shareholderMap.get(cat) ?? { debit: 0, credit: 0 }
        if (t.debit > 0) entry.debit += aed
        else entry.credit += aed
        shareholderMap.set(cat, entry)
      } else if (capitalCategorySet.has(cat)) {
        if (t.debit > 0) capitalDebit += aed
        else capitalCredit += aed
      }
    }
    return { expenseMap, shareholderMap, incomeCredit, capitalDebit, capitalCredit }
  }, [transactions, tbYear, expenseCategorySet, incomeCategorySet, shareholderCategorySet, capitalCategorySet])

  const excludedFromTb = useMemo(() => {
    return transactions
      .filter(t => {
        if (!t.date.startsWith(String(tbYear))) return false
        const cat = t.accounting_category
        if (!cat) return true
        if (cat === 'Own-account transfer') return true
        return false
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.sort_order - b.sort_order)
  }, [transactions, tbYear])

  const monthlyPl = useMemo(() => {
    const map = new Map<string, { income: number; expenses: number }>()
    for (const t of transactions) {
      if (!t.accounting_category) continue
      if (t.accounting_category === 'Own-account transfer') continue
      if (shareholderCategorySet.has(t.accounting_category)) continue
      if (!t.date.startsWith(String(plYear))) continue
      const month = t.date.slice(0, 7)
      const entry = map.get(month) ?? { income: 0, expenses: 0 }
      const aed = t.aed_equivalent ?? 0
      if (aed > 0) entry.income += aed
      else if (aed < 0) entry.expenses += Math.abs(aed)
      map.set(month, entry)
    }
    const sorted = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, { income, expenses }]) => ({ month, income, expenses, net: income - expenses }))
    let cumulative = 0
    return sorted.map(row => { cumulative += row.net; return { ...row, cumulative } }).reverse()
  }, [transactions, shareholderCategorySet, plYear])

  // ── VAT workings (invoice-based) ──────────────────────────────────────────

  function rateToAed(currency: string): number {
    if (currency === 'AED') return 1
    return currencyRates.find(r => r.currency === currency)?.rate_to_aed ?? 1
  }

  const currentQuarterKey = getQuarterKey(new Date().toISOString().slice(0, 10))

  const VAT_EXEMPT_CATEGORIES = new Set([
    'Salaries and wages', 'Bank charges', 'Licences & Government Fees',
    'Cash Out', 'Own-account transfer',
  ])

  const vatByQuarter = useMemo(() => {
    type OutputLine = { invoiceNumber: string; billedTo: string; currency: string; subtotal: number; vatAed: number; date: string | null }
    type InputLine  = { invoiceNumber: string; supplier: string; currency: string; netAmount: number; vatAed: number; date: string | null }
    type Entry = { outputVat: number; inputVat: number; outputLines: OutputLine[]; inputLines: InputLine[]; isEstimate: boolean }
    const map = new Map<string, Entry>()

    // ── Registered periods (Q4 2026+): invoice-based ──────────────────────────
    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue
      if (!inv.apply_vat) continue
      const key = getQuarterKey(inv.issue_date)
      if (!key || key < VAT_FIRST_PERIOD) continue
      const subtotal = (inv.line_items ?? []).reduce((s, l) => s + l.rate * l.qty, 0)
      const vatAed = subtotal * 0.05 * rateToAed(inv.currency)
      const entry = map.get(key) ?? { outputVat: 0, inputVat: 0, outputLines: [], inputLines: [], isEstimate: false }
      entry.outputVat += vatAed
      entry.outputLines.push({ invoiceNumber: inv.invoice_number, billedTo: inv.billed_to_company ?? inv.billed_to_name ?? '—', currency: inv.currency, subtotal, vatAed, date: inv.issue_date })
      map.set(key, entry)
    }
    for (const inv of purchaseInvoices) {
      if (inv.status === 'cancelled') continue
      if (inv.vat_amount <= 0) continue
      const key = getQuarterKey(inv.issue_date)
      if (!key || key < VAT_FIRST_PERIOD) continue
      const vatAed = inv.vat_amount * inv.fx_rate
      const entry = map.get(key) ?? { outputVat: 0, inputVat: 0, outputLines: [], inputLines: [], isEstimate: false }
      entry.inputVat += vatAed
      entry.inputLines.push({ invoiceNumber: inv.invoice_number, supplier: inv.supplier, currency: inv.currency, netAmount: inv.net_amount, vatAed, date: inv.issue_date })
      map.set(key, entry)
    }

    // ── Pre-registration periods: bank-transaction estimates ──────────────────
    for (const t of transactions) {
      const key = getQuarterKey(t.date)
      if (!key || key >= VAT_FIRST_PERIOD) continue
      const cat = t.accounting_category ?? ''
      if (cat === 'Own-account transfer') continue
      if (shareholderCategorySet.has(cat)) continue
      const aed = Math.abs(t.aed_equivalent ?? 0)
      const entry = map.get(key) ?? { outputVat: 0, inputVat: 0, outputLines: [], inputLines: [], isEstimate: true }
      if (t.credit > 0 && t.currency === 'AED') entry.outputVat += aed * 0.05
      else if (t.debit > 0 && cat && !VAT_EXEMPT_CATEGORIES.has(cat)) entry.inputVat += aed * 0.05
      map.set(key, entry)
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, { outputVat, inputVat, outputLines, inputLines, isEstimate }]) => ({
        key, label: quarterLabel(key),
        dueDate: isEstimate ? null : vatDueDate(key),
        dueDateStr: isEstimate ? null : vatDueDateStr(key),
        outputVat, inputVat, netVat: outputVat - inputVat,
        outputLines, inputLines, isEstimate,
      }))
  }, [invoices, purchaseInvoices, currencyRates, transactions, shareholderCategorySet])

  // ── Inline transaction update ─────────────────────────────────────────────

  const updateTransaction = useCallback(async (id: string, patch: Partial<BankTransaction>) => {
    setTransactions(prev => prev.map(t => t.id === id ? { ...t, ...patch } : t))
    const supabase = createClient()
    await supabase.from('bank_transactions').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  }, [])

  // ── Opening balance edit ──────────────────────────────────────────────────

  async function saveOpeningBalance() {
    if (!editingOb) return
    setObSaving(true)
    const supabase = createClient()
    const patch = {
      debit_aed: parseFloat(obDraft.debit_aed) || 0,
      credit_aed: parseFloat(obDraft.credit_aed) || 0,
      updated_at: new Date().toISOString(),
    }
    await supabase.from('bank_opening_balances').update(patch).eq('id', editingOb.id)
    setOpeningBalances(prev => prev.map(b => b.id === editingOb.id ? { ...b, ...patch } : b))
    setObSaving(false)
    setEditingOb(null)
  }

  // ── Transaction table ─────────────────────────────────────────────────────

  function TxTable({ rows }: { rows: BankTransaction[] }) {
    return (
      <div>
        {rows.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-xl px-5 py-10 text-center">
            <p className="text-sm text-gray-400">No transactions found.</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-xs min-w-[900px]">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('date')}>
                    Date <SortIcon col="date" />
                  </th>
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500">Acct</th>
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500 cursor-pointer" onClick={() => toggleSort('description')}>
                    Description <SortIcon col="description" />
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold text-gray-500 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('credit')}>
                    Credit <SortIcon col="credit" />
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold text-gray-500 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('debit')}>
                    Debit <SortIcon col="debit" />
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold text-gray-500 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('amount')}>
                    AED Equiv <SortIcon col="amount" />
                  </th>
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500 cursor-pointer" onClick={() => toggleSort('category')}>
                    Category <SortIcon col="category" />
                  </th>
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500 cursor-pointer" onClick={() => toggleSort('doc_status')}>
                    Doc Status <SortIcon col="doc_status" />
                  </th>
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500 cursor-pointer" onClick={() => toggleSort('notes')}>
                    Notes <SortIcon col="notes" />
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map(t => {
                  const isExpanded = expandedTxId === t.id
                  return (
                    <React.Fragment key={t.id}>
                      <tr
                        onClick={() => setExpandedTxId(isExpanded ? null : t.id)}
                        className={cn('transition-colors cursor-pointer', !t.accounting_category ? 'bg-amber-50/40 hover:bg-amber-50' : 'hover:bg-gray-50', isExpanded && '!bg-gray-100')}
                      >
                        <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{fmtDate(t.date)}</td>
                        <td className="px-3 py-2 text-gray-400 whitespace-nowrap">
                          <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', t.currency === 'EUR' ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-600')}>
                            {t.currency}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-gray-700 max-w-[240px]">
                          <p className="truncate">{t.description}</p>
                          <p className="text-[10px] text-gray-400 font-mono truncate">{t.reference}</p>
                        </td>
                        <td className="px-3 py-2 text-right text-green-700 font-medium whitespace-nowrap">
                          {t.credit > 0 ? t.credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-3 py-2 text-right text-red-700 font-medium whitespace-nowrap">
                          {t.debit > 0 ? t.debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                        </td>
                        <td className={cn('px-3 py-2 text-right font-medium whitespace-nowrap', (t.aed_equivalent ?? 0) >= 0 ? 'text-green-700' : 'text-red-700')}>
                          {t.aed_equivalent !== null
                            ? (t.aed_equivalent >= 0 ? '+' : '') + t.aed_equivalent.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                            : '—'}
                        </td>
                        <td className="px-3 py-2 min-w-[140px]" onClick={e => e.stopPropagation()}>
                          <SelectCell value={t.accounting_category} options={categoryNames} onChange={v => updateTransaction(t.id, { accounting_category: v })} />
                        </td>
                        <td className="px-3 py-2 min-w-[110px]" onClick={e => e.stopPropagation()}>
                          <SelectCell value={t.document_status} options={DOCUMENT_STATUSES} onChange={v => updateTransaction(t.id, { document_status: v })} />
                        </td>
                        <td className="px-3 py-2 min-w-[120px]" onClick={e => e.stopPropagation()}>
                          <TextCell value={t.notes} onChange={v => updateTransaction(t.id, { notes: v })} />
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-gray-50">
                          <td colSpan={9} className="px-4 py-3 border-b border-gray-200">
                            <div className="flex gap-8">
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Full Description</p>
                                <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{t.description}</p>
                                <p className="text-xs text-gray-400 font-mono mt-1">{t.reference}</p>
                              </div>
                              {t.document_status === 'Available' && (
                                <div className="shrink-0 w-72">
                                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Supporting Document</p>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="url"
                                      defaultValue={t.document_url ?? ''}
                                      onBlur={e => {
                                        const url = e.target.value.trim() || null
                                        if (url !== t.document_url) updateTransaction(t.id, { document_url: url })
                                      }}
                                      placeholder="Paste Google Drive link…"
                                      className="flex-1 text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-gray-400 bg-white"
                                      onClick={e => e.stopPropagation()}
                                    />
                                    {t.document_url && (
                                      <a href={t.document_url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-blue-500 hover:text-blue-700 shrink-0">
                                        <ExternalLink className="w-4 h-4" />
                                      </a>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
            <div className="px-3 py-2 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
              {rows.length} transaction{rows.length !== 1 ? 's' : ''}
              {rows.some(t => t.currency !== 'AED') && (
                <span className="ml-3 text-blue-500">EUR amounts converted using monthly average rates</span>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const TABS: { key: Tab; label: string }[] = [
    { key: 'expenses', label: 'Expense Ledger' },
    { key: 'income', label: 'Income Ledger' },
    { key: 'shareholder', label: 'Shareholder Account' },
    { key: 'monthly-pl', label: 'Monthly P&L' },
    { key: 'trial-balance', label: 'Trial Balance' },
    { key: 'vat', label: 'VAT Workings' },
  ]

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      {/* Header */}
      <div className="mb-5">
        <h1 className="text-xl font-semibold text-gray-900">Accountant</h1>
        <p className="text-sm text-gray-400 mt-0.5">Ledgers, P&L, trial balance and invoice reconciliation</p>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 border-b border-gray-200 mb-6 overflow-x-auto">
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => switchTab(key)}
            className={cn(
              'px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap -mb-px',
              tab === key ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-700'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ── Expense Ledger ────────────────────────────────────────────────────── */}
      {tab === 'expenses' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">All debit (outgoing) transactions, excluding own-account transfers and shareholder movements.</p>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="flex gap-1">
              {[2025, 2026, 2027].map(y => (
                <button key={y} onClick={() => setLedgerYear(y)} className={cn('px-3 py-1.5 text-sm font-medium rounded-lg transition-colors', ledgerYear === y ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}>
                  {y}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              {(['all', 'AED', 'EUR', 'CC'] as const).map(v => (
                <button key={v} onClick={() => setExpType(v)} className={cn('px-2.5 py-1 text-xs font-medium rounded-md transition-colors', expType === v ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}>
                  {v === 'all' ? 'All' : v === 'CC' ? 'Card' : v}
                </button>
              ))}
            </div>
            <select
              value={expCategory}
              onChange={e => setExpCategory(e.target.value)}
              className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-600 focus:outline-none focus:border-gray-400"
            >
              <option value="all">All categories</option>
              {expCategoryOptions.hasNone && <option value="__none__">Uncategorised</option>}
              {expCategoryOptions.named.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              type="text"
              value={expSearch}
              onChange={e => setExpSearch(e.target.value)}
              placeholder="Search…"
              className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-700 placeholder-gray-400 focus:outline-none focus:border-gray-400 w-44"
            />
          </div>
          <TxTable rows={expenseFiltered} />
        </div>
      )}

      {/* ── Income Ledger ─────────────────────────────────────────────────────── */}
      {tab === 'income' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">All credit (incoming) transactions, excluding own-account transfers and shareholder movements.</p>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="flex gap-1">
              {[2025, 2026, 2027].map(y => (
                <button key={y} onClick={() => setLedgerYear(y)} className={cn('px-3 py-1.5 text-sm font-medium rounded-lg transition-colors', ledgerYear === y ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}>
                  {y}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              {(['all', 'AED', 'EUR', 'CC'] as const).map(v => (
                <button key={v} onClick={() => setIncType(v)} className={cn('px-2.5 py-1 text-xs font-medium rounded-md transition-colors', incType === v ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}>
                  {v === 'all' ? 'All' : v === 'CC' ? 'Card' : v}
                </button>
              ))}
            </div>
            <select
              value={incCategory}
              onChange={e => setIncCategory(e.target.value)}
              className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-600 focus:outline-none focus:border-gray-400"
            >
              <option value="all">All categories</option>
              {incCategoryOptions.hasNone && <option value="__none__">Uncategorised</option>}
              {incCategoryOptions.named.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              type="text"
              value={incSearch}
              onChange={e => setIncSearch(e.target.value)}
              placeholder="Search…"
              className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-700 placeholder-gray-400 focus:outline-none focus:border-gray-400 w-44"
            />
          </div>
          <TxTable rows={incomeFiltered} />
        </div>
      )}

      {/* ── Shareholder Account ───────────────────────────────────────────────── */}
      {tab === 'shareholder' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">Transactions categorised as Shareholder Funding, Shareholder Dividend, Director Personal Expenses, or Salary Advances — tracks the net position between the company and its shareholder.</p>
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <div className="flex gap-1">
              {[2025, 2026, 2027].map(y => (
                <button key={y} onClick={() => setShrYear(y)} className={cn('px-3 py-1.5 text-sm font-medium rounded-lg transition-colors', shrYear === y ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}>
                  {y}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              {(['all', 'AED', 'EUR', 'CC'] as const).map(v => (
                <button key={v} onClick={() => setShrType(v)} className={cn('px-2.5 py-1 text-xs font-medium rounded-md transition-colors', shrType === v ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}>
                  {v === 'all' ? 'All' : v === 'CC' ? 'Card' : v}
                </button>
              ))}
            </div>
            {shrCategoryOptions.length > 1 && (
              <select
                value={shrCategory}
                onChange={e => setShrCategory(e.target.value)}
                className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-600 focus:outline-none focus:border-gray-400"
              >
                <option value="all">All categories</option>
                {shrCategoryOptions.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <input
              type="text"
              value={shrSearch}
              onChange={e => setShrSearch(e.target.value)}
              placeholder="Search…"
              className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-700 placeholder-gray-400 focus:outline-none focus:border-gray-400 w-44"
            />
          </div>

          <div className="grid grid-cols-4 gap-3 mb-5">
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-gray-500 mb-0.5">Opening Balance</p>
              <p className="text-lg font-semibold text-gray-900">
                {shrOpeningBalance === 0 ? '—' : `AED ${Math.abs(shrOpeningBalance).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
              </p>
              <p className="text-xs text-gray-400 mt-0.5">
                {shrYear === 2025 ? 'Year of incorporation' : shrOpeningBalance >= 0 ? 'Company owes shareholder' : 'Shareholder owes company'}
              </p>
            </div>
            <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-green-600 mb-0.5">Funded (In)</p>
              <p className="text-lg font-semibold text-green-800">AED {shrStats.funded.toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
              <p className="text-xs text-green-500 mt-0.5">Money put into company</p>
            </div>
            <div className="bg-red-50 border border-red-100 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-red-600 mb-0.5">Drawn (Out)</p>
              <p className="text-lg font-semibold text-red-800">AED {shrStats.drawn.toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
              <p className="text-xs text-red-400 mt-0.5">Dividends, expenses, advances</p>
            </div>
            <div className={cn('rounded-xl px-5 py-3.5 border', shrStats.closing < 0 ? 'bg-red-50 border-red-200' : 'bg-white border-gray-200')}>
              <p className={cn('text-xs font-medium mb-0.5', shrStats.closing < 0 ? 'text-red-600' : 'text-gray-500')}>Closing Balance</p>
              <p className={cn('text-lg font-semibold', shrStats.closing < 0 ? 'text-red-700' : 'text-gray-900')}>
                {shrStats.closing < 0 ? '(' : ''}AED {Math.abs(shrStats.closing).toLocaleString('en-US', { minimumFractionDigits: 2 })}{shrStats.closing < 0 ? ')' : ''}
              </p>
              <p className={cn('text-xs mt-0.5', shrStats.closing < 0 ? 'text-red-500' : 'text-gray-400')}>
                {shrStats.closing >= 0 ? 'Company owes shareholder' : 'Shareholder owes company'}
              </p>
            </div>
          </div>

          {shrStats.closing < 0 && (
            <div className="mb-4 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              <p className="text-sm text-red-800">
                <strong>Shareholder has drawn more than funded in {shrYear}.</strong> He owes the company AED {Math.abs(shrStats.closing).toLocaleString('en-US', { minimumFractionDigits: 2 })} on a net basis.
              </p>
            </div>
          )}

          {shrTxWithBalance.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-10 text-center">
              <p className="text-sm text-gray-400">No shareholder transactions in {shrYear}.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
              <table className="w-full text-xs min-w-[800px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Date</th>
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Description</th>
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Category</th>
                    <th className="px-4 py-2.5 text-right font-semibold text-green-600">Funded In</th>
                    <th className="px-4 py-2.5 text-right font-semibold text-red-600">Drawn Out</th>
                    <th className="px-4 py-2.5 text-right font-semibold text-gray-500">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {shrYear !== 2025 && (
                    <tr className="bg-gray-50">
                      <td className="px-4 py-2 text-gray-400 whitespace-nowrap">1 Jan {shrYear}</td>
                      <td className="px-4 py-2 text-gray-500 italic" colSpan={4}>Opening balance from audited Dec {shrYear - 1} accounts</td>
                      <td className="px-4 py-2 text-right font-semibold font-mono text-gray-700">
                        {shrOpeningBalance >= 0 ? '' : '('}AED {Math.abs(shrOpeningBalance).toLocaleString('en-US', { minimumFractionDigits: 2 })}{shrOpeningBalance < 0 ? ')' : ''}
                      </td>
                    </tr>
                  )}
                  {shrTxWithBalance.map(t => {
                    const aed = t.aed_equivalent ?? 0
                    const isIn = aed > 0
                    return (
                      <tr key={t.id} className="hover:bg-gray-50">
                        <td className="px-4 py-2.5 text-gray-600 whitespace-nowrap">{fmtDate(t.date)}</td>
                        <td className="px-4 py-2.5 text-gray-700 max-w-[260px] cursor-pointer" onClick={() => setExpandedTxId(expandedTxId === t.id ? null : t.id)}>
                          <p className={expandedTxId === t.id ? 'whitespace-pre-wrap break-words' : 'truncate'}>{t.description}</p>
                          {t.notes && <p className={cn('text-[10px] text-gray-400', expandedTxId === t.id ? 'break-words' : 'truncate')}>{t.notes}</p>}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600 whitespace-nowrap">{t.accounting_category}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-green-700 whitespace-nowrap font-mono">
                          {isIn ? Math.abs(aed).toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-red-700 whitespace-nowrap font-mono">
                          {!isIn ? Math.abs(aed).toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td className={cn('px-4 py-2.5 text-right font-semibold whitespace-nowrap font-mono', t.bal < 0 ? 'text-red-600' : 'text-gray-700')}>
                          {t.bal < 0 ? '(' : ''}AED {Math.abs(t.bal).toLocaleString('en-US', { minimumFractionDigits: 2 })}{t.bal < 0 ? ')' : ''}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-gray-300 bg-gray-50">
                    <td colSpan={3} className="px-4 py-3 text-xs font-semibold text-gray-500">Closing Balance – 31 Dec {shrYear}</td>
                    <td className="px-4 py-3 text-right text-xs font-semibold text-green-700 font-mono whitespace-nowrap">{shrStats.funded.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                    <td className="px-4 py-3 text-right text-xs font-semibold text-red-700 font-mono whitespace-nowrap">{shrStats.drawn.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                    <td className={cn('px-4 py-3 text-right text-sm font-semibold font-mono whitespace-nowrap', shrStats.closing < 0 ? 'text-red-600' : 'text-gray-900')}>
                      {shrStats.closing < 0 ? '(' : ''}AED {Math.abs(shrStats.closing).toLocaleString('en-US', { minimumFractionDigits: 2 })}{shrStats.closing < 0 ? ')' : ''}
                    </td>
                  </tr>
                </tfoot>
              </table>
              <p className="px-4 py-2.5 text-[10px] text-gray-400 border-t border-gray-100">
                Positive balance = company owes shareholder · Negative (in brackets) = shareholder owes company · EUR transactions converted at monthly average rate
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── Monthly P&L ───────────────────────────────────────────────────────── */}
      {tab === 'monthly-pl' && (
        <div>
          <div className="flex items-center gap-1 mb-5">
            {[2025, 2026, 2027].map(y => (
              <button key={y} onClick={() => setPlYear(y)} className={cn('px-3 py-1.5 text-sm font-medium rounded-lg transition-colors', plYear === y ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}>
                {y}
              </button>
            ))}
          </div>

          {(() => {
            const uncatCount = transactions.filter(t => !t.accounting_category && t.date.startsWith(String(plYear))).length
            return uncatCount > 0 ? (
              <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                <p className="text-sm text-amber-800">
                  <strong>{uncatCount} uncategorised transaction{uncatCount !== 1 ? 's' : ''}</strong> in {plYear} are excluded — categorise them in Banking to include them here.
                </p>
              </div>
            ) : null
          })()}

          {monthlyPl.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-12 text-center">
              <p className="text-sm text-gray-400">No categorised transactions for {plYear}.</p>
            </div>
          ) : (() => {
            const totalIncome = monthlyPl.reduce((s, r) => s + r.income, 0)
            const totalExpenses = monthlyPl.reduce((s, r) => s + r.expenses, 0)
            const netPl = totalIncome - totalExpenses
            const maxBar = Math.max(...monthlyPl.flatMap(r => [r.income, r.expenses]), 1)
            const currentMonth = new Date().toISOString().slice(0, 7)
            return (
              <>
                <div className="grid grid-cols-3 gap-3 mb-5">
                  <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-3.5">
                    <p className="text-xs font-medium text-green-600 mb-0.5">Total Income</p>
                    <p className="text-lg font-semibold text-green-800">{fmtAed(totalIncome)}</p>
                    <p className="text-xs text-green-500 mt-0.5">{plYear} year-to-date</p>
                  </div>
                  <div className="bg-red-50 border border-red-100 rounded-xl px-5 py-3.5">
                    <p className="text-xs font-medium text-red-600 mb-0.5">Total Expenses</p>
                    <p className="text-lg font-semibold text-red-800">{fmtAed(totalExpenses)}</p>
                    <p className="text-xs text-red-400 mt-0.5">{plYear} year-to-date</p>
                  </div>
                  <div className={cn('rounded-xl px-5 py-3.5 border', netPl >= 0 ? 'bg-white border-gray-200' : 'bg-red-50 border-red-100')}>
                    <p className="text-xs font-medium text-gray-500 mb-0.5">Net P&L</p>
                    <p className={cn('text-lg font-semibold', netPl >= 0 ? 'text-gray-900' : 'text-red-700')}>{fmtAed(Math.abs(netPl))}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{netPl >= 0 ? 'Net surplus' : 'Net deficit'}</p>
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
                  <table className="w-full text-sm min-w-[700px]">
                    <thead>
                      <tr className="border-b border-gray-100 bg-gray-50">
                        <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Month</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Income (AED)</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Expenses (AED)</th>
                        <th className="px-3 py-3 w-28" />
                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Net (AED)</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Cumulative</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {monthlyPl.map(row => {
                        const label = new Date(row.month + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
                        const isCurrent = row.month === currentMonth
                        return (
                          <tr key={row.month} className={cn('transition-colors', isCurrent ? 'bg-blue-50/40' : 'hover:bg-gray-50')}>
                            <td className="px-5 py-3 font-medium text-gray-900 whitespace-nowrap">
                              {label}
                              {isCurrent && <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700">Current</span>}
                            </td>
                            <td className="px-5 py-3 text-right font-medium text-green-700 whitespace-nowrap">
                              {row.income > 0 ? row.income.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-5 py-3 text-right font-medium text-red-700 whitespace-nowrap">
                              {row.expenses > 0 ? row.expenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-3 py-3 w-28">
                              <div className="space-y-1">
                                <div className="h-1.5 rounded-full bg-green-300" style={{ width: `${Math.max(2, Math.round((row.income / maxBar) * 96))}px` }} />
                                <div className="h-1.5 rounded-full bg-red-300" style={{ width: `${Math.max(2, Math.round((row.expenses / maxBar) * 96))}px` }} />
                              </div>
                            </td>
                            <td className={cn('px-5 py-3 text-right font-semibold whitespace-nowrap', row.net >= 0 ? 'text-gray-900' : 'text-red-700')}>
                              {row.net >= 0 ? '+' : ''}{row.net.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className={cn('px-5 py-3 text-right font-mono text-sm whitespace-nowrap', row.cumulative >= 0 ? 'text-gray-600' : 'text-red-600')}>
                              {row.cumulative >= 0 ? '+' : ''}{row.cumulative.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-gray-300 bg-gray-50">
                        <td className="px-5 py-3 text-xs font-semibold text-gray-500">Total {plYear}</td>
                        <td className="px-5 py-3 text-right text-sm font-semibold text-green-700 whitespace-nowrap">
                          {totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3 text-right text-sm font-semibold text-red-700 whitespace-nowrap">
                          {totalExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td />
                        <td className={cn('px-5 py-3 text-right text-sm font-semibold whitespace-nowrap', netPl >= 0 ? 'text-gray-900' : 'text-red-700')}>
                          {netPl >= 0 ? '+' : ''}{netPl.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                  <p className="px-5 py-3 text-[10px] text-gray-400 border-t border-gray-100">
                    Income = all bank credits · Expenses = all bank debits · Own-account transfers and shareholder movements excluded · Uncategorised transactions excluded.
                  </p>
                </div>
              </>
            )
          })()}
        </div>
      )}

      {/* ── VAT Workings ─────────────────────────────────────────────────────── */}
      {tab === 'vat' && (
        <>
          <div className="mb-5 bg-blue-50 border border-blue-100 rounded-xl px-5 py-3.5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <p className="text-xs font-medium text-blue-700 mb-0.5">UAE VAT — Quarterly Returns</p>
                <p className="text-xs text-blue-500">Output VAT = 5% charged on sales invoices (non-cancelled, VAT-enabled). Input VAT = VAT paid on purchase invoices. Returns due 28 days after quarter end.</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs text-blue-600 font-mono font-medium">TRN: {VAT_TRN}</p>
              </div>
            </div>
          </div>

          {vatByQuarter.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <p className="text-sm text-gray-400">No VAT data yet — add VAT to sales or purchase invoices.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Reporting Quarter</th>
                    <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Output VAT (Collected)</th>
                    <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Input VAT (Paid)</th>
                    <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Net VAT Payable / (Reclaimable)</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Return Due Date</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {vatByQuarter.map(q => {
                    const isCurrent = !q.isEstimate && q.key === currentQuarterKey
                    const today = new Date().toISOString().slice(0, 10)
                    const isOverdue = !q.isEstimate && !isCurrent && !!q.dueDateStr && q.dueDateStr < today
                    const daysUntilDue = q.dueDateStr ? Math.ceil((new Date(q.dueDateStr).getTime() - new Date(today).getTime()) / 86400000) : null
                    const isDueSoon = !q.isEstimate && !isOverdue && daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 30
                    const isExpanded = expandedVatQuarter === q.key
                    return (
                      <React.Fragment key={q.key}>
                        <tr
                          onClick={() => setExpandedVatQuarter(isExpanded ? null : q.key)}
                          className={cn('transition-colors cursor-pointer', q.isEstimate ? 'bg-gray-50/60 hover:bg-gray-100/60' : isDueSoon ? 'bg-amber-50/60 hover:bg-amber-50' : isCurrent ? 'bg-blue-50/50 hover:bg-blue-50' : 'hover:bg-gray-50', isExpanded && '!bg-gray-100')}
                        >
                          <td className="px-5 py-4 font-semibold text-gray-900">
                            <div className="flex items-center gap-2">
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400" />}
                              <span className={q.isEstimate ? 'text-gray-500' : ''}>{q.label}</span>
                              {isCurrent && <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700">Current</span>}
                            </div>
                          </td>
                          <td className={cn('px-5 py-4 text-right font-medium', q.isEstimate ? 'text-gray-400' : 'text-gray-900')}>{fmtAed(q.outputVat)}</td>
                          <td className={cn('px-5 py-4 text-right', q.isEstimate ? 'text-gray-400' : 'text-gray-700')}>
                            {q.inputVat > 0 ? fmtAed(q.inputVat) : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-5 py-4 text-right">
                            {q.netVat >= 0
                              ? <span className={cn('font-semibold', q.isEstimate ? 'text-gray-400' : 'text-gray-900')}>{fmtAed(q.netVat)}</span>
                              : <span className={cn('font-semibold', q.isEstimate ? 'text-gray-400' : 'text-green-700')}>({fmtAed(Math.abs(q.netVat))})</span>}
                          </td>
                          <td className={cn('px-5 py-4 whitespace-nowrap', isDueSoon ? 'font-semibold text-amber-700' : 'text-gray-400')}>
                            {q.isEstimate ? '—' : q.dueDate}
                          </td>
                          <td className="px-5 py-4">
                            {q.isEstimate ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-500">Pre-reg. estimate</span>
                            ) : isOverdue ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700">Overdue</span>
                            ) : isDueSoon ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700">Due in {daysUntilDue}d</span>
                            ) : isCurrent ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">In Progress</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700">Filed</span>
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-gray-50/80">
                            <td colSpan={6} className="px-6 py-4 border-b border-gray-200">
                              {q.isEstimate && (
                                <p className="text-xs text-gray-400 mb-3 italic">Pre-registration estimate — output VAT is 5% on AED receipts only; input VAT is 5% on vatable expense categories. No formal return was required for this period.</p>
                              )}
                              <div className="grid grid-cols-2 gap-6">
                                <div>
                                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{q.isEstimate ? 'Output VAT estimate (AED income @ 5%)' : `Output VAT — Sales Invoices (${q.outputLines.length})`}</p>
                                  {q.outputLines.length === 0 ? (
                                    <p className="text-xs text-gray-400">No sales invoices with VAT this quarter.</p>
                                  ) : (
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="text-gray-400 border-b border-gray-200">
                                          <th className="pb-1.5 text-left font-medium">Invoice</th>
                                          <th className="pb-1.5 text-left font-medium">Billed To</th>
                                          <th className="pb-1.5 text-right font-medium">Subtotal</th>
                                          <th className="pb-1.5 text-right font-medium">VAT (AED)</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100">
                                        {q.outputLines.map((l, i) => (
                                          <tr key={i}>
                                            <td className="py-1.5 text-gray-700 font-mono">{l.invoiceNumber}</td>
                                            <td className="py-1.5 text-gray-600 truncate max-w-[120px]">{l.billedTo}</td>
                                            <td className="py-1.5 text-right text-gray-600">{l.currency} {l.subtotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                                            <td className="py-1.5 text-right font-medium text-gray-900">{fmtAed(l.vatAed)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  )}
                                </div>
                                <div>
                                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{q.isEstimate ? 'Input VAT estimate (vatable expenses @ 5%)' : `Input VAT — Purchase Invoices (${q.inputLines.length})`}</p>
                                  {q.inputLines.length === 0 ? (
                                    <p className="text-xs text-gray-400">No purchase invoices with VAT this quarter.</p>
                                  ) : (
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="text-gray-400 border-b border-gray-200">
                                          <th className="pb-1.5 text-left font-medium">Invoice</th>
                                          <th className="pb-1.5 text-left font-medium">Supplier</th>
                                          <th className="pb-1.5 text-right font-medium">Net Amount</th>
                                          <th className="pb-1.5 text-right font-medium">VAT (AED)</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100">
                                        {q.inputLines.map((l, i) => (
                                          <tr key={i}>
                                            <td className="py-1.5 text-gray-700 font-mono">{l.invoiceNumber}</td>
                                            <td className="py-1.5 text-gray-600 truncate max-w-[120px]">{l.supplier}</td>
                                            <td className="py-1.5 text-right text-gray-600">{l.currency} {l.netAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                                            <td className="py-1.5 text-right font-medium text-gray-900">{fmtAed(l.vatAed)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ── Trial Balance ─────────────────────────────────────────────────────── */}
      {tab === 'trial-balance' && (
        <div className="max-w-2xl">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs text-gray-400">MORECREATIVE FZCO – {tbYear} PROVISIONAL TRIAL BALANCE</p>
            <div className="flex items-center gap-1">
              {[2025, 2026, 2027].map(y => (
                <button key={y} onClick={() => setTbYear(y)} className={cn('px-2.5 py-0.5 rounded text-xs font-medium transition-colors', tbYear === y ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-gray-700')}>
                  {y}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-gray-400 mb-5">
            {tbYear === 2025
              ? 'Working draft. Year of incorporation (Apr–Dec 2025) — no prior-year opening positions. All movements from inception.'
              : `Working draft. Opening balances from audited 31 Dec ${tbYear - 1} accounts + ${tbYear} bank-coded movements.`}
          </p>

          {(() => {
            const uncatCount = transactions.filter(t => !t.accounting_category && t.date.startsWith(String(tbYear))).length
            return uncatCount > 0 ? (
              <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                <p className="text-sm text-amber-800">
                  <strong>{uncatCount} uncategorised transaction{uncatCount !== 1 ? 's' : ''}</strong> in {tbYear} are excluded — categorise them in Banking to include them here.
                </p>
              </div>
            ) : null
          })()}

          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Account</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Debit (AED)</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Credit (AED)</th>
                  <th className="px-3 py-3 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">

                {tbYear === 2026 && (<>
                  <tr className="bg-gray-50">
                    <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">
                      Opening Balances – 1 Jan 2026
                    </td>
                  </tr>
                  {openingBalances.filter(b => !b.is_credit_card).map(ob => (
                    <tr key={ob.id} className="hover:bg-gray-50 group">
                      {editingOb?.id === ob.id ? (
                        <>
                          <td className="px-5 py-2 text-sm text-gray-700">{ob.account_name}</td>
                          <td className="px-5 py-2">
                            <input type="number" step="0.01" value={obDraft.debit_aed} onChange={e => setObDraft(d => ({ ...d, debit_aed: e.target.value }))} className="text-xs border border-gray-300 rounded px-2 py-1 w-28 text-right focus:outline-none" />
                          </td>
                          <td className="px-5 py-2">
                            <input type="number" step="0.01" value={obDraft.credit_aed} onChange={e => setObDraft(d => ({ ...d, credit_aed: e.target.value }))} className="text-xs border border-gray-300 rounded px-2 py-1 w-28 text-right focus:outline-none" />
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex gap-1">
                              <button onClick={saveOpeningBalance} disabled={obSaving} className="text-green-600 hover:text-green-700"><Check className="w-3.5 h-3.5" /></button>
                              <button onClick={() => setEditingOb(null)} className="text-gray-400 hover:text-gray-600"><X className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-5 py-2.5 text-sm text-gray-700">{ob.account_name}</td>
                          <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{ob.debit_aed > 0 ? ob.debit_aed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                          <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{ob.credit_aed > 0 ? ob.credit_aed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                          <td className="px-3 py-2.5">
                            <button onClick={() => { setEditingOb(ob); setObDraft({ debit_aed: String(ob.debit_aed), credit_aed: String(ob.credit_aed) }) }} className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-gray-600 transition-all">
                              <Pencil className="w-3 h-3" />
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </>)}

                {trialBalance.expenseMap.size > 0 && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">{tbYear} P&L Movements</td>
                    </tr>
                    {Array.from(trialBalance.expenseMap.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([cat, { debit, credit }]) => (
                      <tr key={cat} className="hover:bg-gray-50">
                        <td className="px-5 py-2.5 text-sm text-gray-700">{cat}</td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{debit > 0 ? debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{credit > 0 ? credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                        <td />
                      </tr>
                    ))}
                  </>
                )}

                {trialBalance.incomeCredit > 0 && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">{tbYear} Income Movements</td>
                    </tr>
                    <tr className="hover:bg-gray-50">
                      <td className="px-5 py-2.5 text-sm text-gray-700">Client receipts</td>
                      <td className="px-5 py-2.5 text-right text-sm font-mono text-gray-700" />
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{trialBalance.incomeCredit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td />
                    </tr>
                  </>
                )}

                {trialBalance.shareholderMap.size > 0 && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">{tbYear} Shareholder Current Account Movements</td>
                    </tr>
                    {Array.from(trialBalance.shareholderMap.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([cat, { debit, credit }]) => (
                      <tr key={cat} className="hover:bg-gray-50">
                        <td className="px-5 py-2.5 text-sm text-gray-700">{cat}</td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{debit > 0 ? debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{credit > 0 ? credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                        <td />
                      </tr>
                    ))}
                  </>
                )}

                {(trialBalance.capitalDebit > 0 || trialBalance.capitalCredit > 0) && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">{tbYear} Share Capital</td>
                    </tr>
                    <tr className="hover:bg-gray-50">
                      <td className="px-5 py-2.5 text-sm text-gray-700">Share Capital</td>
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{trialBalance.capitalDebit > 0 ? trialBalance.capitalDebit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{trialBalance.capitalCredit > 0 ? trialBalance.capitalCredit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                      <td />
                    </tr>
                  </>
                )}

                <tr className="border-t-2 border-gray-300 bg-gray-50">
                  <td className="px-5 py-3 text-sm font-semibold text-gray-900">Totals</td>
                  <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900 font-mono border-t border-b-2 border-gray-300">
                    {(() => {
                      const obDebit = tbYear === 2026 ? openingBalances.filter(b => !b.is_credit_card).reduce((s, b) => s + b.debit_aed, 0) : 0
                      const expDebit = Array.from(trialBalance.expenseMap.values()).reduce((s, v) => s + v.debit, 0)
                      const shrDebit = Array.from(trialBalance.shareholderMap.values()).reduce((s, v) => s + v.debit, 0)
                      return (obDebit + expDebit + shrDebit + trialBalance.capitalDebit).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                    })()}
                  </td>
                  <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900 font-mono border-t border-b-2 border-gray-300">
                    {(() => {
                      const obCredit = tbYear === 2026 ? openingBalances.filter(b => !b.is_credit_card).reduce((s, b) => s + b.credit_aed, 0) : 0
                      const expCredit = Array.from(trialBalance.expenseMap.values()).reduce((s, v) => s + v.credit, 0)
                      const shrCredit = Array.from(trialBalance.shareholderMap.values()).reduce((s, v) => s + v.credit, 0)
                      return (obCredit + expCredit + trialBalance.incomeCredit + shrCredit + trialBalance.capitalCredit).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                    })()}
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
            <p className="px-5 py-3 text-[10px] text-gray-400 border-t border-gray-100">
              Working schedule only. Final audit entries will also include bank reconciliation, year-end EUR retranslation, receivables/payables/accruals and auditor adjustments.
            </p>
          </div>

          {excludedFromTb.length > 0 && (
            <div className="mt-8">
              <div className="flex items-center gap-2 mb-3">
                <h3 className="text-sm font-semibold text-gray-800">Excluded from Trial Balance</h3>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-600">{excludedFromTb.length}</span>
                <span className="text-xs text-gray-400">{tbYear} transactions not included above</span>
              </div>
              <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
                <table className="w-full text-sm min-w-[700px]">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50">
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Date</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Description</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Acct</th>
                      <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Debit</th>
                      <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Credit</th>
                      <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">AED Equiv</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Category</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {excludedFromTb.map(t => (
                      <tr key={t.id} className="hover:bg-gray-50">
                        <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">{t.date}</td>
                        <td className="px-4 py-2 text-xs text-gray-700 max-w-xs">
                          <p className="truncate" title={t.description}>{t.description}</p>
                          {t.reference && <p className="text-[10px] text-gray-400 font-mono truncate">{t.reference}</p>}
                        </td>
                        <td className="px-4 py-2">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">
                            {t.account_type === 'credit_card' ? 'CC' : t.currency}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right text-xs text-gray-700 font-mono whitespace-nowrap">
                          {t.debit > 0 ? t.debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-4 py-2 text-right text-xs text-gray-700 font-mono whitespace-nowrap">
                          {t.credit > 0 ? t.credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-4 py-2 text-right text-xs text-gray-500 font-mono whitespace-nowrap">
                          {t.aed_equivalent != null ? Math.abs(t.aed_equivalent).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                        </td>
                        <td className="px-4 py-2 text-xs text-gray-500">
                          {t.accounting_category ?? <span className="italic text-gray-300">None</span>}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {!t.accounting_category
                            ? <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700">No category</span>
                            : <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-500">Own-account transfer</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-4 py-2 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
                  {excludedFromTb.filter(t => !t.accounting_category).length} uncategorised ·{' '}
                  {excludedFromTb.filter(t => t.accounting_category === 'Own-account transfer').length} own-account transfers
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
