export const VAT_TRN = '105217615100003'
export const VAT_FIRST_PERIOD = '2026-Q4'

export function getQuarterKey(dateStr: string | null): string | null {
  if (!dateStr) return null
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return null
  const year = d.getFullYear()
  const q = Math.floor(d.getMonth() / 3) + 1
  return `${year}-Q${q}`
}

export function quarterLabel(key: string): string {
  const [year, q] = key.split('-')
  return `${q} ${year}`
}

export function vatDueDate(key: string): string {
  if (key === '2026-Q4') return '1 Jan 2027'
  const [year, q] = key.split('-')
  const y = parseInt(year)
  const qNum = parseInt(q.replace('Q', ''))
  const dueMonth = [4, 7, 10, 1][qNum - 1]
  const dueYear = qNum === 4 ? y + 1 : y
  return new Date(dueYear, dueMonth - 1, 28).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function vatDueDateStr(key: string): string {
  if (key === '2026-Q4') return '2027-01-01'
  const [year, q] = key.split('-')
  const y = parseInt(year)
  const qNum = parseInt(q.replace('Q', ''))
  const dueMonth = [4, 7, 10, 1][qNum - 1]
  const dueYear = qNum === 4 ? y + 1 : y
  return `${dueYear}-${String(dueMonth).padStart(2, '0')}-28`
}

/** Returns VAT periods due within `daysAhead` days from `today` (YYYY-MM-DD string). */
export function getVatDueSoonPeriods(today: string, daysAhead = 30) {
  const todayMs = new Date(today).getTime()
  const currentKey = getQuarterKey(today)
  if (!currentKey) return []

  const [cy, cq] = currentKey.split('-')
  const curYear = parseInt(cy)
  const curQNum = parseInt(cq.replace('Q', ''))

  const result: Array<{ key: string; label: string; dueDate: string; dueDateStr: string; days: number }> = []

  for (let offset = 0; offset <= 3; offset++) {
    let q = curQNum + offset
    let y = curYear
    while (q > 4) { q -= 4; y++ }
    const key = `${y}-Q${q}`
    if (key < VAT_FIRST_PERIOD) continue
    const dueDateStrVal = vatDueDateStr(key)
    const days = Math.ceil((new Date(dueDateStrVal).getTime() - todayMs) / 86400000)
    if (days >= 0 && days <= daysAhead) {
      result.push({ key, label: quarterLabel(key), dueDate: vatDueDate(key), dueDateStr: dueDateStrVal, days })
    }
  }

  return result
}
