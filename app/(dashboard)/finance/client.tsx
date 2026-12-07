'use client'

import React, { useState, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Receipt, Trash2, X, ExternalLink, Pencil, ChevronUp, ChevronDown, Search, Copy, Download } from 'lucide-react'
import { Invoice, PurchaseInvoice, CurrencyRate, AnnualExpense, Salary, OperatingCost } from '@/lib/supabase/types'
import { Button } from '@/components/ui/button'
import { Input, Select, Textarea } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { VAT_TRN, VAT_FIRST_PERIOD, getQuarterKey, quarterLabel, vatDueDate, vatDueDateStr } from '@/lib/vat'

const CURRENCY_SYMBOL: Record<string, string> = { AED: 'AED ', EUR: '€', USD: '$', GBP: '£' }

const SALE_STATUS_STYLES: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-600',
  sent: 'bg-blue-50 text-blue-700',
  partial: 'bg-amber-50 text-amber-700',
  received: 'bg-green-50 text-green-700',
  cancelled: 'bg-red-50 text-red-600',
}

const PO_STATUS_STYLES: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700',
  partial: 'bg-blue-50 text-blue-700',
  paid: 'bg-green-50 text-green-700',
  cancelled: 'bg-red-50 text-red-600',
}

const FORECAST_SOURCE_STYLES: Record<string, string> = {
  'Purchase Invoice': 'bg-amber-50 text-amber-700',
  'Annual Expense': 'bg-purple-50 text-purple-700',
  'Salary': 'bg-blue-50 text-blue-700',
}

function fmtAed(amount: number) {
  return `AED ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtAedShort(amount: number) {
  if (amount >= 1_000_000) return `AED ${(amount / 1_000_000).toFixed(1)}M`
  if (amount >= 1_000) return `AED ${Math.round(amount / 1_000)}k`
  return `AED ${Math.round(amount)}`
}

function formatAmount(currency: string, amount: number) {
  const sym = CURRENCY_SYMBOL[currency] ?? ''
  return `${sym}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function invoiceTotal(inv: Invoice & { line_items?: { rate: number; qty: number }[] }) {
  const subtotal = (inv.line_items ?? []).reduce((s, l) => s + l.rate * l.qty, 0)
  return subtotal + (inv.apply_vat ? subtotal * 0.05 : 0)
}

function rateToAed(currency: string, rates: CurrencyRate[]): number {
  if (currency === 'AED') return 1
  return rates.find(r => r.currency === currency)?.rate_to_aed ?? 1
}

type InvoiceRow = Invoice & { project: { id: string; name: string; status: string } | null; line_items?: { rate: number; qty: number }[] }
type PurchaseInvoiceRow = PurchaseInvoice & { project: { id: string; name: string; status: string } | null }
type ProjectIncomeRow = { id: string; project_id: string; description: string; type: string; amount: number; currency: string; status: string; date: string | null; project: { id: string; name: string; status: string } | null }
type ProjectExpenseRow = { id: string; project_id: string; description: string; category: string; amount: number; currency: string; date: string | null; project: { id: string; name: string; status: string } | null }

type UserProfile = { id: string; first_name: string | null; surname: string | null; email: string; color: string | null }

type Props = {
  invoices: InvoiceRow[]
  purchaseInvoices: PurchaseInvoiceRow[]
  currencyRates: CurrencyRate[]
  annualExpenses: AnnualExpense[]
  salaries: Salary[]
  operatingCosts: OperatingCost[]
  allUsers: UserProfile[]
  projectIncome: ProjectIncomeRow[]
  projectExpenses: ProjectExpenseRow[]
  initialTab: 'overview' | 'sales' | 'purchase' | 'running' | 'vat' | 'forecast'
}


const FREQ_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annual', label: 'Annual' },
]

const OP_CATEGORIES = ['Software', 'Utilities', 'Office', 'Marketing', 'Professional Services', 'Travel', 'Other']

function monthlyEquiv(cost: number, frequency: string): number {
  if (frequency === 'quarterly') return cost / 3
  if (frequency === 'annual') return cost / 12
  return cost
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

const ANNUAL_CATEGORIES = ['Licence', 'Office', 'Insurance', 'Visa', 'Other']

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const due = new Date(dateStr)
  return Math.round((due.getTime() - today.getTime()) / 86400000)
}

function AnnualStatusBadge({ dueDate }: { dueDate: string | null }) {
  const days = daysUntil(dueDate)
  if (days === null) return <span className="text-gray-300 text-xs">—</span>
  if (days < 0) return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700">Overdue</span>
  if (days <= 30) return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700">Due Soon</span>
  return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700">OK</span>
}

const SALE_STATUS_FILTERS = ['all', 'outstanding', 'draft', 'sent', 'partial', 'received', 'cancelled'] as const
const PO_STATUS_FILTERS = ['all', 'outstanding', 'pending', 'partial', 'paid', 'cancelled'] as const

function SummaryBar({ paid, pending, paidLabel = 'Total Received', pendingLabel = 'Total Owed' }: { paid: number; pending: number; paidLabel?: string; pendingLabel?: string }) {
  return (
    <div className="grid grid-cols-2 gap-3 mb-5">
      <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-3.5">
        <p className="text-xs font-medium text-green-600 mb-0.5">{paidLabel}</p>
        <p className="text-lg font-semibold text-green-800">{fmtAed(paid)}</p>
      </div>
      <div className="bg-amber-50 border border-amber-100 rounded-xl px-5 py-3.5">
        <p className="text-xs font-medium text-amber-600 mb-0.5">{pendingLabel}</p>
        <p className="text-lg font-semibold text-amber-800">{fmtAed(pending)}</p>
      </div>
    </div>
  )
}

const EMPTY_ANNUAL_FORM = { item: '', category: 'Licence', amount_aed: '', recurrence_years: '1', due_date: '', notes: '', document_url: '' }
const EMPTY_SALARY_FORM = { employee: '', role: '', monthly_salary_aed: '', payment_due_date: '', notes: '', user_profile_id: '' }
const EMPTY_OP_FORM = { expense_item: '', category: 'Software', frequency: 'monthly' as OperatingCost['frequency'], cost_aed: '', notes: '' }

export function FinanceClient({ invoices, purchaseInvoices, currencyRates, annualExpenses: initialAnnualExpenses, salaries: initialSalaries, operatingCosts: initialOperatingCosts, allUsers, projectIncome, projectExpenses, initialTab }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<'overview' | 'sales' | 'purchase' | 'running' | 'vat' | 'forecast'>(initialTab)
  const [expandedVatQuarter, setExpandedVatQuarter] = useState<string | null>(null)
  const [saleFilter, setSaleFilter] = useState<'all' | 'outstanding' | 'draft' | 'sent' | 'partial' | 'received' | 'cancelled'>('all')
  const [saleSearch, setSaleSearch] = useState('')
  const [poFilter, setPoFilter] = useState<'all' | 'outstanding' | 'pending' | 'partial' | 'paid' | 'cancelled'>('all')
  const [poSearch, setPoSearch] = useState('')
  const [saleDueFrom, setSaleDueFrom] = useState('')
  const [saleDueTo, setSaleDueTo] = useState('')
  const [poDueFrom, setPoDueFrom] = useState('')
  const [poDueTo, setPoDueTo] = useState('')
  const [deleteSaleTarget, setDeleteSaleTarget] = useState<InvoiceRow | null>(null)
  const [deletePoTarget, setDeletePoTarget] = useState<PurchaseInvoiceRow | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [cloningSaleId, setCloningSaleId] = useState<string | null>(null)
  const [cloningPoId, setCloningPoId] = useState<string | null>(null)

  // Multi-select + download
  const [selectedSaleIds, setSelectedSaleIds] = useState<Set<string>>(new Set())
  const [selectedPoIds, setSelectedPoIds] = useState<Set<string>>(new Set())
  const [downloadingSales, setDownloadingSales] = useState(false)
  const [downloadingPo, setDownloadingPo] = useState(false)

  function toggleSaleRow(id: string) {
    setSelectedSaleIds(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s })
  }
  function toggleAllSales(rows: InvoiceRow[]) {
    setSelectedSaleIds(prev => prev.size === rows.length ? new Set() : new Set(rows.map(r => r.id)))
  }
  function togglePoRow(id: string) {
    setSelectedPoIds(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s })
  }
  function toggleAllPo(rows: PurchaseInvoiceRow[]) {
    setSelectedPoIds(prev => prev.size === rows.length ? new Set() : new Set(rows.map(r => r.id)))
  }

  async function downloadSelectedSales() {
    setDownloadingSales(true)
    const supabase = createClient()
    const { data: settings } = await supabase.from('invoice_settings').select('*').limit(1).single()
    if (!settings) { setDownloadingSales(false); return }
    const { pdf } = await import('@react-pdf/renderer')
    const { InvoiceDocument } = await import('@/components/invoice-pdf')
    for (const id of Array.from(selectedSaleIds)) {
      const { data: inv } = await supabase.from('invoices').select('*, line_items:invoice_line_items(*)').eq('id', id).single()
      if (!inv) continue
      const blob = await pdf(
        React.createElement(InvoiceDocument, { invoice: inv as any, lineItems: (inv as any).line_items ?? [], settings }) as any
      ).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(inv as any).invoice_number || 'invoice'}.pdf`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      await new Promise(r => setTimeout(r, 400))
    }
    setDownloadingSales(false)
    setSelectedSaleIds(new Set())
  }

  function downloadSelectedPo() {
    setDownloadingPo(true)
    const rows = purchaseInvoices.filter(inv => selectedPoIds.has(inv.id))
    const headers = ['Invoice #', 'Supplier', 'Project', 'Issue Date', 'Due Date', 'Currency', 'Net Amount', 'VAT', 'Gross Amount', 'FX Rate', 'AED Equiv', 'Status']
    const csvRows = rows.map(inv => [
      inv.invoice_number ?? '',
      inv.supplier,
      (inv.project as { name: string } | null)?.name ?? '',
      inv.issue_date ?? '',
      inv.due_date ?? '',
      inv.currency,
      inv.net_amount.toString(),
      inv.vat_amount.toString(),
      inv.gross_amount.toString(),
      inv.fx_rate.toString(),
      (inv.gross_amount * inv.fx_rate).toFixed(2),
      inv.status,
    ])
    const csv = [headers, ...csvRows].map(r => r.map(v => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `purchase-invoices-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    setDownloadingPo(false)
    setSelectedPoIds(new Set())
  }

  // Annual expenses state
  const [annualExpenses, setAnnualExpenses] = useState<AnnualExpense[]>(initialAnnualExpenses)
  const [annualForm, setAnnualForm] = useState(EMPTY_ANNUAL_FORM)
  const [annualModalOpen, setAnnualModalOpen] = useState(false)
  const [editingAnnual, setEditingAnnual] = useState<AnnualExpense | null>(null)
  const [annualSaving, setAnnualSaving] = useState(false)
  const [deleteAnnualTarget, setDeleteAnnualTarget] = useState<AnnualExpense | null>(null)
  const [annualDeleting, setAnnualDeleting] = useState(false)
  const [annualSortCol, setAnnualSortCol] = useState<'item' | 'category' | 'due_date' | 'amount_aed'>('due_date')
  const [annualSortDir, setAnnualSortDir] = useState<'asc' | 'desc'>('asc')
  const [saleSortCol, setSaleSortCol] = useState<'invoice_number' | 'billed_to_name' | 'project' | 'issue_date' | 'due_date' | 'amount' | 'aed' | 'status'>('due_date')
  const [saleSortDir, setSaleSortDir] = useState<'asc' | 'desc'>('desc')
  const [poSortCol, setPoSortCol] = useState<'invoice_number' | 'supplier' | 'project' | 'issue_date' | 'due_date' | 'gross_amount' | 'aed' | 'status'>('issue_date')
  const [poSortDir, setPoSortDir] = useState<'asc' | 'desc'>('desc')

  // Salaries state
  const [salaries, setSalaries] = useState<Salary[]>(initialSalaries)
  const [salaryForm, setSalaryForm] = useState(EMPTY_SALARY_FORM)
  const [salaryModalOpen, setSalaryModalOpen] = useState(false)
  const [editingSalary, setEditingSalary] = useState<Salary | null>(null)
  const [salarySaving, setSalarySaving] = useState(false)
  const [deleteSalaryTarget, setDeleteSalaryTarget] = useState<Salary | null>(null)
  const [salaryDeleting, setSalaryDeleting] = useState(false)

  const [forecastDays, setForecastDays] = useState<30 | 60 | 90>(30)

  // Operating costs state
  const [operatingCosts, setOperatingCosts] = useState<OperatingCost[]>(initialOperatingCosts)
  const [opForm, setOpForm] = useState(EMPTY_OP_FORM)
  const [opModalOpen, setOpModalOpen] = useState(false)
  const [editingOp, setEditingOp] = useState<OperatingCost | null>(null)
  const [opSaving, setOpSaving] = useState(false)
  const [deleteOpTarget, setDeleteOpTarget] = useState<OperatingCost | null>(null)
  const [opDeleting, setOpDeleting] = useState(false)

  // Sales summaries (all invoices, no date filter applied to summary)
  const saleSummary = useMemo(() => {
    let paid = 0, pending = 0, owed = 0, partialOnly = 0, creditNoteOutstanding = 0
    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue
      const fx = rateToAed(inv.currency, currencyRates)
      const total = invoiceTotal(inv) * fx
      if (inv.document_type === 'credit_note') {
        if (inv.status === 'sent') creditNoteOutstanding += total
        else if (inv.status === 'partial') creditNoteOutstanding += (invoiceTotal(inv) - inv.amount_paid) * fx
        continue
      }
      if (inv.status === 'received') {
        paid += total
      } else if (inv.status === 'partial') {
        paid += inv.amount_paid * fx
        partialOnly += (invoiceTotal(inv) - inv.amount_paid) * fx
        pending += (invoiceTotal(inv) - inv.amount_paid) * fx
      } else if (inv.status === 'sent') {
        owed += total
        pending += total
      } else {
        pending += total
      }
    }
    return { paid, pending, owed: owed + partialOnly, partialOnly, creditNoteOutstanding }
  }, [invoices, currencyRates])

  // Purchase summaries (all invoices, no date filter applied to summary)
  const poSummary = useMemo(() => {
    let paid = 0, pendingOnly = 0, partialOnly = 0
    for (const inv of purchaseInvoices) {
      if (inv.status === 'cancelled') continue
      const fx = inv.currency === 'AED' || inv.fx_rate !== 1 ? inv.fx_rate : rateToAed(inv.currency, currencyRates)
      const aed = inv.gross_amount * fx
      if (inv.status === 'paid') {
        paid += aed
      } else if (inv.status === 'partial') {
        paid += inv.amount_paid * fx
        partialOnly += (inv.gross_amount - inv.amount_paid) * fx
      } else {
        pendingOnly += aed
      }
    }
    return { paid, pendingOnly, partialOnly, pending: pendingOnly + partialOnly }
  }, [purchaseInvoices, currencyRates])

  // Annual expenses summary
  const annualSummary = useMemo(() => {
    const total = annualExpenses.reduce((s, e) => s + e.amount_aed, 0)
    const annualisedTotal = annualExpenses.reduce((s, e) => s + e.amount_aed / (e.recurrence_years || 1), 0)
    const overdue = annualExpenses.filter(e => (daysUntil(e.due_date) ?? 1) < 0).length
    const dueSoon = annualExpenses.filter(e => { const d = daysUntil(e.due_date); return d !== null && d >= 0 && d <= 30 }).length
    return { total, annualisedTotal, overdue, dueSoon }
  }, [annualExpenses])

  // Annual expenses sorted
  const sortedAnnualExpenses = useMemo(() => {
    return [...annualExpenses].sort((a, b) => {
      let cmp = 0
      if (annualSortCol === 'item') cmp = a.item.localeCompare(b.item)
      else if (annualSortCol === 'category') cmp = a.category.localeCompare(b.category)
      else if (annualSortCol === 'amount_aed') cmp = a.amount_aed - b.amount_aed
      else {
        // due_date: nulls last regardless of direction
        if (!a.due_date && !b.due_date) cmp = 0
        else if (!a.due_date) return 1
        else if (!b.due_date) return -1
        else cmp = a.due_date.localeCompare(b.due_date)
      }
      return annualSortDir === 'asc' ? cmp : -cmp
    })
  }, [annualExpenses, annualSortCol, annualSortDir])

  function toggleAnnualSort(col: typeof annualSortCol) {
    if (annualSortCol === col) setAnnualSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setAnnualSortCol(col); setAnnualSortDir('asc') }
  }
  function toggleSaleSort(col: typeof saleSortCol) {
    if (saleSortCol === col) setSaleSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSaleSortCol(col); setSaleSortDir('desc') }
  }
  function togglePoSort(col: typeof poSortCol) {
    if (poSortCol === col) setPoSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setPoSortCol(col); setPoSortDir('desc') }
  }

  // Running costs summary
  const runningSummary = useMemo(() => {
    const salaryMonthly = salaries.reduce((s, r) => s + r.monthly_salary_aed, 0)
    const opsMonthly = operatingCosts.reduce((s, r) => s + monthlyEquiv(r.cost_aed, r.frequency), 0)
    const totalMonthly = salaryMonthly + opsMonthly
    return { salaryMonthly, opsMonthly, totalMonthly, totalAnnual: totalMonthly * 12 }
  }, [salaries, operatingCosts])

  // Overview stats (cross-tab aggregation)
  const overviewStats = useMemo(() => {
    const totalBilled = saleSummary.paid + saleSummary.pending
    const collectionRate = totalBilled > 0 ? Math.round((saleSummary.paid / totalBilled) * 100) : null
    const netRevenue = saleSummary.paid - poSummary.paid
    const monthsCovered = runningSummary.totalMonthly > 0 && netRevenue > 0
      ? Math.round((netRevenue / runningSummary.totalMonthly) * 10) / 10
      : null
    const today = new Date().toISOString().slice(0, 10)
    const overdueItems = invoices.filter(inv => inv.status !== 'received' && inv.status !== 'cancelled' && inv.due_date && inv.due_date < today)
    const overdueAed = overdueItems.reduce((s, inv) => {
      const fx = rateToAed(inv.currency, currencyRates)
      const remaining = inv.status === 'partial'
        ? (invoiceTotal(inv) - inv.amount_paid) * fx
        : invoiceTotal(inv) * fx
      return s + remaining
    }, 0)
    return { collectionRate, netRevenue, monthsCovered, overdueCount: overdueItems.length, overdueAed }
  }, [saleSummary, poSummary, runningSummary, invoices, currencyRates])

  // Payment forecast
  const forecastItems = useMemo(() => {
    type ForecastItem = { id: string; date: string; label: string; source: 'Purchase Invoice' | 'Annual Expense' | 'Salary'; amountAed: number; days: number; nativeCurrency?: string; nativeAmount?: number }
    const items: ForecastItem[] = []

    for (const inv of purchaseInvoices) {
      if (inv.status !== 'pending' && inv.status !== 'partial') continue
      if (!inv.due_date) continue
      const d = daysUntil(inv.due_date)
      if (d === null || d > forecastDays) continue
      // Use live currency rates for conversion; fall back to stored fx_rate if live rate unavailable
      const liveRate = rateToAed(inv.currency, currencyRates)
      const fx = liveRate !== 1 || inv.currency === 'AED' ? liveRate : inv.fx_rate
      const nativeOutstanding = inv.status === 'partial' ? inv.gross_amount - inv.amount_paid : inv.gross_amount
      const outstanding = nativeOutstanding * fx
      const isNonAed = inv.currency !== 'AED'
      items.push({ id: inv.id, date: inv.due_date, label: inv.supplier + (inv.invoice_number ? ` · ${inv.invoice_number}` : ''), source: 'Purchase Invoice', amountAed: outstanding, days: d, ...(isNonAed && { nativeCurrency: inv.currency, nativeAmount: nativeOutstanding }) })
    }

    for (const exp of annualExpenses) {
      if (!exp.due_date) continue
      const d = daysUntil(exp.due_date)
      if (d === null || d > forecastDays) continue
      items.push({ id: exp.id, date: exp.due_date, label: exp.item, source: 'Annual Expense', amountAed: exp.amount_aed, days: d })
    }

    for (const sal of salaries) {
      if (!sal.payment_due_date) continue
      const d = daysUntil(sal.payment_due_date)
      if (d === null || d > forecastDays) continue
      items.push({ id: sal.id, date: sal.payment_due_date, label: sal.employee + (sal.role ? ` · ${sal.role}` : ''), source: 'Salary', amountAed: sal.monthly_salary_aed, days: d })
    }

    return items.sort((a, b) => a.date.localeCompare(b.date))
  }, [purchaseInvoices, annualExpenses, salaries, forecastDays, currencyRates])

  // VAT by quarter
  const currentQuarterKey = getQuarterKey(new Date().toISOString().slice(0, 10))

  const vatByQuarter = useMemo(() => {
    type OutputLine = { invoiceNumber: string; billedTo: string; currency: string; subtotal: number; vatAed: number; date: string | null }
    type InputLine = { invoiceNumber: string; supplier: string; currency: string; netAmount: number; vatAed: number; date: string | null }
    const map = new Map<string, { outputVat: number; inputVat: number; outputLines: OutputLine[]; inputLines: InputLine[] }>()

    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue
      if (!inv.apply_vat) continue
      const key = getQuarterKey(inv.issue_date)
      if (!key) continue
      const subtotal = (inv.line_items ?? []).reduce((s, l) => s + l.rate * l.qty, 0)
      const rate = rateToAed(inv.currency, currencyRates)
      const vatAed = subtotal * 0.05 * rate
      const entry = map.get(key) ?? { outputVat: 0, inputVat: 0, outputLines: [], inputLines: [] }
      entry.outputVat += vatAed
      entry.outputLines.push({ invoiceNumber: inv.invoice_number, billedTo: inv.billed_to_company ?? inv.billed_to_name ?? '—', currency: inv.currency, subtotal, vatAed, date: inv.issue_date })
      map.set(key, entry)
    }

    for (const inv of purchaseInvoices) {
      if (inv.status === 'cancelled') continue
      if (inv.vat_amount <= 0) continue
      const key = getQuarterKey(inv.issue_date)
      if (!key) continue
      const vatAed = inv.vat_amount * inv.fx_rate
      const entry = map.get(key) ?? { outputVat: 0, inputVat: 0, outputLines: [], inputLines: [] }
      entry.inputVat += vatAed
      entry.inputLines.push({ invoiceNumber: inv.invoice_number, supplier: inv.supplier, currency: inv.currency, netAmount: inv.net_amount, vatAed, date: inv.issue_date })
      map.set(key, entry)
    }

    return Array.from(map.entries())
      .filter(([key]) => key >= VAT_FIRST_PERIOD)
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, { outputVat, inputVat, outputLines, inputLines }]) => ({
        key,
        label: quarterLabel(key),
        dueDate: vatDueDate(key),
        dueDateStr: vatDueDateStr(key),
        outputVat,
        inputVat,
        netVat: outputVat - inputVat,
        outputLines,
        inputLines,
      }))
  }, [invoices, purchaseInvoices, currencyRates])

  const vatDueSoonCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return vatByQuarter.filter(q => {
      const days = Math.ceil((new Date(q.dueDateStr).getTime() - new Date(today).getTime()) / 86400000)
      return days >= 0 && days <= 30
    }).length
  }, [vatByQuarter])

  // Filtered + sorted sales invoices
  const filteredSales = useMemo(() => {
    const q = saleSearch.toLowerCase().trim()
    const list = invoices.filter(inv => {
      if (saleFilter === 'outstanding') { if (inv.status !== 'sent' && inv.status !== 'partial') return false }
      else if (saleFilter !== 'all' && inv.status !== saleFilter) return false
      if (saleDueFrom && (inv.due_date ?? '') < saleDueFrom) return false
      if (saleDueTo && (inv.due_date ?? '') > saleDueTo) return false
      if (q) {
        const haystack = [inv.invoice_number, inv.billed_to_name ?? '', inv.billed_to_company ?? '', inv.project?.name ?? ''].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    return list.sort((a, b) => {
      let cmp = 0
      if (saleSortCol === 'invoice_number') cmp = a.invoice_number.localeCompare(b.invoice_number)
      else if (saleSortCol === 'billed_to_name') cmp = (a.billed_to_name ?? '').localeCompare(b.billed_to_name ?? '')
      else if (saleSortCol === 'project') cmp = (a.project?.name ?? '').localeCompare(b.project?.name ?? '')
      else if (saleSortCol === 'amount') cmp = invoiceTotal(a) - invoiceTotal(b)
      else if (saleSortCol === 'aed') cmp = invoiceTotal(a) * rateToAed(a.currency, currencyRates) - invoiceTotal(b) * rateToAed(b.currency, currencyRates)
      else if (saleSortCol === 'status') cmp = a.status.localeCompare(b.status)
      else {
        const dateA = saleSortCol === 'issue_date' ? a.issue_date : a.due_date
        const dateB = saleSortCol === 'issue_date' ? b.issue_date : b.due_date
        if (!dateA && !dateB) cmp = 0
        else if (!dateA) return 1
        else if (!dateB) return -1
        else cmp = dateA.localeCompare(dateB)
      }
      return saleSortDir === 'asc' ? cmp : -cmp
    })
  }, [invoices, saleFilter, saleSearch, saleDueFrom, saleDueTo, saleSortCol, saleSortDir])

  // Filtered + sorted purchase invoices
  const filteredPo = useMemo(() => {
    const q = poSearch.toLowerCase().trim()
    const list = purchaseInvoices.filter(inv => {
      if (poFilter === 'outstanding') { if (inv.status !== 'pending' && inv.status !== 'partial') return false }
      else if (poFilter !== 'all' && inv.status !== poFilter) return false
      if (poDueFrom && (inv.due_date ?? '') < poDueFrom) return false
      if (poDueTo && (inv.due_date ?? '') > poDueTo) return false
      if (q) {
        const haystack = [inv.invoice_number ?? '', inv.supplier ?? '', inv.project?.name ?? ''].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    return list.sort((a, b) => {
      let cmp = 0
      if (poSortCol === 'invoice_number') cmp = (a.invoice_number ?? '').localeCompare(b.invoice_number ?? '')
      else if (poSortCol === 'supplier') cmp = (a.supplier ?? '').localeCompare(b.supplier ?? '')
      else if (poSortCol === 'project') cmp = (a.project?.name ?? '').localeCompare(b.project?.name ?? '')
      else if (poSortCol === 'gross_amount') cmp = a.gross_amount - b.gross_amount
      else if (poSortCol === 'aed') cmp = a.gross_amount * a.fx_rate - b.gross_amount * b.fx_rate
      else if (poSortCol === 'status') cmp = a.status.localeCompare(b.status)
      else {
        const dateA = poSortCol === 'issue_date' ? a.issue_date : a.due_date
        const dateB = poSortCol === 'issue_date' ? b.issue_date : b.due_date
        if (!dateA && !dateB) cmp = 0
        else if (!dateA) return 1
        else if (!dateB) return -1
        else cmp = dateA.localeCompare(dateB)
      }
      return poSortDir === 'asc' ? cmp : -cmp
    })
  }, [purchaseInvoices, poFilter, poSearch, poDueFrom, poDueTo, poSortCol, poSortDir])

  function handleNewSalesInvoice() {
    router.push('/finance/new')
  }

  function handleNewPurchaseInvoice() {
    router.push('/finance/purchase/new')
  }

  async function handleCloneSale(inv: InvoiceRow) {
    setCloningSaleId(inv.id)
    const supabase = createClient()
    const year = new Date().getFullYear()
    const { data: last } = await supabase
      .from('invoices')
      .select('invoice_number')
      .ilike('invoice_number', `${year}-%`)
      .order('invoice_number', { ascending: false })
      .limit(1)
      .single()
    let seq = 1
    if (last?.invoice_number) {
      const parts = last.invoice_number.split('-')
      seq = (parseInt(parts[1] ?? '0', 10) || 0) + 1
    }
    const invoice_number = `${year}-${String(seq).padStart(4, '0')}`

    const { data: newInv } = await supabase
      .from('invoices')
      .insert({
        invoice_number,
        project_id: inv.project_id,
        currency: inv.currency,
        apply_vat: inv.apply_vat,
        status: 'draft',
        billed_to_name: inv.billed_to_name,
        billed_to_company: inv.billed_to_company,
        billed_to_address: inv.billed_to_address,
        notes: inv.notes,
        amount_paid: 0,
      })
      .select()
      .single()

    if (newInv) {
      const { data: srcItems } = await supabase
        .from('invoice_line_items')
        .select('*')
        .eq('invoice_id', inv.id)
        .order('sort_order')
      if (srcItems && srcItems.length > 0) {
        await supabase.from('invoice_line_items').insert(
          srcItems.map((item, i) => ({
            invoice_id: newInv.id,
            description: item.description,
            rate: item.rate,
            qty: item.qty,
            sort_order: i,
          }))
        )
      }
    }

    setCloningSaleId(null)
    if (newInv) router.push(`/finance/${newInv.id}`)
  }

  async function handleClonePo(inv: PurchaseInvoiceRow) {
    setCloningPoId(inv.id)
    const supabase = createClient()
    const { data: newInv } = await supabase
      .from('purchase_invoices')
      .insert({
        supplier: inv.supplier,
        invoice_number: '',
        project_id: inv.project_id,
        currency: inv.currency,
        net_amount: inv.net_amount,
        vat_rate: inv.vat_rate,
        vat_amount: inv.vat_amount,
        gross_amount: inv.gross_amount,
        fx_rate: inv.fx_rate,
        status: 'pending',
        amount_paid: 0,
        notes: inv.notes,
      })
      .select()
      .single()

    setCloningPoId(null)
    if (newInv) router.push(`/finance/purchase/${newInv.id}`)
  }

  function openNewAnnual() {
    setEditingAnnual(null)
    setAnnualForm(EMPTY_ANNUAL_FORM)
    setAnnualModalOpen(true)
  }

  function openEditAnnual(exp: AnnualExpense) {
    setEditingAnnual(exp)
    setAnnualForm({
      item: exp.item,
      category: exp.category,
      amount_aed: String(exp.amount_aed),
      recurrence_years: String(exp.recurrence_years ?? 1),
      due_date: exp.due_date ?? '',
      notes: exp.notes ?? '',
      document_url: exp.document_url ?? '',
    })
    setAnnualModalOpen(true)
  }

  async function handleSaveAnnual(e: React.FormEvent) {
    e.preventDefault()
    if (!annualForm.item.trim()) return
    setAnnualSaving(true)
    const supabase = createClient()
    const payload = {
      item: annualForm.item.trim(),
      category: annualForm.category,
      amount_aed: parseFloat(annualForm.amount_aed) || 0,
      recurrence_years: parseInt(annualForm.recurrence_years) || 1,
      due_date: annualForm.due_date || null,
      notes: annualForm.notes.trim() || null,
      document_url: annualForm.document_url.trim() || null,
      updated_at: new Date().toISOString(),
    }
    if (editingAnnual) {
      const { data } = await supabase.from('annual_expenses').update(payload).eq('id', editingAnnual.id).select().single()
      if (data) setAnnualExpenses(prev => prev.map(e => e.id === editingAnnual.id ? data as AnnualExpense : e))
    } else {
      const { data } = await supabase.from('annual_expenses').insert(payload).select().single()
      if (data) setAnnualExpenses(prev => [...prev, data as AnnualExpense].sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? '')))
    }
    setAnnualSaving(false)
    setAnnualModalOpen(false)
  }

  async function handleDeleteAnnual() {
    if (!deleteAnnualTarget) return
    setAnnualDeleting(true)
    const supabase = createClient()
    await supabase.from('annual_expenses').delete().eq('id', deleteAnnualTarget.id)
    setAnnualExpenses(prev => prev.filter(e => e.id !== deleteAnnualTarget.id))
    setAnnualDeleting(false)
    setDeleteAnnualTarget(null)
  }

  // ── Salary handlers ──
  function openNewSalary() {
    setEditingSalary(null); setSalaryForm(EMPTY_SALARY_FORM); setSalaryModalOpen(true)
  }
  function openEditSalary(s: Salary) {
    setEditingSalary(s)
    setSalaryForm({ employee: s.employee, role: s.role, monthly_salary_aed: String(s.monthly_salary_aed), payment_due_date: s.payment_due_date ?? '', notes: s.notes ?? '', user_profile_id: s.user_profile_id ?? '' })
    setSalaryModalOpen(true)
  }
  async function handleSaveSalary(e: React.FormEvent) {
    e.preventDefault()
    if (!salaryForm.employee.trim()) return
    setSalarySaving(true)
    const supabase = createClient()
    const payload = {
      employee: salaryForm.employee.trim(),
      role: salaryForm.role.trim(),
      monthly_salary_aed: parseFloat(salaryForm.monthly_salary_aed) || 0,
      payment_due_date: salaryForm.payment_due_date || null,
      notes: salaryForm.notes.trim() || null,
      user_profile_id: salaryForm.user_profile_id || null,
      updated_at: new Date().toISOString(),
    }
    if (editingSalary) {
      const { data } = await supabase.from('salaries').update(payload).eq('id', editingSalary.id).select().single()
      if (data) setSalaries(prev => prev.map(r => r.id === editingSalary.id ? data as Salary : r))
    } else {
      const { data } = await supabase.from('salaries').insert(payload).select().single()
      if (data) setSalaries(prev => [...prev, data as Salary])
    }
    setSalarySaving(false); setSalaryModalOpen(false)
  }
  async function handleDeleteSalary() {
    if (!deleteSalaryTarget) return
    setSalaryDeleting(true)
    const supabase = createClient()
    await supabase.from('salaries').delete().eq('id', deleteSalaryTarget.id)
    setSalaries(prev => prev.filter(r => r.id !== deleteSalaryTarget.id))
    setSalaryDeleting(false); setDeleteSalaryTarget(null)
  }

  // ── Operating cost handlers ──
  function openNewOp() {
    setEditingOp(null); setOpForm(EMPTY_OP_FORM); setOpModalOpen(true)
  }
  function openEditOp(op: OperatingCost) {
    setEditingOp(op)
    setOpForm({ expense_item: op.expense_item, category: op.category, frequency: op.frequency, cost_aed: String(op.cost_aed), notes: op.notes ?? '' })
    setOpModalOpen(true)
  }
  async function handleSaveOp(e: React.FormEvent) {
    e.preventDefault()
    if (!opForm.expense_item.trim()) return
    setOpSaving(true)
    const supabase = createClient()
    const payload = {
      expense_item: opForm.expense_item.trim(),
      category: opForm.category,
      frequency: opForm.frequency,
      cost_aed: parseFloat(opForm.cost_aed) || 0,
      notes: opForm.notes.trim() || null,
      updated_at: new Date().toISOString(),
    }
    if (editingOp) {
      const { data } = await supabase.from('operating_costs').update(payload).eq('id', editingOp.id).select().single()
      if (data) setOperatingCosts(prev => prev.map(r => r.id === editingOp.id ? data as OperatingCost : r))
    } else {
      const { data } = await supabase.from('operating_costs').insert(payload).select().single()
      if (data) setOperatingCosts(prev => [...prev, data as OperatingCost])
    }
    setOpSaving(false); setOpModalOpen(false)
  }
  async function handleDeleteOp() {
    if (!deleteOpTarget) return
    setOpDeleting(true)
    const supabase = createClient()
    await supabase.from('operating_costs').delete().eq('id', deleteOpTarget.id)
    setOperatingCosts(prev => prev.filter(r => r.id !== deleteOpTarget.id))
    setOpDeleting(false); setDeleteOpTarget(null)
  }

  async function handleConfirmDeleteSale() {
    if (!deleteSaleTarget) return
    setDeleting(true)
    const supabase = createClient()
    await supabase.from('invoices').delete().eq('id', deleteSaleTarget.id)
    setDeleting(false)
    setDeleteSaleTarget(null)
    router.refresh()
  }

  async function handleConfirmDeletePo() {
    if (!deletePoTarget) return
    setDeleting(true)
    const supabase = createClient()
    await supabase.from('purchase_invoices').delete().eq('id', deletePoTarget.id)
    setDeleting(false)
    setDeletePoTarget(null)
    router.refresh()
  }

  const saleDateFiltered = saleDueFrom || saleDueTo
  const poDDateFiltered = poDueFrom || poDueTo

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Income / Expenses</h1>
          <p className="text-sm text-gray-500 mt-0.5">Invoices across all projects</p>
        </div>
        {tab === 'sales' ? (
          <Button onClick={handleNewSalesInvoice}>
            <Plus className="w-3.5 h-3.5" />
            New Sales Invoice
          </Button>
        ) : tab === 'purchase' ? (
          <Button onClick={handleNewPurchaseInvoice}>
            <Plus className="w-3.5 h-3.5" />
            New Purchase Invoice
          </Button>
        ) : null}
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 mb-5 border-b border-gray-200">
        {([
          { key: 'overview', label: 'Overview' },
          { key: 'sales', label: 'Sales Invoices' },
          { key: 'purchase', label: 'Purchase Invoices' },
          { key: 'running', label: 'Running Costs' },
          { key: 'vat', label: 'VAT' },
          { key: 'forecast', label: 'Forecast' },
        ] as { key: typeof tab; label: string }[]).map(({ key, label }) => (
          <button
            key={key}
            onClick={() => { setTab(key); router.replace(`/finance?tab=${key}`) }}
            className={cn(
              'px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap',
              tab === key
                ? 'border-gray-900 text-gray-900'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Overview tab */}
      {tab === 'overview' && (
        <>
          {/* Revenue */}
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Revenue</p>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div className="bg-green-50 border border-green-100 rounded-lg px-4 py-3">
              <p className="text-xs font-medium text-green-600 mb-0.5">Collected</p>
              <p className="text-base font-semibold text-green-800">{fmtAed(saleSummary.paid)}</p>
            </div>
            <div className="bg-amber-50 border border-amber-100 rounded-lg px-4 py-3">
              <p className="text-xs font-medium text-amber-600 mb-0.5">Outstanding</p>
              <p className="text-base font-semibold text-amber-800">{fmtAed(saleSummary.owed)}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-lg px-4 py-3">
              <p className="text-xs font-medium text-gray-400 mb-0.5">Collection Rate</p>
              <p className="text-base font-semibold text-gray-900">
                {overviewStats.collectionRate !== null ? `${overviewStats.collectionRate}%` : '—'}
              </p>
            </div>
          </div>

          {/* Costs */}
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Costs</p>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div className="bg-blue-50 border border-blue-100 rounded-lg px-4 py-3">
              <p className="text-xs font-medium text-blue-600 mb-0.5">Monthly Burn</p>
              <p className="text-base font-semibold text-blue-900">{fmtAed(runningSummary.totalMonthly)}</p>
              <p className="text-xs text-blue-400 mt-0.5">
                Salaries {fmtAedShort(runningSummary.salaryMonthly)} · Ops {fmtAedShort(runningSummary.opsMonthly)}
              </p>
            </div>
            <div className="bg-white border border-gray-200 rounded-lg px-4 py-3">
              <p className="text-xs font-medium text-gray-400 mb-0.5">Annual One-offs</p>
              <p className="text-base font-semibold text-gray-900">{fmtAed(annualSummary.annualisedTotal)}</p>
              {annualSummary.annualisedTotal !== annualSummary.total && (
                <p className="text-xs text-gray-400 mt-0.5">Amortised — actual {fmtAedShort(annualSummary.total)}</p>
              )}
            </div>
            <div className={cn('rounded-lg px-4 py-3', poSummary.pending > 0 ? 'bg-amber-50 border border-amber-100' : 'bg-white border border-gray-200')}>
              <p className={cn('text-xs font-medium mb-0.5', poSummary.pending > 0 ? 'text-amber-600' : 'text-gray-400')}>Purchase Outstanding</p>
              <p className={cn('text-base font-semibold', poSummary.pending > 0 ? 'text-amber-800' : 'text-gray-500')}>
                {fmtAed(poSummary.pending)}
              </p>
            </div>
          </div>

          {/* Needs Attention */}
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Needs Attention</p>
          {overviewStats.overdueCount === 0 && annualSummary.overdue === 0 && annualSummary.dueSoon === 0 && vatDueSoonCount === 0 ? (
            <div className="bg-green-50 border border-green-100 rounded-lg px-4 py-2.5 text-sm font-medium text-green-700">
              All clear — no overdue items.
            </div>
          ) : (
            <div className="space-y-1.5">
              {vatDueSoonCount > 0 && (
                <button
                  onClick={() => { setTab('vat'); router.replace('/finance?tab=vat') }}
                  className="w-full text-left bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 hover:bg-amber-100 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-amber-800">
                      VAT return due within 30 days — file now
                    </p>
                    <span className="text-amber-500 text-xs font-medium shrink-0 ml-4">View →</span>
                  </div>
                </button>
              )}
              {annualSummary.overdue > 0 && (
                <button
                  onClick={() => { setTab('running'); router.replace('/finance?tab=running') }}
                  className="w-full text-left bg-red-50 border border-red-100 rounded-lg px-4 py-2.5 hover:bg-red-100 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-red-800">
                      {annualSummary.overdue} annual expense{annualSummary.overdue > 1 ? 's' : ''} overdue
                    </p>
                    <span className="text-red-400 text-xs font-medium shrink-0 ml-4">View →</span>
                  </div>
                </button>
              )}
              {annualSummary.dueSoon > 0 && (
                <button
                  onClick={() => { setTab('running'); router.replace('/finance?tab=running') }}
                  className="w-full text-left bg-amber-50 border border-amber-100 rounded-lg px-4 py-2.5 hover:bg-amber-100 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-amber-800">
                      {annualSummary.dueSoon} renewal{annualSummary.dueSoon > 1 ? 's' : ''} due within 30 days
                    </p>
                    <span className="text-amber-500 text-xs font-medium shrink-0 ml-4">View →</span>
                  </div>
                </button>
              )}
              {overviewStats.overdueCount > 0 && (
                <button
                  onClick={() => setTab('sales')}
                  className="w-full text-left bg-amber-50 border border-amber-100 rounded-lg px-4 py-2.5 hover:bg-amber-100 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-amber-800">
                      {overviewStats.overdueCount} sales invoice{overviewStats.overdueCount > 1 ? 's' : ''} overdue · {fmtAed(overviewStats.overdueAed)}
                    </p>
                    <span className="text-amber-500 text-xs font-medium shrink-0 ml-4">View →</span>
                  </div>
                </button>
              )}
            </div>
          )}

          {/* Upcoming Payments forecast */}
          <div className="mt-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Upcoming Payments</p>
              <div className="flex gap-1">
                {([30, 60, 90] as const).map(d => (
                  <button
                    key={d}
                    onClick={() => setForecastDays(d)}
                    className={cn(
                      'px-3 py-1 text-xs font-medium rounded-lg transition-colors',
                      forecastDays === d
                        ? 'bg-gray-900 text-white'
                        : 'bg-white border border-gray-200 text-gray-500 hover:text-gray-700'
                    )}
                  >
                    {d} days
                  </button>
                ))}
              </div>
            </div>
            {forecastItems.length === 0 ? (
              <div className="bg-white border border-gray-200 rounded-xl px-5 py-6 text-center">
                <p className="text-sm text-gray-400">No payments due in the next {forecastDays} days.</p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Due Date</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Description</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Type</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Amount (AED)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {forecastItems.map(item => (
                      <tr key={`${item.source}-${item.id}`} className={cn('transition-colors', item.days < 0 ? 'bg-red-50/40' : 'hover:bg-gray-50')}>
                        <td className="px-5 py-3 text-gray-700 whitespace-nowrap">
                          <span className={cn('font-medium', item.days < 0 && 'text-red-700')}>
                            {formatDate(item.date)}
                          </span>
                          {item.days < 0 && (
                            <span className="ml-2 text-xs font-medium text-red-600">Overdue</span>
                          )}
                          {item.days === 0 && (
                            <span className="ml-2 text-xs font-medium text-amber-600">Today</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-gray-700">{item.label}</td>
                        <td className="px-5 py-3">
                          <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', FORECAST_SOURCE_STYLES[item.source])}>
                            {item.source}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-medium text-gray-900">
                          <div>AED {item.amountAed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                          {item.nativeCurrency && item.nativeAmount != null && (
                            <div className="text-xs font-normal text-gray-400">{formatAmount(item.nativeCurrency, item.nativeAmount)}</div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-gray-200 bg-gray-50">
                      <td colSpan={3} className="px-5 py-3 text-xs font-semibold text-gray-500">
                        Total due within {forecastDays} days
                      </td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900">
                        AED {forecastItems.reduce((s, i) => s + i.amountAed, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Sales Invoices tab */}
      {tab === 'sales' && (
        <>
          <div className="grid grid-cols-4 gap-3 mb-5">
            <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-green-600 mb-0.5">Total Received</p>
              <p className="text-lg font-semibold text-green-800">{fmtAed(saleSummary.paid)}</p>
            </div>
            <div className={cn('border rounded-xl px-5 py-3.5', saleSummary.owed > 0 ? 'bg-amber-50 border-amber-100' : 'bg-white border-gray-200')}>
              <p className={cn('text-xs font-medium mb-0.5', saleSummary.owed > 0 ? 'text-amber-600' : 'text-gray-400')}>Total Owed</p>
              <p className={cn('text-lg font-semibold', saleSummary.owed > 0 ? 'text-amber-800' : 'text-gray-500')}>{fmtAed(saleSummary.owed)}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-gray-400 mb-0.5">Total Partial</p>
              <p className="text-lg font-semibold text-gray-700">{fmtAed(saleSummary.partialOnly)}</p>
            </div>
            <div className={cn('border rounded-xl px-5 py-3.5', saleSummary.creditNoteOutstanding > 0 ? 'bg-purple-50 border-purple-100' : 'bg-white border-gray-200')}>
              <p className={cn('text-xs font-medium mb-0.5', saleSummary.creditNoteOutstanding > 0 ? 'text-purple-600' : 'text-gray-400')}>Outstanding Credit Notes</p>
              <p className={cn('text-lg font-semibold', saleSummary.creditNoteOutstanding > 0 ? 'text-purple-800' : 'text-gray-500')}>{fmtAed(saleSummary.creditNoteOutstanding)}</p>
            </div>
          </div>

          {/* Filters row */}
          <div className="flex flex-wrap items-center gap-3 mb-5">
            <div className="flex gap-2">
              {SALE_STATUS_FILTERS.map(s => (
                <button
                  key={s}
                  onClick={() => setSaleFilter(s)}
                  className={cn(
                    'px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-all',
                    saleFilter === s
                      ? 'bg-gray-900 text-white'
                      : 'bg-white text-gray-500 border border-gray-200 hover:border-gray-300'
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={saleSearch}
                onChange={e => setSaleSearch(e.target.value)}
                placeholder="Search invoices…"
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-gray-300 placeholder:text-gray-400"
              />
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs text-gray-400 font-medium">Due date</span>
              <Input
                type="date"
                value={saleDueFrom}
                onChange={e => setSaleDueFrom(e.target.value)}
                className="w-36 text-xs py-1.5"
                placeholder="From"
              />
              <span className="text-xs text-gray-400">→</span>
              <Input
                type="date"
                value={saleDueTo}
                onChange={e => setSaleDueTo(e.target.value)}
                className="w-36 text-xs py-1.5"
                placeholder="To"
              />
              {saleDateFiltered && (
                <button
                  onClick={() => { setSaleDueFrom(''); setSaleDueTo('') }}
                  className="text-gray-400 hover:text-gray-700 transition-colors"
                  title="Clear date filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredSales.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <Receipt className="w-10 h-10 text-gray-200 mb-3" />
              <p className="text-sm text-gray-400">No sales invoices match these filters.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="pl-3 pr-1 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={filteredSales.length > 0 && selectedSaleIds.size === filteredSales.length}
                        onChange={() => toggleAllSales(filteredSales)}
                        className="rounded border-gray-300 cursor-pointer"
                      />
                    </th>
                    {([
                      { col: 'billed_to_name', label: 'Billed To', align: 'left' },
                      { col: 'project', label: 'Project', align: 'left' },
                      { col: 'invoice_number', label: 'Invoice #', align: 'left' },
                      { col: 'issue_date', label: 'Issue Date', align: 'left' },
                      { col: 'due_date', label: 'Due Date', align: 'left' },
                      { col: 'amount', label: 'Amount', align: 'right' },
                    ] as { col: typeof saleSortCol; label: string; align: string }[]).map(({ col, label, align }) => (
                      <th
                        key={col}
                        onClick={() => toggleSaleSort(col)}
                        className={cn(
                          'px-3 py-2 text-xs font-semibold text-gray-500 cursor-pointer select-none hover:text-gray-800 transition-colors whitespace-nowrap',
                          align === 'right' ? 'text-right' : 'text-left'
                        )}
                      >
                        <span className="inline-flex items-center gap-1">
                          {label}
                          {saleSortCol === col && (saleSortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                        </span>
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">VAT</th>
                    <th
                      onClick={() => toggleSaleSort('aed')}
                      className="px-3 py-2 text-right text-xs font-semibold text-gray-500 cursor-pointer select-none hover:text-gray-800 transition-colors whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1 justify-end">
                        AED
                        {saleSortCol === 'aed' && (saleSortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSaleSort('status')}
                      className="px-3 py-2 text-left text-xs font-semibold text-gray-500 cursor-pointer select-none hover:text-gray-800 transition-colors whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Status
                        {saleSortCol === 'status' && (saleSortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                      </span>
                    </th>
                    <th className="px-3 py-3 w-16" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {filteredSales.map(inv => {
                    const subtotal = (inv.line_items ?? []).reduce((s, l) => s + l.rate * l.qty, 0)
                    const vatAmount = inv.apply_vat ? subtotal * 0.05 : 0
                    const isOverdue = inv.status !== 'received' && inv.status !== 'cancelled' && (daysUntil(inv.due_date) ?? 1) < 0
                    return (
                      <tr
                        key={inv.id}
                        onClick={() => router.push(`/finance/${inv.id}?from=finance`)}
                        className={cn('cursor-pointer transition-colors group', selectedSaleIds.has(inv.id) ? 'bg-blue-50' : 'hover:bg-gray-50')}
                      >
                        <td className="pl-3 pr-1 py-2 w-8" onClick={e => e.stopPropagation()}>
                          <input type="checkbox" checked={selectedSaleIds.has(inv.id)} onChange={() => toggleSaleRow(inv.id)} className="rounded border-gray-300 cursor-pointer" />
                        </td>
                        <td className="px-3 py-2 text-gray-700 max-w-[180px]">
                          <div className="truncate">{inv.billed_to_name ?? <span className="text-gray-300">—</span>}</div>
                          {inv.billed_to_company && <div className="text-xs text-gray-400 truncate">{inv.billed_to_company}</div>}
                        </td>
                        <td className="px-3 py-2 text-gray-500 max-w-[140px]">
                          {inv.project ? (
                            <Link href={`/projects/${inv.project.id}`} onClick={e => e.stopPropagation()} className="hover:text-gray-900 transition-colors block truncate">
                              {inv.project.name}
                            </Link>
                          ) : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 font-medium text-gray-900"><div className="max-w-[90px] truncate" title={inv.invoice_number}>{inv.invoice_number}</div></td>
                        <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{formatDate(inv.issue_date)}</td>
                        <td className={cn('px-3 py-2 whitespace-nowrap', isOverdue ? 'text-red-600 font-medium' : 'text-gray-500')}>
                          {formatDate(inv.due_date)}
                          {isOverdue && <div className="text-xs font-normal text-red-500">Overdue</div>}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-gray-900">
                          <div className="whitespace-nowrap">{formatAmount(inv.currency, invoiceTotal(inv))}</div>
                          {inv.status === 'partial' && inv.amount_paid > 0 && (
                            <div className="text-xs mt-0.5">
                              <div className="text-green-600 whitespace-nowrap">{formatAmount(inv.currency, inv.amount_paid)} paid</div>
                              <div className="text-amber-600 whitespace-nowrap">{formatAmount(inv.currency, invoiceTotal(inv) - inv.amount_paid)} due</div>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right text-gray-500 whitespace-nowrap">
                          {vatAmount > 0 ? formatAmount(inv.currency, vatAmount) : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-right text-gray-500 whitespace-nowrap">
                          {fmtAed(invoiceTotal(inv) * rateToAed(inv.currency, currencyRates))}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium capitalize', SALE_STATUS_STYLES[inv.status] ?? '')}>
                            {inv.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 w-16">
                          <div className="flex items-center gap-1">
                            <button
                              onClick={e => { e.stopPropagation(); handleCloneSale(inv) }}
                              disabled={cloningSaleId === inv.id}
                              className="p-1 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors disabled:opacity-40"
                              title="Clone invoice"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={e => { e.stopPropagation(); setDeleteSaleTarget(inv) }}
                              className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                              title="Delete invoice"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* Sales selection bar */}
          {selectedSaleIds.size > 0 && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 bg-gray-900 text-white rounded-2xl shadow-xl px-5 py-3">
              <span className="text-sm font-medium">{selectedSaleIds.size} selected</span>
              <button
                onClick={downloadSelectedSales}
                disabled={downloadingSales}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-gray-900 rounded-lg text-xs font-semibold hover:bg-gray-100 disabled:opacity-50 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingSales ? 'Preparing…' : `Download PDF${selectedSaleIds.size > 1 ? 's' : ''}`}
              </button>
              <button onClick={() => setSelectedSaleIds(new Set())} className="text-gray-400 hover:text-white transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      )}

      {/* Purchase Invoices tab */}
      {tab === 'purchase' && (
        <>
          <div className="grid grid-cols-4 gap-3 mb-5">
            <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-green-600 mb-0.5">Total Paid</p>
              <p className="text-lg font-semibold text-green-800">{fmtAed(poSummary.paid)}</p>
            </div>
            <div className={cn('border rounded-xl px-5 py-3.5', poSummary.pending > 0 ? 'bg-amber-50 border-amber-100' : 'bg-white border-gray-200')}>
              <p className={cn('text-xs font-medium mb-0.5', poSummary.pending > 0 ? 'text-amber-600' : 'text-gray-400')}>Total Outstanding</p>
              <p className={cn('text-lg font-semibold', poSummary.pending > 0 ? 'text-amber-800' : 'text-gray-500')}>{fmtAed(poSummary.pending)}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-gray-400 mb-0.5">Total Pending</p>
              <p className="text-lg font-semibold text-gray-700">{fmtAed(poSummary.pendingOnly)}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-gray-400 mb-0.5">Total Partial</p>
              <p className="text-lg font-semibold text-gray-700">{fmtAed(poSummary.partialOnly)}</p>
            </div>
          </div>

          {/* Filters row */}
          <div className="flex flex-wrap items-center gap-3 mb-5">
            <div className="flex gap-2">
              {PO_STATUS_FILTERS.map(s => (
                <button
                  key={s}
                  onClick={() => setPoFilter(s)}
                  className={cn(
                    'px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-all',
                    poFilter === s
                      ? 'bg-gray-900 text-white'
                      : 'bg-white text-gray-500 border border-gray-200 hover:border-gray-300'
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={poSearch}
                onChange={e => setPoSearch(e.target.value)}
                placeholder="Search invoices…"
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-gray-300 placeholder:text-gray-400"
              />
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs text-gray-400 font-medium">Due date</span>
              <Input
                type="date"
                value={poDueFrom}
                onChange={e => setPoDueFrom(e.target.value)}
                className="w-36 text-xs py-1.5"
                placeholder="From"
              />
              <span className="text-xs text-gray-400">→</span>
              <Input
                type="date"
                value={poDueTo}
                onChange={e => setPoDueTo(e.target.value)}
                className="w-36 text-xs py-1.5"
                placeholder="To"
              />
              {poDDateFiltered && (
                <button
                  onClick={() => { setPoDueFrom(''); setPoDueTo('') }}
                  className="text-gray-400 hover:text-gray-700 transition-colors"
                  title="Clear date filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredPo.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <Receipt className="w-10 h-10 text-gray-200 mb-3" />
              <p className="text-sm text-gray-400">No purchase invoices match these filters.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="pl-3 pr-1 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={filteredPo.length > 0 && selectedPoIds.size === filteredPo.length}
                        onChange={() => toggleAllPo(filteredPo)}
                        className="rounded border-gray-300 cursor-pointer"
                      />
                    </th>
                    {([
                      { col: 'supplier', label: 'Supplier', align: 'left' },
                      { col: 'project', label: 'Project', align: 'left' },
                      { col: 'invoice_number', label: 'Invoice #', align: 'left' },
                      { col: 'issue_date', label: 'Issue Date', align: 'left' },
                      { col: 'due_date', label: 'Due Date', align: 'left' },
                      { col: 'gross_amount', label: 'Gross Amount', align: 'right' },
                    ] as { col: typeof poSortCol; label: string; align: string }[]).map(({ col, label, align }) => (
                      <th
                        key={col}
                        onClick={() => togglePoSort(col)}
                        className={cn(
                          'px-3 py-2 text-xs font-semibold text-gray-500 cursor-pointer select-none hover:text-gray-800 transition-colors whitespace-nowrap',
                          align === 'right' ? 'text-right' : 'text-left'
                        )}
                      >
                        <span className="inline-flex items-center gap-1">
                          {label}
                          {poSortCol === col && (poSortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                        </span>
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">VAT</th>
                    <th
                      onClick={() => togglePoSort('aed')}
                      className="px-3 py-2 text-right text-xs font-semibold text-gray-500 cursor-pointer select-none hover:text-gray-800 transition-colors whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1 justify-end">
                        AED
                        {poSortCol === 'aed' && (poSortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                      </span>
                    </th>
                    <th
                      onClick={() => togglePoSort('status')}
                      className="px-3 py-2 text-left text-xs font-semibold text-gray-500 cursor-pointer select-none hover:text-gray-800 transition-colors whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Status
                        {poSortCol === 'status' && (poSortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                      </span>
                    </th>
                    <th className="px-3 py-2 w-16" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {filteredPo.map(inv => {
                    const isOverdue = inv.status !== 'paid' && inv.status !== 'cancelled' && (daysUntil(inv.due_date) ?? 1) < 0
                    return (
                    <tr
                      key={inv.id}
                      onClick={() => router.push(`/finance/purchase/${inv.id}?from=finance`)}
                      className={cn('cursor-pointer transition-colors group', selectedPoIds.has(inv.id) ? 'bg-blue-50' : 'hover:bg-gray-50')}
                    >
                      <td className="pl-3 pr-1 py-2 w-8" onClick={e => e.stopPropagation()}>
                        <input type="checkbox" checked={selectedPoIds.has(inv.id)} onChange={() => togglePoRow(inv.id)} className="rounded border-gray-300 cursor-pointer" />
                      </td>
                      <td className="px-3 py-2 text-gray-700 max-w-[180px]">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="truncate">{inv.supplier || <span className="text-gray-300">—</span>}</span>
                          {inv.invoice_url && (
                            <a
                              href={inv.invoice_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={e => e.stopPropagation()}
                              className="shrink-0 text-gray-300 hover:text-blue-500 transition-colors"
                              title="Open invoice"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-gray-500 max-w-[140px]">
                        {inv.project ? (
                          <Link href={`/projects/${inv.project.id}`} onClick={e => e.stopPropagation()} className="hover:text-gray-900 transition-colors block truncate">
                            {inv.project.name}
                          </Link>
                        ) : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2 font-medium text-gray-900">
                        <div className="max-w-[90px] truncate" title={inv.invoice_number ?? ''}>{inv.invoice_number || <span className="text-gray-300">—</span>}</div>
                      </td>
                      <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{formatDate(inv.issue_date)}</td>
                      <td className={cn('px-3 py-2 whitespace-nowrap', isOverdue ? 'text-red-600 font-medium' : 'text-gray-500')}>
                        {formatDate(inv.due_date)}
                        {isOverdue && <div className="text-xs font-normal text-red-500">Overdue</div>}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-gray-900">
                        <div className="whitespace-nowrap">{formatAmount(inv.currency, inv.gross_amount)}</div>
                        {inv.status === 'partial' && inv.amount_paid > 0 && (
                          <div className="text-xs mt-0.5">
                            <div className="text-green-600 whitespace-nowrap">{formatAmount(inv.currency, inv.amount_paid)} paid</div>
                            <div className="text-amber-600 whitespace-nowrap">{formatAmount(inv.currency, inv.gross_amount - inv.amount_paid)} due</div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-500 whitespace-nowrap">
                        {inv.vat_amount > 0 ? formatAmount(inv.currency, inv.vat_amount) : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-500 whitespace-nowrap">
                        {fmtAed(inv.gross_amount * (inv.currency === 'AED' || inv.fx_rate !== 1 ? inv.fx_rate : rateToAed(inv.currency, currencyRates)))}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium capitalize', PO_STATUS_STYLES[inv.status] ?? '')}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 w-16">
                        <div className="flex items-center gap-1">
                          <button
                            onClick={e => { e.stopPropagation(); handleClonePo(inv) }}
                            disabled={cloningPoId === inv.id}
                            className="p-1 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors disabled:opacity-40"
                            title="Clone invoice"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); setDeletePoTarget(inv) }}
                            className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Delete invoice"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* Purchase selection bar */}
          {selectedPoIds.size > 0 && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 bg-gray-900 text-white rounded-2xl shadow-xl px-5 py-3">
              <span className="text-sm font-medium">{selectedPoIds.size} selected</span>
              <button
                onClick={downloadSelectedPo}
                disabled={downloadingPo}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-gray-900 rounded-lg text-xs font-semibold hover:bg-gray-100 disabled:opacity-50 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingPo ? 'Preparing…' : 'Download CSV'}
              </button>
              <button onClick={() => setSelectedPoIds(new Set())} className="text-gray-400 hover:text-white transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      )}

      {/* VAT Liability Summary tab */}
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
                <p className="text-xs text-blue-500 mt-0.5">Next filing: 1 Jan 2027</p>
              </div>
            </div>
          </div>

          {(() => {
            const todayStr = new Date().toISOString().slice(0, 10)
            const dueSoon = vatByQuarter.filter(q => {
              const days = Math.ceil((new Date(q.dueDateStr).getTime() - new Date(todayStr).getTime()) / 86400000)
              return days >= 0 && days <= 30
            })
            if (dueSoon.length === 0) return null
            return (
              <div className="mb-5 bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex items-start gap-3">
                <span className="text-amber-500 mt-0.5 shrink-0">⚠</span>
                <div>
                  <p className="text-sm font-semibold text-amber-800">VAT return due soon</p>
                  {dueSoon.map(q => {
                    const days = Math.ceil((new Date(q.dueDateStr).getTime() - new Date(todayStr).getTime()) / 86400000)
                    return (
                      <p key={q.key} className="text-xs text-amber-700 mt-0.5">
                        {q.label} return due <span className="font-semibold">{q.dueDate}</span> — {days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} remaining`}
                      </p>
                    )
                  })}
                </div>
              </div>
            )
          })()}

          {vatByQuarter.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <Receipt className="w-10 h-10 text-gray-200 mb-3" />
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
                    const isCurrent = q.key === currentQuarterKey
                    const today = new Date().toISOString().slice(0, 10)
                    const isOverdue = !isCurrent && q.dueDateStr < today
                    const daysUntilDue = Math.ceil((new Date(q.dueDateStr).getTime() - new Date(today).getTime()) / 86400000)
                    const isDueSoon = !isOverdue && daysUntilDue >= 0 && daysUntilDue <= 30
                    const isExpanded = expandedVatQuarter === q.key
                    return (
                      <React.Fragment key={q.key}>
                        <tr
                          onClick={() => setExpandedVatQuarter(isExpanded ? null : q.key)}
                          className={cn('transition-colors cursor-pointer', isDueSoon ? 'bg-amber-50/60 hover:bg-amber-50' : isCurrent ? 'bg-blue-50/50 hover:bg-blue-50' : 'hover:bg-gray-50', isExpanded && '!bg-gray-50')}
                        >
                          <td className="px-5 py-4 font-semibold text-gray-900">
                            <div className="flex items-center gap-2">
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400" />}
                              <span>{q.label}</span>
                              {isCurrent && <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700">Current</span>}
                            </div>
                          </td>
                          <td className="px-5 py-4 text-right font-medium text-gray-900">{fmtAed(q.outputVat)}</td>
                          <td className="px-5 py-4 text-right text-gray-700">
                            {q.inputVat > 0 ? fmtAed(q.inputVat) : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-5 py-4 text-right">
                            {q.netVat >= 0
                              ? <span className="font-semibold text-gray-900">{fmtAed(q.netVat)}</span>
                              : <span className="font-semibold text-green-700">({fmtAed(Math.abs(q.netVat))})</span>}
                          </td>
                          <td className={cn('px-5 py-4 whitespace-nowrap', isDueSoon ? 'font-semibold text-amber-700' : 'text-gray-500')}>{q.dueDate}</td>
                          <td className="px-5 py-4">
                            {isOverdue ? (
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
                              <div className="grid grid-cols-2 gap-6">
                                {/* Output VAT detail */}
                                <div>
                                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Output VAT — Sales Invoices ({q.outputLines.length})</p>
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
                                {/* Input VAT detail */}
                                <div>
                                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Input VAT — Purchase Invoices ({q.inputLines.length})</p>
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

      {/* Add / Edit Annual Expense modal */}
      <Modal
        open={annualModalOpen}
        onClose={() => setAnnualModalOpen(false)}
        title={editingAnnual ? 'Edit Expense' : 'Add Annual Expense'}
      >
        <form onSubmit={handleSaveAnnual} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Item *</label>
            <Input
              value={annualForm.item}
              onChange={e => setAnnualForm(f => ({ ...f, item: e.target.value }))}
              placeholder="e.g. Licence Renewal"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Category</label>
              <Select
                value={annualForm.category}
                onChange={e => setAnnualForm(f => ({ ...f, category: e.target.value }))}
                options={ANNUAL_CATEGORIES.map(c => ({ value: c, label: c }))}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Amount (AED)</label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={annualForm.amount_aed}
                onChange={e => setAnnualForm(f => ({ ...f, amount_aed: e.target.value }))}
                placeholder="0.00"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Recurrence</label>
            <Select
              value={annualForm.recurrence_years}
              onChange={e => setAnnualForm(f => ({ ...f, recurrence_years: e.target.value }))}
              options={[
                { value: '1', label: 'Every year' },
                { value: '2', label: 'Every 2 years' },
                { value: '3', label: 'Every 3 years' },
              ]}
            />
            {annualForm.recurrence_years !== '1' && annualForm.amount_aed && (
              <p className="text-xs text-gray-400">
                Per-year cost: AED {(parseFloat(annualForm.amount_aed) / parseInt(annualForm.recurrence_years)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Due Date</label>
            <Input
              type="date"
              value={annualForm.due_date}
              onChange={e => setAnnualForm(f => ({ ...f, due_date: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Document Link</label>
            <Input
              value={annualForm.document_url}
              onChange={e => setAnnualForm(f => ({ ...f, document_url: e.target.value }))}
              placeholder="https://drive.google.com/…"
              type="url"
            />
            <p className="text-xs text-gray-400">Paste the Google Drive link for the related document (e.g. licence certificate).</p>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Notes</label>
            <Textarea
              value={annualForm.notes}
              onChange={e => setAnnualForm(f => ({ ...f, notes: e.target.value }))}
              placeholder="Any additional notes…"
              rows={2}
            />
          </div>
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" onClick={() => setAnnualModalOpen(false)} className="flex-1">Cancel</Button>
            <Button type="submit" disabled={annualSaving} className="flex-1">
              {annualSaving ? 'Saving…' : editingAnnual ? 'Save Changes' : 'Add Expense'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete annual expense modal */}
      <Modal open={!!deleteAnnualTarget} onClose={() => setDeleteAnnualTarget(null)} title="Delete expense?">
        {deleteAnnualTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-red-50 border border-red-100 px-4 py-3">
              <p className="text-sm font-medium text-red-800">{deleteAnnualTarget.item}</p>
              <p className="text-sm text-red-600 mt-0.5">AED {deleteAnnualTarget.amount_aed.toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
            </div>
            <p className="text-sm text-gray-600">This will permanently delete this expense. This cannot be undone.</p>
            <div className="flex gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => setDeleteAnnualTarget(null)} className="flex-1">Cancel</Button>
              <button
                onClick={handleDeleteAnnual}
                disabled={annualDeleting}
                className="flex-1 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {annualDeleting ? 'Deleting…' : 'Yes, delete it'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Running Costs tab */}
      {tab === 'running' && (
        <>
          {/* Summary bar */}
          <div className="grid grid-cols-4 gap-3 mb-6">
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-gray-400 mb-0.5">Salary (Monthly)</p>
              <p className="text-lg font-semibold text-gray-900">{fmtAed(runningSummary.salaryMonthly)}</p>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-gray-400 mb-0.5">Operating (Monthly)</p>
              <p className="text-lg font-semibold text-gray-900">{fmtAed(runningSummary.opsMonthly)}</p>
            </div>
            <div className="bg-blue-50 border border-blue-100 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-blue-600 mb-0.5">Total Monthly</p>
              <p className="text-lg font-semibold text-blue-900">{fmtAed(runningSummary.totalMonthly)}</p>
            </div>
            <div className="bg-gray-50 border border-gray-200 rounded-xl px-5 py-3.5">
              <p className="text-xs font-medium text-gray-500 mb-0.5">True Annual Total</p>
              <p className="text-lg font-semibold text-gray-900">{fmtAed(runningSummary.totalAnnual + annualSummary.annualisedTotal)}</p>
              <p className="text-xs text-gray-400 mt-0.5">Recurring + {fmtAedShort(annualSummary.annualisedTotal)} overhead</p>
            </div>
          </div>

          {/* Salaries section */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-gray-900">Salaries</h2>
              <Button variant="secondary" onClick={openNewSalary}>
                <Plus className="w-3.5 h-3.5" />
                Add Employee
              </Button>
            </div>
            {salaries.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 px-5 py-8 text-center">
                <p className="text-sm text-gray-400">No salaries recorded yet.</p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Employee</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Role</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Next Payment Date</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Monthly (AED)</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Notes</th>
                      <th className="px-3 py-3 w-16" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {salaries.map(s => (
                      <tr key={s.id} className="hover:bg-gray-50 transition-colors group">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            {s.user_profile && (
                              <span
                                className="w-5 h-5 rounded-full flex items-center justify-center text-white text-[10px] font-semibold shrink-0"
                                style={{ backgroundColor: s.user_profile.color ?? '#6b7280' }}
                                title={s.user_profile.email}
                              >
                                {(s.user_profile.first_name?.[0] ?? s.user_profile.email[0]).toUpperCase()}
                              </span>
                            )}
                            <span className="font-medium text-gray-900">{s.employee}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-gray-500">{s.role || '—'}</td>
                        <td className="px-5 py-3 text-gray-500">
                          {s.payment_due_date ? new Date(s.payment_due_date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                        </td>
                        <td className="px-5 py-3 text-right font-medium text-gray-900">
                          {s.monthly_salary_aed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3 text-gray-400 text-xs">{s.notes || '—'}</td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all">
                            <button onClick={() => openEditSalary(s)} className="text-gray-300 hover:text-gray-700 transition-colors">
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setDeleteSalaryTarget(s)} className="text-gray-300 hover:text-red-500 transition-colors">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-gray-200 bg-gray-50">
                      <td colSpan={3} className="px-5 py-3 text-xs font-semibold text-gray-500">Total Monthly Salaries</td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900">
                        {runningSummary.salaryMonthly.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Operating Costs section */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-gray-900">Operating Costs</h2>
              <Button variant="secondary" onClick={openNewOp}>
                <Plus className="w-3.5 h-3.5" />
                Add Cost
              </Button>
            </div>
            {operatingCosts.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 px-5 py-8 text-center">
                <p className="text-sm text-gray-400">No operating costs recorded yet.</p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Item</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Category</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Frequency</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Cost (AED)</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500">Monthly Equiv</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500">Notes</th>
                      <th className="px-3 py-3 w-16" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {operatingCosts.map(op => {
                      const monthly = monthlyEquiv(op.cost_aed, op.frequency)
                      return (
                        <tr key={op.id} className="hover:bg-gray-50 transition-colors group">
                          <td className="px-5 py-3 font-medium text-gray-900">{op.expense_item}</td>
                          <td className="px-5 py-3 text-gray-500">{op.category}</td>
                          <td className="px-5 py-3 text-gray-500 capitalize">{op.frequency}</td>
                          <td className="px-5 py-3 text-right font-medium text-gray-900">
                            {op.cost_aed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3 text-right text-gray-500">
                            {monthly.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3 text-gray-400 text-xs">{op.notes || '—'}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all">
                              <button onClick={() => openEditOp(op)} className="text-gray-300 hover:text-gray-700 transition-colors">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => setDeleteOpTarget(op)} className="text-gray-300 hover:text-red-500 transition-colors">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-gray-200 bg-gray-50">
                      <td colSpan={4} className="px-5 py-3 text-xs font-semibold text-gray-500">Total Monthly Operating</td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900">
                        {runningSummary.opsMonthly.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Annual Expenses section */}
          <div className="mt-8">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-semibold text-gray-900">Annual Expenses</h2>
                {annualSummary.overdue > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700">
                    {annualSummary.overdue} overdue
                  </span>
                )}
                {annualSummary.dueSoon > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700">
                    {annualSummary.dueSoon} due soon
                  </span>
                )}
              </div>
              <Button variant="secondary" onClick={openNewAnnual}>
                <Plus className="w-3.5 h-3.5" />
                Add Expense
              </Button>
            </div>
            {annualExpenses.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 px-5 py-8 text-center">
                <p className="text-sm text-gray-400">No annual expenses recorded yet.</p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      {([
                        { col: 'item', label: 'Item', align: 'left' },
                        { col: 'category', label: 'Category', align: 'left' },
                        { col: 'due_date', label: 'Due Date', align: 'left' },
                        { col: null, label: 'Days', align: 'center' },
                        { col: 'amount_aed', label: 'Amount (AED)', align: 'right' },
                        { col: null, label: 'Per Year', align: 'right' },
                        { col: null, label: 'Status', align: 'left' },
                        { col: null, label: 'Document', align: 'left' },
                        { col: null, label: 'Notes', align: 'left' },
                      ] as { col: typeof annualSortCol | null; label: string; align: string }[]).map(({ col, label, align }) => (
                        <th
                          key={label}
                          className={cn(
                            'px-5 py-3 text-xs font-semibold text-gray-500',
                            align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
                            col ? 'cursor-pointer select-none hover:text-gray-800 transition-colors' : ''
                          )}
                          onClick={col ? () => toggleAnnualSort(col) : undefined}
                        >
                          <span className="inline-flex items-center gap-1">
                            {label}
                            {col && annualSortCol === col && (
                              annualSortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
                            )}
                          </span>
                        </th>
                      ))}
                      <th className="px-3 py-3 w-16" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {sortedAnnualExpenses.map(exp => {
                      const days = daysUntil(exp.due_date)
                      return (
                        <tr key={exp.id} className="hover:bg-gray-50 transition-colors group">
                          <td className="px-5 py-3 font-medium text-gray-900">{exp.item}</td>
                          <td className="px-5 py-3 text-gray-500">{exp.category}</td>
                          <td className="px-5 py-3 text-gray-500">{formatDate(exp.due_date)}</td>
                          <td className="px-5 py-3 text-center">
                            {days !== null ? (
                              <span className={cn('text-xs font-medium', days < 0 ? 'text-red-600' : days <= 30 ? 'text-amber-600' : 'text-gray-400')}>
                                {days < 0 ? `${Math.abs(days)}d ago` : `${days}d`}
                              </span>
                            ) : '—'}
                          </td>
                          <td className="px-5 py-3 text-right font-medium text-gray-900">
                            {exp.amount_aed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            {(exp.recurrence_years ?? 1) > 1 && (
                              <div className="text-xs font-normal text-gray-400">every {exp.recurrence_years}y</div>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right text-gray-500">
                            {(exp.recurrence_years ?? 1) > 1
                              ? (exp.amount_aed / exp.recurrence_years).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                              : <span className="text-gray-300">—</span>
                            }
                          </td>
                          <td className="px-5 py-3"><AnnualStatusBadge dueDate={exp.due_date} /></td>
                          <td className="px-5 py-3">
                            {exp.document_url ? (
                              <a href={exp.document_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 transition-colors">
                                <ExternalLink className="w-3 h-3" />
                                Open
                              </a>
                            ) : (
                              <span className="text-gray-300 text-xs">—</span>
                            )}
                          </td>
                          <td className="px-5 py-3 text-gray-400 text-xs max-w-[160px] truncate">{exp.notes || '—'}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all">
                              <button onClick={() => openEditAnnual(exp)} className="text-gray-300 hover:text-gray-700 transition-colors">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => setDeleteAnnualTarget(exp)} className="text-gray-300 hover:text-red-500 transition-colors">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-gray-200 bg-gray-50">
                      <td colSpan={4} className="px-5 py-3 text-xs font-semibold text-gray-500">Total Annual Overhead</td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900">
                        {annualSummary.total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900">
                        {annualSummary.annualisedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td colSpan={4} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Add/Edit Salary modal */}
      <Modal open={salaryModalOpen} onClose={() => setSalaryModalOpen(false)} title={editingSalary ? 'Edit Salary' : 'Add Employee'}>
        <form onSubmit={handleSaveSalary} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">System User</label>
            <select
              value={salaryForm.user_profile_id}
              onChange={e => {
                const uid = e.target.value
                setSalaryForm(f => {
                  const user = allUsers.find(u => u.id === uid)
                  const autoName = user ? [user.first_name, user.surname].filter(Boolean).join(' ') : f.employee
                  return { ...f, user_profile_id: uid, employee: uid && !f.employee ? autoName : f.employee }
                })
              }}
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-black/10 bg-white"
            >
              <option value="">— Not linked —</option>
              {allUsers.map(u => (
                <option key={u.id} value={u.id}>
                  {[u.first_name, u.surname].filter(Boolean).join(' ') || u.email}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Employee Name *</label>
              <Input value={salaryForm.employee} onChange={e => setSalaryForm(f => ({ ...f, employee: e.target.value }))} placeholder="Full name" required />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Role / Title</label>
              <Input value={salaryForm.role} onChange={e => setSalaryForm(f => ({ ...f, role: e.target.value }))} placeholder="e.g. CEO" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Monthly Salary (AED)</label>
              <Input type="number" step="0.01" min="0" value={salaryForm.monthly_salary_aed} onChange={e => setSalaryForm(f => ({ ...f, monthly_salary_aed: e.target.value }))} placeholder="0.00" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Next Payment Date</label>
              <Input type="date" value={salaryForm.payment_due_date} onChange={e => setSalaryForm(f => ({ ...f, payment_due_date: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Notes</label>
            <Textarea value={salaryForm.notes} onChange={e => setSalaryForm(f => ({ ...f, notes: e.target.value }))} rows={2} placeholder="Any notes…" />
          </div>
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" onClick={() => setSalaryModalOpen(false)} className="flex-1">Cancel</Button>
            <Button type="submit" disabled={salarySaving} className="flex-1">{salarySaving ? 'Saving…' : editingSalary ? 'Save Changes' : 'Add Employee'}</Button>
          </div>
        </form>
      </Modal>

      {/* Delete Salary modal */}
      <Modal open={!!deleteSalaryTarget} onClose={() => setDeleteSalaryTarget(null)} title="Remove employee?">
        {deleteSalaryTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-red-50 border border-red-100 px-4 py-3">
              <p className="text-sm font-medium text-red-800">{deleteSalaryTarget.employee}</p>
              <p className="text-sm text-red-600 mt-0.5">{deleteSalaryTarget.role} — AED {deleteSalaryTarget.monthly_salary_aed.toLocaleString('en-US', { minimumFractionDigits: 2 })}/mo</p>
            </div>
            <p className="text-sm text-gray-600">This will permanently remove this salary record. This cannot be undone.</p>
            <div className="flex gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => setDeleteSalaryTarget(null)} className="flex-1">Cancel</Button>
              <button onClick={handleDeleteSalary} disabled={salaryDeleting} className="flex-1 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors disabled:opacity-50">
                {salaryDeleting ? 'Removing…' : 'Yes, remove it'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add/Edit Operating Cost modal */}
      <Modal open={opModalOpen} onClose={() => setOpModalOpen(false)} title={editingOp ? 'Edit Operating Cost' : 'Add Operating Cost'}>
        <form onSubmit={handleSaveOp} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Item *</label>
            <Input value={opForm.expense_item} onChange={e => setOpForm(f => ({ ...f, expense_item: e.target.value }))} placeholder="e.g. Office 365 Subscription" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Category</label>
              <Select value={opForm.category} onChange={e => setOpForm(f => ({ ...f, category: e.target.value }))} options={OP_CATEGORIES.map(c => ({ value: c, label: c }))} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-700">Frequency</label>
              <Select value={opForm.frequency} onChange={e => setOpForm(f => ({ ...f, frequency: e.target.value as OperatingCost['frequency'] }))} options={FREQ_OPTIONS} />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Cost (AED)</label>
            <Input type="number" step="0.01" min="0" value={opForm.cost_aed} onChange={e => setOpForm(f => ({ ...f, cost_aed: e.target.value }))} placeholder="0.00" />
            {opForm.frequency !== 'monthly' && opForm.cost_aed && (
              <p className="text-xs text-gray-400">
                Monthly equivalent: AED {monthlyEquiv(parseFloat(opForm.cost_aed) || 0, opForm.frequency).toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-700">Notes</label>
            <Textarea value={opForm.notes} onChange={e => setOpForm(f => ({ ...f, notes: e.target.value }))} rows={2} placeholder="Any notes…" />
          </div>
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" onClick={() => setOpModalOpen(false)} className="flex-1">Cancel</Button>
            <Button type="submit" disabled={opSaving} className="flex-1">{opSaving ? 'Saving…' : editingOp ? 'Save Changes' : 'Add Cost'}</Button>
          </div>
        </form>
      </Modal>

      {/* Delete Operating Cost modal */}
      <Modal open={!!deleteOpTarget} onClose={() => setDeleteOpTarget(null)} title="Delete operating cost?">
        {deleteOpTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-red-50 border border-red-100 px-4 py-3">
              <p className="text-sm font-medium text-red-800">{deleteOpTarget.expense_item}</p>
              <p className="text-sm text-red-600 mt-0.5 capitalize">{deleteOpTarget.frequency} — AED {deleteOpTarget.cost_aed.toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
            </div>
            <p className="text-sm text-gray-600">This will permanently delete this cost. This cannot be undone.</p>
            <div className="flex gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => setDeleteOpTarget(null)} className="flex-1">Cancel</Button>
              <button onClick={handleDeleteOp} disabled={opDeleting} className="flex-1 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors disabled:opacity-50">
                {opDeleting ? 'Deleting…' : 'Yes, delete it'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete sales invoice modal */}
      <Modal open={!!deleteSaleTarget} onClose={() => setDeleteSaleTarget(null)} title="Delete sales invoice?">
        {deleteSaleTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-red-50 border border-red-100 px-4 py-3">
              <p className="text-sm font-medium text-red-800">{deleteSaleTarget.invoice_number}</p>
              <p className="text-sm text-red-600 mt-0.5">
                {deleteSaleTarget.billed_to_name ?? 'No recipient'}
                {deleteSaleTarget.billed_to_company ? ` · ${deleteSaleTarget.billed_to_company}` : ''}
              </p>
            </div>
            <p className="text-sm text-gray-600">This will permanently delete the invoice and all its line items. This cannot be undone.</p>
            <div className="flex gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => setDeleteSaleTarget(null)} className="flex-1">Cancel</Button>
              <button
                onClick={handleConfirmDeleteSale}
                disabled={deleting}
                className="flex-1 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Yes, delete it'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete purchase invoice modal */}
      <Modal open={!!deletePoTarget} onClose={() => setDeletePoTarget(null)} title="Delete purchase invoice?">
        {deletePoTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-red-50 border border-red-100 px-4 py-3">
              <p className="text-sm font-medium text-red-800">
                {deletePoTarget.supplier || 'No supplier'}
              </p>
              {deletePoTarget.invoice_number && (
                <p className="text-sm text-red-600 mt-0.5">{deletePoTarget.invoice_number}</p>
              )}
              {deletePoTarget.gross_amount > 0 && (
                <p className="text-sm text-red-600 mt-0.5">{formatAmount(deletePoTarget.currency, deletePoTarget.gross_amount)}</p>
              )}
            </div>
            <p className="text-sm text-gray-600">This will permanently delete the purchase invoice. This cannot be undone.</p>
            <div className="flex gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => setDeletePoTarget(null)} className="flex-1">Cancel</Button>
              <button
                onClick={handleConfirmDeletePo}
                disabled={deleting}
                className="flex-1 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Yes, delete it'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Forecast tab */}
      {tab === 'forecast' && (() => {
        type FcastRow = { id: string; date: string | null; project: string | null; projectId: string | null; description: string; type: string; currency: string; amount: number; aedAmount: number }

        const expectedIn: FcastRow[] = [
          ...invoices
            .filter(inv => inv.project !== null && inv.project.status !== 'completed' && inv.status !== 'received' && inv.status !== 'cancelled')
            .map(inv => {
              const total = invoiceTotal(inv)
              const aed = total * rateToAed(inv.currency, currencyRates)
              const desc = [inv.invoice_number, inv.billed_to_name].filter(Boolean).join(' · ')
              return { id: inv.id, date: inv.due_date, project: inv.project?.name ?? null, projectId: inv.project?.id ?? null, description: desc || inv.invoice_number, type: 'Sales Invoice', currency: inv.currency, amount: total, aedAmount: aed }
            }),
          ...projectIncome.filter(inc => inc.project?.status !== 'completed').map(inc => ({
            id: inc.id,
            date: inc.date,
            project: inc.project?.name ?? null,
            projectId: inc.project?.id ?? null,
            description: inc.description,
            type: 'Income',
            currency: inc.currency,
            amount: inc.amount,
            aedAmount: inc.amount * rateToAed(inc.currency, currencyRates),
          })),
        ].sort((a, b) => {
          if (!a.date && !b.date) return 0
          if (!a.date) return 1
          if (!b.date) return -1
          return a.date.localeCompare(b.date)
        })

        const expectedOut: FcastRow[] = [
          ...purchaseInvoices
            .filter(inv => inv.project !== null && inv.project.status !== 'completed' && inv.status !== 'paid' && inv.status !== 'cancelled')
            .map(inv => {
              const liveRate = rateToAed(inv.currency, currencyRates)
              const fx = liveRate !== 1 || inv.currency === 'AED' ? liveRate : inv.fx_rate
              const outstanding = inv.status === 'partial' ? inv.gross_amount - inv.amount_paid : inv.gross_amount
              const desc = [inv.supplier, inv.invoice_number].filter(Boolean).join(' · ')
              return { id: inv.id, date: inv.due_date, project: inv.project?.name ?? null, projectId: inv.project?.id ?? null, description: desc || 'Purchase Invoice', type: 'Purchase Invoice', currency: inv.currency, amount: outstanding, aedAmount: outstanding * fx }
            }),
          ...projectExpenses.filter(exp => exp.project?.status !== 'completed').map(exp => ({
            id: exp.id,
            date: exp.date,
            project: exp.project?.name ?? null,
            projectId: exp.project?.id ?? null,
            description: exp.description,
            type: 'Expense',
            currency: exp.currency,
            amount: exp.amount,
            aedAmount: exp.amount * rateToAed(exp.currency, currencyRates),
          })),
        ].sort((a, b) => {
          if (!a.date && !b.date) return 0
          if (!a.date) return 1
          if (!b.date) return -1
          return a.date.localeCompare(b.date)
        })

        const totalIn = expectedIn.reduce((s, r) => s + r.aedAmount, 0)
        const totalOut = expectedOut.reduce((s, r) => s + r.aedAmount, 0)
        const net = totalIn - totalOut

        const TYPE_STYLES: Record<string, string> = {
          'Sales Invoice': 'bg-blue-50 text-blue-700',
          'Income': 'bg-green-50 text-green-700',
          'Purchase Invoice': 'bg-amber-50 text-amber-700',
          'Expense': 'bg-orange-50 text-orange-700',
        }

        const renderTable = (rows: FcastRow[]) => rows.length === 0 ? (
          <p className="px-5 py-4 text-sm text-gray-400">Nothing to show.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50/50">
                <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-400">Date</th>
                <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-400">Project</th>
                <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-400">Description</th>
                <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-400">Type</th>
                <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-400">Amount</th>
                <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-400">AED equiv.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map(row => (
                <tr key={row.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-5 py-3 text-gray-500 text-xs whitespace-nowrap">{formatDate(row.date)}</td>
                  <td className="px-5 py-3 text-xs">
                    {row.projectId
                      ? <Link href={`/projects/${row.projectId}`} className="text-gray-700 hover:underline">{row.project ?? '—'}</Link>
                      : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-5 py-3 text-gray-900">{row.description}</td>
                  <td className="px-5 py-3">
                    <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', TYPE_STYLES[row.type] ?? 'bg-gray-100 text-gray-600')}>
                      {row.type}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-gray-900">{formatAmount(row.currency, row.amount)}</td>
                  <td className="px-5 py-3 text-right text-gray-400 text-xs">
                    {row.currency !== 'AED' ? fmtAed(row.aedAmount) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )

        return (
          <>
            <div className="grid grid-cols-3 gap-3 mb-6">
              <div className="bg-green-50 border border-green-100 rounded-xl px-5 py-3.5">
                <p className="text-xs font-medium text-green-600 mb-0.5">Expected In</p>
                <p className="text-lg font-semibold text-green-800">{fmtAed(totalIn)}</p>
                <p className="text-xs text-green-600 mt-0.5">{expectedIn.length} item{expectedIn.length !== 1 ? 's' : ''}</p>
              </div>
              <div className="bg-red-50 border border-red-100 rounded-xl px-5 py-3.5">
                <p className="text-xs font-medium text-red-600 mb-0.5">Expected Out</p>
                <p className="text-lg font-semibold text-red-800">{fmtAed(totalOut)}</p>
                <p className="text-xs text-red-600 mt-0.5">{expectedOut.length} item{expectedOut.length !== 1 ? 's' : ''}</p>
              </div>
              <div className={cn('border rounded-xl px-5 py-3.5', net >= 0 ? 'bg-green-50 border-green-100' : 'bg-red-50 border-red-100')}>
                <p className={cn('text-xs font-medium mb-0.5', net >= 0 ? 'text-green-600' : 'text-red-600')}>Net Position</p>
                <p className={cn('text-lg font-semibold', net >= 0 ? 'text-green-800' : 'text-red-800')}>{fmtAed(net)}</p>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 mb-6 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900">Expected In</h3>
              </div>
              {renderTable(expectedIn)}
            </div>

            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900">Expected Out</h3>
              </div>
              {renderTable(expectedOut)}
            </div>
          </>
        )
      })()}
    </div>
  )
}
