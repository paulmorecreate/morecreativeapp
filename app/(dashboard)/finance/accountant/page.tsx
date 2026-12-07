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
    { data: purchaseInvoices },
    { data: currencyRates },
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
      .select('*, line_items:invoice_line_items(rate, qty)')
      .order('issue_date', { ascending: false }),
    supabase
      .from('purchase_invoices')
      .select('*')
      .order('issue_date', { ascending: false }),
    supabase.from('currency_rates').select('*'),
  ])

  const validTabs = ['expenses', 'income', 'shareholder', 'monthly-pl', 'trial-balance', 'vat']
  const initialTab = validTabs.includes(tab ?? '') ? tab! : 'expenses'

  return (
    <AccountantClient
      transactions={transactions ?? []}
      openingBalances={openingBalances ?? []}
      fxRates={fxRates ?? []}
      categories={categories ?? []}
      invoices={invoices ?? []}
      purchaseInvoices={(purchaseInvoices ?? []) as any}
      currencyRates={currencyRates ?? []}
      initialTab={initialTab as any}
    />
  )
}
