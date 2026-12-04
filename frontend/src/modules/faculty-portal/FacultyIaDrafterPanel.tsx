import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileDown,
  FileText,
  KeyRound,
  Layers,
  Library,
  ListChecks,
  Lock,
  Printer,
  RotateCcw,
  Save,
  Send,
  Sigma,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type {
  IaDescriptiveQuestion,
  IaEncryptedEnvelope,
  IaOmrQuestion,
  IaQpAllocationRow,
  IaQpPattern,
  IaQuestionSet,
} from '@/types/qpVault'
import type { FacultyProfileSummary } from '@/types/facultyPortal'
import { decryptIaEnvelopeWithPin, encryptIaEnvelope } from '@/modules/qp-vault/vaultCrypto'
import { cn } from '@/utils/cn'
import {
  applyOmrCsvRows,
  blankDescriptive,
  blankOmr,
  buildOmrCsvContent,
  IA_SYMBOLS,
  shuffleOmrQuestionsFromSet,
  type FocusTarget,
} from './ia-drafter/helpers'
import { printIaQuestionPaperPack } from './ia-drafter/iaDrafterPrint'
import { IaOmrEditor } from './ia-drafter/IaOmrEditor'
import { IaDescriptiveEditor } from './ia-drafter/IaDescriptiveEditor'
import { IaFormulaLibraryModal } from './ia-drafter/IaFormulaLibraryModal'

interface Props {
  institutionId: string
  institutionName: string
  publicKeyPem: string | null
  faculty: FacultyProfileSummary
  allocations: IaQpAllocationRow[]
  initialAllocationId: string
  onBack: () => void
  onRefresh: () => void
}

export function FacultyIaDrafterPanel({
  institutionId,
  institutionName,
  publicKeyPem,
  faculty,
  allocations,
  initialAllocationId,
  onBack,
  onRefresh,
}: Props) {
  const { session } = useAppStore()
  const focusRef = useRef<FocusTarget | null>(null)

  const [activeId, setActiveId] = useState(initialAllocationId || allocations[0]?.id || '')
  const [pinInput, setPinInput] = useState('')
  const [sessionPin, setSessionPin] = useState('')
  const [reopenOpen, setReopenOpen] = useState(false)
  const [reopenPin, setReopenPin] = useState('')
  const [showSymbolBar, setShowSymbolBar] = useState(true)

  const [activeSet, setActiveSet] = useState(1)
  const [qpPattern, setQpPattern] = useState<IaQpPattern>('DESCRIPTIVE')
  const [setsMap, setSetsMap] = useState<Record<number, IaQuestionSet>>({ 1: blankDescriptive(1) })
  const [coStatements, setCoStatements] = useState(
    'CO1: Understand fundamental concepts of Module 1\nCO2: Analyze and apply techniques of Module 2\nCO3: Design and evaluate Module 3 solutions'
  )
  const [formulaModalOpen, setFormulaModalOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const activeAlloc = allocations.find((a) => a.id === activeId) ?? allocations[0] ?? null

  const hydrateAllocationWithPin = (alloc: IaQpAllocationRow, pin: string) => {
    let resolvedPattern: IaQpPattern = alloc.qp_pattern
    const totalSets = Math.max(1, alloc.num_sets || 1)
    const nextMap: Record<number, IaQuestionSet> = {}

    if (alloc.qp_content) {
      const env = JSON.parse(alloc.qp_content) as IaEncryptedEnvelope
      const dec = decryptIaEnvelopeWithPin(env, pin, alloc.faculty_code)
      resolvedPattern = dec.qpPattern || alloc.qp_pattern
      if (dec.coStatements) setCoStatements(dec.coStatements)
      for (let s = 1; s <= totalSets; s++) {
        nextMap[s] =
          dec.setsMap[s] ??
          (resolvedPattern.startsWith('OMR')
            ? blankOmr(resolvedPattern, alloc.ia_number)
            : blankDescriptive(alloc.ia_number))
      }
    } else {
      for (let s = 1; s <= totalSets; s++) {
        nextMap[s] = resolvedPattern.startsWith('OMR')
          ? blankOmr(resolvedPattern, alloc.ia_number)
          : blankDescriptive(alloc.ia_number)
      }
    }
    setQpPattern(resolvedPattern)
    setSetsMap(nextMap)
    setActiveSet(1)
  }

  useEffect(() => {
    if (!activeAlloc || !sessionPin) return
    try {
      hydrateAllocationWithPin(activeAlloc, sessionPin)
      setErrorMsg(null)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to decrypt switched subject')
    }
  }, [activeAlloc?.id])

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeAlloc) return
    setErrorMsg(null)
    try {
      const { data: ok, error } = await supabase.rpc('verify_staff_pin', {
        p_institution_id: institutionId,
        p_staff_profile_id: activeAlloc.staff_profile_id,
        p_pin: pinInput.trim(),
      })
      if (error) throw error
      if (!ok) throw new Error('Incorrect 4-Digit Faculty PIN.')
      hydrateAllocationWithPin(activeAlloc, pinInput.trim())
      setSessionPin(pinInput.trim())
      setPinInput('')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unlock failed')
    }
  }

  const saveMutation = useMutation({
    mutationFn: async (targetStatus: 'DRAFT' | 'SUBMITTED') => {
      if (!activeAlloc || !sessionPin) throw new Error('Unlock vault with your 4-digit PIN first.')
      if (targetStatus === 'SUBMITTED' && !publicKeyPem) {
        throw new Error('COE has not generated the institution RSA Public Key in Security Vault yet.')
      }
      const encrypted = encryptIaEnvelope(
        { qpPattern, setsMap, coStatements },
        sessionPin,
        activeAlloc.faculty_code,
        publicKeyPem
      )
      const { error } = await supabase
        .from('ia_qp_allocations')
        .update({
          qp_content: encrypted,
          qp_pattern: qpPattern,
          co_statements: '[ENCRYPTED IN VAULT]',
          status: targetStatus,
          updated_by: session?.user.id ?? null,
        })
        .eq('id', activeAlloc.id)
        .eq('institution_id', institutionId)
      if (error) throw error
      return targetStatus
    },
    onSuccess: (status) => {
      setErrorMsg(null)
      setNotice(
        status === 'SUBMITTED'
          ? 'Encrypted with RSA-2048 + PIN and submitted to the COE Vault!'
          : 'Encrypted Draft saved safely.'
      )
      onRefresh()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Save failed'),
  })

  const reopenMutation = useMutation({
    mutationFn: async () => {
      if (!activeAlloc) throw new Error('No active paper selected.')
      const { error } = await supabase.rpc('reopen_ia_qp_with_pin', {
        p_institution_id: institutionId,
        p_allocation_id: activeAlloc.id,
        p_pin: reopenPin.trim(),
      })
      if (error) throw error
    },
    onSuccess: () => {
      setReopenOpen(false)
      setReopenPin('')
      setErrorMsg(null)
      setNotice('Paper unlocked back to DRAFT for edits.')
      onRefresh()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Invalid PIN'),
  })

  const handlePatternSwitch = (nextPattern: IaQpPattern) => {
    if (!activeAlloc || nextPattern === qpPattern) return
    if (!window.confirm(`Switch paper pattern to ${nextPattern}? Existing unsaved questions in the editor will reset.`)) {
      return
    }
    const nextMap: Record<number, IaQuestionSet> = {}
    for (let s = 1; s <= Math.max(1, activeAlloc.num_sets); s++) {
      nextMap[s] = nextPattern.startsWith('OMR')
        ? blankOmr(nextPattern, activeAlloc.ia_number)
        : blankDescriptive(activeAlloc.ia_number)
    }
    setQpPattern(nextPattern)
    setSetsMap(nextMap)
  }

  const insertSnippet = (snippet: string) => {
    const t = focusRef.current
    if (!t) {
      setErrorMsg('Click inside a Question or Option box first, then tap a symbol or formula.')
      return
    }
    setErrorMsg(null)
    if (t.kind === 'DESC') {
      setSetsMap((prev) => {
        const list = [...((prev[activeSet] as IaDescriptiveQuestion[]) ?? [])]
        const q = { ...list[t.qIdx] }
        q.parts = q.parts.map((p, i) => (i === t.pIdx ? { ...p, text: p.text + snippet } : p))
        list[t.qIdx] = q
        return { ...prev, [activeSet]: list }
      })
    } else if (t.kind === 'OMR_STEM') {
      setSetsMap((prev) => {
        const list = [...((prev[activeSet] as IaOmrQuestion[]) ?? [])]
        list[t.qIdx] = { ...list[t.qIdx], text: list[t.qIdx].text + snippet }
        return { ...prev, [activeSet]: list }
      })
    } else {
      setSetsMap((prev) => {
        const list = [...((prev[activeSet] as IaOmrQuestion[]) ?? [])]
        list[t.qIdx] = {
          ...list[t.qIdx],
          options: { ...list[t.qIdx].options, [t.optKey]: list[t.qIdx].options[t.optKey] + snippet },
        }
        return { ...prev, [activeSet]: list }
      })
    }
    setFormulaModalOpen(false)
  }

  const autoShuffleFromSetA = () => {
    if (activeSet <= 1) return
    const setA = (setsMap[1] as IaOmrQuestion[]) ?? []
    const shuffled = shuffleOmrQuestionsFromSet(setA)
    setSetsMap((prev) => ({ ...prev, [activeSet]: shuffled }))
    setNotice(`Generated shuffled Set ${String.fromCharCode(64 + activeSet)} from Set A with remapped answer keys.`)
  }

  const downloadOmrCsv = () => {
    const list = (setsMap[activeSet] as IaOmrQuestion[]) ?? []
    const csv = buildOmrCsvContent(list)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `OMR_Template_${activeAlloc?.course_code ?? 'IA'}_Set${String.fromCharCode(64 + activeSet)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleOmrCsvUpload = (file: File) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (parsed) => {
        setSetsMap((prev) => {
          const base = (prev[activeSet] as IaOmrQuestion[]) ?? blankOmr(qpPattern, activeAlloc?.ia_number ?? 1)
          return { ...prev, [activeSet]: applyOmrCsvRows(base, parsed.data) }
        })
        setNotice(`Imported OMR CSV into Set ${String.fromCharCode(64 + activeSet)}.`)
      },
    })
  }

  if (!activeAlloc) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
        <p className="text-sm font-semibold text-slate-800">No IA Question Paper Assignments</p>
        <button type="button" onClick={onBack} className="text-xs font-bold text-indigo-600 hover:underline">
          ← Back to Faculty Portal
        </button>
      </div>
    )
  }

  const subjectSwitcher = allocations.length > 1 && (
    <div className="rounded-xl bg-slate-900 p-3 space-y-2">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
        <Layers className="h-3.5 w-3.5 text-sky-400" />
        Assigned IA Question Papers ({allocations.length} Subjects) — Tap to Switch:
      </p>
      <div className="flex flex-wrap gap-2">
        {allocations.map((ia) => {
          const isSel = ia.id === activeAlloc.id
          return (
            <button
              key={ia.id}
              type="button"
              onClick={() => setActiveId(ia.id)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-left text-xs font-semibold transition border flex items-center gap-2',
                isSel
                  ? 'bg-indigo-700 border-sky-400 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              )}
            >
              <span>
                {ia.course_code} · {ia.ia_number === 3 ? 'Imp IA' : `IA-${ia.ia_number}`} ({ia.num_sets}S)
              </span>
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10px]',
                  ia.status === 'SUBMITTED' ? 'bg-emerald-700 text-white' : 'bg-amber-600 text-white'
                )}
              >
                {ia.status}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )

  if (!sessionPin) {
    return (
      <div className="space-y-4">
        {subjectSwitcher}
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Portal
        </button>
        <div className="max-w-md mx-auto rounded-2xl border border-slate-200 bg-white p-7 space-y-4 text-center shadow-xs">
          <div className="h-14 w-14 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center mx-auto">
            <KeyRound className="h-7 w-7" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Encrypted IA Question Paper Vault</h2>
            <p className="text-xs text-slate-500 mt-1">
              <strong>{activeAlloc.course_code}</strong> — {activeAlloc.course_title}
              <br />
              Enter your <strong>4-Digit Faculty PIN</strong> to decrypt your sets in memory.
            </p>
          </div>
          <form onSubmit={handleUnlock} className="space-y-3">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="w-full rounded-lg border-2 border-indigo-700 px-3 py-3 text-center text-xl font-mono font-bold tracking-[0.5em]"
              required
            />
            {errorMsg && <p className="text-xs font-semibold text-red-600">{errorMsg}</p>}
            <button
              type="submit"
              disabled={pinInput.length < 4}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-40"
            >
              <Lock className="h-4 w-4" /> Unlock IA Drafter
            </button>
          </form>
        </div>
      </div>
    )
  }

  const isSubmitted = activeAlloc.status === 'SUBMITTED'
  const isOmr = qpPattern.startsWith('OMR')

  const handlePrint = (includeScrutiny: boolean) =>
    printIaQuestionPaperPack({
      institutionId,
      institutionName,
      allocation: activeAlloc,
      activeSet,
      qpPattern,
      questionSet: setsMap[activeSet] ?? [],
      coStatements,
      facultyFullName: faculty.full_name,
      includeScrutiny,
    })

  return (
    <div className="space-y-4">
      {subjectSwitcher}

      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Portal
          </button>
          <h2 className="text-base font-bold text-slate-900">
            IA-{activeAlloc.ia_number}: {activeAlloc.course_code} — {activeAlloc.course_title}
          </h2>
          <p className="text-xs text-slate-500">
            Assigned: {activeAlloc.num_sets} Set(s) · Max Marks: 50 · Time: 90 mins
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200 text-xs">
            {(
              [
                { id: 'DESCRIPTIVE', label: 'Descriptive', icon: FileText },
                { id: 'OMR_50', label: 'OMR 50×1M', icon: ListChecks },
                { id: 'OMR_25', label: 'OMR 25×2M', icon: ListChecks },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                disabled={isSubmitted}
                onClick={() => handlePatternSwitch(id)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-bold transition',
                  qpPattern === id ? 'bg-indigo-700 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          {isSubmitted ? (
            <button
              type="button"
              onClick={() => setReopenOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-800 hover:bg-orange-100"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reopen (4-Digit PIN)
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 text-xs font-bold text-indigo-800">
              <Lock className="h-3.5 w-3.5" /> PIN-Encrypted Vault
            </span>
          )}
        </div>
      </div>

      {reopenOpen && (
        <div className="rounded-xl border-2 border-orange-500 bg-orange-50 p-4 space-y-2">
          <p className="text-xs font-bold text-orange-900">Verify 4-Digit PIN to Reopen Submitted Paper to DRAFT:</p>
          <div className="flex gap-2 max-w-sm">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={reopenPin}
              onChange={(e) => setReopenPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="flex-1 rounded-md border border-orange-300 bg-white px-3 py-1.5 text-sm font-mono font-bold tracking-[0.4em]"
            />
            <button
              type="button"
              disabled={reopenMutation.isPending || reopenPin.length < 4}
              onClick={() => reopenMutation.mutate()}
              className="rounded-md bg-orange-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => {
                setReopenOpen(false)
                setReopenPin('')
              }}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-600"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap gap-2 rounded-xl bg-slate-200 p-1.5">
        {Array.from({ length: Math.max(1, activeAlloc.num_sets) }, (_, i) => i + 1).map((s) => {
          const list = setsMap[s] ?? []
          const filled = list.filter((q) =>
            'isOmr' in q ? q.text.trim() !== '' : q.parts.some((p) => p.text.trim() !== '')
          ).length
          return (
            <button
              key={s}
              type="button"
              onClick={() => setActiveSet(s)}
              className={cn(
                'flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-bold transition',
                activeSet === s ? 'bg-indigo-700 text-white shadow-xs' : 'bg-white text-slate-700'
              )}
            >
              <Layers className="h-3.5 w-3.5" /> Set {String.fromCharCode(64 + s)}
              <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px]">
                {filled}/{list.length} Qs
              </span>
            </button>
          )
        })}
      </div>

      {!isSubmitted && (
        <div className="sticky top-2 z-20 rounded-xl border border-slate-300 bg-white p-2.5 shadow-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
              <Sigma className="h-4 w-4" /> Math, LaTeX &amp; Engineering Symbols
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormulaModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-800"
              >
                <Library className="h-3.5 w-3.5" /> Formula Library
              </button>
              <button
                type="button"
                onClick={() => setShowSymbolBar((v) => !v)}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700"
              >
                {showSymbolBar ? 'Hide ▲' : 'Show ▼'}
              </button>
            </div>
          </div>
          {showSymbolBar && (
            <div className="flex flex-wrap gap-1.5">
              {IA_SYMBOLS.map((sym) => (
                <button
                  key={sym.label}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    insertSnippet(sym.snippet)
                  }}
                  className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-bold text-slate-800 hover:bg-indigo-50"
                >
                  {sym.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {isOmr ? (
        <IaOmrEditor
          qpPattern={qpPattern}
          activeSet={activeSet}
          isSubmitted={isSubmitted}
          questions={(setsMap[activeSet] as IaOmrQuestion[]) ?? []}
          onFocusField={(target) => {
            focusRef.current = target
          }}
          onUpdateQuestion={(qIdx, updater) =>
            setSetsMap((prev) => {
              const list = [...((prev[activeSet] as IaOmrQuestion[]) ?? [])]
              list[qIdx] = updater(list[qIdx])
              return { ...prev, [activeSet]: list }
            })
          }
          onDownloadCsv={downloadOmrCsv}
          onUploadCsv={handleOmrCsvUpload}
          onAutoShuffleFromSetA={autoShuffleFromSetA}
        />
      ) : (
        <IaDescriptiveEditor
          isSubmitted={isSubmitted}
          questions={(setsMap[activeSet] as IaDescriptiveQuestion[]) ?? []}
          onFocusField={(target) => {
            focusRef.current = target
          }}
          onUpdateQuestion={(qIdx, updater) =>
            setSetsMap((prev) => {
              const list = [...((prev[activeSet] as IaDescriptiveQuestion[]) ?? [])]
              list[qIdx] = updater(list[qIdx])
              return { ...prev, [activeSet]: list }
            })
          }
          onError={(msg) => setErrorMsg(msg)}
        />
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <label className="block text-xs font-bold text-slate-800">
          Course Outcome (CO) Statements (Encrypted in Vault &amp; Printed on Scrutiny Pack)
        </label>
        <textarea
          disabled={isSubmitted}
          rows={3}
          value={coStatements}
          onChange={(e) => setCoStatements(e.target.value)}
          className="w-full rounded-md border border-slate-300 p-2 text-xs"
        />
        <div className="flex flex-wrap gap-2">
          {!isSubmitted && (
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate('DRAFT')}
              className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-indigo-700 bg-white px-4 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50"
            >
              <Save className="h-4 w-4" /> Save Encrypted Draft
            </button>
          )}
          <button
            type="button"
            onClick={() => handlePrint(true)}
            className="flex-1 min-w-[170px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
          >
            <FileDown className="h-4 w-4" /> Scrutiny Pack (Set {String.fromCharCode(64 + activeSet)})
          </button>
          <button
            type="button"
            onClick={() => handlePrint(false)}
            className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200"
          >
            <Printer className="h-4 w-4" /> Clean QP (Set {String.fromCharCode(64 + activeSet)})
          </button>
          {!isSubmitted && (
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => {
                if (window.confirm(`Encrypt & Submit final copy (${activeAlloc.num_sets} Set(s)) to COE Vault?`)) {
                  saveMutation.mutate('SUBMITTED')
                }
              }}
              className="flex-1 min-w-[170px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
            >
              <Send className="h-4 w-4" /> Encrypt &amp; Submit
            </button>
          )}
        </div>
      </div>

      {formulaModalOpen && (
        <IaFormulaLibraryModal
          onInsert={insertSnippet}
          onClose={() => setFormulaModalOpen(false)}
        />
      )}
    </div>
  )
}
