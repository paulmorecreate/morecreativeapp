import { createClient } from '@/lib/supabase/server'
import { buildInvoiceHTML } from '@/lib/invoice-html'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { searchParams } = new URL(req.url)
  const theme = (searchParams.get('theme') ?? 'black') as 'black' | 'white'

  const supabase = await createClient()

  const [{ data: invoice }, { data: lineItems }, { data: settings }] = await Promise.all([
    supabase.from('invoices').select('*, project:events(id, name)').eq('id', id).single(),
    supabase.from('invoice_line_items').select('*').eq('invoice_id', id).order('sort_order'),
    supabase.from('invoice_settings').select('*').limit(1).single(),
  ])

  if (!invoice || !settings) {
    return new Response('Invoice not found', { status: 404 })
  }

  let linkedInvoiceNumber: string | undefined
  let linkedInvoiceDate: string | undefined
  if (invoice.document_type === 'credit_note' && invoice.linked_invoice_id) {
    const { data } = await supabase
      .from('invoices')
      .select('invoice_number, issue_date')
      .eq('id', invoice.linked_invoice_id)
      .single()
    linkedInvoiceNumber = data?.invoice_number
    linkedInvoiceDate = data?.issue_date ?? undefined
  }

  const html = buildInvoiceHTML({
    invoice: invoice as any,
    lineItems: lineItems ?? [],
    settings: settings as any,
    theme,
    linkedInvoiceNumber,
    linkedInvoiceDate,
  })

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}
