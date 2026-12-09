import { Document, Page, Text, View, StyleSheet, Image } from '@react-pdf/renderer'
import { Invoice, InvoiceSettings, InvoiceLineItem } from '@/lib/supabase/types'

const RED = '#EA333C'

type Theme = 'black' | 'white'

interface ThemeColors {
  pageBg: string
  headerBg: string
  headerText: string
  headerMuted: string
  bodyText: string
  bodyMuted: string
  sectionLabel: string
  border: string
  tableHeaderBg: string
  tableHeaderText: string
  tableRowAlt: string
  watermark: string
  footerText: string
  footerDim: string
}

const THEMES: Record<Theme, ThemeColors> = {
  black: {
    pageBg: '#000000',
    headerBg: '#000000',
    headerText: '#FFFFFF',
    headerMuted: '#A3A3A3',
    bodyText: '#FFFFFF',
    bodyMuted: '#A3A3A3',
    sectionLabel: '#707070',
    border: '#2E2E2E',
    tableHeaderBg: '#1F1F1F',
    tableHeaderText: '#FFFFFF',
    tableRowAlt: '#0D0D0D',
    watermark: '#1A1A1A',
    footerText: '#FFFFFF',
    footerDim: '#5C5C5C',
  },
  white: {
    pageBg: '#FFFFFF',
    headerBg: '#000000',
    headerText: '#FFFFFF',
    headerMuted: '#A3A3A3',
    bodyText: '#000000',
    bodyMuted: '#5C5C5C',
    sectionLabel: '#A3A3A3',
    border: '#D4D4D4',
    tableHeaderBg: '#000000',
    tableHeaderText: '#FFFFFF',
    tableRowAlt: '#F4F4F4',
    watermark: RED,
    footerText: '#FFFFFF',
    footerDim: '#A3A3A3',
  },
}

const CURRENCY_SYMBOL: Record<string, string> = { AED: 'AED ', EUR: '€', USD: '$' }

function fmt(currency: string, amount: number) {
  const sym = CURRENCY_SYMBOL[currency] ?? ''
  return `${sym}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
}

const H_PAD = 50
const V_PAD_TOP = 28
const V_PAD_BOTTOM = 24

export function InvoiceDocument({
  invoice,
  lineItems,
  settings,
  documentType,
  linkedInvoiceNumber,
  linkedInvoiceDate,
  theme = 'black',
}: {
  invoice: Invoice
  lineItems: InvoiceLineItem[]
  settings: InvoiceSettings
  documentType?: 'invoice' | 'credit_note'
  linkedInvoiceNumber?: string
  linkedInvoiceDate?: string
  theme?: Theme
}) {
  const t = THEMES[theme]
  const isCreditNote = documentType === 'credit_note'
  const currency = invoice.currency
  const subtotal = lineItems.reduce((s, l) => s + l.rate * l.qty, 0)
  const tax = invoice.apply_vat ? subtotal * 0.05 : 0
  const total = subtotal + tax

  const bank = invoice.currency === 'EUR' ? {
    holder: settings.eur_bank_account_holder,
    name: settings.eur_bank_name,
    iban: settings.eur_bank_iban,
    swift: settings.eur_bank_swift,
  } : invoice.currency === 'USD' ? {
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

  const docLabel = isCreditNote ? 'Credit Note' : 'Invoice'

  return (
    <Document>
      <Page size="A4" style={{ backgroundColor: t.pageBg, padding: 0, fontFamily: 'Helvetica', fontSize: 9 }}>

        {/* Watermark */}
        <Text style={{
          position: 'absolute',
          fontSize: 110,
          fontFamily: 'Helvetica-Bold',
          color: t.watermark,
          top: 18,
          left: H_PAD - 6,
          opacity: theme === 'white' ? 0.07 : 1,
        }}>
          {docLabel.toUpperCase()}
        </Text>

        {/* Header */}
        <View style={{ backgroundColor: t.headerBg, paddingHorizontal: H_PAD, paddingTop: V_PAD_TOP, paddingBottom: V_PAD_TOP, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Image src="/mc-logo.jpg" style={{ width: 48, height: 48, objectFit: 'contain' }} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: t.headerText, fontFamily: 'Helvetica-Bold', fontSize: 10, letterSpacing: 0.5 }}>MORECREATIVE FZCO</Text>
            <Text style={{ color: t.headerMuted, fontSize: 8, marginTop: 2 }}>DMCC, DUBAI, UAE</Text>
            {settings.company_website && (
              <Text style={{ color: t.headerMuted, fontSize: 8 }}>{settings.company_website.toUpperCase()}</Text>
            )}
          </View>
        </View>

        {/* Body */}
        <View style={{ paddingHorizontal: H_PAD, paddingTop: 28, paddingBottom: V_PAD_BOTTOM, flex: 1 }}>

          {/* Credit note banner */}
          {isCreditNote && linkedInvoiceNumber && (
            <View style={{ backgroundColor: '#1A0A00', borderWidth: 0.5, borderColor: '#EA333C', paddingHorizontal: 10, paddingVertical: 6, marginBottom: 16 }}>
              <Text style={{ fontSize: 8, color: RED }}>
                {`CREDIT NOTE — This document relates to Invoice ${linkedInvoiceNumber}${linkedInvoiceDate ? ` dated ${fmtDate(linkedInvoiceDate)}` : ''}`}
              </Text>
            </View>
          )}

          {/* Invoice meta */}
          <View style={{ flexDirection: 'row', marginBottom: 24, gap: 32 }}>
            <View>
              <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8, marginBottom: 3 }}>
                {isCreditNote ? 'CREDIT NOTE NO.' : 'INVOICE NO.'}
              </Text>
              <Text style={{ color: t.bodyText, fontFamily: 'Helvetica-Bold', fontSize: 10 }}>{invoice.invoice_number}</Text>
            </View>
            <View>
              <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8, marginBottom: 3 }}>ISSUE DATE</Text>
              <Text style={{ color: t.bodyText, fontSize: 9 }}>{fmtDate(invoice.issue_date)}</Text>
            </View>
            <View>
              <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8, marginBottom: 3 }}>DUE DATE</Text>
              <Text style={{ color: t.bodyText, fontSize: 9 }}>{fmtDate(invoice.due_date)}</Text>
            </View>
          </View>

          {/* From / Billed To */}
          <View style={{ flexDirection: 'row', marginBottom: 20, gap: 24 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8, marginBottom: 6 }}>FROM</Text>
              <Text style={{ color: t.bodyText, lineHeight: 1.6 }}>MoreCreative FZCO</Text>
              <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>DMCC Free Zone Dubai UAE</Text>
              {settings.company_licence && (
                <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>Licence No. {settings.company_licence}</Text>
              )}
              {settings.company_vat_number && (
                <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>TRN: {settings.company_vat_number}</Text>
              )}
              {settings.company_email && (
                <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>{settings.company_email}</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8, marginBottom: 6 }}>
                {isCreditNote ? 'ISSUED TO' : 'BILLED TO'}
              </Text>
              {invoice.billed_to_company && <Text style={{ color: t.bodyText, fontFamily: 'Helvetica-Bold', lineHeight: 1.6 }}>{invoice.billed_to_company}</Text>}
              {invoice.billed_to_name && <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>{invoice.billed_to_name}</Text>}
              {invoice.billed_to_address && (
                <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>{invoice.billed_to_address}</Text>
              )}
              {invoice.billed_to_trn && (
                <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>TRN / VAT No.: {invoice.billed_to_trn}</Text>
              )}
              {invoice.billed_to_email && (
                <Text style={{ color: t.bodyMuted, lineHeight: 1.6 }}>{invoice.billed_to_email}</Text>
              )}
            </View>
          </View>

          {/* Project / PO */}
          {(invoice.project?.name || invoice.po_reference) && (
            <View style={{ borderTopWidth: 0.5, borderTopColor: t.border, borderBottomWidth: 0.5, borderBottomColor: t.border, paddingVertical: 8, marginBottom: 20, flexDirection: 'row', gap: 24 }}>
              {invoice.project?.name && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8 }}>PROJECT</Text>
                  <Text style={{ color: t.bodyText }}>{invoice.project.name}</Text>
                </View>
              )}
              {invoice.po_reference && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8 }}>PO / REFERENCE</Text>
                  <Text style={{ color: t.bodyText }}>{invoice.po_reference}</Text>
                </View>
              )}
            </View>
          )}

          {/* Services table */}
          <View style={{ marginBottom: 20 }}>
            <View style={{ flexDirection: 'row', backgroundColor: t.tableHeaderBg, paddingVertical: 7, paddingHorizontal: 8 }}>
              <Text style={{ width: 24, fontSize: 7, fontFamily: 'Helvetica-Bold', color: t.tableHeaderText, letterSpacing: 0.6 }}>NO.</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 7, fontFamily: 'Helvetica-Bold', color: t.tableHeaderText, letterSpacing: 0.6 }}>DESCRIPTION</Text>
              </View>
              <Text style={{ width: 36, textAlign: 'center', fontSize: 7, fontFamily: 'Helvetica-Bold', color: t.tableHeaderText, letterSpacing: 0.6 }}>QTY</Text>
              <Text style={{ width: 80, textAlign: 'right', fontSize: 7, fontFamily: 'Helvetica-Bold', color: t.tableHeaderText, letterSpacing: 0.6 }}>RATE</Text>
              <Text style={{ width: 90, textAlign: 'right', fontSize: 7, fontFamily: 'Helvetica-Bold', color: t.tableHeaderText, letterSpacing: 0.6 }}>AMOUNT</Text>
            </View>
            {lineItems.map((item, i) => (
              <View key={i} style={{ flexDirection: 'row', backgroundColor: i % 2 === 1 ? t.tableRowAlt : 'transparent', paddingVertical: 7, paddingHorizontal: 8, borderBottomWidth: 0.5, borderBottomColor: t.border }}>
                <Text style={{ width: 24, color: t.bodyMuted }}>{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.bodyText }}>{item.description}</Text>
                </View>
                <Text style={{ width: 36, textAlign: 'center', color: t.bodyText }}>
                  {item.qty % 1 === 0 ? item.qty.toFixed(0) : item.qty.toString()}
                </Text>
                <Text style={{ width: 80, textAlign: 'right', color: t.bodyText }}>{fmt(currency, item.rate)}</Text>
                <Text style={{ width: 90, textAlign: 'right', color: t.bodyText }}>{fmt(currency, item.rate * item.qty)}</Text>
              </View>
            ))}
          </View>

          {/* Payment details + Totals */}
          <View style={{ flexDirection: 'row', gap: 24, marginBottom: 20 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 7, color: t.sectionLabel, fontFamily: 'Helvetica-Bold', letterSpacing: 0.8, marginBottom: 6 }}>PAYMENT DETAILS</Text>
              {bank.holder && <Text style={{ color: t.bodyMuted, lineHeight: 1.7 }}>Account name: {bank.holder}</Text>}
              {bank.name && <Text style={{ color: t.bodyMuted, lineHeight: 1.7 }}>Bank: {bank.name}</Text>}
              {bank.iban && <Text style={{ color: t.bodyMuted, lineHeight: 1.7 }}>IBAN: {bank.iban}</Text>}
              {bank.swift && <Text style={{ color: t.bodyMuted, lineHeight: 1.7 }}>SWIFT: {bank.swift}</Text>}
              <Text style={{ color: t.bodyMuted, lineHeight: 1.7 }}>Currency: {currency}</Text>
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <View style={{ width: 210 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: t.border }}>
                  <Text style={{ color: t.bodyMuted }}>Subtotal {currency}</Text>
                  <Text style={{ color: t.bodyText }}>{fmt(currency, subtotal)}</Text>
                </View>
                {invoice.apply_vat && (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: t.border }}>
                    <Text style={{ color: t.bodyMuted }}>VAT 5%</Text>
                    <Text style={{ color: t.bodyText }}>{fmt(currency, tax)}</Text>
                  </View>
                )}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, marginTop: 2 }}>
                  <Text style={{ color: RED, fontFamily: 'Helvetica-Bold', fontSize: 13 }}>TOTAL DUE</Text>
                  <Text style={{ color: RED, fontFamily: 'Helvetica-Bold', fontSize: 13 }}>{fmt(currency, total)}</Text>
                </View>
              </View>
            </View>
          </View>

          {/* Terms */}
          <Text style={{ fontSize: 8, color: t.bodyMuted, marginBottom: invoice.notes ? 10 : 0, lineHeight: 1.6 }}>
            Please quote the invoice number with your transfer. Bank charges are borne by the payer.
          </Text>

          {/* Notes */}
          {invoice.notes && (
            <Text style={{ fontSize: 8, color: t.bodyMuted, lineHeight: 1.6 }}>{invoice.notes}</Text>
          )}
        </View>

        {/* Footer */}
        <View style={{ backgroundColor: '#000000', paddingHorizontal: H_PAD, paddingVertical: 14 }}>
          <Text style={{ color: t.footerDim, fontSize: 7, textAlign: 'center', marginBottom: 2 }}>
            MoreCreative FZCO{settings.company_licence ? ` · Licence No. ${settings.company_licence}` : ''} · DMCC Free Zone, Dubai, UAE
          </Text>
          {(settings.company_email || settings.company_website) && (
            <Text style={{ color: t.footerDim, fontSize: 7, textAlign: 'center', marginBottom: 4 }}>
              {[settings.company_email, settings.company_website].filter(Boolean).join(' · ')}
            </Text>
          )}
          <Text style={{ color: t.footerText, fontSize: 7, textAlign: 'center', fontFamily: 'Helvetica-Oblique' }}>
            {"Let's make it happen."}
          </Text>
        </View>

      </Page>
    </Document>
  )
}
