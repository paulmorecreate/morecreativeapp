'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Plus, Trash2, KeyRound, X, ChevronDown, LockKeyhole, LockKeyholeOpen, Download, Upload, FileText, ExternalLink, AlertCircle } from 'lucide-react'
import { ProjectCategory, Industry, AgentType, TalentCategory, BrandCategory, TalentLevel, TalentSkill, InvoiceSettings, UserRole, ExpenseCategory, CurrencyRate, McRole, OpportunityStage } from '@/lib/supabase/types'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'

function formatSessionDuration(loginAt: string, lastSeenAt: string): string {
  const mins = Math.round((new Date(lastSeenAt).getTime() - new Date(loginAt).getTime()) / 60000)
  if (mins < 1) return '< 1 min'
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60), m = mins % 60
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

type RecordAuditRow = {
  entity_type: string
  id: string
  record_name: string
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
}

const ENTITY_ROUTES: Record<string, string> = {
  talent: '/talents',
  brand: '/brands',
  project: '/projects',
  agency: '/agencies',
  agent: '/agents',
  stylist: '/stylists',
  photographer: '/photographers',
  person: '/people',
}

function entityRoute(type: string, id: string): string | null {
  const base = ENTITY_ROUTES[type]
  return base ? `${base}/${id}` : null
}

type Props = {
  categories: ProjectCategory[]
  industries: Industry[]
  agentTypes: AgentType[]
  talentCategories: TalentCategory[]
  brandCategories: BrandCategory[]
  talentLevels: TalentLevel[]
  talentSkills: TalentSkill[]
  invoiceSettings: InvoiceSettings | null
  expenseCategories: ExpenseCategory[]
  currencyRates: CurrencyRate[]
  mcRoles: McRole[]
  opportunityStages: OpportunityStage[]
  isAdmin: boolean
  isSuperUser: boolean
  canViewFinance: boolean
  loginAudit: LoginAuditRow[]
  recordAudit: RecordAuditRow[]
}

type LoginAuditRow = {
  id: string
  email: string
  ip_address: string | null
  browser: string | null
  os: string | null
  logged_in_at: string
  last_seen_at: string
}

type AppUser = {
  id: string
  email: string
  created_at: string
  last_sign_in_at?: string
  banned_until?: string | null
}

type UserProfile = { id: string; email: string; color: string | null; first_name: string | null; surname: string | null; role: UserRole | null }

const USER_COLORS = [
  { label: 'Blue',   value: '#93c5fd' },
  { label: 'Green',  value: '#86efac' },
  { label: 'Purple', value: '#d8b4fe' },
  { label: 'Pink',   value: '#f9a8d4' },
  { label: 'Amber',  value: '#fcd34d' },
  { label: 'Teal',   value: '#5eead4' },
  { label: 'Orange', value: '#fdba74' },
  { label: 'Indigo', value: '#a5b4fc' },
  { label: 'Lime',   value: '#bef264' },
  { label: 'Rose',   value: '#fda4af' },
]

const ROLE_LABELS: Record<UserRole, string> = {
  super_user: 'Super User',
  admin: 'Admin',
  finance: 'Finance',
  general: 'General',
}

function roleBadgeClass(role: UserRole | null) {
  if (role === 'super_user') return 'bg-[#141414] text-white'
  if (role === 'admin') return 'bg-[#000000] text-white'
  if (role === 'finance') return 'bg-[#F4F4F4] text-[#5C5C5C] border border-[#D4D4D4]'
  return 'bg-[#F4F4F4] text-[#5C5C5C]'
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white w-full max-w-sm mx-4">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8E8E8]">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  )
}

function UsersSection({ isAdmin, isSuperUser }: { isAdmin: boolean; isSuperUser: boolean }) {
  const [users, setUsers] = useState<AppUser[]>([])
  const [profiles, setProfiles] = useState<UserProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null)
  const [showAddModal, setShowAddModal] = useState(false)
  const [passwordTarget, setPasswordTarget] = useState<AppUser | null>(null)
  const [lockTarget, setLockTarget] = useState<AppUser | null>(null)
  const [unlockTarget, setUnlockTarget] = useState<AppUser | null>(null)
  const [addForm, setAddForm] = useState({ email: '', password: '' })
  const [newPassword, setNewPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const loadUsers = useCallback(async () => {
    setLoading(true)
    const [res, { data: profileData }] = await Promise.all([
      fetch('/api/admin/users'),
      createClient().from('user_profiles').select('*'),
    ])
    if (res.ok) {
      const data = await res.json()
      setUsers(data.sort((a: AppUser, b: AppUser) => a.email.localeCompare(b.email)))
    } else {
      const text = await res.text()
      let data: { error?: string } = {}
      try { data = JSON.parse(text) } catch {}
      setError(data.error ?? 'Failed to load users')
    }
    setProfiles(profileData ?? [])
    setLoading(false)
  }, [])

  async function setUserColor(user: AppUser, color: string) {
    const profile = profiles.find(p => p.id === user.id)
    const newColor = profile?.color === color ? null : color
    await createClient().from('user_profiles').upsert({
      id: user.id, email: user.email, color: newColor,
      first_name: profile?.first_name ?? null, surname: profile?.surname ?? null, role: profile?.role ?? 'general',
    })
    setProfiles(prev => {
      const existing = prev.find(p => p.id === user.id)
      if (existing) return prev.map(p => p.id === user.id ? { ...p, color: newColor } : p)
      return [...prev, { id: user.id, email: user.email, color: newColor, first_name: null, surname: null, role: 'general' }]
    })
  }

  async function saveUserName(user: AppUser, field: 'first_name' | 'surname', value: string) {
    const profile = profiles.find(p => p.id === user.id)
    const update = { id: user.id, email: user.email, color: profile?.color ?? null, first_name: profile?.first_name ?? null, surname: profile?.surname ?? null, role: profile?.role ?? 'general', [field]: value || null }
    await createClient().from('user_profiles').upsert(update)
    setProfiles(prev => {
      const existing = prev.find(p => p.id === user.id)
      if (existing) return prev.map(p => p.id === user.id ? { ...p, [field]: value || null } : p)
      return [...prev, { id: user.id, email: user.email, color: null, first_name: null, surname: null, role: 'general', [field]: value || null }]
    })
  }

  async function setUserRole(user: AppUser, role: UserRole) {
    const profile = profiles.find(p => p.id === user.id)
    await createClient().from('user_profiles').upsert({
      id: user.id, email: user.email, color: profile?.color ?? null,
      first_name: profile?.first_name ?? null, surname: profile?.surname ?? null, role,
    })
    setProfiles(prev => {
      const existing = prev.find(p => p.id === user.id)
      if (existing) return prev.map(p => p.id === user.id ? { ...p, role } : p)
      return [...prev, { id: user.id, email: user.email, color: null, first_name: null, surname: null, role }]
    })
  }

  useEffect(() => { loadUsers() }, [loadUsers])

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    setSaving(true)
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(addForm),
    })
    const data = await res.json()
    if (!res.ok) {
      setFormError(data.error ?? 'Failed to create user')
    } else {
      setShowAddModal(false)
      setAddForm({ email: '', password: '' })
      loadUsers()
    }
    setSaving(false)
  }

  async function handleDelete(user: AppUser) {
    if (!confirm(`Delete ${user.email}? This cannot be undone.`)) return
    const res = await fetch(`/api/admin/users?id=${user.id}`, { method: 'DELETE' })
    const data = await res.json()
    if (!res.ok) alert(data.error ?? 'Failed to delete user')
    else loadUsers()
  }

  function handleToggleLock(u: AppUser) {
    const isLocked = !!u.banned_until && new Date(u.banned_until) > new Date()
    if (isLocked) setUnlockTarget(u)
    else setLockTarget(u)
  }

  async function handleConfirmUnlock() {
    if (!unlockTarget) return
    setSaving(true)
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: unlockTarget.id, action: 'unlock' }),
    })
    const data = await res.json()
    setSaving(false)
    if (!res.ok) alert(data.error ?? 'Failed to unlock user')
    else {
      setUsers(prev => prev.map(x => x.id === unlockTarget.id ? { ...x, banned_until: null } : x))
      setUnlockTarget(null)
    }
  }

  async function handleConfirmLock() {
    if (!lockTarget) return
    setSaving(true)
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: lockTarget.id, action: 'lock' }),
    })
    const data = await res.json()
    setSaving(false)
    if (!res.ok) alert(data.error ?? 'Failed to lock user')
    else {
      setUsers(prev => prev.map(x => x.id === lockTarget.id ? { ...x, banned_until: new Date(Date.now() + 876600 * 60 * 60 * 1000).toISOString() } : x))
      setLockTarget(null)
    }
  }

  async function handleSetPassword(e: React.FormEvent) {
    e.preventDefault()
    if (!passwordTarget) return
    setFormError('')
    setSaving(true)
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: passwordTarget.id, password: newPassword }),
    })
    const data = await res.json()
    if (!res.ok) setFormError(data.error ?? 'Failed to update password')
    else { setPasswordTarget(null); setNewPassword('') }
    setSaving(false)
  }

  if (!isAdmin) {
    return (
      <div className="bg-white border border-[#D4D4D4] px-5 py-8 text-center max-w-xl">
        <p className="text-sm text-gray-400">User management is restricted to Admin users.</p>
      </div>
    )
  }

  return (
    <div className="bg-white border border-[#D4D4D4] max-w-xl">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8E8E8]">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Users</h2>
          <p className="text-xs text-gray-400 mt-0.5">People who can sign in to the app</p>
        </div>
        <Button onClick={() => { setShowAddModal(true); setFormError('') }}>
          <Plus className="w-3.5 h-3.5" />
          Add User
        </Button>
      </div>

      {loading && <div className="px-5 py-4 text-sm text-gray-400">Loading…</div>}
      {error && <div className="px-5 py-4 text-sm text-red-500">{error}</div>}

      {!loading && !error && (
        <div className="divide-y divide-[#E8E8E8]">
          {users.length === 0 && <p className="px-5 py-4 text-sm text-gray-400">No users found.</p>}
          {users.map(u => {
            const profile = profiles.find(p => p.id === u.id)
            const role = profile?.role ?? 'general'
            const displayName = [profile?.first_name, profile?.surname].filter(Boolean).join(' ')
            const isExpanded = expandedUserId === u.id
            const isLocked = !!u.banned_until && new Date(u.banned_until) > new Date()

            return (
              <div key={u.id}>
                {/* Compact row */}
                <div
                  className={`flex items-center gap-3 px-5 py-3 cursor-pointer hover:bg-[#F4F4F4] group transition-colors ${isLocked ? 'opacity-60' : ''}`}
                  onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                >
                  <div
                    className="w-6 h-6 rounded shrink-0 border border-[#D4D4D4]"
                    style={{ backgroundColor: profile?.color ?? '#f3f4f6' }}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-900 truncate">{displayName || u.email}</p>
                    {displayName && <p className="text-xs text-gray-400 truncate">{u.email}</p>}
                  </div>
                  {isLocked
                    ? <span className="text-xs px-2 py-0.5 rounded shrink-0 bg-red-50 text-red-600 border border-red-100">Locked</span>
                    : <span className={`text-xs px-2 py-0.5 rounded shrink-0 ${roleBadgeClass(role)}`}>{ROLE_LABELS[role]}</span>
                  }
                  <div
                    className="flex items-center gap-2"
                    onClick={e => e.stopPropagation()}
                  >
                    <button
                      onClick={() => { setPasswordTarget(u); setNewPassword(''); setFormError('') }}
                      className="text-gray-400 hover:text-gray-700 transition-colors"
                      title="Set password"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleToggleLock(u)}
                      className={`transition-colors ${isLocked ? 'text-amber-500 hover:text-amber-700' : 'text-gray-400 hover:text-amber-500'}`}
                      title={isLocked ? 'Unlock user' : 'Lock user out'}
                    >
                      {isLocked ? <LockKeyholeOpen className="w-3.5 h-3.5" /> : <LockKeyhole className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      onClick={() => handleDelete(u)}
                      className="text-gray-400 hover:text-red-500 transition-colors"
                      title="Delete user"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <ChevronDown className={`w-4 h-4 text-gray-300 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                </div>

                {/* Expanded editing panel */}
                {isExpanded && (
                  <div className="px-5 pb-4 pt-3 bg-[#F4F4F4] border-t border-[#E8E8E8] space-y-3">
                    <div className="flex gap-2">
                      <input
                        defaultValue={profile?.first_name ?? ''}
                        onBlur={e => saveUserName(u, 'first_name', e.target.value.trim())}
                        placeholder="First name"
                        className="text-xs border border-[#D4D4D4] rounded-md px-2 py-1.5 text-gray-700 outline-none focus:border-[#707070] flex-1"
                      />
                      <input
                        defaultValue={profile?.surname ?? ''}
                        onBlur={e => saveUserName(u, 'surname', e.target.value.trim())}
                        placeholder="Surname"
                        className="text-xs border border-[#D4D4D4] rounded-md px-2 py-1.5 text-gray-700 outline-none focus:border-[#707070] flex-1"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-400 w-12 shrink-0">Colour</span>
                      {USER_COLORS.map(c => (
                        <button
                          key={c.value}
                          onClick={() => setUserColor(u, c.value)}
                          title={c.label}
                          className={`w-5 h-5 rounded-full border-2 transition-all ${
                            profile?.color === c.value ? 'border-[#000000] scale-110' : 'border-transparent hover:border-[#A3A3A3]'
                          }`}
                          style={{ backgroundColor: c.value }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-400 w-12 shrink-0">Role</span>
                      <div className="flex gap-1">
                        {([...(isSuperUser ? ['super_user'] : []), 'admin', 'finance', 'general'] as UserRole[]).map(r => (
                          <button
                            key={r}
                            onClick={() => setUserRole(u, r)}
                            className={`text-xs px-2.5 py-1 rounded border transition-all ${
                              role === r
                                ? r === 'super_user' ? 'bg-[#141414] text-white border-[#141414]' : 'bg-[#000000] text-white border-[#000000]'
                                : 'text-gray-500 border-[#D4D4D4] hover:border-[#707070]'
                            }`}
                          >
                            {ROLE_LABELS[r]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {showAddModal && (
        <Modal title="Add User" onClose={() => setShowAddModal(false)}>
          <form onSubmit={handleAddUser} className="space-y-3">
            {formError && <p className="text-xs text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{formError}</p>}
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-700">Email</label>
              <Input type="email" required value={addForm.email} onChange={e => setAddForm(f => ({ ...f, email: e.target.value }))} placeholder="name@morecreative.com" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-700">Password</label>
              <Input type="password" required minLength={6} value={addForm.password} onChange={e => setAddForm(f => ({ ...f, password: e.target.value }))} placeholder="Min. 6 characters" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="submit" disabled={saving} className="flex-1">{saving ? 'Creating…' : 'Create user'}</Button>
              <Button type="button" variant="secondary" onClick={() => setShowAddModal(false)}>Cancel</Button>
            </div>
          </form>
        </Modal>
      )}

      {passwordTarget && (
        <Modal title={`Set password for ${passwordTarget.email}`} onClose={() => setPasswordTarget(null)}>
          <form onSubmit={handleSetPassword} className="space-y-3">
            {formError && <p className="text-xs text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{formError}</p>}
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-700">New password</label>
              <Input type="password" required minLength={6} value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Min. 6 characters" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="submit" disabled={saving} className="flex-1">{saving ? 'Saving…' : 'Set password'}</Button>
              <Button type="button" variant="secondary" onClick={() => setPasswordTarget(null)}>Cancel</Button>
            </div>
          </form>
        </Modal>
      )}

      {unlockTarget && (
        <Modal title="Unlock user account" onClose={() => setUnlockTarget(null)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3 bg-green-50 border border-green-100 rounded-lg">
              <LockKeyholeOpen className="w-4 h-4 text-green-600 shrink-0 mt-0.5" />
              <div className="text-xs text-green-800 leading-relaxed">
                <p className="font-medium mb-0.5">{unlockTarget.email}</p>
                <p>This user will be able to sign in again immediately.</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setUnlockTarget(null)} className="flex-1">Cancel</Button>
              <button
                onClick={handleConfirmUnlock}
                disabled={saving}
                className="flex-1 px-4 py-2 text-sm font-medium bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors disabled:opacity-60"
              >
                {saving ? 'Unlocking…' : 'Unlock account'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {lockTarget && (
        <Modal title="Lock user account" onClose={() => setLockTarget(null)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3 bg-amber-50 border border-amber-100 rounded-lg">
              <LockKeyhole className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-800 leading-relaxed">
                <p className="font-medium mb-0.5">{lockTarget.email}</p>
                <p>This user will be immediately locked out. They will not be able to sign in until you unlock their account.</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setLockTarget(null)} className="flex-1">Cancel</Button>
              <button
                onClick={handleConfirmLock}
                disabled={saving}
                className="flex-1 px-4 py-2 text-sm font-medium bg-amber-500 hover:bg-amber-600 text-white rounded-lg transition-colors disabled:opacity-60"
              >
                {saving ? 'Locking…' : 'Lock account'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function StaticList({
  title,
  description,
  items,
  onAdd,
  onDelete,
}: {
  title: string
  description: string
  items: { id: string; name: string }[]
  onAdd: (name: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    await onAdd(name.trim())
    setSaving(false)
    setName('')
  }

  return (
    <div className="bg-white border border-[#D4D4D4] flex flex-col">
      <div className="px-4 py-3.5 border-b border-[#E8E8E8]">
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        <p className="text-xs text-gray-400 mt-0.5">{description}</p>
      </div>
      <div className="divide-y divide-[#E8E8E8] flex-1">
        {items.length === 0 && <p className="px-4 py-3 text-sm text-gray-400">None yet.</p>}
        {items.map(item => (
          <div key={item.id} className="flex items-center justify-between px-4 py-2.5 group">
            <span className="text-sm text-gray-900">{item.name}</span>
            <button onClick={() => onDelete(item.id)} className="text-gray-200 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className="px-4 py-3 border-t border-[#E8E8E8]">
        <form onSubmit={handleAdd} className="flex gap-2">
          <Input value={name} onChange={e => setName(e.target.value)} placeholder="New item…" className="flex-1" />
          <Button type="submit" disabled={saving || !name.trim()}>
            <Plus className="w-3.5 h-3.5" />
            Add
          </Button>
        </form>
      </div>
    </div>
  )
}

function CurrencyRatesPanel({ rates: initial }: { rates: CurrencyRate[] }) {
  const router = useRouter()
  const supabase = createClient()
  const [rates, setRates] = useState<Record<string, string>>(
    Object.fromEntries(initial.map(r => [r.currency, String(r.rate_to_aed)]))
  )
  const [updatedAt, setUpdatedAt] = useState<string | null>(
    initial.filter(r => r.currency !== 'AED')[0]?.updated_at ?? null
  )
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshed, setRefreshed] = useState(false)
  const [refreshError, setRefreshError] = useState<string | null>(null)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    await Promise.all(
      Object.entries(rates).map(([currency, rate]) =>
        supabase.from('currency_rates').update({ rate_to_aed: parseFloat(rate) || 1, updated_at: new Date().toISOString() }).eq('currency', currency)
      )
    )
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
    router.refresh()
  }

  async function handleRefresh() {
    setRefreshing(true)
    setRefreshError(null)
    try {
      const res = await fetch('/api/update-currency-rates')
      if (!res.ok) throw new Error('Failed')
      const data = await res.json()
      const newRates: Record<string, string> = {}
      for (const r of data.rates as { currency: string; rate_to_aed: number; updated_at: string }[]) {
        newRates[r.currency] = String(r.rate_to_aed)
      }
      setRates(prev => ({ ...prev, ...newRates }))
      setUpdatedAt(new Date().toISOString())
      setRefreshed(true)
      setTimeout(() => setRefreshed(false), 3000)
    } catch {
      setRefreshError('Could not fetch live rates. Try again.')
    }
    setRefreshing(false)
  }

  function fmtUpdated(iso: string) {
    return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div className="bg-white border border-[#D4D4D4]">
      <div className="px-5 py-4 border-b border-[#E8E8E8] flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Currency Rates → AED</h2>
          <p className="text-xs text-gray-400 mt-0.5">Used to convert income and expenses to AED in the project P&L</p>
          {updatedAt && (
            <p className="text-xs text-gray-400 mt-1">Last updated: {fmtUpdated(updatedAt)}</p>
          )}
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="shrink-0 flex items-center gap-1.5 text-xs font-medium text-[#5C5C5C] hover:text-[#000000] disabled:opacity-50 transition-colors mt-0.5"
        >
          {refreshing ? 'Fetching…' : refreshed ? '✓ Updated' : '↻ Refresh Live Rates'}
        </button>
      </div>
      {refreshError && (
        <p className="px-5 pt-3 text-xs text-red-600">{refreshError}</p>
      )}
      <form onSubmit={handleSave} className="p-5 space-y-3">
        {initial.filter(r => r.currency !== 'AED').map(r => (
          <div key={r.currency} className="flex items-center gap-3">
            <span className="text-sm font-medium text-gray-700 w-10">1 {r.currency}</span>
            <span className="text-sm text-gray-400">=</span>
            <Input
              type="number"
              step="0.0001"
              value={rates[r.currency] ?? ''}
              onChange={e => setRates(prev => ({ ...prev, [r.currency]: e.target.value }))}
              className="w-28"
            />
            <span className="text-sm text-gray-400">AED</span>
          </div>
        ))}
        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : saved ? 'Saved!' : 'Save Rates'}</Button>
        </div>
      </form>
    </div>
  )
}

function InvoiceSettingsPanel({ settings }: { settings: InvoiceSettings | null }) {
  const router = useRouter()
  const supabase = createClient()
  const [form, setForm] = useState({
    company_name: settings?.company_name ?? 'MoreCreative/',
    company_phone: settings?.company_phone ?? '',
    company_address: settings?.company_address ?? '',
    company_vat_number: settings?.company_vat_number ?? '',
    company_licence: settings?.company_licence ?? '',
    company_email: settings?.company_email ?? '',
    company_website: settings?.company_website ?? '',
    bank_account_holder: settings?.bank_account_holder ?? '',
    bank_name: settings?.bank_name ?? '',
    bank_account_number: settings?.bank_account_number ?? '',
    bank_iban: settings?.bank_iban ?? '',
    bank_swift: settings?.bank_swift ?? '',
    eur_bank_account_holder: settings?.eur_bank_account_holder ?? '',
    eur_bank_name: settings?.eur_bank_name ?? '',
    eur_bank_account_number: settings?.eur_bank_account_number ?? '',
    eur_bank_iban: settings?.eur_bank_iban ?? '',
    eur_bank_swift: settings?.eur_bank_swift ?? '',
    usd_bank_account_holder: settings?.usd_bank_account_holder ?? '',
    usd_bank_name: settings?.usd_bank_name ?? '',
    usd_bank_account_number: settings?.usd_bank_account_number ?? '',
    usd_bank_iban: settings?.usd_bank_iban ?? '',
    usd_bank_swift: settings?.usd_bank_swift ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    if (settings?.id) {
      await supabase.from('invoice_settings').update({ ...form, updated_at: new Date().toISOString() }).eq('id', settings.id)
    } else {
      await supabase.from('invoice_settings').insert(form)
    }
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
    router.refresh()
  }

  return (
    <div className="bg-white border border-[#D4D4D4]">
      <div className="px-5 py-4 border-b border-[#E8E8E8]">
        <h2 className="text-sm font-semibold text-gray-900">Invoice Settings</h2>
        <p className="text-xs text-gray-400 mt-0.5">Company address and bank details printed on every invoice PDF</p>
      </div>
      <form onSubmit={handleSave} className="p-5 space-y-5">
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Company Details</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Company Name</label>
              <Input value={form.company_name} onChange={e => setForm(f => ({ ...f, company_name: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Phone</label>
              <Input value={form.company_phone} onChange={e => setForm(f => ({ ...f, company_phone: e.target.value }))} />
            </div>
            <div className="col-span-2 space-y-1">
              <label className="text-xs text-gray-600">Address</label>
              <Textarea value={form.company_address} onChange={e => setForm(f => ({ ...f, company_address: e.target.value }))} rows={3} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">VAT / TRN Number</label>
              <Input value={form.company_vat_number} onChange={e => setForm(f => ({ ...f, company_vat_number: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Licence Number</label>
              <Input value={form.company_licence} onChange={e => setForm(f => ({ ...f, company_licence: e.target.value }))} placeholder="DMCC-971194" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Company Email</label>
              <Input value={form.company_email} onChange={e => setForm(f => ({ ...f, company_email: e.target.value }))} placeholder="info@themorecreative.com" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Website</label>
              <Input value={form.company_website} onChange={e => setForm(f => ({ ...f, company_website: e.target.value }))} placeholder="themorecreative.com" />
            </div>
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Bank Details — AED / Default</p>
          <p className="text-xs text-gray-400 mb-3">Used on invoices in AED and GBP</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Account Holder Name</label>
              <Input value={form.bank_account_holder} onChange={e => setForm(f => ({ ...f, bank_account_holder: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Bank Name</label>
              <Input value={form.bank_name} onChange={e => setForm(f => ({ ...f, bank_name: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Account Number</label>
              <Input value={form.bank_account_number} onChange={e => setForm(f => ({ ...f, bank_account_number: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">IBAN</label>
              <Input value={form.bank_iban} onChange={e => setForm(f => ({ ...f, bank_iban: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">SWIFT / BIC</label>
              <Input value={form.bank_swift} onChange={e => setForm(f => ({ ...f, bank_swift: e.target.value }))} />
            </div>
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Bank Details — EUR</p>
          <p className="text-xs text-gray-400 mb-3">Used on invoices in EUR</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Account Holder Name</label>
              <Input value={form.eur_bank_account_holder} onChange={e => setForm(f => ({ ...f, eur_bank_account_holder: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Bank Name</label>
              <Input value={form.eur_bank_name} onChange={e => setForm(f => ({ ...f, eur_bank_name: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Account Number</label>
              <Input value={form.eur_bank_account_number} onChange={e => setForm(f => ({ ...f, eur_bank_account_number: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">IBAN</label>
              <Input value={form.eur_bank_iban} onChange={e => setForm(f => ({ ...f, eur_bank_iban: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">SWIFT / BIC</label>
              <Input value={form.eur_bank_swift} onChange={e => setForm(f => ({ ...f, eur_bank_swift: e.target.value }))} />
            </div>
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Bank Details — USD</p>
          <p className="text-xs text-gray-400 mb-3">Used on invoices in USD</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Account Holder Name</label>
              <Input value={form.usd_bank_account_holder} onChange={e => setForm(f => ({ ...f, usd_bank_account_holder: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Bank Name</label>
              <Input value={form.usd_bank_name} onChange={e => setForm(f => ({ ...f, usd_bank_name: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">Account Number</label>
              <Input value={form.usd_bank_account_number} onChange={e => setForm(f => ({ ...f, usd_bank_account_number: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">IBAN</label>
              <Input value={form.usd_bank_iban} onChange={e => setForm(f => ({ ...f, usd_bank_iban: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-gray-600">SWIFT / BIC</label>
              <Input value={form.usd_bank_swift} onChange={e => setForm(f => ({ ...f, usd_bank_swift: e.target.value }))} />
            </div>
          </div>
        </div>
        <div className="flex justify-end pt-1">
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : saved ? 'Saved!' : 'Save Settings'}</Button>
        </div>
      </form>
    </div>
  )
}

type Tab = 'users' | 'lookups' | 'reports' | 'finance' | 'audit' | 'diagnostics' | 'storage'

type ReportTalent = { id: string; name: string; ig_link: string | null }
type ReportBrand  = { id: string; name: string; link: string | null }
type ReportAgent  = { id: string; name: string; email: string | null; phone: string | null }

function exportCsv(filename: string, headers: string[], rows: (string | null)[][]) {
  const csv = [headers, ...rows]
    .map(r => r.map(v => `"${(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function ReportCard({ title, loading, headers, rows, onExport }: {
  title: string
  loading: boolean
  headers: string[]
  rows: { cells: (string | null)[]; href?: string }[]
  onExport: () => void
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="bg-white border border-[#D4D4D4]">
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full px-5 py-4 flex items-center justify-between text-left"
      >
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
          {!loading && (
            <span className={`text-xs px-2 py-0.5 rounded font-medium ${rows.length === 0 ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
              {rows.length === 0 ? 'All clear' : rows.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {!loading && rows.length > 0 && (
            <span
              onClick={e => { e.stopPropagation(); onExport() }}
              className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </span>
          )}
          <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </div>
      </button>
      {expanded && (
        loading ? (
          <p className="px-5 pb-6 text-sm text-gray-400">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-gray-400">Nothing to report — all clear.</p>
        ) : (
          <div className="overflow-x-auto border-t border-[#E8E8E8]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E8E8E8]">
                  {headers.map(h => (
                    <th key={h} className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8]">
                {rows.map((row, i) => (
                  <tr key={i} className="hover:bg-[#F4F4F4] transition-colors">
                    {row.cells.map((cell, j) => (
                      <td key={j} className="px-5 py-3">
                        {j === 0 && row.href
                          ? <Link href={row.href} className="text-gray-900 font-medium hover:underline underline-offset-2">{cell}</Link>
                          : <span className={cell ? 'text-gray-600' : 'text-gray-300'}>{cell || '—'}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  )
}

function ReportsSection() {
  const supabase = createClient()
  const [loading, setLoading] = useState(true)
  const [talentsNoAgent, setTalentsNoAgent] = useState<ReportTalent[]>([])
  const [talentsNoIg, setTalentsNoIg] = useState<ReportTalent[]>([])
  const [brandsNoIg, setBrandsNoIg] = useState<ReportBrand[]>([])
  const [agentsNoEmail, setAgentsNoEmail] = useState<ReportAgent[]>([])
  const [agentsNoPhone, setAgentsNoPhone] = useState<ReportAgent[]>([])

  useEffect(() => {
    async function load() {
      const [
        { data: talents },
        { data: talentAgents },
        { data: brands },
        { data: agents },
      ] = await Promise.all([
        supabase.from('talents').select('id, name, ig_link').order('name'),
        supabase.from('talent_agents').select('talent_id'),
        supabase.from('brands').select('id, name, link').order('name'),
        supabase.from('agents').select('id, name, email, phone').order('name'),
      ])
      const linkedIds = new Set((talentAgents ?? []).map(r => r.talent_id))
      const t = (talents ?? []) as ReportTalent[]
      const b = (brands ?? []) as ReportBrand[]
      const a = (agents ?? []) as ReportAgent[]
      setTalentsNoAgent(t.filter(x => !linkedIds.has(x.id)))
      setTalentsNoIg(t.filter(x => !x.ig_link?.trim()))
      setBrandsNoIg(b.filter(x => !x.link?.trim()))
      setAgentsNoEmail(a.filter(x => !x.email?.trim()))
      setAgentsNoPhone(a.filter(x => !x.phone?.trim()))
      setLoading(false)
    }
    load()
  }, [])

  return (
    <div className="space-y-4 max-w-3xl">
      <ReportCard
        title="Talents with no Agent linked"
        loading={loading}
        headers={['Talent', 'Instagram URL']}
        rows={talentsNoAgent.map(t => ({ cells: [t.name, t.ig_link], href: `/talents/${t.id}` }))}
        onExport={() => exportCsv('talents-no-agent.csv', ['Name', 'Instagram URL'], talentsNoAgent.map(t => [t.name, t.ig_link]))}
      />
      <ReportCard
        title="Talents with no Instagram URL"
        loading={loading}
        headers={['Talent']}
        rows={talentsNoIg.map(t => ({ cells: [t.name], href: `/talents/${t.id}` }))}
        onExport={() => exportCsv('talents-no-instagram.csv', ['Name'], talentsNoIg.map(t => [t.name]))}
      />
      <ReportCard
        title="Brands with no Instagram URL"
        loading={loading}
        headers={['Brand']}
        rows={brandsNoIg.map(b => ({ cells: [b.name], href: `/brands/${b.id}` }))}
        onExport={() => exportCsv('brands-no-instagram.csv', ['Name'], brandsNoIg.map(b => [b.name]))}
      />
      <ReportCard
        title="Agents with no Email"
        loading={loading}
        headers={['Agent', 'Phone']}
        rows={agentsNoEmail.map(a => ({ cells: [a.name, a.phone], href: `/agents/${a.id}` }))}
        onExport={() => exportCsv('agents-no-email.csv', ['Name', 'Phone'], agentsNoEmail.map(a => [a.name, a.phone]))}
      />
      <ReportCard
        title="Agents with no Phone"
        loading={loading}
        headers={['Agent', 'Email']}
        rows={agentsNoPhone.map(a => ({ cells: [a.name, a.email], href: `/agents/${a.id}` }))}
        onExport={() => exportCsv('agents-no-phone.csv', ['Name', 'Email'], agentsNoPhone.map(a => [a.name, a.email]))}
      />
    </div>
  )
}

const DB_LIMIT_BYTES = 500 * 1024 * 1024   // 500 MB free tier
const AUTH_MAU_LIMIT = 50_000               // 50k MAU free tier

type TableStat = { table: string; size_bytes: number; row_estimate: number }
type DiagnosticsData = { db_size_bytes: number; table_stats: TableStat[]; auth_user_count: number }

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function UsageBar({ used, total, label, valueLabel, limitLabel }: {
  used: number; total: number; label: string; valueLabel: string; limitLabel: string
}) {
  const pct = Math.min((used / total) * 100, 100)
  const color = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-400' : 'bg-emerald-500'
  const textColor = pct >= 90 ? 'text-red-600' : pct >= 70 ? 'text-amber-600' : 'text-emerald-600'
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700">{label}</span>
        <span className={`text-sm font-semibold ${textColor}`}>{valueLabel} <span className="text-gray-400 font-normal">/ {limitLabel}</span></span>
      </div>
      <div className="h-2 bg-[#E8E8E8] rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-gray-400">{pct.toFixed(1)}% used</p>
    </div>
  )
}

function DiagnosticsSection() {
  const [data, setData] = useState<DiagnosticsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showAllTables, setShowAllTables] = useState(false)

  useEffect(() => {
    fetch('/api/admin/diagnostics')
      .then(r => r.json())
      .then(d => { if (d.error) setError(d.error); else setData(d) })
      .catch(() => setError('Failed to load diagnostics'))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <p className="text-sm text-gray-400 py-6">Loading diagnostics…</p>
  if (error) return <p className="text-sm text-red-500 py-6">{error}</p>
  if (!data) return null

  const topTables = showAllTables ? data.table_stats : data.table_stats.slice(0, 10)

  return (
    <div className="space-y-5 max-w-2xl">

      {/* Free Tier Usage */}
      <div className="bg-white border border-[#D4D4D4]">
        <div className="px-5 py-4 border-b border-[#E8E8E8]">
          <h2 className="text-sm font-semibold text-gray-900">Supabase Free Plan Usage</h2>
          <p className="text-xs text-gray-400 mt-0.5">Limits reset monthly for MAU; database is cumulative</p>
        </div>
        <div className="px-5 py-5 space-y-5">
          <UsageBar
            label="Database Size"
            used={data.db_size_bytes}
            total={DB_LIMIT_BYTES}
            valueLabel={formatBytes(data.db_size_bytes)}
            limitLabel="500 MB"
          />
          <UsageBar
            label="Auth Users (MAU)"
            used={data.auth_user_count}
            total={AUTH_MAU_LIMIT}
            valueLabel={`${data.auth_user_count.toLocaleString()} users`}
            limitLabel="50,000"
          />
        </div>
        <div className="px-5 py-3 border-t border-[#E8E8E8] bg-[#F4F4F4] rounded-b-xl">
          <p className="text-xs text-gray-400">
            Remaining database capacity: <span className="font-medium text-gray-600">{formatBytes(DB_LIMIT_BYTES - data.db_size_bytes)}</span>
            {' · '}At current usage you have plenty of headroom.
          </p>
        </div>
      </div>

      {/* Table Breakdown */}
      <div className="bg-white border border-[#D4D4D4]">
        <div className="px-5 py-4 border-b border-[#E8E8E8] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">Table Storage Breakdown</h2>
            <p className="text-xs text-gray-400 mt-0.5">{data.table_stats.length} tables · sizes include indexes</p>
          </div>
          <span className="text-xs text-gray-400 font-medium">{formatBytes(data.db_size_bytes)} total</span>
        </div>
        <div className="divide-y divide-[#E8E8E8]">
          {topTables.map(t => {
            const pct = (t.size_bytes / data.db_size_bytes) * 100
            return (
              <div key={t.table} className="px-5 py-3 flex items-center gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-mono text-gray-700 truncate">{t.table}</span>
                    <div className="flex items-center gap-3 shrink-0 ml-4">
                      {t.row_estimate > 0 && (
                        <span className="text-xs text-gray-400">{t.row_estimate.toLocaleString()} rows</span>
                      )}
                      <span className="text-xs font-medium text-gray-600 w-16 text-right">{formatBytes(t.size_bytes)}</span>
                    </div>
                  </div>
                  <div className="h-1.5 bg-[#E8E8E8] rounded-full overflow-hidden">
                    <div className="h-full bg-[#5C5C5C] rounded-full" style={{ width: `${Math.max(pct, 0.5)}%` }} />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        {data.table_stats.length > 10 && (
          <div className="px-5 py-3 border-t border-[#E8E8E8]">
            <button
              onClick={() => setShowAllTables(v => !v)}
              className="text-xs text-gray-500 hover:text-gray-800 transition-colors"
            >
              {showAllTables ? 'Show less' : `Show all ${data.table_stats.length} tables`}
            </button>
          </div>
        )}
      </div>

    </div>
  )
}

const STORAGE_BUCKET = 'test-uploads'
const STORAGE_LIMIT_BYTES = 1 * 1024 * 1024 * 1024  // 1 GB Supabase free tier

type StorageFile = {
  name: string
  id: string
  created_at: string
  metadata: { size: number; mimetype: string; lastModified?: number } | null
}

function StorageTestSection() {
  // useState initializer runs once — gives a stable client reference across renders
  const [supabase] = useState(() => createClient())
  const [files, setFiles] = useState<StorageFile[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<StorageFile | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function loadFiles() {
    setLoading(true)
    setError(null)
    const { data, error } = await supabase.storage.from(STORAGE_BUCKET).list()
    if (error) { setError(error.message); setLoading(false); return }
    const sorted = (data ?? []).sort((a, b) =>
      new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
    )
    setFiles(sorted as StorageFile[])
    setLoading(false)
  }

  useEffect(() => { loadFiles() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setUploadProgress(`Uploading ${file.name}…`)
    setError(null)
    const path = `${Date.now()}-${file.name}`
    const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file)
    if (error) {
      setError(error.message)
    } else {
      await loadFiles()
    }
    setUploadProgress(null)
    setUploading(false)
    e.target.value = ''
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    const { error } = await supabase.storage.from(STORAGE_BUCKET).remove([deleteTarget.name])
    if (error) { setError(error.message) } else { setFiles(f => f.filter(x => x.name !== deleteTarget.name)) }
    setDeleteTarget(null)
    setDeleting(false)
  }

  async function getDownloadUrl(name: string) {
    const { data } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(name, 60)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  const totalBytes = files.reduce((sum, f) => sum + (f.metadata?.size ?? 0), 0)
  const pct = Math.min((totalBytes / STORAGE_LIMIT_BYTES) * 100, 100)

  return (
    <div className="max-w-2xl space-y-5">
      {/* Banner */}
      <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 px-4 py-3">
        <AlertCircle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
        <div className="text-xs text-amber-700 space-y-1">
          <p>This is a test area for evaluating Supabase file storage. Upload sample files to gauge how much space they take before deciding whether to upgrade.</p>
          <p><span className="font-medium">Note:</span> File storage and database storage are separate limits. Uploaded files don&apos;t affect the Database Size shown in the Diagnostics tab — that only tracks PostgreSQL rows.</p>
        </div>
      </div>

      {/* Usage bar */}
      <div className="bg-white border border-[#D4D4D4] px-5 py-4">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">Storage Used</h2>
            <p className="text-xs text-gray-400 mt-0.5">{files.length} file{files.length !== 1 ? 's' : ''} · {formatBytes(totalBytes)} of 1 GB free tier</p>
          </div>
          <span className="text-xs font-medium text-gray-500">{pct.toFixed(2)}%</span>
        </div>
        <div className="h-2 bg-[#E8E8E8] rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${pct > 80 ? 'bg-red-500' : pct > 50 ? 'bg-amber-400' : 'bg-emerald-500'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Upload */}
      <div className="bg-white border border-[#D4D4D4] px-5 py-4">
        <h2 className="text-sm font-semibold text-gray-900 mb-3">Upload a File</h2>
        <label className={`flex items-center gap-3 cursor-pointer border-2 border-dashed px-5 py-6 transition-colors ${uploading ? 'border-[#D4D4D4] bg-[#F4F4F4] cursor-not-allowed' : 'border-[#D4D4D4] hover:border-[#707070] hover:bg-[#F4F4F4]'}`}>
          <Upload className="w-5 h-5 text-gray-400 shrink-0" />
          <div>
            <p className="text-sm font-medium text-gray-700">{uploadProgress ?? 'Click to choose a file'}</p>
            <p className="text-xs text-gray-400 mt-0.5">Any file type · max 50 MB per file</p>
          </div>
          <input type="file" className="hidden" disabled={uploading} onChange={handleUpload} />
        </label>
        {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
      </div>

      {/* File list */}
      <div className="bg-white border border-[#D4D4D4]">
        <div className="px-5 py-4 border-b border-[#E8E8E8]">
          <h2 className="text-sm font-semibold text-gray-900">Uploaded Files</h2>
        </div>
        {loading ? (
          <p className="px-5 py-6 text-sm text-gray-400">Loading…</p>
        ) : files.length === 0 ? (
          <p className="px-5 py-6 text-sm text-gray-400">No files uploaded yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E8E8E8]">
                <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-400">File</th>
                <th className="text-right px-5 py-2.5 text-xs font-medium text-gray-400">Size</th>
                <th className="text-right px-5 py-2.5 text-xs font-medium text-gray-400">Uploaded</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {files.map(f => (
                <tr key={f.name} className="border-b border-[#F4F4F4] last:border-0 hover:bg-[#F4F4F4]">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span className="text-gray-800 truncate max-w-xs" title={f.name.replace(/^\d+-/, '')}>
                        {f.name.replace(/^\d+-/, '')}
                      </span>
                    </div>
                    {f.metadata?.mimetype && (
                      <p className="text-xs text-gray-400 ml-5.5 mt-0.5">{f.metadata.mimetype}</p>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right text-gray-500 tabular-nums whitespace-nowrap">
                    {f.metadata?.size ? formatBytes(f.metadata.size) : '—'}
                  </td>
                  <td className="px-5 py-3 text-right text-gray-400 whitespace-nowrap text-xs">
                    {new Date(f.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => getDownloadUrl(f.name)}
                        className="p-1.5 text-gray-400 hover:text-gray-700 rounded transition-colors"
                        title="Download"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setDeleteTarget(f)}
                        className="p-1.5 text-gray-400 hover:text-red-600 rounded transition-colors"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Delete confirmation */}
      {deleteTarget && (
        <Modal title="Delete File" onClose={() => setDeleteTarget(null)}>
          <p className="text-sm text-gray-600 mb-4">
            Delete <span className="font-medium">{deleteTarget.name.replace(/^\d+-/, '')}</span>? This cannot be undone.
          </p>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" size="sm" disabled={deleting} onClick={handleDelete}>{deleting ? 'Deleting…' : 'Delete'}</Button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export function AdminClient({ categories, industries, agentTypes, talentCategories, brandCategories, talentLevels, talentSkills, invoiceSettings, expenseCategories, currencyRates, mcRoles, opportunityStages, isAdmin, isSuperUser, canViewFinance, loginAudit, recordAudit }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const [activeTab, setActiveTab] = useState<Tab>('users')

  // Login audit
  const [loginSearch, setLoginSearch] = useState('')
  const [loginLimit, setLoginLimit] = useState(10)

  // Record audit
  const [recordSearch, setRecordSearch] = useState('')
  const [recordType, setRecordType] = useState('')
  const [recordLimit, setRecordLimit] = useState(10)

  const filteredLogin = loginAudit.filter(r => {
    const q = loginSearch.toLowerCase()
    return !q || r.email.toLowerCase().includes(q) || (r.browser ?? '').toLowerCase().includes(q) || (r.os ?? '').toLowerCase().includes(q)
  })

  const recordTypes = Array.from(new Set(recordAudit.map(r => r.entity_type))).sort()
  const filteredRecord = recordAudit.filter(r => {
    const q = recordSearch.toLowerCase()
    const matchType = !recordType || r.entity_type === recordType
    const matchSearch = !q || r.record_name.toLowerCase().includes(q) || (r.created_by ?? '').toLowerCase().includes(q) || (r.updated_by ?? '').toLowerCase().includes(q)
    return matchType && matchSearch
  })

  async function addCategory(name: string) { await supabase.from('project_categories').insert({ name }); router.refresh() }
  async function deleteCategory(id: string) { await supabase.from('project_categories').delete().eq('id', id); router.refresh() }
  async function addIndustry(name: string) { await supabase.from('industries').insert({ name }); router.refresh() }
  async function deleteIndustry(id: string) { await supabase.from('industries').delete().eq('id', id); router.refresh() }
  async function addAgentType(name: string) { await supabase.from('agent_types').insert({ name }); router.refresh() }
  async function deleteAgentType(id: string) { await supabase.from('agent_types').delete().eq('id', id); router.refresh() }
  async function addTalentCategory(name: string) { await supabase.from('talent_categories').insert({ name }); router.refresh() }
  async function deleteTalentCategory(id: string) { await supabase.from('talent_categories').delete().eq('id', id); router.refresh() }
  async function addBrandCategory(name: string) { await supabase.from('brand_categories').insert({ name }); router.refresh() }
  async function deleteBrandCategory(id: string) { await supabase.from('brand_categories').delete().eq('id', id); router.refresh() }
  async function addTalentLevel(name: string) { await supabase.from('talent_levels').insert({ name }); router.refresh() }
  async function deleteTalentLevel(id: string) { await supabase.from('talent_levels').delete().eq('id', id); router.refresh() }
  async function addTalentSkill(name: string) { await supabase.from('talent_skills').insert({ name }); router.refresh() }
  async function deleteTalentSkill(id: string) { await supabase.from('talent_skills').delete().eq('id', id); router.refresh() }
  async function addExpenseCategory(name: string) { await supabase.from('expense_categories').insert({ name }); router.refresh() }
  async function deleteExpenseCategory(id: string) { await supabase.from('expense_categories').delete().eq('id', id); router.refresh() }
  async function addMcRole(name: string) { await supabase.from('mc_roles').insert({ name }); router.refresh() }
  async function deleteMcRole(id: string) { await supabase.from('mc_roles').delete().eq('id', id); router.refresh() }
  async function addOpportunityStage(name: string) { await supabase.from('opportunity_stages').insert({ name }); router.refresh() }
  async function deleteOpportunityStage(id: string) { await supabase.from('opportunity_stages').delete().eq('id', id); router.refresh() }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">Admin</h1>
        <p className="text-sm text-gray-500 mt-0.5">Manage users and static data used across the app</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-0.5 mb-6 border-b border-[#D4D4D4]">
        {(['users', 'lookups', 'reports', ...(canViewFinance ? ['finance'] : []), ...(isAdmin ? ['audit', 'diagnostics'] : []), ...(isSuperUser ? ['storage'] : [])] as Tab[]).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium capitalize transition-colors border-b-2 -mb-px ${
              activeTab === tab
                ? 'border-[#000000] text-gray-900'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {activeTab === 'users' && <UsersSection isAdmin={isAdmin} isSuperUser={isSuperUser} />}

      {activeTab === 'reports' && <ReportsSection />}

      {activeTab === 'lookups' && (
        <div className="grid grid-cols-3 gap-4 max-w-4xl">
          <StaticList title="Project Categories" description="Category dropdown on projects." items={categories} onAdd={addCategory} onDelete={deleteCategory} />
          <StaticList title="Industries" description="Industry dropdown on brands." items={industries} onAdd={addIndustry} onDelete={deleteIndustry} />
          <StaticList title="Agent Types" description="Agent type dropdown on agents." items={agentTypes} onAdd={addAgentType} onDelete={deleteAgentType} />
          <StaticList title="Talent Categories" description="Category dropdown on talents." items={talentCategories} onAdd={addTalentCategory} onDelete={deleteTalentCategory} />
          <StaticList title="Brand Categories" description="Category dropdown on brands." items={brandCategories} onAdd={addBrandCategory} onDelete={deleteBrandCategory} />
          <StaticList title="Talent Levels" description="Talent level dropdown on talents." items={talentLevels} onAdd={addTalentLevel} onDelete={deleteTalentLevel} />
          <StaticList title="Talent Skills" description="Skills multi-select on talent profiles (used for AI brief matching)." items={talentSkills} onAdd={addTalentSkill} onDelete={deleteTalentSkill} />
          <StaticList title="Expense Categories" description="Category dropdown on expenses." items={expenseCategories} onAdd={addExpenseCategory} onDelete={deleteExpenseCategory} />
          <StaticList title="MC Roles" description="Role MC plays in an opportunity (Talent Broker, Brand Broker, etc.)." items={mcRoles} onAdd={addMcRole} onDelete={deleteMcRole} />
          <StaticList title="Opportunity Stages" description="Pipeline stages for opportunities (Pitch, Shortlisting, etc.)." items={opportunityStages} onAdd={addOpportunityStage} onDelete={deleteOpportunityStage} />
        </div>
      )}

      {activeTab === 'finance' && (
        <div className="space-y-5 max-w-2xl">
          <CurrencyRatesPanel rates={currencyRates} />
          <InvoiceSettingsPanel settings={invoiceSettings} />
        </div>
      )}

      {activeTab === 'diagnostics' && isAdmin && <DiagnosticsSection />}

      {activeTab === 'storage' && isSuperUser && <StorageTestSection />}

      {activeTab === 'audit' && (
        <div className="space-y-6 max-w-4xl">

          {/* Login Audit */}
          <div className="bg-white border border-[#D4D4D4]">
            <div className="px-5 py-4 border-b border-[#E8E8E8] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">Login Audit</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  {filteredLogin.length === loginAudit.length
                    ? `${loginAudit.length} sign-ins`
                    : `${filteredLogin.length} of ${loginAudit.length} sign-ins`}
                </p>
              </div>
              <input
                value={loginSearch}
                onChange={e => { setLoginSearch(e.target.value); setLoginLimit(10) }}
                placeholder="Search by user, browser, OS…"
                className="w-56 rounded-lg border border-[#D4D4D4] px-3 py-1.5 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-black/10 focus:border-[#707070] transition-all"
              />
            </div>
            {loginAudit.length === 0 ? (
              <p className="px-5 py-6 text-sm text-gray-400">No logins recorded yet.</p>
            ) : filteredLogin.length === 0 ? (
              <p className="px-5 py-6 text-sm text-gray-400">No results match your search.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E8E8E8]">
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">User</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">When</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Session</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Browser</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">OS</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8E8E8]">
                      {filteredLogin.slice(0, loginLimit).map(row => (
                        <tr key={row.id} className="hover:bg-[#F4F4F4] transition-colors">
                          <td className="px-5 py-3 text-gray-900">{row.email}</td>
                          <td className="px-5 py-3 text-gray-500 whitespace-nowrap">
                            {new Date(row.logged_in_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="px-5 py-3 text-gray-500 whitespace-nowrap">
                            {formatSessionDuration(row.logged_in_at, row.last_seen_at)}
                          </td>
                          <td className="px-5 py-3 text-gray-500">{row.browser ?? '—'}</td>
                          <td className="px-5 py-3 text-gray-500">{row.os ?? '—'}</td>
                          <td className="px-5 py-3 text-gray-400 font-mono text-xs">{row.ip_address ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredLogin.length > loginLimit && (
                  <div className="px-5 py-3 border-t border-[#E8E8E8]">
                    <button
                      onClick={() => setLoginLimit(l => l + 10)}
                      className="text-xs text-gray-500 hover:text-gray-800 transition-colors"
                    >
                      Show more ({filteredLogin.length - loginLimit} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Record Activity */}
          <div className="bg-white border border-[#D4D4D4]">
            <div className="px-5 py-4 border-b border-[#E8E8E8] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">Record Activity</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  {filteredRecord.length === recordAudit.length
                    ? `${recordAudit.length} records`
                    : `${filteredRecord.length} of ${recordAudit.length} records`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={recordType}
                  onChange={e => { setRecordType(e.target.value); setRecordLimit(10) }}
                  className="rounded-lg border border-[#D4D4D4] px-2.5 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-black/10 focus:border-[#707070] transition-all bg-white"
                >
                  <option value="">All types</option>
                  {recordTypes.map(t => <option key={t} value={t} className="capitalize">{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
                </select>
                <input
                  value={recordSearch}
                  onChange={e => { setRecordSearch(e.target.value); setRecordLimit(10) }}
                  placeholder="Search records or users…"
                  className="w-52 rounded-lg border border-[#D4D4D4] px-3 py-1.5 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-black/10 focus:border-[#707070] transition-all"
                />
              </div>
            </div>
            {recordAudit.length === 0 ? (
              <p className="px-5 py-6 text-sm text-gray-400">No activity recorded yet.</p>
            ) : filteredRecord.length === 0 ? (
              <p className="px-5 py-6 text-sm text-gray-400">No results match your search.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E8E8E8]">
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Type</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Record</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Added by</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Added</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Last edited by</th>
                        <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-500">Last edited</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8E8E8]">
                      {filteredRecord.slice(0, recordLimit).map(row => (
                        <tr key={`${row.entity_type}-${row.id}`} className="hover:bg-[#F4F4F4] transition-colors">
                          <td className="px-5 py-3">
                            <span className="inline-block text-[10px] font-semibold uppercase tracking-wide text-gray-500 bg-[#E8E8E8] rounded px-1.5 py-0.5">
                              {row.entity_type}
                            </span>
                          </td>
                          <td className="px-5 py-3 font-medium">
                            {(() => {
                              const href = entityRoute(row.entity_type, row.id)
                              return href
                                ? <Link href={href} className="text-gray-900 hover:text-black hover:underline underline-offset-2">{row.record_name}</Link>
                                : <span className="text-gray-900">{row.record_name}</span>
                            })()}
                          </td>
                          <td className="px-5 py-3 text-gray-500">{row.created_by ?? <span className="text-gray-300">—</span>}</td>
                          <td className="px-5 py-3 text-gray-500 whitespace-nowrap">
                            {new Date(row.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="px-5 py-3 text-gray-500">{row.updated_by ?? <span className="text-gray-300">—</span>}</td>
                          <td className="px-5 py-3 text-gray-500 whitespace-nowrap">
                            {row.updated_by && row.updated_at
                              ? new Date(row.updated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                              : <span className="text-gray-300">—</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredRecord.length > recordLimit && (
                  <div className="px-5 py-3 border-t border-[#E8E8E8]">
                    <button
                      onClick={() => setRecordLimit(l => l + 10)}
                      className="text-xs text-gray-500 hover:text-gray-800 transition-colors"
                    >
                      Show more ({filteredRecord.length - recordLimit} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

        </div>
      )}
    </div>
  )
}
