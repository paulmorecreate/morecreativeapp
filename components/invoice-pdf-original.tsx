import { Document, Page, Text, View, Image } from '@react-pdf/renderer'
import { Invoice, InvoiceSettings, InvoiceLineItem } from '@/lib/supabase/types'

const RED = '#EA333C'

function fmt(currency: string, amount: number) {
  const sym = currency === 'AED' ? 'AED ' : currency === 'EUR' ? '€' : currency === 'USD' ? '$' : `${currency} `
  return `${sym}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d: string | null) {
  if (!d) return '—'
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y}`
}

export function OriginalInvoiceDocument({
  invoice,
  lineItems,
  settings,
}: {
  invoice: Invoice
  lineItems: InvoiceLineItem[]
  settings: InvoiceSettings
}) {
  const currency = invoice.currency
  const subtotal = lineItems.reduce((s, l) => s + l.rate * l.qty, 0)
  const tax = invoice.apply_vat ? subtotal * 0.05 : 0
  const total = subtotal + tax
  const amountDue = total - (invoice.amount_paid ?? 0)

  const bank = currency === 'EUR' ? {
    holder: settings.eur_bank_account_holder,
    name: settings.eur_bank_name,
    iban: settings.eur_bank_iban,
    swift: settings.eur_bank_swift,
  } : currency === 'USD' ? {
    holder: settings.usd_bank_account_holder,
    name: settings.usd_bank_name,
    iban: settings.usd_bank_iban,
    swift: settings.usd_bank_swift,
  } : {
    holder: settings.bank_account_holder,
    name: settings.bank_name,
    iban: settings.bank_iban,
    swift: settings.bank_swift,
  }

  const bankNotes = [
    'BANK DETAILS',
    bank.holder ? `Account Holder Name : ${bank.holder}` : '',
    bank.name ? `Bank Name : ${bank.name}` : '',
    bank.iban ? `IBAN : ${bank.iban}` : '',
    bank.swift ? `SWIFT/BIC: ${bank.swift}` : '',
    settings.company_vat_number ? `VAT Tax Registration Number (TRN) : ${settings.company_vat_number}` : '',
  ].filter(Boolean).join('\n')

  return (
    <Document>
      <Page size="A4" style={{ backgroundColor: '#FFFFFF', padding: 0, fontFamily: 'Helvetica', fontSize: 9, color: '#1A1A1A' }}>

        {/* Header */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 40, paddingTop: 36, paddingBottom: 24 }}>
          <View>
            <Image src="/mc-logo.jpg" style={{ width: 44, height: 44, objectFit: 'contain', marginBottom: 6 }} />
            <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 9, letterSpacing: 0.3 }}>MORECREATIVE FZCO</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 9, lineHeight: 1.6 }}>MoreCreative</Text>
            {settings.company_phone && <Text style={{ fontSize: 8, color: '#5C5C5C', lineHeight: 1.6 }}>{settings.company_phone}</Text>}
            <Text style={{ fontSize: 8, color: '#5C5C5C', lineHeight: 1.6 }}>DMCC Free Zone, Dubai, UAE</Text>
          </View>
        </View>

        {/* Info row: BILLED TO | DATES | INVOICE NUMBER | AMOUNT DUE */}
        <View style={{ flexDirection: 'row', paddingHorizontal: 40, paddingBottom: 24 }}>
          {/* Billed To */}
          <View style={{ flex: 2, paddingRight: 16 }}>
            <Text style={{ color: RED, fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.6, marginBottom: 5, textTransform: 'uppercase' }}>Billed To</Text>
            {invoice.billed_to_name && <Text style={{ lineHeight: 1.6 }}>{invoice.billed_to_name}</Text>}
            {invoice.billed_to_company && <Text style={{ lineHeight: 1.6 }}>{invoice.billed_to_company}</Text>}
            {invoice.billed_to_address && (
              <Text style={{ color: '#5C5C5C', lineHeight: 1.6, fontSize: 8 }}>{invoice.billed_to_address}</Text>
            )}
            {invoice.billed_to_trn && (
              <Text style={{ color: '#5C5C5C', lineHeight: 1.6, fontSize: 8 }}>TRN: {invoice.billed_to_trn}</Text>
            )}
          </View>

          {/* Dates */}
          <View style={{ flex: 1.2, paddingRight: 16 }}>
            <Text style={{ color: RED, fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.6, marginBottom: 5, textTransform: 'uppercase' }}>Date of Issue</Text>
            <Text style={{ lineHeight: 1.6 }}>{fmtDate(invoice.issue_date)}</Text>
            <Text style={{ color: RED, fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.6, marginBottom: 5, marginTop: 10, textTransform: 'uppercase' }}>Due Date</Text>
            <Text style={{ lineHeight: 1.6 }}>{fmtDate(invoice.due_date)}</Text>
          </View>

          {/* Invoice Number */}
          <View style={{ flex: 1, paddingRight: 16 }}>
            <Text style={{ color: RED, fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.6, marginBottom: 5, textTransform: 'uppercase' }}>Invoice Number</Text>
            <Text style={{ lineHeight: 1.6 }}>{invoice.invoice_number}</Text>
          </View>

          {/* Amount Due */}
          <View style={{ flex: 1.4 }}>
            <Text style={{ color: RED, fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.6, marginBottom: 5, textTransform: 'uppercase' }}>Amount Due ({currency})</Text>
            <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 20, lineHeight: 1.2, color: '#000' }}>{fmt(currency, amountDue)}</Text>
          </View>
        </View>

        {/* Separator */}
        <View style={{ height: 0.75, backgroundColor: '#D4D4D4', marginHorizontal: 40, marginBottom: 16 }} />

        {/* Services table */}
        <View style={{ marginHorizontal: 40 }}>
          {/* Table header */}
          <View style={{ flexDirection: 'row', paddingVertical: 7, borderBottomWidth: 0.5, borderBottomColor: '#D4D4D4' }}>
            <Text style={{ flex: 3, fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.5, color: '#000' }}>DESCRIPTION</Text>
            <Text style={{ width: 90, textAlign: 'right', fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.5, color: '#000' }}>RATE</Text>
            <Text style={{ width: 36, textAlign: 'center', fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.5, color: '#000' }}>QTY</Text>
            <Text style={{ width: 90, textAlign: 'right', fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.5, color: '#000' }}>LINE TOTAL</Text>
          </View>

          {/* Line items */}
          {lineItems.map((item, i) => (
            <View key={i} style={{ flexDirection: 'row', paddingVertical: 9, borderBottomWidth: 0.5, borderBottomColor: '#F0F0F0' }}>
              <Text style={{ flex: 3, lineHeight: 1.5, fontSize: 9 }}>{item.description}</Text>
              <Text style={{ width: 90, textAlign: 'right', fontSize: 9 }}>{fmt(currency, item.rate)}</Text>
              <Text style={{ width: 36, textAlign: 'center', fontSize: 9 }}>
                {item.qty % 1 === 0 ? item.qty.toFixed(0) : item.qty.toString()}
              </Text>
              <Text style={{ width: 90, textAlign: 'right', fontSize: 9 }}>{fmt(currency, item.rate * item.qty)}</Text>
            </View>
          ))}

          {/* Totals */}
          <View style={{ flexDirection: 'row', marginTop: 16 }}>
            <View style={{ flex: 1 }} />
            <View style={{ width: 220 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                <Text style={{ color: '#5C5C5C' }}>Subtotal</Text>
                <Text>{subtotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: '#D4D4D4' }}>
                <Text style={{ color: '#5C5C5C' }}>Tax</Text>
                <Text>{tax.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                <Text style={{ fontFamily: 'Helvetica-Bold' }}>Total</Text>
                <Text style={{ fontFamily: 'Helvetica-Bold' }}>{total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: '#D4D4D4' }}>
                <Text style={{ color: '#5C5C5C' }}>Amount Paid</Text>
                <Text>{(invoice.amount_paid ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, marginTop: 2 }}>
                <Text style={{ color: RED, fontFamily: 'Helvetica-Bold' }}>Amount Due ({currency})</Text>
                <Text style={{ color: RED, fontFamily: 'Helvetica-Bold' }}>{fmt(currency, amountDue)}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Notes / Bank Details */}
        <View style={{ marginHorizontal: 40, marginTop: 32 }}>
          <Text style={{ color: RED, fontSize: 7, fontFamily: 'Helvetica-Bold', letterSpacing: 0.6, marginBottom: 8, textTransform: 'uppercase' }}>Notes</Text>
          <Text style={{ fontSize: 8, color: '#5C5C5C', lineHeight: 1.7 }}>{bankNotes}</Text>
          {invoice.notes ? (
            <Text style={{ fontSize: 8, color: '#5C5C5C', lineHeight: 1.7, marginTop: 8 }}>{invoice.notes}</Text>
          ) : null}
        </View>

      </Page>
    </Document>
  )
}
