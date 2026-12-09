import { cn } from '@/lib/utils'

const statusColors: Record<string, string> = {
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  completed: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  prospect: 'bg-amber-50 text-amber-700 border-amber-200',
  available: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  in_progress: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  cancelled: 'bg-red-50 text-red-600 border-red-200',
  high: 'bg-red-50 text-red-600 border-red-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  low: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  A: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  B: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  C: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  showroom: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  dressing: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  main: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
  open: 'bg-amber-50 text-amber-700 border-amber-200',
  resolved: 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]',
}

interface BadgeProps {
  value: string | null | undefined
  className?: string
}

export function Badge({ value, className }: BadgeProps) {
  if (!value) return <span className="text-gray-400 text-xs">—</span>
  const color = statusColors[value] ?? 'bg-[#F4F4F4] text-[#5C5C5C] border-[#D4D4D4]'
  return (
    <span className={cn('inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize', color, className)}>
      {value.replace(/_/g, ' ')}
    </span>
  )
}
