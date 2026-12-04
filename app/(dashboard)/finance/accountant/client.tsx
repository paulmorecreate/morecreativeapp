'use client'

import React, { useState, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronUp, ChevronDown, Pencil, X, Check, ExternalLink, Link2, Search } from 'lucide-react'
import { BankTransaction, BankOpeningBalance, MonthlyFxRate, BankAccountingCategory } from '@/lib/supabase/types'
import { cn } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'

// ── Types ────────────────────────────────────────────────────────────────────

type Tab = 'expenses' | 'income' | 'shareholder' | 'monthly-pl' | 'trial-balance' | 'sales-exceptions' | 'purchase-exceptions' | 'recon-report' | 'large-exceptions'

type SortDir = 'asc' | 'desc'

type CurrencyRate = { currency: string; rate_to_aed: number }

type SalesInvoice = {
  id: string
  invoice_number: string
  billed_to_company: string | null
  billed_to_name: string | null
  currency: string
  amount_paid: number | null
  issue_date: string | null
  status: string | null
  document_type: string | null
  apply_vat: boolean | null
  line_items: { rate: number; qty: number }[] | null
}

type PurchaseInvoice = {
  id: string
  invoice_number: string | null
  supplier: string | null
  currency: string
  gross_amount: number | null
  issue_date: string | null
  status: string | null
  invoice_url: string | null
}

type PaymentLink = {
  id: string
  purchase_invoice_id: string
  bank_transaction_id: string
}

type Props = {
  transactions: BankTransaction[]
  openingBalances: BankOpeningBalance[]
  fxRates: MonthlyFxRate[]
  categories: BankAccountingCategory[]
  invoices: SalesInvoice[]
  currencyRates: CurrencyRate[]
  purchaseInvoices: PurchaseInvoice[]
  paymentLinks: PaymentLink[]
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

function fmtAmount(currency: string, amount: number | null) {
  if (amount === null || amount === 0) return '—'
  const sym: Record<string, string> = { AED: 'AED ', EUR: '€', USD: '$', GBP: '£' }
  return `${sym[currency] ?? ''}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function invoiceTotal(inv: SalesInvoice): number {
  const subtotal = (inv.line_items ?? []).reduce((s, l) => s + l.rate * l.qty, 0)
  return subtotal + (inv.apply_vat ? subtotal * 0.05 : 0)
}

function rateToAed(currency: string, rates: CurrencyRate[]): number {
  if (currency === 'AED') return 1
  return rates.find(r => r.currency === currency)?.rate_to_aed ?? 1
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

export function AccountantClient({ transactions: initialTransactions, openingBalances: initialOpeningBalances, fxRates, categories, invoices, currencyRates, purchaseInvoices, paymentLinks: initialPaymentLinks, initialTab }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [transactions, setTransactions] = useState<BankTransaction[]>(initialTransactions)
  const [openingBalances, setOpeningBalances] = useState<BankOpeningBalance[]>(initialOpeningBalances)
  const [tbYear, setTbYear] = useState(new Date().getFullYear())
  const [plYear, setPlYear] = useState(new Date().getFullYear())
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null)
  const [txSortCol, setTxSortCol] = useState<'date' | 'description' | 'credit' | 'debit' | 'amount' | 'category' | 'doc_status' | 'notes'>('date')
  const [txSortDir, setTxSortDir] = useState<SortDir>('desc')
  const [editingOb, setEditingOb] = useState<BankOpeningBalance | null>(null)
  const [obDraft, setObDraft] = useState({ debit_aed: '', credit_aed: '' })
  const [obSaving, setObSaving] = useState(false)
  const [paymentLinks, setPaymentLinks] = useState<PaymentLink[]>(initialPaymentLinks)
  const linkedIds = useMemo(() => new Set(paymentLinks.map(l => l.purchase_invoice_id)), [paymentLinks])
  const [linkModal, setLinkModal] = useState<{ invoiceId: string; invoiceLabel: string } | null>(null)
  const [linkSearch, setLinkSearch] = useState('')
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null)
  const [linkSaving, setLinkSaving] = useState(false)
  const [showSnapshotModal, setShowSnapshotModal] = useState(false)
  const [snapshotLabel, setSnapshotLabel] = useState('')
  const [snapshotSaving, setSnapshotSaving] = useState(false)
  const [snapshotDone, setSnapshotDone] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [aedThreshold, setAedThreshold] = useState(4000)
  const [eurThreshold, setEurThreshold] = useState(1000)

  function switchTab(t: Tab) {
    setTab(t)
    router.replace(`/finance/accountant?tab=${t}`)
  }

  // ── Derived category sets ─────────────────────────────────────────────────

  const categoryNames = useMemo(() => categories.map(c => c.name), [categories])
  const expenseCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'expense').map(c => c.name)), [categories])
  const incomeCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'income').map(c => c.name)), [categories])
  const shareholderCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'shareholder').map(c => c.name)), [categories])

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

  const trialBalance = useMemo(() => {
    const expenseMap = new Map<string, { debit: number; credit: number }>()
    let incomeCredit = 0
    let shareholderDebit = 0
    let shareholderCredit = 0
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
        if (t.debit > 0) shareholderDebit += aed
        else shareholderCredit += aed
      }
    }
    return { expenseMap, incomeCredit, shareholderDebit, shareholderCredit }
  }, [transactions, tbYear, expenseCategorySet, incomeCategorySet, shareholderCategorySet])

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

  // ── Reconciliation ────────────────────────────────────────────────────────

  const salesExceptions = useMemo(() => {
    return invoices.filter(inv => {
      if (inv.status === 'cancelled') return false
      if (!['invoice', 'credit_note'].includes(inv.document_type ?? '')) return false
      if ((inv.invoice_number ?? '').startsWith('CN-')) return false
      return !transactions.some(bt =>
        bt.notes && bt.notes.toLowerCase().includes((inv.invoice_number ?? '').toLowerCase())
      )
    })
  }, [invoices, transactions])

  const purchaseExceptions = useMemo(() => {
    return purchaseInvoices
      .filter(pi => {
        // Manually linked via payment link
        if (linkedIds.has(pi.id)) return false
        // Match by document URL
        if (pi.invoice_url && transactions.some(bt => bt.document_url === pi.invoice_url)) return false
        // Match by invoice number in bank notes, reference, or description
        if (pi.invoice_number) {
          const num = pi.invoice_number.toLowerCase()
          if (transactions.some(bt =>
            (bt.notes && bt.notes.toLowerCase().includes(num)) ||
            (bt.reference && bt.reference.toLowerCase().includes(num)) ||
            (bt.description && bt.description.toLowerCase().includes(num))
          )) return false
        }
        return true
      })
      .map(pi => ({
        ...pi,
        matchNote: !pi.invoice_url ? 'No document URL set' : 'No matching bank transaction',
      }))
  }, [purchaseInvoices, transactions, linkedIds])

  const modalTxs = useMemo(() => {
    if (!linkModal) return []
    const q = linkSearch.toLowerCase()
    return transactions
      .filter(t => t.debit > 0 && (!q ||
        t.description.toLowerCase().includes(q) ||
        (t.notes ?? '').toLowerCase().includes(q) ||
        String(t.debit).includes(q) ||
        t.date.includes(q)
      ))
      .sort((a, b) => b.date.localeCompare(a.date) || b.sort_order - a.sort_order)
      .slice(0, 60)
  }, [transactions, linkModal, linkSearch])

  async function exportToExcel() {
    setExporting(true)
    const XLSX = await import('xlsx')

    const wb = XLSX.utils.book_new()
    const dateStamp = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

    // ── Summary sheet ──────────────────────────────────────────────────────
    const pMatched = purchaseRecon.groups.reduce((s, g) => s + g.entries.length, 0)
    const sMatched = salesRecon.groups.reduce((s, g) => s + g.entries.length, 0)
    const summaryData = [
      ['MORECREATIVE FZCO — Invoice Reconciliation Schedule'],
      [`Generated: ${dateStamp}`],
      [],
      ['', 'Matched', 'Unmatched'],
      ['Purchase invoices', pMatched, purchaseRecon.unmatched.length],
      ['Sales invoices', sMatched, salesRecon.unmatched.length],
    ]
    const summaryWs = XLSX.utils.aoa_to_sheet(summaryData)
    summaryWs['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 12 }]
    XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary')

    // ── Purchase reconciliation sheet ──────────────────────────────────────
    const methodLabel = (m: 'manual' | 'url' | 'notes') =>
      ({ manual: 'Manual link', url: 'Document URL', notes: 'Notes match' })[m]

    const pRows: (string | number | null)[][] = [
      ['Bank Date', 'Bank Description', 'Bank Currency', 'Bank Amount (Debit)', 'Invoice #', 'Supplier', 'Invoice Amount', 'Invoice Currency', 'Invoice Date', 'Invoice Status', 'Match Method'],
    ]
    for (const group of purchaseRecon.groups) {
      for (const { pi, method } of group.entries) {
        pRows.push([fmtDate(group.tx.date), group.tx.description, group.tx.currency, group.tx.debit, pi.invoice_number ?? '', pi.supplier ?? '', pi.gross_amount ?? '', pi.currency, fmtDate(pi.issue_date), pi.status ?? '', methodLabel(method)])
      }
    }
    if (purchaseRecon.unmatched.length > 0) {
      pRows.push([])
      pRows.push(['UNMATCHED', '', '', '', 'Invoice #', 'Supplier', 'Invoice Amount', 'Invoice Currency', 'Invoice Date', 'Invoice Status', ''])
      for (const pi of purchaseRecon.unmatched) {
        pRows.push(['', '', '', '', pi.invoice_number ?? '', pi.supplier ?? '', pi.gross_amount ?? '', pi.currency, fmtDate(pi.issue_date), pi.status ?? '', 'No match found'])
      }
    }
    const pWs = XLSX.utils.aoa_to_sheet(pRows)
    pWs['!cols'] = [{ wch: 14 }, { wch: 44 }, { wch: 10 }, { wch: 18 }, { wch: 18 }, { wch: 32 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 16 }]
    XLSX.utils.book_append_sheet(wb, pWs, 'Purchase Reconciliation')

    // ── Sales reconciliation sheet ─────────────────────────────────────────
    const sRows: (string | number | null)[][] = [
      ['Bank Date', 'Bank Description', 'Bank Currency', 'Bank Amount (Credit)', 'Invoice #', 'Client', 'Invoice Amount', 'Invoice Currency', 'Invoice Date', 'Invoice Status', 'Match Method'],
    ]
    for (const group of salesRecon.groups) {
      for (const { inv } of group.entries) {
        sRows.push([fmtDate(group.tx.date), group.tx.description, group.tx.currency, group.tx.credit, inv.invoice_number ?? '', inv.billed_to_company || inv.billed_to_name || '', invoiceTotal(inv), inv.currency, fmtDate(inv.issue_date), inv.status ?? '', 'Notes match'])
      }
    }
    if (salesRecon.unmatched.length > 0) {
      sRows.push([])
      sRows.push(['UNMATCHED', '', '', '', 'Invoice #', 'Client', 'Invoice Amount', 'Invoice Currency', 'Invoice Date', 'Invoice Status', ''])
      for (const inv of salesRecon.unmatched) {
        sRows.push(['', '', '', '', inv.invoice_number ?? '', inv.billed_to_company || inv.billed_to_name || '', invoiceTotal(inv), inv.currency, fmtDate(inv.issue_date), inv.status ?? '', 'No match found'])
      }
    }
    const sWs = XLSX.utils.aoa_to_sheet(sRows)
    sWs['!cols'] = [{ wch: 14 }, { wch: 44 }, { wch: 10 }, { wch: 18 }, { wch: 18 }, { wch: 32 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 16 }]
    XLSX.utils.book_append_sheet(wb, sWs, 'Sales Reconciliation')

    // ── Download ───────────────────────────────────────────────────────────
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Reconciliation_${new Date().toISOString().slice(0, 10)}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
    setExporting(false)
  }

  // ── Reconciliation computed views ─────────────────────────────────────────

  const purchaseRecon = useMemo(() => {
    const matchedIds = new Set<string>()
    const txMap = new Map<string, { tx: BankTransaction; entries: Array<{ pi: PurchaseInvoice; method: 'manual' | 'url' | 'notes' }> }>()

    function add(tx: BankTransaction, pi: PurchaseInvoice, method: 'manual' | 'url' | 'notes') {
      if (!txMap.has(tx.id)) txMap.set(tx.id, { tx, entries: [] })
      const g = txMap.get(tx.id)!
      if (!g.entries.some(e => e.pi.id === pi.id)) { g.entries.push({ pi, method }); matchedIds.add(pi.id) }
    }

    for (const link of paymentLinks) {
      const tx = transactions.find(t => t.id === link.bank_transaction_id)
      const pi = purchaseInvoices.find(p => p.id === link.purchase_invoice_id)
      if (tx && pi) add(tx, pi, 'manual')
    }
    for (const pi of purchaseInvoices) {
      if (!pi.invoice_url) continue
      const tx = transactions.find(t => t.document_url === pi.invoice_url)
      if (tx) add(tx, pi, 'url')
    }
    for (const pi of purchaseInvoices) {
      if (!pi.invoice_number) continue
      const num = pi.invoice_number.toLowerCase()
      for (const tx of transactions) {
        if ((tx.notes?.toLowerCase().includes(num)) || (tx.reference?.toLowerCase().includes(num)) || (tx.description?.toLowerCase().includes(num))) add(tx, pi, 'notes')
      }
    }

    return {
      groups: Array.from(txMap.values()).sort((a, b) => b.tx.date.localeCompare(a.tx.date)),
      unmatched: purchaseInvoices.filter(pi => !matchedIds.has(pi.id)),
    }
  }, [purchaseInvoices, transactions, paymentLinks])

  const salesRecon = useMemo(() => {
    const matchedIds = new Set<string>()
    const txMap = new Map<string, { tx: BankTransaction; entries: Array<{ inv: SalesInvoice }> }>()

    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue
      if (!['invoice', 'credit_note'].includes(inv.document_type ?? '')) continue
      if ((inv.invoice_number ?? '').startsWith('CN-')) continue
      for (const tx of transactions) {
        if (tx.notes?.toLowerCase().includes((inv.invoice_number ?? '').toLowerCase())) {
          if (!txMap.has(tx.id)) txMap.set(tx.id, { tx, entries: [] })
          const g = txMap.get(tx.id)!
          if (!g.entries.some(e => e.inv.id === inv.id)) { g.entries.push({ inv }); matchedIds.add(inv.id) }
        }
      }
    }

    return {
      groups: Array.from(txMap.values()).sort((a, b) => b.tx.date.localeCompare(a.tx.date)),
      unmatched: invoices.filter(inv => {
        if (inv.status === 'cancelled') return false
        if (!['invoice', 'credit_note'].includes(inv.document_type ?? '')) return false
        if ((inv.invoice_number ?? '').startsWith('CN-')) return false
        return !matchedIds.has(inv.id)
      }),
    }
  }, [invoices, transactions])

  const matchedTxIds = useMemo(() => {
    const ids = new Set<string>()
    for (const g of purchaseRecon.groups) ids.add(g.tx.id)
    for (const g of salesRecon.groups) ids.add(g.tx.id)
    return ids
  }, [purchaseRecon, salesRecon])

  const largeExceptions = useMemo(() => {
    const isLarge = (t: BankTransaction) => {
      if (t.currency === 'EUR') return Math.max(t.debit, t.credit) >= eurThreshold
      return Math.abs(t.aed_equivalent ?? Math.max(t.debit, t.credit)) >= aedThreshold
    }
    const eligible = transactions.filter(t =>
      !matchedTxIds.has(t.id) &&
      t.accounting_category !== 'Own-account transfer' &&
      t.accounting_category !== 'Salaries and wages' &&
      t.accounting_category !== 'Salary advance / receivable' &&
      isLarge(t)
    )
    const byAed = (a: BankTransaction, b: BankTransaction) =>
      Math.abs(b.aed_equivalent ?? Math.max(b.debit, b.credit)) - Math.abs(a.aed_equivalent ?? Math.max(a.debit, a.credit))
    return {
      debits: eligible.filter(t => t.debit > 0).sort(byAed),
      credits: eligible.filter(t => t.credit > 0).sort(byAed),
    }
  }, [transactions, matchedTxIds, aedThreshold, eurThreshold])

  async function linkPayment() {
    if (!linkModal || !selectedTxId) return
    setLinkSaving(true)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('purchase_invoice_bank_links')
      .insert({ purchase_invoice_id: linkModal.invoiceId, bank_transaction_id: selectedTxId })
      .select('id, purchase_invoice_id, bank_transaction_id')
      .single()
    if (!error && data) {
      setPaymentLinks(prev => [...prev, data as PaymentLink])
      setLinkModal(null)
      setSelectedTxId(null)
      setLinkSearch('')
    }
    setLinkSaving(false)
  }

  async function saveSnapshot() {
    setSnapshotSaving(true)
    const supabase = createClient()
    await supabase.from('reconciliation_snapshots').insert({
      label: snapshotLabel.trim() || `Reconciliation ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
      data: {
        generatedAt: new Date().toISOString(),
        purchaseGroups: purchaseRecon.groups.map(g => ({
          txDate: g.tx.date, txDescription: g.tx.description, txDebit: g.tx.debit, txCurrency: g.tx.currency,
          invoices: g.entries.map(e => ({ number: e.pi.invoice_number, supplier: e.pi.supplier, amount: e.pi.gross_amount, currency: e.pi.currency, issueDate: e.pi.issue_date, method: e.method })),
        })),
        purchaseUnmatched: purchaseRecon.unmatched.map(pi => ({ number: pi.invoice_number, supplier: pi.supplier, amount: pi.gross_amount, currency: pi.currency, issueDate: pi.issue_date })),
        salesGroups: salesRecon.groups.map(g => ({
          txDate: g.tx.date, txDescription: g.tx.description, txCredit: g.tx.credit, txCurrency: g.tx.currency,
          invoices: g.entries.map(e => ({ number: e.inv.invoice_number, client: e.inv.billed_to_company || e.inv.billed_to_name, amount: invoiceTotal(e.inv), currency: e.inv.currency, issueDate: e.inv.issue_date })),
        })),
        salesUnmatched: salesRecon.unmatched.map(inv => ({ number: inv.invoice_number, client: inv.billed_to_company || inv.billed_to_name, amount: invoiceTotal(inv), currency: inv.currency, issueDate: inv.issue_date })),
        stats: {
          purchaseMatched: purchaseRecon.groups.reduce((s, g) => s + g.entries.length, 0),
          purchaseUnmatched: purchaseRecon.unmatched.length,
          salesMatched: salesRecon.groups.reduce((s, g) => s + g.entries.length, 0),
          salesUnmatched: salesRecon.unmatched.length,
        },
      },
    })
    setSnapshotSaving(false)
    setSnapshotLabel('')
    setSnapshotDone(true)
    setTimeout(() => { setShowSnapshotModal(false); setSnapshotDone(false) }, 1800)
  }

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
                          {t.credit > 0 ? t.credit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-3 py-2 text-right text-red-700 font-medium whitespace-nowrap">
                          {t.debit > 0 ? t.debit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td className={cn('px-3 py-2 text-right font-medium whitespace-nowrap', (t.aed_equivalent ?? 0) >= 0 ? 'text-green-700' : 'text-red-700')}>
                          {t.aed_equivalent !== null
                            ? (t.aed_equivalent >= 0 ? '+' : '') + t.aed_equivalent.toLocaleString('en-US', { minimumFractionDigits: 2 })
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
    { key: 'sales-exceptions', label: 'Sales Exceptions' },
    { key: 'purchase-exceptions', label: 'Purchase Exceptions' },
    { key: 'large-exceptions', label: 'Large Exceptions' },
    { key: 'recon-report', label: 'Reconciliation Report' },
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
            {key === 'sales-exceptions' && salesExceptions.length > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-700">
                {salesExceptions.length}
              </span>
            )}
            {key === 'purchase-exceptions' && purchaseExceptions.length > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-700">
                {purchaseExceptions.length}
              </span>
            )}
            {key === 'large-exceptions' && (largeExceptions.debits.length + largeExceptions.credits.length) > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-700">
                {largeExceptions.debits.length + largeExceptions.credits.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── Expense Ledger ────────────────────────────────────────────────────── */}
      {tab === 'expenses' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">All debit (outgoing) transactions, excluding own-account transfers and shareholder movements.</p>
          <TxTable rows={expenseTx} />
        </div>
      )}

      {/* ── Income Ledger ─────────────────────────────────────────────────────── */}
      {tab === 'income' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">All credit (incoming) transactions, excluding own-account transfers and shareholder movements.</p>
          <TxTable rows={incomeTx} />
        </div>
      )}

      {/* ── Shareholder Account ───────────────────────────────────────────────── */}
      {tab === 'shareholder' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">Transactions categorised as Shareholder's Current Account, Director Personal Expenses, Shareholder Funding, or Salary Advances.</p>
          <TxTable rows={shareholderTx} />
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
                              {row.income > 0 ? row.income.toLocaleString('en-US', { minimumFractionDigits: 2 }) : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-5 py-3 text-right font-medium text-red-700 whitespace-nowrap">
                              {row.expenses > 0 ? row.expenses.toLocaleString('en-US', { minimumFractionDigits: 2 }) : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-3 py-3 w-28">
                              <div className="space-y-1">
                                <div className="h-1.5 rounded-full bg-green-300" style={{ width: `${Math.max(2, Math.round((row.income / maxBar) * 96))}px` }} />
                                <div className="h-1.5 rounded-full bg-red-300" style={{ width: `${Math.max(2, Math.round((row.expenses / maxBar) * 96))}px` }} />
                              </div>
                            </td>
                            <td className={cn('px-5 py-3 text-right font-semibold whitespace-nowrap', row.net >= 0 ? 'text-gray-900' : 'text-red-700')}>
                              {row.net >= 0 ? '+' : ''}{row.net.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                            <td className={cn('px-5 py-3 text-right font-mono text-sm whitespace-nowrap', row.cumulative >= 0 ? 'text-gray-600' : 'text-red-600')}>
                              {row.cumulative >= 0 ? '+' : ''}{row.cumulative.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-gray-300 bg-gray-50">
                        <td className="px-5 py-3 text-xs font-semibold text-gray-500">Total {plYear}</td>
                        <td className="px-5 py-3 text-right text-sm font-semibold text-green-700 whitespace-nowrap">
                          {totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3 text-right text-sm font-semibold text-red-700 whitespace-nowrap">
                          {totalExpenses.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td />
                        <td className={cn('px-5 py-3 text-right text-sm font-semibold whitespace-nowrap', netPl >= 0 ? 'text-gray-900' : 'text-red-700')}>
                          {netPl >= 0 ? '+' : ''}{netPl.toLocaleString('en-US', { minimumFractionDigits: 2 })}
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
          <p className="text-xs text-gray-400 mb-5">Working draft. Opening balances from audited 31 Dec {tbYear - 1} accounts + bank-coded movements.</p>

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

                {(tbYear === 2025 || tbYear === 2026) && (<>
                  <tr className="bg-gray-50">
                    <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">
                      {tbYear === 2025 ? 'Year-End Balances – 31 Dec 2025' : 'Opening Balances – 1 Jan 2026'}
                    </td>
                  </tr>
                  {openingBalances.map(ob => (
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
                          <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{ob.debit_aed > 0 ? ob.debit_aed.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}</td>
                          <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{ob.credit_aed > 0 ? ob.credit_aed.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}</td>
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
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{debit > 0 ? debit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}</td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{credit > 0 ? credit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}</td>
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
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{trialBalance.incomeCredit.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                      <td />
                    </tr>
                  </>
                )}

                {(trialBalance.shareholderDebit > 0 || trialBalance.shareholderCredit > 0) && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">{tbYear} Shareholder Current Account Movements</td>
                    </tr>
                    <tr className="hover:bg-gray-50">
                      <td className="px-5 py-2.5 text-sm text-gray-700">Shareholder current account movements</td>
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{trialBalance.shareholderDebit > 0 ? trialBalance.shareholderDebit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}</td>
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">{trialBalance.shareholderCredit > 0 ? trialBalance.shareholderCredit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}</td>
                      <td />
                    </tr>
                  </>
                )}

                <tr className="border-t-2 border-gray-300 bg-gray-50">
                  <td className="px-5 py-3 text-sm font-semibold text-gray-900">Totals</td>
                  <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900 font-mono border-t border-b-2 border-gray-300">
                    {(() => {
                      const obDebit = (tbYear === 2025 || tbYear === 2026) ? openingBalances.reduce((s, b) => s + b.debit_aed, 0) : 0
                      const expDebit = Array.from(trialBalance.expenseMap.values()).reduce((s, v) => s + v.debit, 0)
                      return (obDebit + expDebit + trialBalance.shareholderDebit).toLocaleString('en-US', { minimumFractionDigits: 2 })
                    })()}
                  </td>
                  <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900 font-mono border-t border-b-2 border-gray-300">
                    {(() => {
                      const obCredit = (tbYear === 2025 || tbYear === 2026) ? openingBalances.reduce((s, b) => s + b.credit_aed, 0) : 0
                      const expCredit = Array.from(trialBalance.expenseMap.values()).reduce((s, v) => s + v.credit, 0)
                      return (obCredit + expCredit + trialBalance.incomeCredit + trialBalance.shareholderCredit).toLocaleString('en-US', { minimumFractionDigits: 2 })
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
        </div>
      )}

      {/* ── Sales Exceptions ──────────────────────────────────────────────────── */}
      {tab === 'sales-exceptions' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">
            Sales invoices (non-cancelled) where no matching bank transaction can be found. An invoice is removed from this list once a bank transaction is imported whose notes field contains the invoice number.
          </p>
          {salesExceptions.length === 0 ? (
            <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-10 text-center">
              <p className="text-sm font-medium text-green-700">All sales invoices are matched to a bank transaction.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
              <table className="w-full text-sm min-w-[800px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Invoice #</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Client</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Currency</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Invoice Total</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">AED Equiv</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Issue Date</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Status</th>
                    <th className="px-4 py-3 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {salesExceptions.map(inv => {
                    const total = invoiceTotal(inv)
                    const aed = total * rateToAed(inv.currency, currencyRates)
                    return (
                      <tr key={inv.id} className="hover:bg-amber-50/30 group">
                        <td className="px-4 py-2.5 font-mono text-xs text-gray-700">{inv.invoice_number}</td>
                        <td className="px-4 py-2.5 text-sm text-gray-700">{inv.billed_to_company || inv.billed_to_name || '—'}</td>
                        <td className="px-4 py-2.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">{inv.currency}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-gray-900 whitespace-nowrap">{fmtAmount(inv.currency, total)}</td>
                        <td className="px-4 py-2.5 text-right text-gray-500 whitespace-nowrap text-xs font-mono">
                          {inv.currency === 'AED' ? '—' : fmtAmount('AED', aed)}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-gray-500 whitespace-nowrap">{fmtDate(inv.issue_date)}</td>
                        <td className="px-4 py-2.5">
                          <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', {
                            'bg-blue-50 text-blue-700': inv.status === 'sent',
                            'bg-amber-50 text-amber-700': inv.status === 'partial',
                            'bg-green-50 text-green-700': inv.status === 'received',
                            'bg-gray-100 text-gray-600': inv.status === 'draft' || !inv.status,
                          })}>
                            {inv.status ?? 'draft'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <Link href={`/finance/${inv.id}`} className="opacity-0 group-hover:opacity-100 text-blue-500 hover:text-blue-700 transition-all" title="Open invoice">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
                {salesExceptions.length} unmatched invoice{salesExceptions.length !== 1 ? 's' : ''}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Purchase Exceptions ───────────────────────────────────────────────── */}
      {tab === 'purchase-exceptions' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">
            Purchase invoices with no matching bank transaction. Matching checks: (1) document URL matches, (2) invoice number appears in bank notes/reference/description, or (3) manually linked via "Link payment".
          </p>
          {purchaseExceptions.length === 0 ? (
            <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-10 text-center">
              <p className="text-sm font-medium text-green-700">All purchase invoices are matched to a bank transaction.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
              <table className="w-full text-sm min-w-[1000px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Invoice #</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Supplier</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Currency</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Amount</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">AED Equiv</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Issue Date</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Status</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Note</th>
                    <th className="px-4 py-3 w-32" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {purchaseExceptions.map(pi => {
                    const aed = (pi.gross_amount ?? 0) * rateToAed(pi.currency, currencyRates)
                    const label = [pi.invoice_number, pi.supplier].filter(Boolean).join(' · ')
                    return (
                      <tr key={pi.id} className={cn('hover:bg-amber-50/30 group', !pi.invoice_url && 'bg-orange-50/20')}>
                        <td className="px-4 py-2.5 font-mono text-xs text-gray-700">{pi.invoice_number ?? '—'}</td>
                        <td className="px-4 py-2.5 text-sm text-gray-700">{pi.supplier ?? '—'}</td>
                        <td className="px-4 py-2.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">{pi.currency}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-gray-900 whitespace-nowrap">{fmtAmount(pi.currency, pi.gross_amount)}</td>
                        <td className="px-4 py-2.5 text-right text-gray-500 whitespace-nowrap text-xs font-mono">
                          {pi.currency === 'AED' ? '—' : fmtAmount('AED', aed)}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-gray-500 whitespace-nowrap">{fmtDate(pi.issue_date)}</td>
                        <td className="px-4 py-2.5">
                          <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', {
                            'bg-amber-50 text-amber-700': pi.status === 'pending',
                            'bg-blue-50 text-blue-700': pi.status === 'partial',
                            'bg-green-50 text-green-700': pi.status === 'paid',
                            'bg-gray-100 text-gray-600': !pi.status,
                          })}>
                            {pi.status ?? '—'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-gray-400 italic">{pi.matchNote}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all">
                            <button
                              onClick={() => { setLinkModal({ invoiceId: pi.id, invoiceLabel: label }); setSelectedTxId(null); setLinkSearch('') }}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-gray-900 text-white hover:bg-gray-700 whitespace-nowrap"
                            >
                              <Link2 className="w-3 h-3" /> Link payment
                            </button>
                            <Link href={`/finance/purchase/${pi.id}`} className="text-blue-500 hover:text-blue-700" title="Open invoice">
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
                {purchaseExceptions.length} unmatched invoice{purchaseExceptions.length !== 1 ? 's' : ''}
                {purchaseExceptions.filter(p => !p.invoice_url).length > 0 && (
                  <span className="ml-3 text-orange-600">
                    {purchaseExceptions.filter(p => !p.invoice_url).length} missing document URL
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Large Exceptions ─────────────────────────────────────────────────── */}
      {tab === 'large-exceptions' && (
        <div>
          {/* Controls */}
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
            <p className="text-xs text-gray-400 max-w-lg">
              Bank transactions at or above the thresholds with no linked purchase or sales invoice.
              Own-account transfers and salaries are excluded automatically.
            </p>
            <div className="flex items-center gap-4 shrink-0">
              <div className="flex items-center gap-1.5">
                <label className="text-xs text-gray-500 whitespace-nowrap">AED ≥</label>
                <input
                  type="number" min={0} step={500}
                  value={aedThreshold}
                  onChange={e => setAedThreshold(Number(e.target.value))}
                  className="w-24 text-xs border border-gray-200 rounded-lg px-2 py-1.5 text-right focus:outline-none focus:border-gray-400"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label className="text-xs text-gray-500 whitespace-nowrap">EUR ≥</label>
                <input
                  type="number" min={0} step={250}
                  value={eurThreshold}
                  onChange={e => setEurThreshold(Number(e.target.value))}
                  className="w-24 text-xs border border-gray-200 rounded-lg px-2 py-1.5 text-right focus:outline-none focus:border-gray-400"
                />
              </div>
            </div>
          </div>

          {largeExceptions.debits.length === 0 && largeExceptions.credits.length === 0 ? (
            <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-10 text-center">
              <p className="text-sm font-medium text-green-700">No large unmatched transactions above the thresholds.</p>
            </div>
          ) : (
            <div className="space-y-6">

              {/* Unmatched debits */}
              {largeExceptions.debits.length > 0 && (
                <section>
                  <div className="flex items-center gap-2 mb-2">
                    <h2 className="text-sm font-semibold text-gray-800">Unmatched Debits</h2>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-700">{largeExceptions.debits.length}</span>
                    <span className="text-xs text-gray-400">Outgoing payments with no linked purchase invoice</span>
                  </div>
                  <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
                    <table className="w-full text-sm min-w-[800px]">
                      <thead>
                        <tr className="border-b border-gray-100 bg-gray-50">
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Date</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Description</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Account</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Amount</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">AED Equiv</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Category</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {largeExceptions.debits.map(t => (
                          <tr key={t.id} className="hover:bg-red-50/20 group">
                            <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtDate(t.date)}</td>
                            <td className="px-4 py-2.5 text-sm text-gray-800 max-w-xs">
                              <p className="truncate">{t.description}</p>
                              <p className="text-[10px] text-gray-400 font-mono">{t.reference}</p>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', t.account_type === 'credit_card' ? 'bg-purple-50 text-purple-700' : t.currency === 'EUR' ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-600')}>
                                {t.account_type === 'credit_card' ? 'CC' : t.currency}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold text-red-700 whitespace-nowrap tabular-nums">
                              {t.currency} {t.debit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-2.5 text-right text-xs text-gray-500 whitespace-nowrap tabular-nums">
                              {t.currency === 'AED' ? '—' : t.aed_equivalent != null ? `AED ${Math.abs(t.aed_equivalent).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-gray-500">{t.accounting_category ?? <span className="text-gray-300 italic">Uncategorised</span>}</td>
                            <td className="px-4 py-2.5 text-xs text-gray-400 italic max-w-[180px] truncate">{t.notes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="px-4 py-2 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
                      {largeExceptions.debits.length} transaction{largeExceptions.debits.length !== 1 ? 's' : ''} ·
                      Total AED {largeExceptions.debits.reduce((s, t) => s + Math.abs(t.aed_equivalent ?? t.debit), 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </section>
              )}

              {/* Unmatched credits */}
              {largeExceptions.credits.length > 0 && (
                <section>
                  <div className="flex items-center gap-2 mb-2">
                    <h2 className="text-sm font-semibold text-gray-800">Unmatched Credits</h2>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-700">{largeExceptions.credits.length}</span>
                    <span className="text-xs text-gray-400">Incoming receipts with no linked sales invoice</span>
                  </div>
                  <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
                    <table className="w-full text-sm min-w-[800px]">
                      <thead>
                        <tr className="border-b border-gray-100 bg-gray-50">
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Date</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Description</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Account</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Amount</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">AED Equiv</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Category</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {largeExceptions.credits.map(t => (
                          <tr key={t.id} className="hover:bg-amber-50/20 group">
                            <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtDate(t.date)}</td>
                            <td className="px-4 py-2.5 text-sm text-gray-800 max-w-xs">
                              <p className="truncate">{t.description}</p>
                              <p className="text-[10px] text-gray-400 font-mono">{t.reference}</p>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', t.account_type === 'credit_card' ? 'bg-purple-50 text-purple-700' : t.currency === 'EUR' ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-600')}>
                                {t.account_type === 'credit_card' ? 'CC' : t.currency}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold text-green-700 whitespace-nowrap tabular-nums">
                              {t.currency} {t.credit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-2.5 text-right text-xs text-gray-500 whitespace-nowrap tabular-nums">
                              {t.currency === 'AED' ? '—' : t.aed_equivalent != null ? `AED ${Math.abs(t.aed_equivalent).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-gray-500">{t.accounting_category ?? <span className="text-gray-300 italic">Uncategorised</span>}</td>
                            <td className="px-4 py-2.5 text-xs text-gray-400 italic max-w-[180px] truncate">{t.notes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="px-4 py-2 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
                      {largeExceptions.credits.length} transaction{largeExceptions.credits.length !== 1 ? 's' : ''} ·
                      Total AED {largeExceptions.credits.reduce((s, t) => s + Math.abs(t.aed_equivalent ?? t.credit), 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Reconciliation Report ────────────────────────────────────────────── */}
      {tab === 'recon-report' && (() => {
        const pMatched = purchaseRecon.groups.reduce((s, g) => s + g.entries.length, 0)
        const sMatched = salesRecon.groups.reduce((s, g) => s + g.entries.length, 0)

        function MethodBadge({ method }: { method: 'manual' | 'url' | 'notes' }) {
          const cls = { manual: 'bg-purple-50 text-purple-700', url: 'bg-blue-50 text-blue-700', notes: 'bg-green-50 text-green-700' }
          const lbl = { manual: 'Manual link', url: 'Doc URL match', notes: 'Notes match' }
          return <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0', cls[method])}>{lbl[method]}</span>
        }

        return (
          <div>
            {/* Print styles */}
            <style>{`@media print{.no-print{display:none!important}.print-header{display:block!important}@page{margin:1.5cm}}`}</style>

            {/* Controls */}
            <div className="no-print flex items-start justify-between mb-5">
              <div>
                <p className="text-xs text-gray-400">Live view — computed from current bank and invoice data. Save a snapshot to freeze the state for audit purposes.</p>
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-4">
                <button
                  onClick={() => { setShowSnapshotModal(true); setSnapshotDone(false) }}
                  className="px-3 py-1.5 text-sm font-medium border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700"
                >
                  Save snapshot
                </button>
                <button
                  onClick={exportToExcel}
                  disabled={exporting}
                  className="px-3 py-1.5 text-sm font-medium border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50"
                >
                  {exporting ? 'Exporting…' : 'Export Excel'}
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-sm font-medium bg-gray-900 text-white rounded-lg hover:bg-gray-700"
                >
                  Print / PDF
                </button>
              </div>
            </div>

            {/* Stats */}
            <div className="no-print grid grid-cols-4 gap-3 mb-6">
              {[
                { label: 'Purchase invoices matched', value: pMatched, color: 'text-gray-900' },
                { label: 'Purchase invoices unmatched', value: purchaseRecon.unmatched.length, color: purchaseRecon.unmatched.length > 0 ? 'text-amber-700' : 'text-gray-900' },
                { label: 'Sales invoices matched', value: sMatched, color: 'text-gray-900' },
                { label: 'Sales invoices unmatched', value: salesRecon.unmatched.length, color: salesRecon.unmatched.length > 0 ? 'text-amber-700' : 'text-gray-900' },
              ].map(({ label, value, color }) => (
                <div key={label} className="bg-white border border-gray-200 rounded-xl px-4 py-3">
                  <p className="text-xs text-gray-400 mb-0.5">{label}</p>
                  <p className={cn('text-2xl font-semibold tabular-nums', color)}>{value}</p>
                </div>
              ))}
            </div>

            {/* Print header (hidden on screen) */}
            <div className="hidden print-header mb-6">
              <p className="text-lg font-semibold">MORECREATIVE FZCO — Invoice Reconciliation Schedule</p>
              <p className="text-sm text-gray-500">Generated {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            </div>

            {/* ── Purchase reconciliation ── */}
            <section className="mb-8">
              <div className="flex items-center gap-3 mb-3">
                <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Purchase Invoice Reconciliation</h2>
                <span className="text-xs text-gray-400">{pMatched} matched · {purchaseRecon.unmatched.length} unmatched</span>
              </div>

              {purchaseRecon.groups.length === 0 && purchaseRecon.unmatched.length === 0 ? (
                <p className="text-sm text-gray-400">No purchase invoices found.</p>
              ) : (
                <div className="space-y-2">
                  {purchaseRecon.groups.map(group => (
                    <div key={group.tx.id} className="rounded-xl border border-gray-200 overflow-hidden">
                      <div className="flex items-center justify-between bg-gray-50 px-4 py-2.5 border-b border-gray-200">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-xs text-gray-400 whitespace-nowrap font-mono">{fmtDate(group.tx.date)}</span>
                          <span className="text-sm font-medium text-gray-800 truncate">{group.tx.description}</span>
                          {group.tx.notes && <span className="text-xs text-gray-400 italic truncate hidden sm:block">{group.tx.notes}</span>}
                          <span className={cn('text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0', group.tx.account_type === 'credit_card' ? 'bg-purple-50 text-purple-700' : 'bg-gray-100 text-gray-500')}>
                            {group.tx.account_type === 'credit_card' ? 'Credit Card' : group.tx.currency}
                          </span>
                        </div>
                        <span className="text-sm font-semibold text-red-700 whitespace-nowrap ml-4 tabular-nums">
                          {group.tx.currency} {group.tx.debit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <table className="w-full text-sm">
                        <tbody className="divide-y divide-gray-50">
                          {group.entries.map(({ pi, method }) => (
                            <tr key={pi.id} className="hover:bg-gray-50/50">
                              <td className="px-4 py-2 font-mono text-xs text-gray-500 w-32">{pi.invoice_number ?? '—'}</td>
                              <td className="px-4 py-2 text-gray-700">{pi.supplier ?? '—'}</td>
                              <td className="px-4 py-2 text-right font-medium text-gray-900 whitespace-nowrap tabular-nums">
                                {fmtAmount(pi.currency, pi.gross_amount)}
                              </td>
                              <td className="px-4 py-2 text-xs text-gray-400 whitespace-nowrap">{fmtDate(pi.issue_date)}</td>
                              <td className="px-4 py-2 text-right">
                                <MethodBadge method={method} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}

                  {purchaseRecon.unmatched.length > 0 && (
                    <div className="rounded-xl border border-amber-200 overflow-hidden">
                      <div className="bg-amber-50 px-4 py-2.5 border-b border-amber-200">
                        <span className="text-sm font-semibold text-amber-800">Unmatched Purchase Invoices ({purchaseRecon.unmatched.length})</span>
                        <span className="ml-2 text-xs text-amber-600">No corresponding bank transaction found</span>
                      </div>
                      <table className="w-full text-sm">
                        <tbody className="divide-y divide-amber-50">
                          {purchaseRecon.unmatched.map(pi => (
                            <tr key={pi.id} className="hover:bg-amber-50/30">
                              <td className="px-4 py-2 font-mono text-xs text-gray-500 w-32">{pi.invoice_number ?? '—'}</td>
                              <td className="px-4 py-2 text-gray-700">{pi.supplier ?? '—'}</td>
                              <td className="px-4 py-2 text-right font-medium text-gray-900 whitespace-nowrap tabular-nums">{fmtAmount(pi.currency, pi.gross_amount)}</td>
                              <td className="px-4 py-2 text-xs text-gray-400 whitespace-nowrap">{fmtDate(pi.issue_date)}</td>
                              <td className="px-4 py-2 text-right">
                                <span className={cn('px-2 py-0.5 rounded-full text-[10px] font-medium', {
                                  'bg-amber-50 text-amber-700': pi.status === 'pending',
                                  'bg-blue-50 text-blue-700': pi.status === 'partial',
                                  'bg-green-50 text-green-700': pi.status === 'paid',
                                  'bg-gray-100 text-gray-600': !pi.status,
                                })}>{pi.status ?? '—'}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* ── Sales reconciliation ── */}
            <section>
              <div className="flex items-center gap-3 mb-3">
                <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Sales Invoice Reconciliation</h2>
                <span className="text-xs text-gray-400">{sMatched} matched · {salesRecon.unmatched.length} unmatched</span>
              </div>

              {salesRecon.groups.length === 0 && salesRecon.unmatched.length === 0 ? (
                <p className="text-sm text-gray-400">No sales invoices found.</p>
              ) : (
                <div className="space-y-2">
                  {salesRecon.groups.map(group => (
                    <div key={group.tx.id} className="rounded-xl border border-gray-200 overflow-hidden">
                      <div className="flex items-center justify-between bg-gray-50 px-4 py-2.5 border-b border-gray-200">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-xs text-gray-400 whitespace-nowrap font-mono">{fmtDate(group.tx.date)}</span>
                          <span className="text-sm font-medium text-gray-800 truncate">{group.tx.description}</span>
                          {group.tx.notes && <span className="text-xs text-gray-400 italic truncate hidden sm:block">{group.tx.notes}</span>}
                        </div>
                        <span className="text-sm font-semibold text-green-700 whitespace-nowrap ml-4 tabular-nums">
                          {group.tx.currency} {group.tx.credit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <table className="w-full text-sm">
                        <tbody className="divide-y divide-gray-50">
                          {group.entries.map(({ inv }) => {
                            const total = invoiceTotal(inv)
                            return (
                              <tr key={inv.id} className="hover:bg-gray-50/50">
                                <td className="px-4 py-2 font-mono text-xs text-gray-500 w-32">{inv.invoice_number}</td>
                                <td className="px-4 py-2 text-gray-700">{inv.billed_to_company || inv.billed_to_name || '—'}</td>
                                <td className="px-4 py-2 text-right font-medium text-gray-900 whitespace-nowrap tabular-nums">
                                  {fmtAmount(inv.currency, total)}
                                </td>
                                <td className="px-4 py-2 text-xs text-gray-400 whitespace-nowrap">{fmtDate(inv.issue_date)}</td>
                                <td className="px-4 py-2 text-right">
                                  <MethodBadge method="notes" />
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  ))}

                  {salesRecon.unmatched.length > 0 && (
                    <div className="rounded-xl border border-amber-200 overflow-hidden">
                      <div className="bg-amber-50 px-4 py-2.5 border-b border-amber-200">
                        <span className="text-sm font-semibold text-amber-800">Unmatched Sales Invoices ({salesRecon.unmatched.length})</span>
                        <span className="ml-2 text-xs text-amber-600">No bank receipt found containing this invoice number</span>
                      </div>
                      <table className="w-full text-sm">
                        <tbody className="divide-y divide-amber-50">
                          {salesRecon.unmatched.map(inv => {
                            const total = invoiceTotal(inv)
                            return (
                              <tr key={inv.id} className="hover:bg-amber-50/30">
                                <td className="px-4 py-2 font-mono text-xs text-gray-500 w-32">{inv.invoice_number}</td>
                                <td className="px-4 py-2 text-gray-700">{inv.billed_to_company || inv.billed_to_name || '—'}</td>
                                <td className="px-4 py-2 text-right font-medium text-gray-900 whitespace-nowrap tabular-nums">{fmtAmount(inv.currency, total)}</td>
                                <td className="px-4 py-2 text-xs text-gray-400 whitespace-nowrap">{fmtDate(inv.issue_date)}</td>
                                <td className="px-4 py-2 text-right">
                                  <span className={cn('px-2 py-0.5 rounded-full text-[10px] font-medium', {
                                    'bg-blue-50 text-blue-700': inv.status === 'sent',
                                    'bg-amber-50 text-amber-700': inv.status === 'partial',
                                    'bg-green-50 text-green-700': inv.status === 'received',
                                    'bg-gray-100 text-gray-600': inv.status === 'draft' || !inv.status,
                                  })}>{inv.status ?? 'draft'}</span>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )
      })()}

      {/* ── Snapshot modal ────────────────────────────────────────────────────── */}
      {showSnapshotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setShowSnapshotModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
            {snapshotDone ? (
              <div className="text-center py-2">
                <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-3">
                  <Check className="w-5 h-5 text-green-600" />
                </div>
                <p className="text-sm font-medium text-gray-900">Snapshot saved</p>
                <p className="text-xs text-gray-400 mt-1">The reconciliation state has been frozen and stored.</p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <p className="text-sm font-semibold text-gray-900">Save reconciliation snapshot</p>
                    <p className="text-xs text-gray-400 mt-0.5">Freezes the current match state for audit purposes.</p>
                  </div>
                  <button onClick={() => setShowSnapshotModal(false)} className="text-gray-400 hover:text-gray-600 ml-3">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <label className="block text-xs font-medium text-gray-600 mb-1.5">Label</label>
                <input
                  autoFocus
                  type="text"
                  value={snapshotLabel}
                  onChange={e => setSnapshotLabel(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && saveSnapshot()}
                  placeholder={`Reconciliation ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-400 mb-4"
                />
                <div className="bg-gray-50 rounded-lg px-3 py-2 text-xs text-gray-500 mb-4 space-y-0.5">
                  <p>{purchaseRecon.groups.reduce((s, g) => s + g.entries.length, 0)} purchase invoices matched · {purchaseRecon.unmatched.length} unmatched</p>
                  <p>{salesRecon.groups.reduce((s, g) => s + g.entries.length, 0)} sales invoices matched · {salesRecon.unmatched.length} unmatched</p>
                </div>
                <div className="flex gap-2 justify-end">
                  <button onClick={() => setShowSnapshotModal(false)} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700">Cancel</button>
                  <button onClick={saveSnapshot} disabled={snapshotSaving} className="px-4 py-2 text-sm font-medium bg-gray-900 text-white rounded-lg hover:bg-gray-700 disabled:opacity-50">
                    {snapshotSaving ? 'Saving…' : 'Save snapshot'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Link Payment Modal ────────────────────────────────────────────────── */}
      {linkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setLinkModal(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl flex flex-col max-h-[80vh]" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-start justify-between px-5 pt-5 pb-4 border-b border-gray-100">
              <div>
                <p className="text-sm font-semibold text-gray-900">Link bank payment</p>
                <p className="text-xs text-gray-500 mt-0.5 font-mono">{linkModal.invoiceLabel}</p>
              </div>
              <button onClick={() => setLinkModal(null)} className="text-gray-400 hover:text-gray-600 ml-4 mt-0.5">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search */}
            <div className="px-5 py-3 border-b border-gray-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                <input
                  autoFocus
                  type="text"
                  placeholder="Search by description, amount or date…"
                  value={linkSearch}
                  onChange={e => setLinkSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:border-gray-400"
                />
              </div>
            </div>

            {/* Transaction list */}
            <div className="overflow-y-auto flex-1 divide-y divide-gray-50">
              {modalTxs.length === 0 ? (
                <p className="px-5 py-6 text-sm text-gray-400 text-center">No matching transactions found.</p>
              ) : modalTxs.map(t => (
                <button
                  key={t.id}
                  onClick={() => setSelectedTxId(t.id === selectedTxId ? null : t.id)}
                  className={cn(
                    'w-full text-left px-5 py-3 transition-colors flex items-center justify-between gap-4',
                    selectedTxId === t.id ? 'bg-gray-900 text-white' : 'hover:bg-gray-50'
                  )}
                >
                  <div className="min-w-0">
                    <p className={cn('text-sm font-medium truncate', selectedTxId === t.id ? 'text-white' : 'text-gray-800')}>{t.description}</p>
                    <p className={cn('text-xs mt-0.5', selectedTxId === t.id ? 'text-gray-300' : 'text-gray-400')}>
                      {fmtDate(t.date)}
                      {t.notes && <span className="ml-2 italic">{t.notes}</span>}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={cn('text-sm font-semibold tabular-nums', selectedTxId === t.id ? 'text-white' : 'text-red-700')}>
                      {t.currency} {t.debit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </p>
                    <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded', selectedTxId === t.id ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500')}>
                      {t.account_type === 'credit_card' ? 'CC' : t.currency}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Footer */}
            <div className="px-5 py-4 border-t border-gray-100 flex items-center justify-between">
              <p className="text-xs text-gray-400">
                {selectedTxId ? '1 transaction selected' : 'Select a bank transaction above'}
              </p>
              <div className="flex gap-2">
                <button onClick={() => setLinkModal(null)} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700">
                  Cancel
                </button>
                <button
                  onClick={linkPayment}
                  disabled={!selectedTxId || linkSaving}
                  className="px-4 py-2 text-sm font-medium bg-gray-900 text-white rounded-lg hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  {linkSaving ? 'Saving…' : 'Link & clear exception'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
