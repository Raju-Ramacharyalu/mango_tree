import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/services/supabase'
import { resolveInstitutionAdmissionsMasters, type InstitutionAdmissionsMasters } from './admissionsMasterHelpers'
import { Check, Copy, ExternalLink, Monitor, Printer, QrCode, X } from 'lucide-react'
import type { AdmissionsGroupScope } from './types'
import {
  buildKioskTvUrl,
  buildKioskUrl,
  COUNSELLING_ROUND_OPTIONS,
  type KioskCounsellingRound,
} from './kioskHelpers'
import { renderQrSvgString } from './qrSvg'
import { printKioskGateStandeePdf } from './kioskPrint'

interface Props {
  scope: AdmissionsGroupScope
  activeInstitutionId: string
  onClose: () => void
}

export function KioskStandeeModal({ scope, activeInstitutionId, onClose }: Props) {
  const [scopeMode, setScopeMode] = useState<'GROUP' | 'SINGLE'>(
    scope.institutions.length > 1 && scope.organization ? 'GROUP' : 'SINGLE'
  )
  const [selectedInstId, setSelectedInstId] = useState(activeInstitutionId || scope.institutions[0]?.id || '')
  const [defaultRound, setDefaultRound] = useState<KioskCounsellingRound>('ROUND_1')
  const [headline, setHeadline] = useState('ZERO-WAIT ADMISSIONS SELF-REGISTRATION')
  const [subheadline, setSubheadline] = useState('Admissions Open — Scan QR to Check Cutoffs, Fees & Get Instant Token')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [printing, setPrinting] = useState(false)

  const { data: rawAdmMasters } = useQuery<Partial<InstitutionAdmissionsMasters> | null>({
    queryKey: ['institution_admissions_masters', selectedInstId],
    enabled: Boolean(selectedInstId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('institution_admissions_masters')
        .select('*')
        .eq('institution_id', selectedInstId)
        .maybeSingle()
      if (error) return null
      return (data as Partial<InstitutionAdmissionsMasters> | null) ?? null
    },
  })

  useEffect(() => {
    if (rawAdmMasters) {
      const resolved = resolveInstitutionAdmissionsMasters(rawAdmMasters)
      if (resolved.kiosk_branding_json.standee_headline) {
        setHeadline(resolved.kiosk_branding_json.standee_headline)
      }
      if (resolved.kiosk_branding_json.standee_subheadline) {
        setSubheadline(resolved.kiosk_branding_json.standee_subheadline)
      }
    }
  }, [rawAdmMasters])

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const selectedInst = scope.institutions.find((i) => i.id === selectedInstId) ?? scope.institutions[0]

  const kioskUrl = useMemo(
    () =>
      buildKioskUrl(origin, {
        orgCode: scopeMode === 'GROUP' ? scope.organization?.code : null,
        instCode: scopeMode === 'SINGLE' ? selectedInst?.code : null,
        round: defaultRound,
      }),
    [origin, scopeMode, scope.organization?.code, selectedInst?.code, defaultRound]
  )

  const tvUrl = useMemo(
    () =>
      buildKioskTvUrl(origin, {
        orgCode: scopeMode === 'GROUP' ? scope.organization?.code : null,
        instCode: scopeMode === 'SINGLE' ? selectedInst?.code : null,
      }),
    [origin, scopeMode, scope.organization?.code, selectedInst?.code]
  )

  const qrSvg = useMemo(() => renderQrSvgString(kioskUrl, 210), [kioskUrl])

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 1800)
    } catch {
      window.prompt('Copy URL:', value)
    }
  }

  const handlePrintStandee = async () => {
    if (!selectedInst) return
    setPrinting(true)
    try {
      const collegesLine =
        scopeMode === 'GROUP' && scope.institutions.length > 1
          ? scope.institutions.map((i) => i.name).join(' · ')
          : selectedInst.name
      await printKioskGateStandeePdf({
        institutionId: selectedInst.id,
        institutionName: selectedInst.name,
        groupName: scopeMode === 'GROUP' ? (scope.organization?.name ?? null) : null,
        collegesLine,
        kioskUrl,
        headline,
        subheadline,
      })
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4 text-xs">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <QrCode className="h-4 w-4 text-indigo-600" />
              Zero-Wait QR Admissions Kiosk &amp; Lobby TV Setup
            </h3>
            <p className="text-xs text-slate-500">
              Print Gate / Reception QR Standees for zero-wait student self-registration and launch the live Lobby Token
              TV board.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-7 space-y-3">
            {scope.organization && scope.institutions.length > 1 && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">QR Kiosk Scope</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setScopeMode('GROUP')}
                    className={`rounded-md border px-2.5 py-2 text-left font-semibold ${
                      scopeMode === 'GROUP'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    All Group Colleges ({scope.institutions.map((i) => i.code).join(' + ')})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeMode('SINGLE')}
                    className={`rounded-md border px-2.5 py-2 text-left font-semibold ${
                      scopeMode === 'SINGLE'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Single College Standee
                  </button>
                </div>
              </div>
            )}

            {scopeMode === 'SINGLE' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target College</label>
                <select
                  value={selectedInstId}
                  onChange={(e) => setSelectedInstId(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
                >
                  {scope.institutions.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.code} — {i.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Active Counselling Round Tag</label>
              <select
                value={defaultRound}
                onChange={(e) => setDefaultRound(e.target.value as KioskCounsellingRound)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              >
                {COUNSELLING_ROUND_OPTIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Standee Poster Headline</label>
              <input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-semibold"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Standee Subtitle</label>
              <input
                value={subheadline}
                onChange={(e) => setSubheadline(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <div>
                <p className="font-bold text-slate-800 mb-1">1. Student Self-Service QR Link (No Login)</p>
                <div className="flex items-center gap-1.5">
                  <input
                    readOnly
                    value={kioskUrl}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('kiosk', kioskUrl)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold hover:bg-slate-100"
                  >
                    {copiedKey === 'kiosk' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy
                  </button>
                  <a
                    href={kioskUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open
                  </a>
                </div>
              </div>

              <div>
                <p className="font-bold text-slate-800 mb-1 flex items-center gap-1">
                  <Monitor className="h-3.5 w-3.5 text-indigo-600" />
                  2. Lobby TV Live Token Board (Full-Screen, Auto-Refreshes)
                </p>
                <div className="flex items-center gap-1.5">
                  <input
                    readOnly
                    value={tvUrl}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('tv', tvUrl)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold hover:bg-slate-100"
                  >
                    {copiedKey === 'tv' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy
                  </button>
                  <a
                    href={tvUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Launch TV
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 flex flex-col items-center justify-between text-center gap-3">
            <div className="space-y-1">
              <span className="inline-block rounded-full bg-indigo-100 text-indigo-800 px-2.5 py-0.5 text-[10px] font-bold">
                LIVE VECTOR QR PREVIEW
              </span>
              <p className="text-xs font-bold text-slate-900">Scan with any phone camera</p>
            </div>
            <div
              className="rounded-xl border-2 border-indigo-900 bg-white p-3 shadow-xs"
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            <button
              type="button"
              disabled={printing || !selectedInst}
              onClick={handlePrintStandee}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              {printing ? 'Preparing Standee...' : 'Print A4 Gate / Reception QR Standee'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
