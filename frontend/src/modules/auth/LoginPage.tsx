import { useEffect, useState, type FormEvent } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { Eye, EyeOff, GraduationCap, ShieldCheck, UserCheck } from 'lucide-react'
import { supabase } from '@/services/supabase'

export type LoginPortalMode = 'STUDENT' | 'FACULTY' | 'ADMIN'

const adminLoginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
})

type AdminLoginForm = z.infer<typeof adminLoginSchema>

export function LoginPage({ mode = 'ADMIN' }: { mode?: LoginPortalMode }) {
  const [identifier, setIdentifier] = useState('')
  const [pin, setPin] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [pinSubmitting, setPinSubmitting] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting: adminSubmitting },
  } = useForm<AdminLoginForm>({ resolver: zodResolver(adminLoginSchema) })

  useEffect(() => {
    setIdentifier('')
    setPin('')
    setShowPin(false)
    setAuthError(null)
  }, [mode])

  const onAdminSubmit = async (values: AdminLoginForm) => {
    setAuthError(null)
    const { error } = await supabase.auth.signInWithPassword({
      email: values.email.trim(),
      password: values.password,
    })
    if (error) setAuthError(error.message)
  }

  const onPinSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setAuthError(null)

    const cleanId = identifier.trim().toUpperCase()
    const cleanPin = pin.trim()

    if (!cleanId) {
      setAuthError(mode === 'STUDENT' ? 'Please enter your USN.' : 'Please enter your Faculty / Employee ID.')
      return
    }
    if (!/^\d{4,8}$/.test(cleanPin)) {
      setAuthError('Please enter your 4-digit numeric PIN.')
      return
    }

    setPinSubmitting(true)
    try {
      const { data, error: rpcErr } = await supabase.rpc('campus_pin_login', {
        p_portal_type: mode,
        p_identifier: cleanId,
        p_pin: cleanPin,
      })
      if (rpcErr) {
        setAuthError(rpcErr.message || 'Unable to verify PIN right now.')
        return
      }
      const res = data as { ok?: boolean; error?: string; email?: string; secret?: string } | null
      if (!res?.ok || !res.email || !res.secret) {
        setAuthError(res?.error || 'Invalid ID or PIN.')
        return
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: res.email,
        password: res.secret,
      })
      if (signInErr) {
        setAuthError(signInErr.message || 'Sign-in failed after PIN verification.')
      }
    } finally {
      setPinSubmitting(false)
    }
  }

  const isStudent = mode === 'STUDENT'
  const isFaculty = mode === 'FACULTY'
  const isAdmin = mode === 'ADMIN'

  return (
    <div className="min-h-dvh flex items-center justify-center mt-mesh-bg p-4">
      <div className="w-full max-w-md rounded-3xl bg-white shadow-xl border border-amber-200/75 overflow-hidden mt-page-enter">
        <div className="mt-indigo-hero px-6 py-6 text-center text-white space-y-3">
          <div className="mx-auto h-20 w-20 rounded-2xl bg-[#FFFBF2] p-2 shadow-lg ring-2 ring-amber-300/60 flex items-center justify-center mt-logo-bloom">
            <img
              src="/mangotree-logo.png"
              alt="Mango Tree"
              className="h-full w-full object-contain select-none"
            />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/12 border border-amber-300/35 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-200">
              {isStudent ? (
                <GraduationCap className="h-3.5 w-3.5 text-amber-300" />
              ) : isFaculty ? (
                <UserCheck className="h-3.5 w-3.5 text-amber-300" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
              )}
              <span>
                {isStudent ? 'Student Portal' : isFaculty ? 'Faculty Portal' : 'Command Center'}
              </span>
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-white">Mango Tree</h1>
            <p className="text-xs text-indigo-100/85">
              {isStudent
                ? 'Sign in with your USN & 4-digit PIN'
                : isFaculty
                  ? 'Sign in with your Faculty ID & 4-digit PIN'
                  : 'Admin, COE, HOD & Office Sign In'}
            </p>
          </div>
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          {isAdmin ? (
            <form onSubmit={handleSubmit(onAdminSubmit)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Email</label>
                <input
                  type="email"
                  autoComplete="email"
                  {...register('email')}
                  placeholder="admin@institution.edu"
                  className="w-full rounded-xl border border-amber-200/90 bg-[#FFFBF2]/40 px-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                />
                {errors.email && <p className="text-xs text-red-600 mt-1">{errors.email.message}</p>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                <input
                  type="password"
                  autoComplete="current-password"
                  {...register('password')}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-amber-200/90 bg-[#FFFBF2]/40 px-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                />
                {errors.password && <p className="text-xs text-red-600 mt-1">{errors.password.message}</p>}
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={adminSubmitting}
                className="w-full py-3 px-4 rounded-xl mt-mango-btn text-white text-sm font-bold disabled:opacity-50"
              >
                {adminSubmitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          ) : (
            <form onSubmit={onPinSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isStudent ? 'University Seat Number (USN)' : 'Faculty / Employee ID'}
                </label>
                <input
                  type="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value.toUpperCase())}
                  placeholder={isStudent ? 'e.g. 1AM25AI001' : 'e.g. IS2607'}
                  className="w-full rounded-xl border border-amber-200/90 bg-[#FFFBF2]/40 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">4-Digit PIN</label>
                <div className="relative">
                  <input
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    autoComplete="one-time-code"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••"
                    className="w-full rounded-xl border border-amber-200/90 bg-[#FFFBF2]/40 px-3.5 py-2.5 pr-10 text-base font-mono tracking-[0.35em] focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#1A1C4B] transition"
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  {isStudent
                    ? 'Use the 4-digit PIN printed on your Course Registration / Front Office slip.'
                    : 'Use your 4-digit Faculty Vault PIN issued by HR / COE Office.'}
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={pinSubmitting}
                className="w-full py-3 px-4 rounded-xl mt-mango-btn text-white text-sm font-extrabold disabled:opacity-50"
              >
                {pinSubmitting
                  ? 'Verifying PIN...'
                  : isStudent
                    ? 'Open Student Portal'
                    : 'Open Faculty Portal'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
