---
name: cashflow-forecast
description: "Cash flow forecasting module — business problem, proposed architecture, open design decisions (discussed 2026-11-03)"
metadata: 
  node_type: memory
  type: project
  originSessionId: cc3b5870-f563-4d78-aea3-21d57c32efa6
---

# Cash Flow Forecast Module

## The business problem

MORECREATIVE receives client payments in advance for projects months before delivery. That cash gets mixed with operating funds and used for debts/expenses. The risk: future project costs (PR agencies, hotels, transport, talent, production) are committed but not yet invoiced — so the team doesn't see the hole until it's too late.

Key distinction: **cash received ≠ profit ≠ cash available to spend**. A project can be profitable overall but create a shortfall because receipts and payments don't align in time.

The core question to answer: *"If we use this money today, will we still be able to meet our existing commitments when they fall due?"*

## What the system needs to show

1. Current cash balance
2. Expected future client receipts (amounts, currencies, dates, confirmed vs estimated)
3. Outstanding project costs — including estimates before invoices arrive
4. When each cost is expected to become payable
5. Historical debts, operating expenses, team payments competing for the same pool
6. Projected cash balance over time with shortfall flagging (amount + timing)
7. Committed vs free cash: of the cash in the bank, how much is already earmarked

## Proposed 3-layer architecture

### Layer 1 — Project financial forecast (extends existing Finance tab per project)
- **Payment schedule rows**: client instalments with expected dates and confirmed/estimated status
- **Cost forecast rows**: supplier estimates with expected payment dates, *before* invoices arrive
- Forecast rows reconcile/replace when an actual invoice is entered — no double-counting

### Layer 2 — Non-project cash flows (new lightweight tracker)
- Debt repayments, monthly operating costs, team payments, ad hoc items
- This is where the existing debts Google Sheet data would feed in
- See [[finance-debts-sheet]] for debts context

### Layer 3 — Cash flow forecast view (new top-level or Finance sub-page)
- Manual current balance entry (starting point)
- Running projected balance by week/month
- Red flags: when/how much balance goes negative
- Per-project: received, still to receive, estimated costs, net position
- "Committed vs free" summary: £X in bank, £Y needed for future commitments → £Z genuinely free

## Proposed new DB tables

- `project_payment_schedule` — project_id, amount, currency, expected_date, status (confirmed/estimated/received), description
- `project_cost_forecast` — project_id, supplier_name, description, amount, currency, expected_payment_date, status (estimated/invoiced/paid), actual_invoice_id FK (for reconciliation)
- `cash_balance_snapshots` — date, amount, currency, notes
- `non_project_cash_flows` — type (debt/opex/salary/other), description, amount, currency, expected_date, status, recurrence

## Open design decisions (Paul to answer before building)

1. **Current balance source** — manual entry (pragmatic) or bank API (future)? Single AED balance or multi-currency balances?
2. **Cost forecast granularity** — per line item (hotel, transport, PR separately) or one blended estimate per supplier? Line items give better timing visibility but more data entry.
3. **Shared costs** (e.g. Cannes hotel across multiple projects) — entered once and allocated by percentage, or a shared cost line counted once in the global forecast?
4. **Exchange rates** — locked per row at forecast creation, or a single configurable rate used globally?
5. **Where it lives** — extend `/projects/[id]` Finance tab + new `/finance/forecast` global view, or a standalone `/cashflow` section?

## Build order recommendation

Start with **project payment schedule + cost forecast** on each project — the global forecast view is only as good as the per-project data feeding it. Once that data model is in place, the aggregated waterfall view is straightforward.

**Why:** [[finance-debts-sheet]] context on existing debt tracking; [[roadmap]] for build queue position.
