'use client'

import React, { useState, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronUp, ChevronDown, Pencil, X, Check, ExternalLink } from 'lucide-react'
import { BankTransaction, BankOpeningBalance, MonthlyFxRate, BankAccountingCategory } from '@/lib/supabase/types'
import { cn } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'

// ── Types ────────────────────────────────────────────────────────────────────

type Tab = 'expenses' | 'income' | 'shareholder' | 'monthly-pl' | 'trial-balance' | 'sales-exceptions' | 'purchase-exceptions'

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

type Props = {
  transactions: BankTransaction[]
  openingBalances: BankOpeningBalance[]
  fxRates: MonthlyFxRate[]
  categories: BankAccountingCategory[]
  invoices: SalesInvoice[]
  currencyRates: CurrencyRate[]
  purchaseInvoices: PurchaseInvoice[]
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

export function AccountantClient({ transactions: initialTransactions, openingBalances: initialOpeningBalances, fxRates, categories, invoices, currencyRates, purchaseInvoices, initialTab }: Props) {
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
  }, [purchaseInvoices, transactions])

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
            Purchase invoices with no matching bank transaction (including credit card). Matching checks: (1) document URL on the bank transaction matches the invoice URL, or (2) invoice number appears in the bank transaction notes, reference, or description.
          </p>
          {purchaseExceptions.length === 0 ? (
            <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-10 text-center">
              <p className="text-sm font-medium text-green-700">All purchase invoices are matched to a bank transaction.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
              <table className="w-full text-sm min-w-[900px]">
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
                    <th className="px-4 py-3 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {purchaseExceptions.map(pi => {
                    const aed = (pi.gross_amount ?? 0) * rateToAed(pi.currency, currencyRates)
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
                          <Link href={`/finance/purchase/${pi.id}`} className="opacity-0 group-hover:opacity-100 text-blue-500 hover:text-blue-700 transition-all" title="Open invoice">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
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
    </div>
  )
}
