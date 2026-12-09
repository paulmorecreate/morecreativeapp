import { cn } from '@/lib/utils'
import { InputHTMLAttributes, TextareaHTMLAttributes } from 'react'

const baseClass = 'w-full rounded-lg border border-[#D4D4D4] px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-black/10 focus:border-[#707070] transition-all bg-white disabled:bg-[#F4F4F4] disabled:text-gray-500'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(baseClass, className)} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(baseClass, 'resize-none', className)} />
}

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  options?: { value: string; label: string }[]
  placeholder?: string
}

export function Select({ options, placeholder, className, children, ...props }: SelectProps) {
  return (
    <select {...props} className={cn(baseClass, className)}>
      {placeholder && <option value="">{placeholder}</option>}
      {options
        ? options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)
        : children}
    </select>
  )
}
