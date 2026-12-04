import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { AccountantClient } from './client'

export default async function AccountantPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (!profile || (profile.role !== 'admin' && profile.role !== 'finance' && profile.role !== 'super_user')) {
    redirect('/dashboard')
  }

  const [
    { data: transactions },
    { data: openingBalances },
    { data: fxRates },
    { data: categories },
    { data: invoices },
    { data: currencyRates },
    { data: purchaseInvoices },
    { data: paymentLinks },
  ] = await Promise.all([
    supabase
      .from('bank_transactions')
      .select('*')
      .order('date', { ascending: false })
      .order('sort_order', { ascending: false }),
    supabase
      .from('bank_opening_balances')
      .select('*')
      .order('sort_order'),
    supabase
      .from('monthly_fx_rates')
      .select('*')
      .order('year')
      .order('month'),
    supabase
      .from('bank_accounting_categories')
      .select('*')
      .order('name'),
    supabase
      .from('invoices')
      .select('id, invoice_number, billed_to_company, billed_to_name, currency, amount_paid, issue_date, status, document_type, apply_vat, line_items:invoice_line_items(rate, qty)')
      .order('issue_date', { ascending: false }),
    supabase.from('currency_rates').select('*'),
    supabase
      .from('purchase_invoices')
      .select('id, invoice_number, supplier, currency, gross_amount, issue_date, status, invoice_url')
      .order('issue_date', { ascending: false }),
    supabase
      .from('purchase_invoice_bank_links')
      .select('id, purchase_invoice_id, bank_transaction_id'),
  ])

  const validTabs = ['expenses', 'income', 'shareholder', 'monthly-pl', 'trial-balance', 'sales-exceptions', 'purchase-exceptions', 'large-exceptions', 'recon-report']
  const initialTab = validTabs.includes(tab ?? '') ? tab! : 'expenses'

  return (
    <AccountantClient
      transactions={transactions ?? []}
      openingBalances={openingBalances ?? []}
      fxRates={fxRates ?? []}
      categories={categories ?? []}
      invoices={(invoices ?? []) as any}
      currencyRates={currencyRates ?? []}
      purchaseInvoices={(purchaseInvoices ?? []) as any}
      paymentLinks={(paymentLinks ?? []) as any}
      initialTab={initialTab as any}
    />
  )
}
