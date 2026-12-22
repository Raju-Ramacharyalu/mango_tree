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
    <div
      className={
        isStudent
          ? 'min-h-dvh flex items-center justify-center bg-[#FDFBF7] p-4'
          : isFaculty
            ? 'min-h-dvh flex items-center justify-center bg-slate-700 p-4'
            : 'min-h-dvh flex items-center justify-center bg-slate-100 p-4'
      }
    >
      <div className="w-full max-w-md bg-white rounded-2xl shadow-md border border-slate-200 p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div
            className={
              isStudent
                ? 'p-2.5 rounded-xl bg-[#1a1c4b] text-amber-300 shrink-0'
                : isFaculty
                  ? 'p-2.5 rounded-xl bg-slate-800 text-orange-200 shrink-0'
                  : 'p-2.5 rounded-xl bg-indigo-600 text-white shrink-0'
            }
          >
            {isStudent ? (
              <GraduationCap className="h-6 w-6" />
            ) : isFaculty ? (
              <UserCheck className="h-6 w-6" />
            ) : (
              <ShieldCheck className="h-6 w-6" />
            )}
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-tight">
              {isStudent
                ? 'Student Portal'
                : isFaculty
                  ? 'Faculty Portal'
                  : 'Institutional Command Center'}
            </h1>
            <p className="text-xs text-slate-500">
              {isStudent
                ? 'Sign in with your USN & 4-digit PIN'
                : isFaculty
                  ? 'Sign in with your Faculty ID & 4-digit PIN'
                  : 'Admin, COE, HOD & Office Sign In'}
            </p>
          </div>
        </div>

        {isAdmin ? (
          <form onSubmit={handleSubmit(onAdminSubmit)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Official Email</label>
              <input
                type="email"
                autoComplete="email"
                {...register('email')}
                placeholder="admin@institution.edu"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {errors.password && <p className="text-xs text-red-600 mt-1">{errors.password.message}</p>}
            </div>

            {authError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={adminSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition disabled:opacity-50"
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-500"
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-10 text-base font-mono tracking-[0.35em] focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                >
                  {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                {isStudent
                  ? 'Use the 4-digit PIN printed on your Course Registration / Front Office slip.'
                  : 'Use your 4-digit Faculty Vault PIN issued by HR / COE Office.'}
              </p>
            </div>

            {authError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={pinSubmitting}
              className={
                isStudent
                  ? 'w-full py-3 px-4 rounded-xl bg-[#1a1c4b] hover:bg-slate-900 text-white text-sm font-bold transition disabled:opacity-50'
                  : 'w-full py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold transition disabled:opacity-50'
              }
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
  )
}
