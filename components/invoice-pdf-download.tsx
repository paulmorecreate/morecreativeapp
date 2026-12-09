'use client'

import { PDFDownloadLink } from '@react-pdf/renderer'
import { InvoiceDocument } from './invoice-pdf'
import { OriginalInvoiceDocument } from './invoice-pdf-original'
import { Invoice, InvoiceLineItem, InvoiceSettings } from '@/lib/supabase/types'
import { Download } from 'lucide-react'
import { Button } from './ui/button'

type Props = {
  invoice: Invoice
  lineItems: InvoiceLineItem[]
  settings: InvoiceSettings
  fileName: string
  documentType?: 'invoice' | 'credit_note'
  linkedInvoiceNumber?: string
  linkedInvoiceDate?: string
}

export function OldInvoicePDFButton({ invoice, lineItems, settings, fileName }: Props) {
  const base = fileName.replace(/\.pdf$/, '')
  return (
    <PDFDownloadLink
      document={<OriginalInvoiceDocument invoice={invoice} lineItems={lineItems} settings={settings} />}
      fileName={`${base}.pdf`}
    >
      {({ loading }) => (
        <Button variant="secondary" disabled={loading}>
          <Download className="w-3.5 h-3.5" />
          {loading ? 'Preparing…' : 'Old PDF'}
        </Button>
      )}
    </PDFDownloadLink>
  )
}

export function InvoicePDFDownload({ invoice, lineItems, settings, fileName, documentType, linkedInvoiceNumber, linkedInvoiceDate }: Props) {
  const base = fileName.replace(/\.pdf$/, '')

  return (
    <div className="flex items-center gap-1.5">
      <PDFDownloadLink
        document={<InvoiceDocument invoice={invoice} lineItems={lineItems} settings={settings} documentType={documentType} linkedInvoiceNumber={linkedInvoiceNumber} linkedInvoiceDate={linkedInvoiceDate} theme="black" />}
        fileName={`${base}_black.pdf`}
      >
        {({ loading }) => (
          <Button variant="secondary" disabled={loading} title="Download black version">
            <Download className="w-3.5 h-3.5" />
            {loading ? 'Preparing…' : 'PDF'}
          </Button>
        )}
      </PDFDownloadLink>
      <PDFDownloadLink
        document={<InvoiceDocument invoice={invoice} lineItems={lineItems} settings={settings} documentType={documentType} linkedInvoiceNumber={linkedInvoiceNumber} linkedInvoiceDate={linkedInvoiceDate} theme="white" />}
        fileName={`${base}_white.pdf`}
      >
        {({ loading }) => (
          <Button variant="secondary" disabled={loading} title="Download white version (for printing)">
            <Download className="w-3.5 h-3.5" />
            {loading ? 'Preparing…' : 'PDF (White)'}
          </Button>
        )}
      </PDFDownloadLink>
    </div>
  )
}
