'use client'

import React, { useState, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { X, Check, ExternalLink, Link2, Search } from 'lucide-react'
import { BankTransaction } from '@/lib/supabase/types'
import { cn } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'

// ── Types ────────────────────────────────────────────────────────────────────

type Tab = 'sales-exceptions' | 'purchase-exceptions' | 'large-exceptions' | 'recon-report'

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
  invoices: SalesInvoice[]
  currencyRates: CurrencyRate[]
  purchaseInvoices: PurchaseInvoice[]
  paymentLinks: PaymentLink[]
  initialTab: Tab
}

// ── Helpers ──────────────────────────────────────────────────────────────────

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

// ── Main component ───────────────────────────────────────────────────────────

export function ExceptionsClient({
  transactions,
  invoices,
  currencyRates,
  purchaseInvoices,
  paymentLinks: initialPaymentLinks,
  initialTab,
}: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [paymentLinks, setPaymentLinks] = useState<PaymentLink[]>(initialPaymentLinks)

  // Link Payment modal (from invoice → pick transaction)
  const [linkModal, setLinkModal] = useState<{ invoiceId: string; invoiceLabel: string } | null>(null)
  const [linkSearch, setLinkSearch] = useState('')
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null)
  const [linkSaving, setLinkSaving] = useState(false)

  // Link Invoice modal (from transaction → pick invoice)
  const [txLinkModal, setTxLinkModal] = useState<{ txId: string; txLabel: string } | null>(null)
  const [txLinkSearch, setTxLinkSearch] = useState('')
  const [txLinkInvoiceType, setTxLinkInvoiceType] = useState<'purchase' | 'sales'>('purchase')
  const [selectedPiId, setSelectedPiId] = useState<string | null>(null)
  const [selectedSiId, setSelectedSiId] = useState<string | null>(null)
  const [txLinkSaving, setTxLinkSaving] = useState(false)

  // Expanded description row id
  const [expandedDescId, setExpandedDescId] = useState<string | null>(null)

  // Snapshot modal
  const [showSnapshotModal, setShowSnapshotModal] = useState(false)
  const [snapshotLabel, setSnapshotLabel] = useState('')
  const [snapshotSaving, setSnapshotSaving] = useState(false)
  const [snapshotDone, setSnapshotDone] = useState(false)

  // Export
  const [exporting, setExporting] = useState(false)

  // Large exceptions thresholds & filters
  const [aedThreshold, setAedThreshold] = useState(4000)
  const [eurThreshold, setEurThreshold] = useState(1000)
  const [leSearch, setLeSearch] = useState('')
  const [leCategory, setLeCategory] = useState('')
  const [leCurrency, setLeCurrency] = useState('')

  function switchTab(t: Tab) {
    setTab(t)
    router.replace(`/finance/exceptions?tab=${t}`)
  }

  // ── Derived ───────────────────────────────────────────────────────────────

  const linkedIds = useMemo(() => new Set(paymentLinks.map(l => l.purchase_invoice_id)), [paymentLinks])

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
        if (linkedIds.has(pi.id)) return false
        if (pi.invoice_url && transactions.some(bt => bt.document_url === pi.invoice_url)) return false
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

  const modalInvoices = useMemo(() => {
    if (!txLinkModal) return []
    const q = txLinkSearch.toLowerCase()
    return purchaseInvoices
      .filter(pi => !q ||
        (pi.invoice_number ?? '').toLowerCase().includes(q) ||
        (pi.supplier ?? '').toLowerCase().includes(q) ||
        String(pi.gross_amount ?? '').includes(q)
      )
      .sort((a, b) => (b.issue_date ?? '').localeCompare(a.issue_date ?? ''))
      .slice(0, 60)
  }, [purchaseInvoices, txLinkModal, txLinkSearch])

  const modalSalesInvoices = useMemo(() => {
    if (!txLinkModal) return []
    const q = txLinkSearch.toLowerCase()
    return invoices
      .filter(inv => !q ||
        (inv.invoice_number ?? '').toLowerCase().includes(q) ||
        (inv.billed_to_company ?? '').toLowerCase().includes(q) ||
        (inv.billed_to_name ?? '').toLowerCase().includes(q) ||
        String(invoiceTotal(inv)).includes(q)
      )
      .sort((a, b) => (b.issue_date ?? '').localeCompare(a.issue_date ?? ''))
      .slice(0, 60)
  }, [invoices, txLinkModal, txLinkSearch])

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
      // Match ALL invoice types (including CN- credit notes) so manually-linked transactions
      // are cleared from Large Exceptions. CN- items are still excluded from the unmatched display below.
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
      t.accounting_category !== 'Cash In' &&
      t.accounting_category !== 'Cash Out' &&
      isLarge(t)
    )
    const byAed = (a: BankTransaction, b: BankTransaction) =>
      Math.abs(b.aed_equivalent ?? Math.max(b.debit, b.credit)) - Math.abs(a.aed_equivalent ?? Math.max(a.debit, a.credit))
    const isShareholderDividend = (t: BankTransaction) =>
      /shareholder.{0,5}dividend/i.test(t.accounting_category ?? '') ||
      /shareholder.{0,5}dividend/i.test(t.description)
    const allDebits = eligible.filter(t => t.debit > 0)
    const allCredits = eligible.filter(t => t.credit > 0)
    return {
      debits: allDebits.filter(t => !isShareholderDividend(t)).sort(byAed),
      shareholderDividendCount: allDebits.filter(isShareholderDividend).length,
      credits: allCredits.filter(t => !/cash deposit/i.test(t.description)).sort(byAed),
      cashDepositCount: allCredits.filter(t => /cash deposit/i.test(t.description)).length,
    }
  }, [transactions, matchedTxIds, aedThreshold, eurThreshold])

  const filteredLargeExceptions = useMemo(() => {
    function matches(t: BankTransaction) {
      if (leCategory && t.accounting_category !== leCategory) return false
      if (leCurrency && t.currency !== leCurrency) return false
      if (leSearch) {
        const q = leSearch.toLowerCase()
        return (
          t.description.toLowerCase().includes(q) ||
          (t.notes ?? '').toLowerCase().includes(q) ||
          (t.reference ?? '').toLowerCase().includes(q) ||
          (t.accounting_category ?? '').toLowerCase().includes(q) ||
          t.date.includes(q) ||
          String(t.debit).includes(q) ||
          String(t.credit).includes(q)
        )
      }
      return true
    }
    return {
      debits: largeExceptions.debits.filter(matches),
      credits: largeExceptions.credits.filter(matches),
    }
  }, [largeExceptions, leSearch, leCategory, leCurrency])

  const leCategories = useMemo(() => {
    const cats = new Set<string>()
    for (const t of [...largeExceptions.debits, ...largeExceptions.credits]) {
      if (t.accounting_category) cats.add(t.accounting_category)
    }
    return Array.from(cats).sort()
  }, [largeExceptions])

  const leCurrencies = useMemo(() => {
    const currencies = new Set<string>()
    for (const t of [...largeExceptions.debits, ...largeExceptions.credits]) {
      currencies.add(t.currency)
    }
    return Array.from(currencies).sort()
  }, [largeExceptions])

  // ── Actions ───────────────────────────────────────────────────────────────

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
      setLinkModal(null)
      setSelectedTxId(null)
      setLinkSearch('')
      router.refresh()
    }
    setLinkSaving(false)
  }

  async function linkFromTransaction() {
    if (!txLinkModal || !selectedPiId) return
    setTxLinkSaving(true)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('purchase_invoice_bank_links')
      .insert({ purchase_invoice_id: selectedPiId, bank_transaction_id: txLinkModal.txId })
      .select('id, purchase_invoice_id, bank_transaction_id')
      .single()
    if (!error && data) {
      setTxLinkModal(null)
      setSelectedPiId(null)
      setTxLinkSearch('')
      router.refresh()
    }
    setTxLinkSaving(false)
  }

  async function linkFromTransactionToSalesInvoice() {
    if (!txLinkModal || !selectedSiId) return
    setTxLinkSaving(true)
    const inv = invoices.find(i => i.id === selectedSiId)
    if (!inv?.invoice_number) { setTxLinkSaving(false); return }
    const tx = transactions.find(t => t.id === txLinkModal.txId)
    const currentNotes = tx?.notes ?? ''
    const invNum = inv.invoice_number
    const newNotes = currentNotes
      ? (currentNotes.toLowerCase().includes(invNum.toLowerCase()) ? currentNotes : `${currentNotes} | ${invNum}`)
      : invNum
    const supabase = createClient()
    const { error } = await supabase
      .from('bank_transactions')
      .update({ notes: newNotes })
      .eq('id', txLinkModal.txId)
    if (!error) {
      setTxLinkModal(null)
      setSelectedSiId(null)
      setTxLinkSearch('')
      router.refresh()
    }
    setTxLinkSaving(false)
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

  async function exportToExcel() {
    setExporting(true)
    const XLSX = await import('xlsx')

    const wb = XLSX.utils.book_new()
    const dateStamp = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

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

  // ── Tab config ────────────────────────────────────────────────────────────

  const TABS: { key: Tab; label: string }[] = [
    { key: 'sales-exceptions', label: 'Sales Exceptions' },
    { key: 'purchase-exceptions', label: 'Purchase Exceptions' },
    { key: 'large-exceptions', label: 'Large Exceptions' },
    { key: 'recon-report', label: 'Reconciliation Report' },
  ]

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      <div className="mb-5">
        <h1 className="text-xl font-semibold text-gray-900">Exceptions</h1>
        <p className="text-sm text-gray-400 mt-0.5">Invoice matching, unreconciled transactions and audit reports</p>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 border-b border-[#D4D4D4] mb-6 overflow-x-auto">
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => switchTab(key)}
            className={cn(
              'px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap -mb-px',
              tab === key ? 'border-[#000000] text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-700'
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

      {/* ── Sales Exceptions ──────────────────────────────────────────────────── */}
      {tab === 'sales-exceptions' && (
        <div>
          <p className="text-xs text-gray-400 mb-4">
            Sales invoices (non-cancelled) where no matching bank transaction can be found. An invoice is removed from this list once a bank transaction is imported whose notes field contains the invoice number.
          </p>
          {salesExceptions.length === 0 ? (
            <div className="bg-green-50 border border-green-100 px-5 py-10 text-center">
              <p className="text-sm font-medium text-green-700">All sales invoices are matched to a bank transaction.</p>
            </div>
          ) : (
            <div className="bg-white border border-[#D4D4D4] overflow-x-auto">
              <table className="w-full text-sm min-w-[800px]">
                <thead>
                  <tr className="border-b border-[#E8E8E8] bg-[#F4F4F4]">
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
                <tbody className="divide-y divide-[#E8E8E8]">
                  {salesExceptions.map(inv => {
                    const total = invoiceTotal(inv)
                    const aed = total * rateToAed(inv.currency, currencyRates)
                    return (
                      <tr key={inv.id} className="hover:bg-amber-50/30 group">
                        <td className="px-4 py-2.5 font-mono text-xs text-gray-700">{inv.invoice_number}</td>
                        <td className="px-4 py-2.5 text-sm text-gray-700">{inv.billed_to_company || inv.billed_to_name || '—'}</td>
                        <td className="px-4 py-2.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F4F4F4] text-[#5C5C5C]">{inv.currency}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-gray-900 whitespace-nowrap">{fmtAmount(inv.currency, total)}</td>
                        <td className="px-4 py-2.5 text-right text-gray-500 whitespace-nowrap text-xs font-mono">
                          {inv.currency === 'AED' ? '—' : fmtAmount('AED', aed)}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-gray-500 whitespace-nowrap">{fmtDate(inv.issue_date)}</td>
                        <td className="px-4 py-2.5">
                          <span className={cn('px-2 py-0.5 rounded text-xs font-medium', {
                            'bg-[#F4F4F4] text-[#5C5C5C]': inv.status === 'sent',
                            'bg-amber-50 text-amber-700': inv.status === 'partial',
                            'bg-green-50 text-green-700': inv.status === 'received',
                            'bg-[#F4F4F4] text-[#5C5C5C]': inv.status === 'draft' || !inv.status,
                          })}>
                            {inv.status ?? 'draft'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <Link href={`/finance/${inv.id}`} className="opacity-0 group-hover:opacity-100 text-[#5C5C5C] hover:text-[#000000] transition-all" title="Open invoice">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="px-4 py-2.5 border-t border-[#E8E8E8] bg-[#F4F4F4] text-xs text-gray-500">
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
            <div className="bg-green-50 border border-green-100 px-5 py-10 text-center">
              <p className="text-sm font-medium text-green-700">All purchase invoices are matched to a bank transaction.</p>
            </div>
          ) : (
            <div className="bg-white border border-[#D4D4D4] overflow-x-auto">
              <table className="w-full text-sm min-w-[1000px]">
                <thead>
                  <tr className="border-b border-[#E8E8E8] bg-[#F4F4F4]">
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
                <tbody className="divide-y divide-[#E8E8E8]">
                  {purchaseExceptions.map(pi => {
                    const aed = (pi.gross_amount ?? 0) * rateToAed(pi.currency, currencyRates)
                    const label = [pi.invoice_number, pi.supplier].filter(Boolean).join(' · ')
                    return (
                      <tr key={pi.id} className={cn('hover:bg-amber-50/30 group', !pi.invoice_url && 'bg-orange-50/20')}>
                        <td className="px-4 py-2.5 font-mono text-xs text-gray-700">{pi.invoice_number ?? '—'}</td>
                        <td className="px-4 py-2.5 text-sm text-gray-700">{pi.supplier ?? '—'}</td>
                        <td className="px-4 py-2.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F4F4F4] text-[#5C5C5C]">{pi.currency}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-gray-900 whitespace-nowrap">{fmtAmount(pi.currency, pi.gross_amount)}</td>
                        <td className="px-4 py-2.5 text-right text-gray-500 whitespace-nowrap text-xs font-mono">
                          {pi.currency === 'AED' ? '—' : fmtAmount('AED', aed)}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-gray-500 whitespace-nowrap">{fmtDate(pi.issue_date)}</td>
                        <td className="px-4 py-2.5">
                          <span className={cn('px-2 py-0.5 rounded text-xs font-medium', {
                            'bg-amber-50 text-amber-700': pi.status === 'pending',
                            'bg-[#F4F4F4] text-[#5C5C5C]': pi.status === 'partial',
                            'bg-green-50 text-green-700': pi.status === 'paid',
                            'bg-[#F4F4F4] text-[#5C5C5C]': !pi.status,
                          })}>
                            {pi.status ?? '—'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-gray-400 italic">{pi.matchNote}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all">
                            <button
                              onClick={() => { setLinkModal({ invoiceId: pi.id, invoiceLabel: label }); setSelectedTxId(null); setLinkSearch('') }}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-[#000000] text-white hover:bg-[#141414] whitespace-nowrap"
                            >
                              <Link2 className="w-3 h-3" /> Link payment
                            </button>
                            <Link href={`/finance/purchase/${pi.id}`} className="text-[#5C5C5C] hover:text-[#000000]" title="Open invoice">
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="px-4 py-2.5 border-t border-[#E8E8E8] bg-[#F4F4F4] text-xs text-gray-500">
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
          <div className="flex flex-wrap items-center gap-3 mb-5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input
                type="text"
                placeholder="Search description, notes, reference…"
                value={leSearch}
                onChange={e => setLeSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D4D4D4] rounded-lg focus:outline-none focus:border-[#707070]"
              />
            </div>
            <select
              value={leCategory}
              onChange={e => setLeCategory(e.target.value)}
              className="text-xs border border-[#D4D4D4] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#707070] bg-white text-gray-700"
            >
              <option value="">All categories</option>
              {leCategories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={leCurrency}
              onChange={e => setLeCurrency(e.target.value)}
              className="text-xs border border-[#D4D4D4] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#707070] bg-white text-gray-700"
            >
              <option value="">All currencies</option>
              {leCurrencies.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className="flex items-center gap-1.5">
              <label className="text-xs text-gray-500 whitespace-nowrap">AED ≥</label>
              <input
                type="number" min={0} step={500}
                value={aedThreshold}
                onChange={e => setAedThreshold(Number(e.target.value))}
                className="w-24 text-xs border border-[#D4D4D4] rounded-lg px-2 py-1.5 text-right focus:outline-none focus:border-[#707070]"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-xs text-gray-500 whitespace-nowrap">EUR ≥</label>
              <input
                type="number" min={0} step={250}
                value={eurThreshold}
                onChange={e => setEurThreshold(Number(e.target.value))}
                className="w-24 text-xs border border-[#D4D4D4] rounded-lg px-2 py-1.5 text-right focus:outline-none focus:border-[#707070]"
              />
            </div>
            {(leSearch || leCategory || leCurrency) && (
              <button
                onClick={() => { setLeSearch(''); setLeCategory(''); setLeCurrency('') }}
                className="text-xs text-gray-400 hover:text-gray-600 whitespace-nowrap"
              >
                Clear filters
              </button>
            )}
          </div>

          {largeExceptions.debits.length === 0 && largeExceptions.credits.length === 0 ? (
            <div className="bg-green-50 border border-green-100 px-5 py-10 text-center">
              <p className="text-sm font-medium text-green-700">No large unmatched transactions above the thresholds.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {(filteredLargeExceptions.debits.length > 0 || largeExceptions.shareholderDividendCount > 0) && (
                <section>
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <h2 className="text-sm font-semibold text-gray-800">Unmatched Debits</h2>
                    {filteredLargeExceptions.debits.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-700">{filteredLargeExceptions.debits.length}</span>
                    )}
                    <span className="text-xs text-gray-400">Outgoing payments with no linked purchase invoice</span>
                    {largeExceptions.shareholderDividendCount > 0 && (
                      <span className="text-xs text-gray-400">· {largeExceptions.shareholderDividendCount} shareholder dividend{largeExceptions.shareholderDividendCount !== 1 ? 's' : ''} excluded</span>
                    )}
                  </div>
                  {filteredLargeExceptions.debits.length > 0 && (
                  <div className="bg-white border border-[#D4D4D4] overflow-x-auto">
                    <table className="w-full text-sm min-w-[900px]">
                      <thead>
                        <tr className="border-b border-[#E8E8E8] bg-[#F4F4F4]">
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Date</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Description</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Account</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Amount</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">AED Equiv</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Category</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Notes</th>
                          <th className="px-4 py-3 w-28 sticky right-0 bg-[#F4F4F4] z-10 border-l border-[#E8E8E8]" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E8E8]">
                        {filteredLargeExceptions.debits.map(t => (
                          <tr key={t.id} className="hover:bg-red-50/20 group">
                            <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtDate(t.date)}</td>
                            <td
                              className="px-4 py-2.5 text-sm text-gray-800 max-w-xs cursor-pointer select-none"
                              onClick={() => setExpandedDescId(prev => prev === t.id ? null : t.id)}
                              title="Click to expand"
                            >
                              <p className={expandedDescId === t.id ? 'whitespace-normal break-words' : 'truncate'}>{t.description}</p>
                              <p className="text-[10px] text-gray-400 font-mono">{t.reference}</p>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', t.account_type === 'credit_card' ? 'bg-[#F4F4F4] text-[#5C5C5C]' : t.currency === 'EUR' ? 'bg-[#F4F4F4] text-[#5C5C5C]' : 'bg-[#F4F4F4] text-[#5C5C5C]')}>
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
                            <td className="px-4 py-2.5 sticky right-0 bg-white z-10 border-l border-[#E8E8E8] group-hover:bg-red-50/20">
                              <button
                                onClick={() => { setTxLinkModal({ txId: t.id, txLabel: `${fmtDate(t.date)} · ${t.currency} ${t.debit.toLocaleString('en-US', { minimumFractionDigits: 2 })}` }); setSelectedPiId(null); setSelectedSiId(null); setTxLinkSearch(''); setTxLinkInvoiceType('purchase') }}
                                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-[#000000] text-white hover:bg-[#141414] whitespace-nowrap"
                              >
                                <Link2 className="w-3 h-3" /> Link invoice
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="px-4 py-2 border-t border-[#E8E8E8] bg-[#F4F4F4] text-xs text-gray-500">
                      {filteredLargeExceptions.debits.length} transaction{filteredLargeExceptions.debits.length !== 1 ? 's' : ''} ·
                      Total AED {filteredLargeExceptions.debits.reduce((s, t) => s + Math.abs(t.aed_equivalent ?? t.debit), 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  )}
                </section>
              )}

              {(filteredLargeExceptions.credits.length > 0 || largeExceptions.cashDepositCount > 0) && (
                <section>
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <h2 className="text-sm font-semibold text-gray-800">Unmatched Credits</h2>
                    {filteredLargeExceptions.credits.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-700">{filteredLargeExceptions.credits.length}</span>
                    )}
                    <span className="text-xs text-gray-400">Incoming receipts with no linked sales invoice</span>
                    {largeExceptions.cashDepositCount > 0 && (
                      <span className="text-xs text-gray-400">· {largeExceptions.cashDepositCount} cash deposit{largeExceptions.cashDepositCount !== 1 ? 's' : ''} excluded</span>
                    )}
                  </div>
                  {filteredLargeExceptions.credits.length > 0 && (
                  <div className="bg-white border border-[#D4D4D4] overflow-x-auto">
                    <table className="w-full text-sm min-w-[900px]">
                      <thead>
                        <tr className="border-b border-[#E8E8E8] bg-[#F4F4F4]">
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Date</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Description</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Account</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">Amount</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500">AED Equiv</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Category</th>
                          <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500">Notes</th>
                          <th className="px-4 py-3 w-28 sticky right-0 bg-[#F4F4F4] z-10 border-l border-[#E8E8E8]" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E8E8]">
                        {filteredLargeExceptions.credits.map(t => (
                          <tr key={t.id} className="hover:bg-amber-50/20 group">
                            <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtDate(t.date)}</td>
                            <td
                              className="px-4 py-2.5 text-sm text-gray-800 max-w-xs cursor-pointer select-none"
                              onClick={() => setExpandedDescId(prev => prev === t.id ? null : t.id)}
                              title="Click to expand"
                            >
                              <p className={expandedDescId === t.id ? 'whitespace-normal break-words' : 'truncate'}>{t.description}</p>
                              <p className="text-[10px] text-gray-400 font-mono">{t.reference}</p>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', t.account_type === 'credit_card' ? 'bg-[#F4F4F4] text-[#5C5C5C]' : t.currency === 'EUR' ? 'bg-[#F4F4F4] text-[#5C5C5C]' : 'bg-[#F4F4F4] text-[#5C5C5C]')}>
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
                            <td className="px-4 py-2.5 sticky right-0 bg-white z-10 border-l border-[#E8E8E8] group-hover:bg-amber-50/20">
                              <button
                                onClick={() => { setTxLinkModal({ txId: t.id, txLabel: `${fmtDate(t.date)} · ${t.currency} ${t.credit.toLocaleString('en-US', { minimumFractionDigits: 2 })}` }); setSelectedPiId(null); setSelectedSiId(null); setTxLinkSearch(''); setTxLinkInvoiceType('sales') }}
                                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-[#000000] text-white hover:bg-[#141414] whitespace-nowrap"
                              >
                                <Link2 className="w-3 h-3" /> Link invoice
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="px-4 py-2 border-t border-[#E8E8E8] bg-[#F4F4F4] text-xs text-gray-500">
                      {filteredLargeExceptions.credits.length} transaction{filteredLargeExceptions.credits.length !== 1 ? 's' : ''} ·
                      Total AED {filteredLargeExceptions.credits.reduce((s, t) => s + Math.abs(t.aed_equivalent ?? t.credit), 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  )}
                </section>
              )}

              {filteredLargeExceptions.debits.length === 0 && filteredLargeExceptions.credits.length === 0 && (
                <div className="bg-[#F4F4F4] border border-[#D4D4D4] px-5 py-10 text-center">
                  <p className="text-sm text-gray-400">No transactions match the current filters.</p>
                </div>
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
          const cls = { manual: 'bg-[#F4F4F4] text-[#5C5C5C]', url: 'bg-[#F4F4F4] text-[#5C5C5C]', notes: 'bg-green-50 text-green-700' }
          const lbl = { manual: 'Manual link', url: 'Doc URL match', notes: 'Notes match' }
          return <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0', cls[method])}>{lbl[method]}</span>
        }

        return (
          <div>
            <style>{`@media print{.no-print{display:none!important}.print-header{display:block!important}@page{margin:1.5cm}}`}</style>

            <div className="no-print flex items-start justify-between mb-5">
              <p className="text-xs text-gray-400">Live view — computed from current bank and invoice data. Save a snapshot to freeze the state for audit purposes.</p>
              <div className="flex items-center gap-2 shrink-0 ml-4">
                <button
                  onClick={() => { setShowSnapshotModal(true); setSnapshotDone(false) }}
                  className="px-3 py-1.5 text-sm font-medium border border-[#A3A3A3] rounded-lg hover:bg-[#F4F4F4] text-gray-700"
                >
                  Save snapshot
                </button>
                <button
                  onClick={exportToExcel}
                  disabled={exporting}
                  className="px-3 py-1.5 text-sm font-medium border border-[#A3A3A3] rounded-lg hover:bg-[#F4F4F4] text-gray-700 disabled:opacity-50"
                >
                  {exporting ? 'Exporting…' : 'Export Excel'}
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-sm font-medium bg-[#000000] text-white rounded-lg hover:bg-[#141414]"
                >
                  Print / PDF
                </button>
              </div>
            </div>

            <div className="no-print grid grid-cols-4 gap-3 mb-6">
              {[
                { label: 'Purchase invoices matched', value: pMatched, color: 'text-gray-900' },
                { label: 'Purchase invoices unmatched', value: purchaseRecon.unmatched.length, color: purchaseRecon.unmatched.length > 0 ? 'text-amber-700' : 'text-gray-900' },
                { label: 'Sales invoices matched', value: sMatched, color: 'text-gray-900' },
                { label: 'Sales invoices unmatched', value: salesRecon.unmatched.length, color: salesRecon.unmatched.length > 0 ? 'text-amber-700' : 'text-gray-900' },
              ].map(({ label, value, color }) => (
                <div key={label} className="bg-white border border-[#D4D4D4] px-4 py-3">
                  <p className="text-xs text-gray-400 mb-0.5">{label}</p>
                  <p className={cn('text-2xl font-semibold tabular-nums', color)}>{value}</p>
                </div>
              ))}
            </div>

            <div className="hidden print-header mb-6">
              <p className="text-lg font-semibold">MORECREATIVE FZCO — Invoice Reconciliation Schedule</p>
              <p className="text-sm text-gray-500">Generated {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            </div>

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
                    <div key={group.tx.id} className="border border-[#D4D4D4] overflow-hidden">
                      <div className="flex items-center justify-between bg-[#F4F4F4] px-4 py-2.5 border-b border-[#D4D4D4]">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-xs text-gray-400 whitespace-nowrap font-mono">{fmtDate(group.tx.date)}</span>
                          <span className="text-sm font-medium text-gray-800 truncate">{group.tx.description}</span>
                          {group.tx.notes && <span className="text-xs text-gray-400 italic truncate hidden sm:block">{group.tx.notes}</span>}
                          <span className={cn('text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0', group.tx.account_type === 'credit_card' ? 'bg-[#F4F4F4] text-[#5C5C5C]' : 'bg-[#E8E8E8] text-gray-500')}>
                            {group.tx.account_type === 'credit_card' ? 'Credit Card' : group.tx.currency}
                          </span>
                        </div>
                        <span className="text-sm font-semibold text-red-700 whitespace-nowrap ml-4 tabular-nums">
                          {group.tx.currency} {group.tx.debit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <table className="w-full text-sm">
                        <tbody className="divide-y divide-[#E8E8E8]">
                          {group.entries.map(({ pi, method }) => (
                            <tr key={pi.id} className="hover:bg-[#F4F4F4]/50">
                              <td className="px-4 py-2 font-mono text-xs text-gray-500 w-32">{pi.invoice_number ?? '—'}</td>
                              <td className="px-4 py-2 text-gray-700">{pi.supplier ?? '—'}</td>
                              <td className="px-4 py-2 text-right font-medium text-gray-900 whitespace-nowrap tabular-nums">{fmtAmount(pi.currency, pi.gross_amount)}</td>
                              <td className="px-4 py-2 text-xs text-gray-400 whitespace-nowrap">{fmtDate(pi.issue_date)}</td>
                              <td className="px-4 py-2 text-right"><MethodBadge method={method} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                  {purchaseRecon.unmatched.length > 0 && (
                    <div className="border border-amber-200 overflow-hidden">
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
                                <span className={cn('px-2 py-0.5 rounded text-[10px] font-medium', {
                                  'bg-amber-50 text-amber-700': pi.status === 'pending',
                                  'bg-[#F4F4F4] text-[#5C5C5C]': pi.status === 'partial',
                                  'bg-green-50 text-green-700': pi.status === 'paid',
                                  'bg-[#F4F4F4] text-[#5C5C5C]': !pi.status,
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
                    <div key={group.tx.id} className="border border-[#D4D4D4] overflow-hidden">
                      <div className="flex items-center justify-between bg-[#F4F4F4] px-4 py-2.5 border-b border-[#D4D4D4]">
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
                        <tbody className="divide-y divide-[#E8E8E8]">
                          {group.entries.map(({ inv }) => {
                            const total = invoiceTotal(inv)
                            return (
                              <tr key={inv.id} className="hover:bg-[#F4F4F4]/50">
                                <td className="px-4 py-2 font-mono text-xs text-gray-500 w-32">{inv.invoice_number}</td>
                                <td className="px-4 py-2 text-gray-700">{inv.billed_to_company || inv.billed_to_name || '—'}</td>
                                <td className="px-4 py-2 text-right font-medium text-gray-900 whitespace-nowrap tabular-nums">{fmtAmount(inv.currency, total)}</td>
                                <td className="px-4 py-2 text-xs text-gray-400 whitespace-nowrap">{fmtDate(inv.issue_date)}</td>
                                <td className="px-4 py-2 text-right"><MethodBadge method="notes" /></td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  ))}
                  {salesRecon.unmatched.length > 0 && (
                    <div className="border border-amber-200 overflow-hidden">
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
                                  <span className={cn('px-2 py-0.5 rounded text-[10px] font-medium', {
                                    'bg-[#F4F4F4] text-[#5C5C5C]': inv.status === 'sent',
                                    'bg-amber-50 text-amber-700': inv.status === 'partial',
                                    'bg-green-50 text-green-700': inv.status === 'received',
                                    'bg-[#F4F4F4] text-[#5C5C5C]': inv.status === 'draft' || !inv.status,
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
          <div className="bg-white border border-[#D4D4D4] w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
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
                  <button onClick={() => setShowSnapshotModal(false)} className="text-gray-400 hover:text-gray-600 ml-3"><X className="w-4 h-4" /></button>
                </div>
                <label className="block text-xs font-medium text-gray-600 mb-1.5">Label</label>
                <input
                  autoFocus type="text" value={snapshotLabel}
                  onChange={e => setSnapshotLabel(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && saveSnapshot()}
                  placeholder={`Reconciliation ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`}
                  className="w-full border border-[#D4D4D4] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#707070] mb-4"
                />
                <div className="bg-[#F4F4F4] rounded-lg px-3 py-2 text-xs text-gray-500 mb-4 space-y-0.5">
                  <p>{purchaseRecon.groups.reduce((s, g) => s + g.entries.length, 0)} purchase invoices matched · {purchaseRecon.unmatched.length} unmatched</p>
                  <p>{salesRecon.groups.reduce((s, g) => s + g.entries.length, 0)} sales invoices matched · {salesRecon.unmatched.length} unmatched</p>
                </div>
                <div className="flex gap-2 justify-end">
                  <button onClick={() => setShowSnapshotModal(false)} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700">Cancel</button>
                  <button onClick={saveSnapshot} disabled={snapshotSaving} className="px-4 py-2 text-sm font-medium bg-[#000000] text-white rounded-lg hover:bg-[#141414] disabled:opacity-50">
                    {snapshotSaving ? 'Saving…' : 'Save snapshot'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Link Invoice Modal (from transaction) ────────────────────────────── */}
      {txLinkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setTxLinkModal(null)}>
          <div className="bg-white border border-[#D4D4D4] w-full max-w-xl flex flex-col max-h-[80vh]" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between px-5 pt-5 pb-4 border-b border-[#E8E8E8]">
              <div>
                <p className="text-sm font-semibold text-gray-900">Link invoice</p>
                <p className="text-xs text-gray-500 mt-0.5 font-mono">{txLinkModal.txLabel}</p>
              </div>
              <button onClick={() => setTxLinkModal(null)} className="text-gray-400 hover:text-gray-600 ml-4 mt-0.5"><X className="w-4 h-4" /></button>
            </div>
            {/* Invoice type toggle */}
            <div className="px-5 pt-3 pb-0 flex gap-1">
              <button
                onClick={() => { setTxLinkInvoiceType('purchase'); setSelectedSiId(null) }}
                className={cn('px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors', txLinkInvoiceType === 'purchase' ? 'bg-[#000000] text-white border-[#000000]' : 'bg-white text-gray-600 border-[#D4D4D4] hover:border-[#707070]')}
              >
                Purchase Invoices
              </button>
              <button
                onClick={() => { setTxLinkInvoiceType('sales'); setSelectedPiId(null) }}
                className={cn('px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors', txLinkInvoiceType === 'sales' ? 'bg-[#000000] text-white border-[#000000]' : 'bg-white text-gray-600 border-[#D4D4D4] hover:border-[#707070]')}
              >
                Sales Invoices (Credit Notes)
              </button>
            </div>
            <div className="px-5 py-3 border-b border-[#E8E8E8]">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                <input
                  autoFocus type="text"
                  placeholder={txLinkInvoiceType === 'purchase' ? 'Search by invoice #, supplier or amount…' : 'Search by invoice #, client or amount…'}
                  value={txLinkSearch} onChange={e => setTxLinkSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-sm border border-[#D4D4D4] rounded-lg focus:outline-none focus:border-[#707070]"
                />
              </div>
            </div>
            <div className="overflow-y-auto flex-1 divide-y divide-[#E8E8E8]">
              {txLinkInvoiceType === 'purchase' ? (
                modalInvoices.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-gray-400 text-center">No matching invoices found.</p>
                ) : modalInvoices.map(pi => (
                  <button
                    key={pi.id}
                    onClick={() => setSelectedPiId(pi.id === selectedPiId ? null : pi.id)}
                    className={cn('w-full text-left px-5 py-3 transition-colors flex items-center justify-between gap-4', selectedPiId === pi.id ? 'bg-[#000000] text-white' : 'hover:bg-[#F4F4F4]')}
                  >
                    <div className="min-w-0">
                      <p className={cn('text-sm font-medium truncate', selectedPiId === pi.id ? 'text-white' : 'text-gray-800')}>{pi.supplier ?? '—'}</p>
                      <p className={cn('text-xs mt-0.5 font-mono', selectedPiId === pi.id ? 'text-gray-300' : 'text-gray-400')}>
                        {pi.invoice_number ?? '—'}
                        {pi.issue_date && <span className="ml-2 not-italic font-sans">{fmtDate(pi.issue_date)}</span>}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={cn('text-sm font-semibold tabular-nums', selectedPiId === pi.id ? 'text-white' : 'text-gray-900')}>{fmtAmount(pi.currency, pi.gross_amount)}</p>
                      <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded', selectedPiId === pi.id ? 'bg-white/20 text-white' : 'bg-[#E8E8E8] text-gray-500')}>{pi.currency}</span>
                    </div>
                  </button>
                ))
              ) : (
                modalSalesInvoices.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-gray-400 text-center">No matching sales invoices found.</p>
                ) : modalSalesInvoices.map(inv => {
                  const total = invoiceTotal(inv)
                  return (
                    <button
                      key={inv.id}
                      onClick={() => setSelectedSiId(inv.id === selectedSiId ? null : inv.id)}
                      className={cn('w-full text-left px-5 py-3 transition-colors flex items-center justify-between gap-4', selectedSiId === inv.id ? 'bg-[#000000] text-white' : 'hover:bg-[#F4F4F4]')}
                    >
                      <div className="min-w-0">
                        <p className={cn('text-sm font-medium truncate', selectedSiId === inv.id ? 'text-white' : 'text-gray-800')}>{inv.billed_to_company || inv.billed_to_name || '—'}</p>
                        <p className={cn('text-xs mt-0.5 font-mono', selectedSiId === inv.id ? 'text-gray-300' : 'text-gray-400')}>
                          {inv.invoice_number ?? '—'}
                          {inv.issue_date && <span className="ml-2 not-italic font-sans">{fmtDate(inv.issue_date)}</span>}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={cn('text-sm font-semibold tabular-nums', selectedSiId === inv.id ? 'text-white' : 'text-gray-900')}>{fmtAmount(inv.currency, total)}</p>
                        <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded', selectedSiId === inv.id ? 'bg-white/20 text-white' : 'bg-[#E8E8E8] text-gray-500')}>{inv.currency}</span>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
            <div className="px-5 py-4 border-t border-[#E8E8E8] flex items-center justify-between">
              <p className="text-xs text-gray-400">
                {txLinkInvoiceType === 'purchase'
                  ? (selectedPiId ? '1 invoice selected' : 'Select a purchase invoice above')
                  : (selectedSiId ? '1 credit note selected' : 'Select a sales invoice / credit note above')}
              </p>
              <div className="flex gap-2">
                <button onClick={() => setTxLinkModal(null)} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700">Cancel</button>
                <button
                  onClick={txLinkInvoiceType === 'purchase' ? linkFromTransaction : linkFromTransactionToSalesInvoice}
                  disabled={txLinkInvoiceType === 'purchase' ? (!selectedPiId || txLinkSaving) : (!selectedSiId || txLinkSaving)}
                  className="px-4 py-2 text-sm font-medium bg-[#000000] text-white rounded-lg hover:bg-[#141414] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  {txLinkSaving ? 'Saving…' : 'Link & clear exception'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Link Payment Modal (from invoice → pick transaction) ─────────────── */}
      {linkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setLinkModal(null)}>
          <div className="bg-white border border-[#D4D4D4] w-full max-w-xl flex flex-col max-h-[80vh]" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between px-5 pt-5 pb-4 border-b border-[#E8E8E8]">
              <div>
                <p className="text-sm font-semibold text-gray-900">Link bank payment</p>
                <p className="text-xs text-gray-500 mt-0.5 font-mono">{linkModal.invoiceLabel}</p>
              </div>
              <button onClick={() => setLinkModal(null)} className="text-gray-400 hover:text-gray-600 ml-4 mt-0.5"><X className="w-4 h-4" /></button>
            </div>
            <div className="px-5 py-3 border-b border-[#E8E8E8]">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                <input
                  autoFocus type="text" placeholder="Search by description, amount or date…"
                  value={linkSearch} onChange={e => setLinkSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-sm border border-[#D4D4D4] rounded-lg focus:outline-none focus:border-[#707070]"
                />
              </div>
            </div>
            <div className="overflow-y-auto flex-1 divide-y divide-[#E8E8E8]">
              {modalTxs.length === 0 ? (
                <p className="px-5 py-6 text-sm text-gray-400 text-center">No matching transactions found.</p>
              ) : modalTxs.map(t => (
                <button
                  key={t.id}
                  onClick={() => setSelectedTxId(t.id === selectedTxId ? null : t.id)}
                  className={cn('w-full text-left px-5 py-3 transition-colors flex items-center justify-between gap-4', selectedTxId === t.id ? 'bg-[#000000] text-white' : 'hover:bg-[#F4F4F4]')}
                >
                  <div className="min-w-0">
                    <p className={cn('text-sm font-medium truncate', selectedTxId === t.id ? 'text-white' : 'text-gray-800')}>{t.description}</p>
                    <p className={cn('text-xs mt-0.5', selectedTxId === t.id ? 'text-gray-300' : 'text-gray-400')}>
                      {fmtDate(t.date)}{t.notes && <span className="ml-2 italic">{t.notes}</span>}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={cn('text-sm font-semibold tabular-nums', selectedTxId === t.id ? 'text-white' : 'text-red-700')}>
                      {t.currency} {t.debit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </p>
                    <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded', selectedTxId === t.id ? 'bg-white/20 text-white' : 'bg-[#E8E8E8] text-gray-500')}>
                      {t.account_type === 'credit_card' ? 'CC' : t.currency}
                    </span>
                  </div>
                </button>
              ))}
            </div>
            <div className="px-5 py-4 border-t border-[#E8E8E8] flex items-center justify-between">
              <p className="text-xs text-gray-400">{selectedTxId ? '1 transaction selected' : 'Select a bank transaction above'}</p>
              <div className="flex gap-2">
                <button onClick={() => setLinkModal(null)} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700">Cancel</button>
                <button onClick={linkPayment} disabled={!selectedTxId || linkSaving} className="px-4 py-2 text-sm font-medium bg-[#000000] text-white rounded-lg hover:bg-[#141414] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5">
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
