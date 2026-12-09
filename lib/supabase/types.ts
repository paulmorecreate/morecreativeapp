export interface Talent {
  id: string
  name: string
  ig_link: string | null
  tiktok_link: string | null
  ig_followers: string | null
  tiktok_followers: string | null
  category: string | null
  talent_level: string | null
  status: string | null
  country: string | null
  email: string | null
  phone: string | null
  notes: string | null
  city: string | null
  nationality: string | null
  languages: string[] | null
  height: string | null
  skills: string[] | null
  exclusivity: string | null
  ai_profile: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface TalentSkill {
  id: string
  name: string
  created_at: string
}

export interface TalentLevel {
  id: string
  name: string
  created_at: string
}

export interface TalentContact {
  id: string
  talent_id: string
  name: string | null
  role: string | null
  email: string | null
  phone: string | null
  notes: string | null
  is_primary: boolean
  created_at: string
  updated_at: string
}

export interface TalentCategory {
  id: string
  name: string
  created_at: string
}

export interface BrandCategory {
  id: string
  name: string
  created_at: string
}

export interface Brand {
  id: string
  name: string
  link: string | null
  tiktok_link: string | null
  ig_followers: string | null
  tiktok_followers: string | null
  category: string | null
  status: string | null
  industry: string | null
  country: string | null
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface Event {
  id: string
  name: string
  location: string | null
  start_date: string | null
  end_date: string | null
  status: string
  category: string | null
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface Opportunity {
  id: string
  name: string
  stage: string
  mc_role: string
  consideration_type: string
  counterpart_name: string | null
  internal_owner: string | null
  gross_fee: number | null
  commission_pct: number
  event_date: string | null
  location: string | null
  category: string | null
  notes: string | null
  converted_project_id: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface OpportunityTalent {
  id: string
  opportunity_id: string
  talent_id: string
  status: string
  notes: string | null
  created_at: string
  talent?: Pick<Talent, 'id' | 'name' | 'ig_link' | 'ig_followers'>
}

export interface OpportunityContact {
  id: string
  opportunity_id: string
  name: string
  email: string | null
  role: string | null
  company: string | null
  created_at: string
}

export interface OpportunityBlocker {
  id: string
  opportunity_id: string
  description: string
  resolved: boolean
  due_date: string | null
  created_at: string
}

export interface TalentEventDetail {
  id: string
  talent_id: string
  event_id: string
  carpet_date: string | null
  hotel: string | null
  ticket: string | null
  driver: string | null
  airport_transfer: string | null
  makeup: string | null
  hair: string | null
  dress: string | null
  jewelry: string | null
  shoes: string | null
  content: string | null
  agent_contact: string | null
  extra_notes: string | null
  created_at: string
  updated_at: string
  talent?: Talent
  event?: Event
}

export interface Conversation {
  id: string
  entity_type: string
  entity_id: string
  channel: string | null
  content: string | null
  follow_up: string | null
  status: string
  created_at: string
  updated_at: string
}

export interface Contact {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  instagram: string | null
  brand_id: string | null
  role: string | null
  is_primary: boolean
  notes: string | null
  created_at: string
  updated_at: string
}

export interface ProjectCategory {
  id: string
  name: string
  created_at: string
}

export interface Contract {
  id: string
  brand_id: string | null
  talent_id: string | null
  title: string | null
  contract_type: string | null
  status: string
  client_name: string | null
  client_email: string | null
  brands_involved: string[]
  effective_date: string | null
  end_date: string | null
  signed_date: string | null
  fee_amount: number | null
  fee_currency: string | null
  fee_aed_equivalent: number | null
  payment_terms: string | null
  services_summary: string | null
  territory: string | null
  governing_law: string | null
  exclusivity: boolean
  document_url: string | null
  notes: string | null
  extracted_text: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface Industry {
  id: string
  name: string
  created_at: string
}

export interface AgentType {
  id: string
  name: string
  created_at: string
}

export interface Agency {
  id: string
  name: string
  website: string | null
  country: string | null
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface Agent {
  id: string
  name: string
  agent_type: string | null
  agency_id: string | null
  country: string | null
  email: string | null
  phone: string | null
  website: string | null
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface AgentContact {
  id: string
  agent_id: string
  name: string | null
  role: string | null
  email: string | null
  phone: string | null
  notes: string | null
  is_primary: boolean
  created_at: string
  updated_at: string
}

export interface Stylist {
  id: string
  name: string
  based: string | null
  email: string | null
  phone: string | null
  url: string | null
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface Photographer {
  id: string
  name: string
  specialty: string | null
  based: string | null
  ig_link: string | null
  website: string | null
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface Person {
  id: string
  name: string
  type: string | null
  based: string | null
  email: string | null
  phone: string | null
  url: string | null
  notes: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface PhotographerContact {
  id: string
  photographer_id: string
  name: string | null
  role: string | null
  email: string | null
  phone: string | null
  notes: string | null
  is_primary: boolean
  created_at: string
  updated_at: string
}

export interface InvoiceSettings {
  id: string
  company_name: string
  company_phone: string | null
  company_address: string | null
  company_vat_number: string | null
  company_licence: string | null
  company_email: string | null
  company_website: string | null
  bank_account_holder: string | null
  bank_name: string | null
  bank_account_number: string | null
  bank_iban: string | null
  bank_swift: string | null
  eur_bank_account_holder: string | null
  eur_bank_name: string | null
  eur_bank_account_number: string | null
  eur_bank_iban: string | null
  eur_bank_swift: string | null
  usd_bank_account_holder: string | null
  usd_bank_name: string | null
  usd_bank_account_number: string | null
  usd_bank_iban: string | null
  usd_bank_swift: string | null
  updated_at: string
}

export interface InvoiceLineItem {
  id: string
  invoice_id: string
  description: string
  rate: number
  qty: number
  sort_order: number
  created_at: string
}

export interface Invoice {
  id: string
  invoice_number: string
  project_id: string | null
  currency: 'AED' | 'EUR' | 'USD'
  apply_vat: boolean
  status: 'draft' | 'sent' | 'received' | 'partial' | 'cancelled'
  issue_date: string | null
  due_date: string | null
  billed_to_name: string | null
  billed_to_company: string | null
  billed_to_address: string | null
  billed_to_email: string | null
  billed_to_trn: string | null
  po_reference: string | null
  amount_paid: number
  notes: string | null
  include_in_profit_share?: boolean
  document_type?: 'invoice' | 'credit_note'
  linked_invoice_id?: string | null
  created_at: string
  updated_at: string
  line_items?: InvoiceLineItem[]
  project?: { id: string; name: string } | null
}

export interface ProjectIncome {
  id: string
  project_id: string
  description: string
  type: string
  amount: number
  currency: string
  status: string
  date: string | null
  include_in_profit_share?: boolean
  created_at: string
}

export interface ProjectExpense {
  id: string
  project_id: string
  description: string
  category: string
  amount: number
  currency: string
  date: string | null
  created_at: string
}

export interface ExpenseCategory {
  id: string
  name: string
  created_at: string
}

export interface CurrencyRate {
  currency: string
  rate_to_aed: number
  updated_at: string
}

export interface McRole {
  id: string
  name: string
  created_at: string
}

export interface OpportunityDocument {
  id: string
  opportunity_id: string
  title: string
  url: string
  notes: string | null
  created_at: string
}

export interface OpportunityStage {
  id: string
  name: string
  created_at: string
}

export interface PurchaseInvoice {
  id: string
  invoice_number: string
  supplier: string
  project_id: string | null
  currency: 'AED' | 'GBP' | 'USD' | 'EUR'
  net_amount: number
  vat_rate: number
  vat_amount: number
  gross_amount: number
  fx_rate: number
  issue_date: string | null
  due_date: string | null
  status: 'pending' | 'paid' | 'partial' | 'cancelled'
  amount_paid: number
  notes: string | null
  invoice_url: string | null
  created_at: string
  updated_at: string
  project?: { id: string; name: string } | null
}

export interface AnnualExpense {
  id: string
  item: string
  category: string
  amount_aed: number
  recurrence_years: number
  due_date: string | null
  notes: string | null
  document_url: string | null
  created_at: string
  updated_at: string
}

export interface Salary {
  id: string
  employee: string
  role: string
  monthly_salary_aed: number
  payment_due_day: number | null
  payment_due_date: string | null
  notes: string | null
  user_profile_id: string | null
  user_profile?: { id: string; first_name: string | null; surname: string | null; email: string; color: string | null } | null
  created_at: string
  updated_at: string
}

export interface OperatingCost {
  id: string
  expense_item: string
  category: string
  frequency: 'monthly' | 'quarterly' | 'annual'
  cost_aed: number
  notes: string | null
  created_at: string
  updated_at: string
}

export type UserRole = 'admin' | 'finance' | 'general' | 'super_user'

export interface MonthlyFxRate {
  id: string
  year: number
  month: number
  currency: string
  rate_to_aed: number
  created_at: string
}

export interface BankTransaction {
  id: string
  date: string
  value_date: string | null
  currency: string
  account_number: string
  account_type: 'bank' | 'credit_card'
  reference: string
  description: string
  credit: number
  debit: number
  balance: number | null
  transaction_type: string | null
  accounting_category: string | null
  fx_rate_to_aed: number
  aed_equivalent: number | null
  document_required: string | null
  document_status: string | null
  document_url: string | null
  notes: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

export interface BankAccountingCategory {
  id: string
  name: string
  ledger_type: 'expense' | 'income' | 'shareholder' | 'transfer' | 'neutral'
  sort_order: number
  created_at: string
}

export interface BankCategorisationRule {
  id: string
  pattern: string
  accounting_category: string
  transaction_type: string | null
  document_required: string | null
  created_at: string
}

export interface BankOpeningBalance {
  id: string
  account_name: string
  debit_aed: number
  credit_aed: number
  is_credit_card: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export interface ScheduleEvent {
  id: string
  title: string
  month: number
  year: number
  category: 'global' | 'regional' | 'custom'
  region: string | null
  importance: 'high' | 'medium' | 'low'
  project_id: string | null
  created_at: string
}
