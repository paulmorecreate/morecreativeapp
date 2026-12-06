'use client'

import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Upload, CheckCircle, AlertCircle, ChevronUp, ChevronDown, Pencil, X, Check, Trash2, Sparkles, ExternalLink, Download } from 'lucide-react'
import { BankTransaction, BankOpeningBalance, MonthlyFxRate, BankCategorisationRule, BankAccountingCategory } from '@/lib/supabase/types'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

// ── Constants ────────────────────────────────────────────────────────────────

const ACCOUNTING_CATEGORIES = [
  'Advertising/Marketing',
  'Bank charges',
  'Client receipts - review invoice',
  'Events / production',
  'Hotels / accommodation',
  'Licences & Government Fees',
  'Marketing / PR',
  'Other',
  'Own-account transfer',
  'Professional / consultancy fees',
  'Salaries and wages',
  'Salary advance / receivable',
  'Share Capital',
  "Shareholder's Current Account",
  'Shareholder/Director Personal Expenses',
  'Talent / model fees',
  'Travel',
  'Uncategorised expense',
  'Uncategorised receipt',
]

const TRANSACTION_TYPES = [
  'Expense',
  'Expense / payment - review',
  'Income / receipt',
  'Own-account transfer',
  'Receipt - review',
  'Shareholder / director payment',
  'Shareholder funding',
  'Review Required',
]

const DOCUMENT_STATUSES = ['Available', 'Missing', 'Not Required', 'Review Required']

const DOCUMENT_REQUIRED_OPTIONS = [
  'Bank statement',
  'Invoice / explanation',
  'Supplier invoice / receipt / contract',
  'Sales invoice / contract',
  'WPS / payroll support',
  'Not Required',
]

const CC_LIMIT_AED = 25000

// Categories that flow through P&L as expenses (debits in trial balance)
const EXPENSE_CATEGORIES = new Set([
  'Advertising/Marketing',
  'Bank charges',
  'Events / production',
  'Hotels / accommodation',
  'Licences & Government Fees',
  'Marketing / PR',
  'Professional / consultancy fees',
  'Salaries and wages',
  'Talent / model fees',
  'Travel',
  'Other',
  'Uncategorised expense',
])

const INCOME_CATEGORIES = new Set([
  'Client receipts - review invoice',
  'Uncategorised receipt',
])

const SHAREHOLDER_CATEGORIES = new Set([
  "Shareholder's Current Account",
  'Shareholder/Director Personal Expenses',
  'Shareholder funding',
  'Salary advance / receivable',
])

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmtAed(n: number, signed = false) {
  const prefix = signed && n > 0 ? '+' : ''
  return `${prefix}AED ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(s: string | null) {
  if (!s) return '—'
  return new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function shortDesc(s: string, max = 60) {
  return s.length > max ? s.slice(0, max) + '…' : s
}

// ── Types ────────────────────────────────────────────────────────────────────

type Tab = 'upload' | 'aed' | 'eur' | 'credit-card' | 'expenses' | 'income' | 'shareholder' | 'monthly-pl' | 'trial-balance'

type SortDir = 'asc' | 'desc'

type RememberPrompt = {
  txId: string
  description: string
  suggestedPattern: string
  category: string
  transactionType: string | null
}

const KNOWN_PREFIXES = [
  'Visa Purchase',
  'Inward Remittance',
  'IPP TRANSFER',
  'Online International Money Transfer',
  'Online Local Fund Transfer',
  'Acct to Acct transfer',
  'Value Added Tax',
  'Funds Transfer Charges',
  'Corr.Bank.Charges',
  'WPS SIF POSTING',
  'Salary',
]

function suggestPattern(description: string): string {
  for (const prefix of KNOWN_PREFIXES) {
    if (description.toLowerCase().startsWith(prefix.toLowerCase())) return prefix
  }
  // First meaningful chunk — up to 40 chars, trim at last word boundary
  const chunk = description.trim().slice(0, 40)
  const lastSpace = chunk.lastIndexOf(' ')
  return lastSpace > 8 ? chunk.slice(0, lastSpace) : chunk
}

type Props = {
  transactions: BankTransaction[]
  openingBalances: BankOpeningBalance[]
  fxRates: MonthlyFxRate[]
  rules: BankCategorisationRule[]
  categories: BankAccountingCategory[]
  initialTab: Tab
}

// ── Inline cell editor ───────────────────────────────────────────────────────

function SelectCell({ value, options, onChange, placeholder }: {
  value: string | null
  options: string[]
  onChange: (v: string | null) => void
  placeholder?: string
}) {
  const [editing, setEditing] = useState(false)

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="text-left w-full group/cell flex items-center gap-1"
      >
        <span className={cn('text-xs', value ? 'text-gray-700' : 'text-gray-300')}>
          {value ?? placeholder ?? '—'}
        </span>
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
      <button onClick={() => setEditing(false)} className="text-gray-400 hover:text-gray-600">
        <X className="w-3 h-3" />
      </button>
    </div>
  )
}

function TextCell({ value, onChange, placeholder }: {
  value: string | null
  onChange: (v: string | null) => void
  placeholder?: string
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')

  function save() {
    onChange(draft.trim() || null)
    setEditing(false)
  }

  if (!editing) {
    return (
      <button
        onClick={() => { setDraft(value ?? ''); setEditing(true) }}
        className="text-left w-full group/cell flex items-center gap-1"
      >
        <span className={cn('text-xs', value ? 'text-gray-700' : 'text-gray-300')}>
          {value ? shortDesc(value, 40) : (placeholder ?? '—')}
        </span>
        <Pencil className="w-2.5 h-2.5 text-gray-300 opacity-0 group-hover/cell:opacity-100 shrink-0" />
      </button>
    )
  }

  return (
    <div className="flex items-center gap-1">
      <input
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false) }}
        className="text-xs border border-gray-300 rounded px-1.5 py-1 focus:outline-none focus:border-gray-500 w-40"
      />
      <button onClick={save} className="text-green-600 hover:text-green-700"><Check className="w-3 h-3" /></button>
      <button onClick={() => setEditing(false)} className="text-gray-400 hover:text-gray-600"><X className="w-3 h-3" /></button>
    </div>
  )
}

// ── Main component ───────────────────────────────────────────────────────────

export function BankingClient({ transactions: initialTransactions, openingBalances: initialOpeningBalances, fxRates: initialFxRates, rules: initialRules, categories: initialCategories, initialTab }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [transactions, setTransactions] = useState<BankTransaction[]>(initialTransactions)
  const [openingBalances, setOpeningBalances] = useState<BankOpeningBalance[]>(initialOpeningBalances)
  const [fxRates, setFxRates] = useState<MonthlyFxRate[]>(initialFxRates)
  const [rules, setRules] = useState<BankCategorisationRule[]>(initialRules)
  const [categories, setCategories] = useState<BankAccountingCategory[]>(initialCategories)
  const [newCatName, setNewCatName] = useState('')
  const [newCatType, setNewCatType] = useState<BankAccountingCategory['ledger_type']>('expense')
  const [catSaving, setCatSaving] = useState(false)
  const [newFxYear, setNewFxYear] = useState(() => new Date().getFullYear())
  const [newFxMonth, setNewFxMonth] = useState(() => new Date().getMonth() + 1)
  const [newFxRate, setNewFxRate] = useState('')
  const [fxSaving, setFxSaving] = useState(false)
  const [editingFxId, setEditingFxId] = useState<string | null>(null)
  const [editingFxRate, setEditingFxRate] = useState('')
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null)
  const [tbYear, setTbYear] = useState(new Date().getFullYear())
  const [plYear, setPlYear] = useState(new Date().getFullYear())
  const [rememberPrompt, setRememberPrompt] = useState<RememberPrompt | null>(null)
  const [rememberPattern, setRememberPattern] = useState('')
  const [ruleSaving, setRuleSaving] = useState(false)
  const [newRulePattern, setNewRulePattern] = useState('')
  const [newRuleCategory, setNewRuleCategory] = useState('')
  const [newRuleType, setNewRuleType] = useState('')
  const [newRuleSaving, setNewRuleSaving] = useState(false)

  // Upload state
  const [exporting, setExporting] = useState(false)
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set())
  const [bulkCategory, setBulkCategory] = useState('')
  const [bulkApplying, setBulkApplying] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState<Record<string, unknown> | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [uploadAccountType, setUploadAccountType] = useState<'bank' | 'credit_card'>('bank')
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Transactions filter/sort state
  const [txSearchInput, setTxSearchInput] = useState('')
  const [txSearch, setTxSearch] = useState('')
  const [txAccount, setTxAccount] = useState<'all' | string>('all')
  const [txCategories, setTxCategories] = useState<string[]>([])
  const [txCategoryOpen, setTxCategoryOpen] = useState(false)
  const [txDocStatus, setTxDocStatus] = useState('all')
  const [txNeedsReview, setTxNeedsReview] = useState(false)
  const [txMissingDoc, setTxMissingDoc] = useState(false)
  const [txSortCol, setTxSortCol] = useState<'date' | 'description' | 'credit' | 'debit' | 'balance' | 'aed_balance' | 'amount' | 'category' | 'doc_status' | 'notes'>('date')
  const [txSortDir, setTxSortDir] = useState<SortDir>('desc')

  useEffect(() => {
    const t = setTimeout(() => setTxSearch(txSearchInput), 300)
    return () => clearTimeout(t)
  }, [txSearchInput])

  // Opening balance edit state
  const [editingOb, setEditingOb] = useState<BankOpeningBalance | null>(null)
  const [obDraft, setObDraft] = useState({ debit_aed: '', credit_aed: '' })
  const [obSaving, setObSaving] = useState(false)

  // Derived from DB categories — replaces hardcoded constants
  const categoryNames = useMemo(() => categories.map(c => c.name), [categories])
  const expenseCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'expense').map(c => c.name)), [categories])
  const incomeCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'income').map(c => c.name)), [categories])
  const shareholderCategorySet = useMemo(() => new Set(categories.filter(c => c.ledger_type === 'shareholder').map(c => c.name)), [categories])

  function switchTab(t: Tab) {
    setTab(t)
    setSelectedTxIds(new Set())
    router.replace(`/banking?tab=${t}`)
  }

  // ── Upload handler ─────────────────────────────────────────────────────────

  async function handleUpload(file: File) {
    const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf'
    const isXlsx = file.name.endsWith('.xlsx') || file.name.endsWith('.xls')
    if (!isPdf && !isXlsx) {
      setUploadError('Please upload an .xlsx, .xls, or .pdf file.')
      return
    }
    if (isPdf) setUploadAccountType('credit_card')
    setUploading(true)
    setUploadResult(null)
    setUploadError(null)

    const fd = new FormData()
    fd.append('file', file)
    fd.append('account_type', uploadAccountType)

    try {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/api/banking/import', {
        method: 'POST',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
        body: fd,
      })
      const json = await res.json()
      if (!res.ok) {
        setUploadError(json.error ?? 'Import failed')
      } else {
        setUploadResult(json)
        // Refresh transactions list
        const { data } = await supabase
          .from('bank_transactions')
          .select('*')
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
        if (data) setTransactions(data)
      }
    } catch {
      setUploadError('Upload failed — please try again.')
    } finally {
      setUploading(false)
    }
  }

  // ── Inline transaction update ──────────────────────────────────────────────

  const updateTransaction = useCallback(async (id: string, patch: Partial<BankTransaction>, prevCategory?: string | null) => {
    setTransactions(prev => prev.map(t => t.id === id ? { ...t, ...patch } : t))
    const supabase = createClient()
    await supabase.from('bank_transactions').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)

    // Offer "Remember this?" only when setting a category on a previously-uncategorised row
    if (patch.accounting_category && !prevCategory) {
      const tx = transactions.find(t => t.id === id)
      if (!tx) return
      const suggested = suggestPattern(tx.description)
      // Don't prompt if a rule already covers this pattern
      const alreadyCovered = rules.some(r => tx.description.toLowerCase().includes(r.pattern.toLowerCase()))
      if (!alreadyCovered) {
        setRememberPrompt({
          txId: id,
          description: tx.description,
          suggestedPattern: suggested,
          category: patch.accounting_category,
          transactionType: patch.transaction_type ?? tx.transaction_type ?? null,
        })
        setRememberPattern(suggested)
      }
    }
  }, [transactions, rules])

  // ── Computed views ─────────────────────────────────────────────────────────

  const accounts = useMemo(() => {
    const s = new Set(transactions.map(t => t.account_number))
    return Array.from(s).sort()
  }, [transactions])

  const aedAccounts = useMemo(() => [...new Set(transactions.filter(t => t.currency === 'AED' && t.account_type !== 'credit_card').map(t => t.account_number))].sort(), [transactions])
  const eurAccounts = useMemo(() => [...new Set(transactions.filter(t => t.currency === 'EUR' && t.account_type !== 'credit_card').map(t => t.account_number))].sort(), [transactions])
  const ccAccounts = useMemo(() => [...new Set(transactions.filter(t => t.account_type === 'credit_card').map(t => t.account_number))].sort(), [transactions])

  const aedNeedsReviewCount = useMemo(() => transactions.filter(t => t.currency === 'AED' && t.account_type !== 'credit_card' && !t.accounting_category).length, [transactions])

  // Months that have EUR transactions but no proper FX rate (rate=1 means missing)
  const eurMissingRateMonths = useMemo(() => {
    const monthsWithBadRate = new Map<string, { year: number; month: number; count: number }>()
    for (const t of transactions) {
      if (t.currency !== 'EUR') continue
      if (t.fx_rate_to_aed !== 1) continue
      const key = `${t.date.slice(0, 7)}`
      const year = Number(t.date.slice(0, 4))
      const month = Number(t.date.slice(5, 7))
      const existing = monthsWithBadRate.get(key)
      monthsWithBadRate.set(key, { year, month, count: (existing?.count ?? 0) + 1 })
    }
    return Array.from(monthsWithBadRate.values()).sort((a, b) => a.year !== b.year ? a.year - b.year : a.month - b.month)
  }, [transactions])
  const eurNeedsReviewCount = useMemo(() => transactions.filter(t => t.currency === 'EUR' && t.account_type !== 'credit_card' && !t.accounting_category).length, [transactions])
  const ccNeedsReviewCount = useMemo(() => transactions.filter(t => t.account_type === 'credit_card' && !t.accounting_category).length, [transactions])
  const aedMissingDocCount = useMemo(() => transactions.filter(t => t.currency === 'AED' && t.account_type !== 'credit_card' && t.accounting_category && t.document_status === 'Missing').length, [transactions])
  const eurMissingDocCount = useMemo(() => transactions.filter(t => t.currency === 'EUR' && t.account_type !== 'credit_card' && t.accounting_category && t.document_status === 'Missing').length, [transactions])
  const ccMissingDocCount = useMemo(() => transactions.filter(t => t.account_type === 'credit_card' && t.accounting_category && t.document_status === 'Missing').length, [transactions])
  const needsReviewCount = aedNeedsReviewCount + eurNeedsReviewCount + ccNeedsReviewCount

  // Running AED equivalent balance for EUR transactions (sorted oldest→newest)
  const eurRunningAedMap = useMemo(() => {
    const eurOb = openingBalances.find(b => b.account_name.toLowerCase().includes('eur'))
    let running = eurOb ? (eurOb.credit_aed - eurOb.debit_aed) : 0
    const sorted = transactions
      .filter(t => t.currency === 'EUR')
      .sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at))
    const map = new Map<string, number>()
    for (const t of sorted) {
      running += (t.aed_equivalent ?? 0)
      map.set(t.id, running)
    }
    return map
  }, [transactions, openingBalances])

  function sortTx(list: BankTransaction[]) {
    return [...list].sort((a, b) => {
      let cmp = 0
      if (txSortCol === 'date') {
        cmp = a.date.localeCompare(b.date)
        if (cmp === 0) cmp = a.created_at.localeCompare(b.created_at)
        if (cmp === 0) cmp = (a.sort_order ?? 0) - (b.sort_order ?? 0)
      } else if (txSortCol === 'description') {
        cmp = a.description.localeCompare(b.description)
      } else if (txSortCol === 'credit') {
        cmp = a.credit - b.credit
      } else if (txSortCol === 'debit') {
        cmp = a.debit - b.debit
      } else if (txSortCol === 'balance') {
        cmp = (a.balance ?? 0) - (b.balance ?? 0)
      } else if (txSortCol === 'aed_balance') {
        cmp = ((a.balance ?? 0) * a.fx_rate_to_aed) - ((b.balance ?? 0) * b.fx_rate_to_aed)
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

  function filterTx(list: BankTransaction[]) {
    return list.filter(t => {
      if (txNeedsReview && t.accounting_category) return false
      if (txMissingDoc && t.document_status !== 'Missing') return false
      if (txAccount !== 'all' && t.account_number !== txAccount) return false
      if (txCategories.length > 0 && !txCategories.includes(t.accounting_category ?? '')) return false
      if (txDocStatus !== 'all' && t.document_status !== txDocStatus) return false
      if (txSearch) {
        const q = txSearch.toLowerCase()
        if (!t.description.toLowerCase().includes(q) && !t.reference.toLowerCase().includes(q) && !(t.notes ?? '').toLowerCase().includes(q)) return false
      }
      return true
    })
  }

  const aedTxFiltered = useMemo(() => sortTx(filterTx(transactions.filter(t => t.currency === 'AED' && t.account_type !== 'credit_card'))), [transactions, txSearch, txAccount, txCategories, txDocStatus, txNeedsReview, txMissingDoc, txSortCol, txSortDir])
  const eurTxFiltered = useMemo(() => sortTx(filterTx(transactions.filter(t => t.currency === 'EUR' && t.account_type !== 'credit_card'))), [transactions, txSearch, txAccount, txCategories, txDocStatus, txNeedsReview, txMissingDoc, txSortCol, txSortDir])
  const ccTxFiltered = useMemo(() => sortTx(filterTx(transactions.filter(t => t.account_type === 'credit_card'))), [transactions, txSearch, txAccount, txCategories, txDocStatus, txNeedsReview, txMissingDoc, txSortCol, txSortDir])
  const expenseTx = useMemo(() => sortTx(transactions.filter(t => t.debit > 0 && t.accounting_category !== 'Own-account transfer' && !shareholderCategorySet.has(t.accounting_category ?? ''))), [transactions, txSortCol, txSortDir, shareholderCategorySet])
  const incomeTx = useMemo(() => sortTx(transactions.filter(t => t.credit > 0 && t.accounting_category !== 'Own-account transfer' && !shareholderCategorySet.has(t.accounting_category ?? ''))), [transactions, txSortCol, txSortDir, shareholderCategorySet])
  const shareholderTx = useMemo(() => sortTx(transactions.filter(t => shareholderCategorySet.has(t.accounting_category ?? ''))), [transactions, txSortCol, txSortDir, shareholderCategorySet])

  // Trial balance computation
  const trialBalance = useMemo(() => {
    // Group movements by accounting_category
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
    return sorted.map(row => {
      cumulative += row.net
      return { ...row, cumulative }
    }).reverse()
  }, [transactions, shareholderCategorySet, plYear])

  function toggleSort(col: typeof txSortCol) {
    if (txSortCol === col) setTxSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setTxSortCol(col); setTxSortDir('desc') }
  }

  function SortIcon({ col }: { col: typeof txSortCol }) {
    if (txSortCol !== col) return null
    return txSortDir === 'asc' ? <ChevronUp className="w-3 h-3 inline ml-0.5" /> : <ChevronDown className="w-3 h-3 inline ml-0.5" />
  }

  // ── Opening balance edit ───────────────────────────────────────────────────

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

  // ── Save rule + apply to existing ─────────────────────────────────────────

  async function handleSaveRule() {
    if (!rememberPrompt || !rememberPattern.trim()) return
    setRuleSaving(true)
    const supabase = createClient()
    const newRule = {
      pattern: rememberPattern.trim(),
      accounting_category: rememberPrompt.category,
      transaction_type: rememberPrompt.transactionType ?? null,
      document_required: null as string | null,
    }
    const { data } = await supabase
      .from('bank_categorisation_rules')
      .upsert(newRule, { onConflict: 'pattern', ignoreDuplicates: false })
      .select()
      .single()
    if (data) setRules(prev => [data as BankCategorisationRule, ...prev.filter(r => r.pattern !== data.pattern)])

    // Apply to all other uncategorised transactions that match the pattern
    const lower = rememberPattern.trim().toLowerCase()
    const toUpdate = transactions.filter(t => !t.accounting_category && t.id !== rememberPrompt.txId && t.description.toLowerCase().includes(lower))
    if (toUpdate.length > 0) {
      const ids = toUpdate.map(t => t.id)
      const patch = { accounting_category: newRule.accounting_category, transaction_type: newRule.transaction_type, updated_at: new Date().toISOString() }
      await supabase.from('bank_transactions').update(patch).in('id', ids)
      setTransactions(prev => prev.map(t => ids.includes(t.id) ? { ...t, ...patch } : t))
    }

    setRuleSaving(false)
    setRememberPrompt(null)
  }

  async function handleDeleteRule(id: string) {
    const supabase = createClient()
    await supabase.from('bank_categorisation_rules').delete().eq('id', id)
    setRules(prev => prev.filter(r => r.id !== id))
  }

  async function handleAddRule() {
    const pattern = newRulePattern.trim()
    const category = newRuleCategory.trim()
    if (!pattern || !category) return
    setNewRuleSaving(true)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('bank_categorisation_rules')
      .upsert(
        { pattern, accounting_category: category, transaction_type: newRuleType || null, document_required: null },
        { onConflict: 'pattern', ignoreDuplicates: false }
      )
      .select()
      .single()
    setNewRuleSaving(false)
    if (!error && data) {
      setRules(prev => [data as BankCategorisationRule, ...prev.filter(r => r.pattern !== pattern)])
      setNewRulePattern('')
      setNewRuleCategory('')
      setNewRuleType('')
    }
  }

  async function handleAddCategory() {
    const name = newCatName.trim()
    if (!name) return
    if (categories.some(c => c.name.toLowerCase() === name.toLowerCase())) return
    setCatSaving(true)
    const supabase = createClient()
    const sortOrder = categories.length > 0 ? Math.max(...categories.map(c => c.sort_order)) + 1 : 1
    const { data, error } = await supabase
      .from('bank_accounting_categories')
      .insert({ name, ledger_type: newCatType, sort_order: sortOrder })
      .select()
      .single()
    setCatSaving(false)
    if (!error && data) {
      setCategories(prev => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)))
      setNewCatName('')
    }
  }

  async function handleDeleteCategory(id: string) {
    const supabase = createClient()
    await supabase.from('bank_accounting_categories').delete().eq('id', id)
    setCategories(prev => prev.filter(c => c.id !== id))
  }

  async function handleAddFxRate() {
    const rate = parseFloat(newFxRate)
    if (!rate || rate <= 0) return
    if (fxRates.some(r => r.year === newFxYear && r.month === newFxMonth && r.currency === 'EUR')) return
    setFxSaving(true)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('monthly_fx_rates')
      .insert({ year: newFxYear, month: newFxMonth, currency: 'EUR', rate_to_aed: rate })
      .select()
      .single()
    setFxSaving(false)
    if (!error && data) {
      setFxRates(prev => [...prev, data as MonthlyFxRate].sort((a, b) => a.year !== b.year ? a.year - b.year : a.month - b.month))
      setNewFxRate('')
      // Auto-advance to next month for fast entry
      if (newFxMonth === 12) { setNewFxMonth(1); setNewFxYear(y => y + 1) }
      else setNewFxMonth(m => m + 1)
    }
  }

  async function handleDeleteFxRate(id: string) {
    const supabase = createClient()
    await supabase.from('monthly_fx_rates').delete().eq('id', id)
    setFxRates(prev => prev.filter(r => r.id !== id))
  }

  async function handleUpdateFxRate(id: string) {
    const rate = parseFloat(editingFxRate)
    if (!rate || rate <= 0) return
    const supabase = createClient()
    await supabase.from('monthly_fx_rates').update({ rate_to_aed: rate }).eq('id', id)
    setFxRates(prev => prev.map(r => r.id === id ? { ...r, rate_to_aed: rate } : r))
    setEditingFxId(null)
    setEditingFxRate('')
  }

  // ── Transaction table ──────────────────────────────────────────────────────

  function TxTable({ rows, showFilters = false, showBalance = false, balanceCurrency = 'AED', showAedBalance = false, availableAccounts, needsReview, missingDoc, showAedEquiv = true, showAedNet = false }: {
    rows: BankTransaction[]
    showFilters?: boolean
    showBalance?: boolean
    balanceCurrency?: string
    showAedBalance?: boolean
    availableAccounts?: string[]
    needsReview?: number
    missingDoc?: number
    showAedEquiv?: boolean
    showAedNet?: boolean
  }) {
    const filterAccounts = availableAccounts ?? accounts
    return (
      <div>
        {showFilters && (
          <div className="flex flex-wrap gap-2 mb-4">
            <Input
              value={txSearchInput}
              onChange={e => setTxSearchInput(e.target.value)}
              placeholder="Search description or reference…"
              className="w-64 text-xs"
            />
            <select
              value={txAccount}
              onChange={e => setTxAccount(e.target.value)}
              className="text-xs border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:border-gray-400"
            >
              <option value="all">All accounts</option>
              {filterAccounts.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <div className="relative">
              <button
                onClick={() => setTxCategoryOpen(o => !o)}
                className={cn(
                  'text-xs border rounded-lg px-3 py-2 bg-white focus:outline-none transition-colors flex items-center gap-2',
                  txCategories.length > 0 ? 'border-gray-400 text-gray-900' : 'border-gray-200 text-gray-500 hover:border-gray-400'
                )}
              >
                {txCategories.length === 0 ? 'All categories' : txCategories.length === 1 ? txCategories[0] : `${txCategories.length} categories`}
                <ChevronDown className="w-3 h-3 shrink-0" />
              </button>
              {txCategoryOpen && (
                <>
                <div className="fixed inset-0 z-20" onClick={() => setTxCategoryOpen(false)} />
                <div className="absolute left-0 top-full mt-1 z-30 bg-white border border-gray-200 rounded-xl shadow-lg py-1 min-w-[220px] max-h-72 overflow-y-auto">
                  <button
                    onClick={() => { setTxCategories([]); setTxCategoryOpen(false) }}
                    className="w-full text-left px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-50"
                  >
                    Clear all
                  </button>
                  <div className="h-px bg-gray-100 mx-2 my-1" />
                  {categoryNames.map(c => (
                    <label key={c} className="flex items-center gap-2 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={txCategories.includes(c)}
                        onChange={() => {
                          setTxCategories(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c])
                          if (txNeedsReview) setTxNeedsReview(false)
                        }}
                        className="rounded"
                      />
                      {c}
                    </label>
                  ))}
                </div>
                </>
              )}
            </div>
            <select
              value={txDocStatus}
              onChange={e => setTxDocStatus(e.target.value)}
              className="text-xs border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:border-gray-400"
            >
              <option value="all">All statuses</option>
              {DOCUMENT_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            {(needsReview ?? 0) > 0 && (
              <button
                onClick={() => { setTxNeedsReview(r => !r); setTxMissingDoc(false); setTxCategories([]) }}
                className={cn(
                  'text-xs font-medium px-3 py-2 rounded-lg border transition-colors',
                  txNeedsReview
                    ? 'bg-amber-500 border-amber-500 text-white'
                    : 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                )}
              >
                {txNeedsReview ? '✕ Needs Category' : `⚠ Needs Category (${needsReview})`}
              </button>
            )}
            {(missingDoc ?? 0) > 0 && (
              <button
                onClick={() => { setTxMissingDoc(r => !r); setTxNeedsReview(false); setTxCategories([]) }}
                className={cn(
                  'text-xs font-medium px-3 py-2 rounded-lg border transition-colors',
                  txMissingDoc
                    ? 'bg-orange-500 border-orange-500 text-white'
                    : 'bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100'
                )}
              >
                {txMissingDoc ? '✕ Missing Doc' : `⚠ Missing Doc (${missingDoc})`}
              </button>
            )}
            {(() => {
              const totalCredit = rows.reduce((s, t) => s + t.credit, 0)
              const totalDebit = rows.reduce((s, t) => s + t.debit, 0)
              const net = totalCredit - totalDebit
              const aedNet = showAedNet ? rows.reduce((s, t) => s + (t.aed_equivalent ?? 0), 0) : null
              return (
                <div className="ml-auto flex items-center gap-4 text-xs text-gray-500 px-1">
                  <span>{rows.length} rows</span>
                  <span>Credit: <span className="font-mono font-medium text-green-700">{totalCredit.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></span>
                  <span>Debit: <span className="font-mono font-medium text-red-700">{totalDebit.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></span>
                  <span>Net: <span className={cn('font-mono font-medium', net >= 0 ? 'text-green-700' : 'text-red-700')}>{net >= 0 ? '+' : ''}{net.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></span>
                  {aedNet !== null && (
                    <span className="border-l border-gray-200 pl-4">AED Equiv: <span className={cn('font-mono font-medium', aedNet >= 0 ? 'text-green-700' : 'text-red-700')}>{aedNet >= 0 ? '+' : ''}{aedNet.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></span>
                  )}
                </div>
              )
            })()}
          </div>
        )}

        {rows.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-xl px-5 py-10 text-center">
            <p className="text-sm text-gray-400">No transactions found.</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-xs min-w-[900px]">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="pl-3 pr-1 py-2.5 w-8" onClick={e => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      className="rounded border-gray-300 text-gray-700 cursor-pointer"
                      checked={rows.length > 0 && rows.every(r => selectedTxIds.has(r.id))}
                      onChange={() => toggleSelectAll(rows)}
                    />
                  </th>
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
                  {showBalance && (
                    <th className="px-3 py-2.5 text-right font-semibold text-gray-500 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('balance')}>
                      {balanceCurrency} Balance <SortIcon col="balance" />
                    </th>
                  )}
                  {showAedEquiv && (
                    <th className="px-3 py-2.5 text-right font-semibold text-gray-500 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('amount')}>
                      AED Equiv <SortIcon col="amount" />
                    </th>
                  )}
                  {showAedBalance && (
                    <th className="px-3 py-2.5 text-right font-semibold text-gray-500 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('aed_balance')}>
                      AED Balance <SortIcon col="aed_balance" />
                    </th>
                  )}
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
                {rows.map((t, i) => {
                  const isExpanded = expandedTxId === t.id
                  const isSelected = selectedTxIds.has(t.id)
                  const colSpan = 8 + (showBalance ? 1 : 0) + (showAedEquiv ? 1 : 0) + (showAedBalance ? 1 : 0)
                  const prevAccount = i > 0 ? rows[i - 1].account_number : null
                  const showBankDivider = prevAccount !== null && prevAccount !== t.account_number
                  const bankLabel = (acct: string) => acct === '019101880984' ? 'Mashreq Bank' : `ADCB Bank`
                  return (
                  <React.Fragment key={t.id}>
                  {showBankDivider && (
                    <tr>
                      <td colSpan={colSpan} className="px-0 py-0">
                        <div className="flex items-center gap-3 px-4 py-2 bg-gradient-to-r from-zinc-800 to-zinc-700 text-white text-xs font-medium">
                          <span className="opacity-60">↑</span>
                          <span>{bankLabel(rows[i - 1].account_number)} · {rows[i - 1].account_number}</span>
                          <span className="opacity-40 mx-1">|</span>
                          <span className="opacity-60">↓</span>
                          <span>{bankLabel(t.account_number)} · {t.account_number}</span>
                        </div>
                      </td>
                    </tr>
                  )}
                  <tr
                    onClick={() => setExpandedTxId(isExpanded ? null : t.id)}
                    className={cn('transition-colors cursor-pointer', isSelected ? 'bg-blue-50 hover:bg-blue-100' : !t.accounting_category ? 'bg-amber-50/40 hover:bg-amber-50' : 'hover:bg-gray-50', isExpanded && '!bg-gray-100')}
                  >
                    <td className="pl-3 pr-1 py-2" onClick={e => toggleSelect(t.id, e)}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="rounded border-gray-300 text-gray-700 cursor-pointer"
                      />
                    </td>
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
                    {showBalance && (
                      <td className="px-3 py-2 text-right font-mono text-gray-600 whitespace-nowrap text-xs">
                        {t.balance !== null ? t.balance.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '—'}
                      </td>
                    )}
                    {showAedEquiv && (
                      <td className={cn('px-3 py-2 text-right font-medium whitespace-nowrap', (t.aed_equivalent ?? 0) >= 0 ? 'text-green-700' : 'text-red-700')}>
                        {t.aed_equivalent !== null
                          ? (t.aed_equivalent >= 0 ? '+' : '') + t.aed_equivalent.toLocaleString('en-US', { minimumFractionDigits: 2 })
                          : '—'}
                      </td>
                    )}
                    {showAedBalance && (
                      <td className="px-3 py-2 text-right font-mono text-gray-600 whitespace-nowrap text-xs">
                        {t.balance !== null && t.fx_rate_to_aed
                          ? (t.balance * t.fx_rate_to_aed).toLocaleString('en-US', { minimumFractionDigits: 2 })
                          : '—'}
                      </td>
                    )}
                    <td className="px-3 py-2 min-w-[140px]" onClick={e => e.stopPropagation()}>
                      <SelectCell
                        value={t.accounting_category}
                        options={categoryNames}
                        onChange={v => updateTransaction(t.id, { accounting_category: v }, t.accounting_category)}
                        placeholder="Set category"
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[110px]" onClick={e => e.stopPropagation()}>
                      <SelectCell
                        value={t.document_status}
                        options={DOCUMENT_STATUSES}
                        onChange={v => updateTransaction(t.id, { document_status: v })}
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[120px]" onClick={e => e.stopPropagation()}>
                      <TextCell
                        value={t.notes}
                        onChange={v => updateTransaction(t.id, { notes: v })}
                        placeholder="Add note"
                      />
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="bg-gray-50">
                      <td colSpan={colSpan} className="px-4 py-3 border-b border-gray-200">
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
                                  <a
                                    href={t.document_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    className="text-blue-500 hover:text-blue-700 shrink-0"
                                    title="Open document"
                                  >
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

  // ── Bulk selection ─────────────────────────────────────────────────────────

  function toggleSelect(id: string, e: React.MouseEvent) {
    e.stopPropagation()
    setSelectedTxIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll(rows: BankTransaction[]) {
    const allSelected = rows.length > 0 && rows.every(r => selectedTxIds.has(r.id))
    setSelectedTxIds(prev => {
      const next = new Set(prev)
      if (allSelected) rows.forEach(r => next.delete(r.id))
      else rows.forEach(r => next.add(r.id))
      return next
    })
  }

  async function applyBulkCategory() {
    if (!bulkCategory || selectedTxIds.size === 0) return
    setBulkApplying(true)
    const ids = Array.from(selectedTxIds)
    const supabase = createClient()
    await supabase
      .from('bank_transactions')
      .update({ accounting_category: bulkCategory, updated_at: new Date().toISOString() })
      .in('id', ids)
    setTransactions(prev => prev.map(t => ids.includes(t.id) ? { ...t, accounting_category: bulkCategory } : t))
    setSelectedTxIds(new Set())
    setBulkCategory('')
    setBulkApplying(false)
  }

  // ── Export ─────────────────────────────────────────────────────────────────

  async function exportToExcel() {
    setExporting(true)
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const dateStamp = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

    const headers = [
      'Date', 'Value Date', 'Currency', 'Account Number', 'Account Type',
      'Reference', 'Description', 'Debit', 'Credit', 'Balance',
      'FX Rate to AED', 'AED Equivalent', 'Transaction Type',
      'Accounting Category', 'Document Required', 'Document Status', 'Notes',
    ]

    const colWidths = [
      { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 20 }, { wch: 14 },
      { wch: 24 }, { wch: 44 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
      { wch: 14 }, { wch: 16 }, { wch: 24 },
      { wch: 36 }, { wch: 32 }, { wch: 20 }, { wch: 36 },
    ]

    const toRow = (t: BankTransaction): (string | number | null)[] => [
      t.date,
      t.value_date ?? '',
      t.currency,
      t.account_number ?? '',
      t.account_type === 'credit_card' ? 'Credit Card' : 'Bank',
      t.reference ?? '',
      t.description,
      t.debit || '',
      t.credit || '',
      t.balance ?? '',
      t.fx_rate_to_aed ?? 1,
      t.aed_equivalent ?? '',
      t.transaction_type ?? '',
      t.accounting_category ?? '',
      t.document_required ?? '',
      t.document_status ?? '',
      t.notes ?? '',
    ]

    const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date) || a.sort_order - b.sort_order)

    const addSheet = (rows: BankTransaction[], name: string) => {
      const data = [[`MORECREATIVE FZCO — ${name}`], [`Generated: ${dateStamp}`], [], headers, ...rows.map(toRow)]
      const ws = XLSX.utils.aoa_to_sheet(data)
      ws['!cols'] = colWidths
      XLSX.utils.book_append_sheet(wb, ws, name)
    }

    addSheet(sorted.filter(t => t.currency === 'AED' && t.account_type !== 'credit_card'), 'AED Transactions')
    addSheet(sorted.filter(t => t.currency !== 'AED' && t.account_type !== 'credit_card'), 'EUR Transactions')
    addSheet(sorted.filter(t => t.account_type === 'credit_card'), 'Credit Card')
    addSheet(sorted, 'All Transactions')

    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Banking_Export_${new Date().toISOString().slice(0, 10)}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
    setExporting(false)
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      {/* Header */}
      <div className="flex items-start justify-between mb-5">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Banking</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {transactions.length} transactions · {accounts.length > 0 ? accounts.join(' · ') : 'No accounts yet'}
          </p>
        </div>
        <button
          onClick={exportToExcel}
          disabled={exporting || transactions.length === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Download className="w-4 h-4" />
          {exporting ? 'Exporting…' : 'Export Excel'}
        </button>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 mb-6 border-b border-gray-200 overflow-x-auto">
        {([
          { key: 'upload', label: 'Upload', badge: 0, count: null },
          { key: 'aed', label: 'AED Transactions', badge: aedNeedsReviewCount, count: transactions.filter(t => t.currency === 'AED' && t.account_type !== 'credit_card').length },
          { key: 'eur', label: 'EUR Transactions', badge: eurNeedsReviewCount, count: transactions.filter(t => t.currency === 'EUR' && t.account_type !== 'credit_card').length },
          { key: 'credit-card', label: 'Credit Card', badge: ccNeedsReviewCount, count: transactions.filter(t => t.account_type === 'credit_card').length },
        ] as { key: Tab; label: string; badge: number; count: number | null }[]).map(({ key, label, badge, count }) => (
          <button
            key={key}
            onClick={() => switchTab(key)}
            className={cn(
              'px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap flex items-center gap-1.5',
              tab === key ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-700'
            )}
          >
            {label}
            {count !== null && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-500">
                {count}
              </span>
            )}
            {badge > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-700">
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── Upload tab ─────────────────────────────────────────────────────── */}
      {tab === 'upload' && (
        <div className="max-w-xl">
          <p className="text-sm text-gray-500 mb-5">
            Upload a bank statement export (.xls or .xlsx). Supports ADCB account statements and Emirates NBD exports, as well as the master spreadsheet format.
            Transactions already in the system are skipped — safe to upload the same file twice.
          </p>

          {/* Statement type selector */}
          <div className="mb-4">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Statement Type</p>
            <div className="flex gap-2">
              {(['bank', 'credit_card'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setUploadAccountType(t)}
                  className={cn(
                    'px-4 py-2 text-sm font-medium rounded-lg border transition-colors',
                    uploadAccountType === t
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-500 border-gray-200 hover:border-gray-400'
                  )}
                >
                  {t === 'bank' ? 'Bank Statement' : 'Credit Card Statement'}
                </button>
              ))}
            </div>
          </div>

          {/* Drop zone */}
          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
              e.preventDefault()
              setDragOver(false)
              const f = e.dataTransfer.files[0]
              if (f) handleUpload(f)
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              'border-2 border-dashed rounded-xl px-8 py-12 text-center cursor-pointer transition-colors',
              dragOver ? 'border-gray-400 bg-gray-50' : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50',
              uploading && 'pointer-events-none opacity-60'
            )}
          >
            <Upload className="w-8 h-8 text-gray-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-gray-600">
              {uploading ? 'Importing…' : 'Drop file here or click to browse'}
            </p>
            <p className="text-xs text-gray-400 mt-1">Bank: .xlsx or .xls · Credit card: .pdf</p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.pdf"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f); e.target.value = '' }}
            />
          </div>

          {/* Result */}
          {uploadResult && (
            <div className="mt-4 bg-green-50 border border-green-100 rounded-xl px-5 py-4 flex items-start gap-3">
              <CheckCircle className="w-5 h-5 text-green-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-green-800">Import complete</p>
                {uploadResult.format === 'cc_pdf' ? (
                  <>
                    <p className="text-xs text-green-600 mt-0.5">
                      Credit card — <strong>{uploadResult.imported as number}</strong> of {uploadResult.total as number} transactions imported
                      {(uploadResult.skipped as number) > 0 && `, ${uploadResult.skipped as number} already existed`}
                      {(uploadResult.autoCategorized as number) > 0 && ` · ${uploadResult.autoCategorized as number} auto-categorised`}
                    </p>
                    {(uploadResult.closingBalance != null || uploadResult.openingBalance != null) && (() => {
                      const ob = uploadResult.openingBalance as number | null
                      const cb = uploadResult.closingBalance as number | null
                      const debits = uploadResult.importedDebits as number
                      const credits = uploadResult.importedCredits as number
                      const calculated = ob != null ? Math.round((ob + debits - credits) * 100) / 100 : null
                      const matches = cb != null && calculated != null && Math.abs(calculated - cb) < 0.02
                      return (
                        <div className="mt-2 text-xs space-y-0.5 border-t border-green-200 pt-2">
                          {ob != null && <p className="text-green-700">Opening balance: <strong>AED {ob.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></p>}
                          <p className="text-green-700">Charges: AED {debits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · Payments: AED {credits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                          {cb != null && <p className="text-green-700">Statement closing balance: <strong>AED {cb.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></p>}
                          {calculated != null && cb != null && (
                            <p className={matches ? 'text-green-700 font-medium' : 'text-amber-700 font-medium'}>
                              {matches ? '✓ Reconciled — imported totals match statement balance' : `⚠ Gap of AED ${Math.abs(calculated - cb).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} — some transactions may be missing`}
                            </p>
                          )}
                        </div>
                      )
                    })()}
                  </>
                ) : uploadResult.format === 'master' ? (
                  <>
                    <p className="text-xs text-green-600 mt-0.5">
                      Master spreadsheet — <strong>{uploadResult.imported as number}</strong> of {uploadResult.total as number} transactions imported with full categorisation ({uploadResult.categorized as number} categorised)
                    </p>
                    {(uploadResult.skippedRows as number) > 0 && (
                      <p className="text-xs text-amber-600 mt-0.5">
                        {uploadResult.skippedRows as number} rows skipped (blank rows, missing reference/description) — check terminal for details
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs text-green-600 mt-0.5">
                      Account {uploadResult.account as string} ({uploadResult.currency as string}) —&nbsp;
                      <strong>{uploadResult.imported as number}</strong> new transaction{(uploadResult.imported as number) !== 1 ? 's' : ''} imported
                      {(uploadResult.skipped as number) > 0 && `, ${uploadResult.skipped as number} already existed`}
                    </p>
                    {(uploadResult.autoCategorized as number) > 0 && (
                      <p className="text-xs text-green-600 mt-0.5">
                        {uploadResult.autoCategorized as number} auto-categorised · {uploadResult.needsReview as number} need review
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {uploadError && (
            <div className="mt-4 bg-red-50 border border-red-100 rounded-xl px-5 py-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700">{uploadError}</p>
            </div>
          )}

          {/* Auto-categorisation rules */}
          <div className="mt-6">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Saved Categorisation Rules</p>
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Pattern</th>
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Category</th>
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Type</th>
                    <th className="px-4 py-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rules.map(r => (
                    <tr key={r.id} className="hover:bg-gray-50 group">
                      <td className="px-4 py-2 font-mono text-gray-700">{r.pattern}</td>
                      <td className="px-4 py-2 text-gray-700">{r.accounting_category}</td>
                      <td className="px-4 py-2 text-gray-400">{r.transaction_type ?? '—'}</td>
                      <td className="px-4 py-2">
                        <button
                          onClick={() => handleDeleteRule(r.id)}
                          className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-all"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-gray-100 bg-gray-50">
                    <td className="px-4 py-2">
                      <input
                        type="text"
                        value={newRulePattern}
                        onChange={e => setNewRulePattern(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleAddRule()}
                        placeholder="Keyword, e.g. Uber"
                        className="w-full text-xs bg-transparent focus:outline-none placeholder:text-gray-400 font-mono"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <select
                        value={newRuleCategory}
                        onChange={e => setNewRuleCategory(e.target.value)}
                        className="text-xs bg-white border border-gray-200 rounded px-2 py-1 focus:outline-none w-full"
                      >
                        <option value="">— category —</option>
                        {categoryNames.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <select
                        value={newRuleType}
                        onChange={e => setNewRuleType(e.target.value)}
                        className="text-xs bg-white border border-gray-200 rounded px-2 py-1 focus:outline-none w-full"
                      >
                        <option value="">— type —</option>
                        {TRANSACTION_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <button
                        onClick={handleAddRule}
                        disabled={newRuleSaving || !newRulePattern.trim() || !newRuleCategory}
                        className="text-gray-400 hover:text-green-600 disabled:opacity-30 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="px-4 py-2 text-[10px] text-gray-400 border-t border-gray-100">
                Rules are applied automatically when importing new bank statements. Pattern matching is case-insensitive and checks anywhere in the description.
              </p>
            </div>
          </div>

          {/* Accounting Categories */}
          <div className="mt-6">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Accounting Categories</p>
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Category Name</th>
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Ledger Type</th>
                    <th className="px-4 py-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {categories.map(c => (
                    <tr key={c.id} className="hover:bg-gray-50 group">
                      <td className="px-4 py-2 text-gray-700">{c.name}</td>
                      <td className="px-4 py-2">
                        <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', {
                          'bg-red-50 text-red-700': c.ledger_type === 'expense',
                          'bg-green-50 text-green-700': c.ledger_type === 'income',
                          'bg-purple-50 text-purple-700': c.ledger_type === 'shareholder',
                          'bg-blue-50 text-blue-700': c.ledger_type === 'transfer',
                          'bg-gray-100 text-gray-500': c.ledger_type === 'neutral',
                        })}>
                          {c.ledger_type}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <button
                          onClick={() => handleDeleteCategory(c.id)}
                          className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-all"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-gray-100 bg-gray-50">
                    <td className="px-4 py-2">
                      <input
                        type="text"
                        value={newCatName}
                        onChange={e => setNewCatName(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleAddCategory()}
                        placeholder="New category name…"
                        className="w-full text-xs bg-transparent focus:outline-none placeholder:text-gray-400"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <select
                        value={newCatType}
                        onChange={e => setNewCatType(e.target.value as BankAccountingCategory['ledger_type'])}
                        className="text-xs bg-white border border-gray-200 rounded px-2 py-1 focus:outline-none"
                      >
                        <option value="expense">expense</option>
                        <option value="income">income</option>
                        <option value="shareholder">shareholder</option>
                        <option value="transfer">transfer</option>
                        <option value="neutral">neutral</option>
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <button
                        onClick={handleAddCategory}
                        disabled={catSaving || !newCatName.trim()}
                        className="text-gray-400 hover:text-green-600 disabled:opacity-30 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="px-4 py-2 text-[10px] text-gray-400 border-t border-gray-100">
                Ledger type determines where the category appears in the Trial Balance — expense (P&L debit), income (P&L credit), shareholder, transfer (excluded).
              </p>
            </div>
          </div>

          {/* FX Rates */}
          <div className="mt-6">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">EUR → AED Monthly Rates</p>
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="px-4 py-2.5 text-left font-semibold text-gray-500">Month</th>
                    <th className="px-4 py-2.5 text-right font-semibold text-gray-500">Rate (to AED)</th>
                    <th className="px-4 py-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {fxRates.map(r => (
                    <tr key={r.id} className="hover:bg-gray-50 group">
                      <td className="px-4 py-2 text-gray-700">
                        {new Date(r.year, r.month - 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-gray-700">
                        {editingFxId === r.id ? (
                          <input
                            type="number"
                            step="0.0001"
                            autoFocus
                            value={editingFxRate}
                            onChange={e => setEditingFxRate(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') handleUpdateFxRate(r.id); if (e.key === 'Escape') { setEditingFxId(null); setEditingFxRate('') } }}
                            className="text-xs bg-white border border-gray-300 rounded px-2 py-0.5 w-24 font-mono text-right focus:outline-none focus:border-gray-500"
                          />
                        ) : (
                          <span
                            onClick={() => { setEditingFxId(r.id); setEditingFxRate(String(r.rate_to_aed)) }}
                            className="cursor-pointer hover:text-blue-600 transition-colors"
                            title="Click to edit"
                          >
                            {r.rate_to_aed}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {editingFxId === r.id ? (
                          <div className="flex items-center gap-1.5">
                            <button onClick={() => handleUpdateFxRate(r.id)} className="text-green-600 hover:text-green-700 transition-colors">
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => { setEditingFxId(null); setEditingFxRate('') }} className="text-gray-400 hover:text-gray-600 transition-colors">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleDeleteFxRate(r.id)}
                            className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-all"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-gray-100 bg-gray-50">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-1.5">
                        <select
                          value={newFxMonth}
                          onChange={e => setNewFxMonth(Number(e.target.value))}
                          className="text-xs bg-white border border-gray-200 rounded px-2 py-1 focus:outline-none"
                        >
                          {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m, i) => (
                            <option key={i + 1} value={i + 1}>{m}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          value={newFxYear}
                          onChange={e => setNewFxYear(Number(e.target.value))}
                          className="text-xs bg-white border border-gray-200 rounded px-2 py-1 w-16 focus:outline-none"
                          min={2020}
                          max={2040}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        step="0.0001"
                        value={newFxRate}
                        onChange={e => setNewFxRate(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleAddFxRate()}
                        placeholder="e.g. 3.9842"
                        className="text-xs bg-transparent focus:outline-none placeholder:text-gray-400 text-right w-full font-mono"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <button
                        onClick={handleAddFxRate}
                        disabled={fxSaving || !newFxRate.trim()}
                        className="text-gray-400 hover:text-green-600 disabled:opacity-30 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="px-4 py-2 text-[10px] text-gray-400 border-t border-gray-100">
                Monthly average EUR → AED rates. After saving, the month auto-advances for quick entry.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── AED Transactions tab ────────────────────────────────────────────── */}
      {tab === 'aed' && (
        <TxTable
          rows={aedTxFiltered}
          showFilters
          showBalance
          balanceCurrency="AED"
          showAedEquiv={false}
          availableAccounts={aedAccounts}
          needsReview={aedNeedsReviewCount}
          missingDoc={aedMissingDocCount}
        />
      )}

      {/* ── EUR Transactions tab ────────────────────────────────────────────── */}
      {tab === 'eur' && (
        <div>
          {eurMissingRateMonths.length > 0 && (
            <div className="mb-4 bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-orange-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-orange-800">AED equivalents are wrong for {eurMissingRateMonths.length} month{eurMissingRateMonths.length !== 1 ? 's' : ''} — FX rate missing</p>
                <p className="text-xs text-orange-600 mt-0.5">
                  {eurMissingRateMonths.map(m => {
                    const label = new Date(m.year, m.month - 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
                    return `${label} (${m.count} tx)`
                  }).join(' · ')}
                  {' '}— add the rate on the Upload tab, then ask Claude to backfill.
                </p>
              </div>
            </div>
          )}
          <TxTable
            rows={eurTxFiltered}
            showFilters
            showBalance
            balanceCurrency="EUR"
            showAedEquiv={false}
            showAedBalance
            showAedNet
            availableAccounts={eurAccounts}
            needsReview={eurNeedsReviewCount}
            missingDoc={eurMissingDocCount}
          />
        </div>
      )}

      {/* ── Credit Card tab ─────────────────────────────────────────────────── */}
      {tab === 'credit-card' && (
        <div>
          {ccAccounts.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-xl px-8 py-14 text-center max-w-xl">
              <p className="text-sm font-medium text-gray-600 mb-1">No credit card transactions yet</p>
              <p className="text-xs text-gray-400">
                Go to the <button onClick={() => switchTab('upload')} className="underline hover:text-gray-600">Upload tab</button>, select <strong>Credit Card Statement</strong>, and import your statement file.
              </p>
            </div>
          ) : (
            <div>
              {/* Credit card statement summary */}
              {(() => {
                const ccOb = openingBalances.find(b => b.is_credit_card)
                const ccTx = transactions.filter(t => t.account_type === 'credit_card')
                const totalDebits = ccTx.filter(t => t.debit > 0).reduce((s, t) => s + t.debit, 0)
                const totalCredits = ccTx.filter(t => t.credit > 0).reduce((s, t) => s + t.credit, 0)
                const currentBalance = ccOb ? ccOb.debit_aed : totalDebits - totalCredits
                const minAmountDue = currentBalance * 0.05
                return (
                  <div className="grid grid-cols-3 gap-3 mb-5">
                    <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
                      <p className="text-xs font-medium text-gray-500 mb-0.5">Current Balance (AED)</p>
                      <p className="text-lg font-semibold text-gray-900">AED {currentBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                    </div>
                    <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
                      <p className="text-xs font-medium text-gray-500 mb-0.5">Minimum Amount Due (AED)</p>
                      <p className="text-lg font-semibold text-gray-900">AED {minAmountDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                    </div>
                    <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
                      <p className="text-xs font-medium text-gray-500 mb-0.5">Credit Limit in AED</p>
                      <p className="text-lg font-semibold text-gray-900">AED {CC_LIMIT_AED.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                    </div>
                  </div>
                )
              })()}
              <TxTable
                rows={ccTxFiltered}
                showFilters
                showBalance
                balanceCurrency="AED"
                showAedEquiv={false}
                availableAccounts={ccAccounts}
                needsReview={ccNeedsReviewCount}
                missingDoc={ccMissingDocCount}
              />
            </div>
          )}
        </div>
      )}

      {/* ── Expense Ledger tab ──────────────────────────────────────────────── */}
      {tab === 'expenses' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">
            All debit (outgoing) transactions, excluding own-account transfers and shareholder movements.
          </p>
          <TxTable rows={expenseTx} />
        </div>
      )}

      {/* ── Income Ledger tab ───────────────────────────────────────────────── */}
      {tab === 'income' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">
            All credit (incoming) transactions, excluding own-account transfers and shareholder movements.
          </p>
          <TxTable rows={incomeTx} />
        </div>
      )}

      {/* ── Shareholder Account tab ─────────────────────────────────────────── */}
      {tab === 'shareholder' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">
            Transactions categorised as Shareholder's Current Account, Director Personal Expenses, Shareholder Funding, or Salary Advances.
          </p>
          <TxTable rows={shareholderTx} />
        </div>
      )}

      {/* ── Monthly P&L tab ─────────────────────────────────────────────────── */}
      {tab === 'monthly-pl' && (
        <div>
          <div className="flex items-center gap-1 mb-5">
            {[2025, 2026, 2027].map(y => (
              <button
                key={y}
                onClick={() => setPlYear(y)}
                className={cn('px-3 py-1.5 text-sm font-medium rounded-lg transition-colors', plYear === y ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-700 bg-white border border-gray-200')}
              >
                {y}
              </button>
            ))}
          </div>

          {(() => {
            const uncatCount = transactions.filter(t => !t.accounting_category && t.date.startsWith(String(plYear))).length
            return uncatCount > 0 ? (
              <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                <p className="text-sm text-amber-800">
                  <strong>{uncatCount} uncategorised transaction{uncatCount !== 1 ? 's' : ''}</strong> in {plYear} are excluded — categorise them in the AED, EUR, or Credit Card tabs to include them here.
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

      {/* ── Trial Balance tab ───────────────────────────────────────────────── */}
      {tab === 'trial-balance' && (
        <div className="max-w-2xl">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs text-gray-400">MORECREATIVE FZCO – {tbYear} PROVISIONAL TRIAL BALANCE</p>
            <div className="flex items-center gap-1">
              {[2025, 2026, 2027].map(y => (
                <button
                  key={y}
                  onClick={() => setTbYear(y)}
                  className={cn('px-2.5 py-0.5 rounded text-xs font-medium transition-colors', tbYear === y ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-gray-700')}
                >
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

                {/* Opening balances — 2025 = closing/year-end, 2026 = opening position */}
                {(tbYear === 2025 || tbYear === 2026) && (<>
                <tr className="bg-gray-50">
                  <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">
                    {tbYear === 2025 ? 'Year-End Balances – 31 Dec 2025' : 'Opening Balances – 1 Jan 2026'}
                  </td>
                </tr>
                {openingBalances.filter(ob => !ob.is_credit_card).map(ob => (
                  <tr key={ob.id} className="hover:bg-gray-50 group">
                    {editingOb?.id === ob.id ? (
                      <>
                        <td className="px-5 py-2 text-sm text-gray-700">{ob.account_name}</td>
                        <td className="px-5 py-2">
                          <input
                            type="number"
                            step="0.01"
                            value={obDraft.debit_aed}
                            onChange={e => setObDraft(d => ({ ...d, debit_aed: e.target.value }))}
                            className="text-xs border border-gray-300 rounded px-2 py-1 w-28 text-right focus:outline-none"
                          />
                        </td>
                        <td className="px-5 py-2">
                          <input
                            type="number"
                            step="0.01"
                            value={obDraft.credit_aed}
                            onChange={e => setObDraft(d => ({ ...d, credit_aed: e.target.value }))}
                            className="text-xs border border-gray-300 rounded px-2 py-1 w-28 text-right focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex gap-1">
                            <button onClick={saveOpeningBalance} disabled={obSaving} className="text-green-600 hover:text-green-700">
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setEditingOb(null)} className="text-gray-400 hover:text-gray-600">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-5 py-2.5 text-sm text-gray-700">{ob.account_name}</td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">
                          {ob.debit_aed > 0 ? ob.debit_aed.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">
                          {ob.credit_aed > 0 ? ob.credit_aed.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            onClick={() => { setEditingOb(ob); setObDraft({ debit_aed: String(ob.debit_aed), credit_aed: String(ob.credit_aed) }) }}
                            className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-gray-600 transition-all"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
                </>)}

                {/* P&L Movements */}
                {trialBalance.expenseMap.size > 0 && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">{tbYear} P&L Movements</td>
                    </tr>
                    {Array.from(trialBalance.expenseMap.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([cat, { debit, credit }]) => (
                      <tr key={cat} className="hover:bg-gray-50">
                        <td className="px-5 py-2.5 text-sm text-gray-700">{cat}</td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">
                          {debit > 0 ? debit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">
                          {credit > 0 ? credit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                        </td>
                        <td />
                      </tr>
                    ))}
                  </>
                )}

                {/* Income Movements */}
                {trialBalance.incomeCredit > 0 && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">2026 Income Movements</td>
                    </tr>
                    <tr className="hover:bg-gray-50">
                      <td className="px-5 py-2.5 text-sm text-gray-700">Client receipts</td>
                      <td className="px-5 py-2.5 text-right text-sm font-mono text-gray-700" />
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">
                        {trialBalance.incomeCredit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td />
                    </tr>
                  </>
                )}

                {/* Shareholder Movements */}
                {(trialBalance.shareholderDebit > 0 || trialBalance.shareholderCredit > 0) && (
                  <>
                    <tr className="bg-gray-50">
                      <td colSpan={4} className="px-5 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">2026 Shareholder Current Account Movements</td>
                    </tr>
                    <tr className="hover:bg-gray-50">
                      <td className="px-5 py-2.5 text-sm text-gray-700">Shareholder current account movements</td>
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">
                        {trialBalance.shareholderDebit > 0 ? trialBalance.shareholderDebit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                      </td>
                      <td className="px-5 py-2.5 text-right text-sm text-gray-700 font-mono">
                        {trialBalance.shareholderCredit > 0 ? trialBalance.shareholderCredit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}
                      </td>
                      <td />
                    </tr>
                  </>
                )}

                {/* Totals */}
                <tr className="border-t-2 border-gray-300 bg-gray-50">
                  <td className="px-5 py-3 text-sm font-semibold text-gray-900">Totals</td>
                  <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900 font-mono border-t border-b-2 border-gray-300">
                    {(() => {
                      const obDebit = (tbYear === 2025 || tbYear === 2026) ? openingBalances.filter(b => !b.is_credit_card).reduce((s, b) => s + b.debit_aed, 0) : 0
                      const expDebit = Array.from(trialBalance.expenseMap.values()).reduce((s, v) => s + v.debit, 0)
                      return (obDebit + expDebit + trialBalance.shareholderDebit).toLocaleString('en-US', { minimumFractionDigits: 2 })
                    })()}
                  </td>
                  <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900 font-mono border-t border-b-2 border-gray-300">
                    {(() => {
                      const obCredit = (tbYear === 2025 || tbYear === 2026) ? openingBalances.filter(b => !b.is_credit_card).reduce((s, b) => s + b.credit_aed, 0) : 0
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

      {/* ── Remember This? bar ──────────────────────────────────────────────── */}
      {rememberPrompt && (
        <div className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-amber-200 shadow-lg px-4 py-3">
          <div className="max-w-4xl mx-auto flex items-start gap-4">
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900 mb-0.5">Remember this categorisation?</p>
              <p className="text-xs text-gray-500 mb-2 truncate">
                You categorised <span className="font-mono text-gray-700">{shortDesc(rememberPrompt.description, 60)}</span> as <strong>{rememberPrompt.category}</strong>
              </p>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 shrink-0">Pattern:</span>
                <input
                  value={rememberPattern}
                  onChange={e => setRememberPattern(e.target.value)}
                  className="text-xs border border-gray-300 rounded px-2 py-1 font-mono focus:outline-none focus:border-amber-400 w-60"
                  placeholder="Keyword to match against description…"
                />
                <span className="text-xs text-gray-400">→</span>
                <span className="text-xs font-medium text-gray-700">{rememberPrompt.category}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleSaveRule}
                disabled={ruleSaving || !rememberPattern.trim()}
                className="px-3 py-1.5 text-xs font-medium bg-amber-500 text-white rounded-lg hover:bg-amber-600 disabled:opacity-50 transition-colors"
              >
                {ruleSaving ? 'Saving…' : 'Save rule'}
              </button>
              <button
                onClick={() => setRememberPrompt(null)}
                className="px-3 py-1.5 text-xs text-gray-500 hover:text-gray-700 transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk category action bar ──────────────────────────────────────────── */}
      {selectedTxIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-gray-900 text-white rounded-2xl px-5 py-3 shadow-xl">
          <span className="text-sm font-medium whitespace-nowrap">{selectedTxIds.size} selected</span>
          <div className="w-px h-5 bg-white/20" />
          <select
            value={bulkCategory}
            onChange={e => setBulkCategory(e.target.value)}
            className="text-sm bg-white/10 border border-white/20 rounded-lg px-3 py-1.5 text-white focus:outline-none focus:border-white/50 min-w-[200px]"
          >
            <option value="">Set category…</option>
            {categoryNames.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <button
            onClick={applyBulkCategory}
            disabled={!bulkCategory || bulkApplying}
            className="px-4 py-1.5 bg-white text-gray-900 rounded-lg text-sm font-semibold hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {bulkApplying ? 'Applying…' : 'Apply'}
          </button>
          <button
            onClick={() => { setSelectedTxIds(new Set()); setBulkCategory('') }}
            className="text-white/60 hover:text-white text-sm transition-colors"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  )
}
