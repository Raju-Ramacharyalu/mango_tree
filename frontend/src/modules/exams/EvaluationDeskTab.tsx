import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ShieldCheck,
  Download,
  Upload,
  Printer,
  Plus,
  Save,
  CheckCircle2,
  AlertTriangle,
  Lock,
  SlidersHorizontal,
  X,
  LayoutGrid,
  Table2,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  RotateCcw,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { ExamCycle } from '@/types/exams'
import {
  BUILTIN_EVALUATION_PATTERNS,
  computeScriptEvaluation,
  getQuestionMax,
  marksToDigitWords,
  resolvePattern,
  type EvaluationPatternConfig,
  type EvaluationRuleType,
  type QuestionMarksMap,
} from './evaluationPatterns'
import { exportBundleEvaluationWorkbook, parseEvaluationWorkbookFile } from './evaluationExcel'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderSignatureBlockHtml,
  renderWatermarkHtml,
  signPrivateAssets,
} from './printBranding'
import { cn } from '@/utils/cn'

interface BlindBundleRow {
  id: string
  bundle_code: string
  effective_course_code: string
  course_title: string
  program_code: string
  program_level: string
  usn_series_prefix: string | null
  script_count: number
  entered_count: number
  mpc_count: number
  see_max_marks: number
  see_scale_to: number
  evaluator_name: string | null
  status: string
  evaluation_pattern_code: string
  evaluation_pattern_config: EvaluationPatternConfig | null
  locked_from_form_a: boolean
}

interface BlindScriptRow {
  id: string
  script_sequence: number
  dummy_code: string
  booklet_number: string | null
  question_marks_json: QuestionMarksMap
  see_marks_raw: number | null
  moderation_marks: number | null
  final_see_marks: number | null
  see_marks_scaled: number | null
  is_absent: boolean
  is_malpractice: boolean
  evaluation_status: string
  evaluator_remarks: string | null
}

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canConfigurePatterns: boolean
}

interface LocalScriptDraft {
  questionMarks: QuestionMarksMap
  directRaw: number | null
  moderation: number | null
  dirty: boolean
}

const NO_SPINNER_CLS =
  '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

export function EvaluationDeskTab({
  institutionId,
  institutionName,
  cycle,
  canConfigurePatterns,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const xlsxInputRef = useRef<HTMLInputElement | null>(null)
  const focusWorkspaceRef = useRef<HTMLDivElement | null>(null)
  const gridTableRef = useRef<HTMLTableElement | null>(null)

  const [selectedBundleId, setSelectedBundleId] = useState('')
  const [evaluatorNameInput, setEvaluatorNameInput] = useState('')
  const [drafts, setDrafts] = useState<Record<string, LocalScriptDraft>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Smooth UX & Keyboard-First State
  const [viewMode, setViewMode] = useState<'FOCUS' | 'GRID'>('FOCUS')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [activeScriptId, setActiveScriptId] = useState<string>('')
  const [showShortcuts, setShowShortcuts] = useState(true)

  // Custom pattern builder modal state
  const [showCustomModal, setShowCustomModal] = useState(false)
  const [customName, setCustomName] = useState('')
  const [customCode, setCustomCode] = useState('')
  const [customRuleType, setCustomRuleType] = useState<EvaluationRuleType>('BEST_N_PLUS_MANDATORY')
  const [customTotalQ, setCustomTotalQ] = useState('8')
  const [customSubparts, setCustomSubparts] = useState('a,b,c')
  const [customPickN, setCustomPickN] = useState('4')
  const [customMandatory, setCustomMandatory] = useState('8')
  const [customPerQMax, setCustomPerQMax] = useState('20')
  const [customMaxRaw, setCustomMaxRaw] = useState('100')
  const [customScaleTo, setCustomScaleTo] = useState('50')

  const { data: customPatterns = [] } = useQuery<EvaluationPatternConfig[]>({
    queryKey: ['exam_evaluation_patterns', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_evaluation_patterns')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map((r) => ({
        id: r.id as string,
        code: r.code as string,
        name: r.name as string,
        rule_type: r.rule_type as EvaluationRuleType,
        total_questions: Number(r.total_questions ?? 10),
        subparts: (r.subparts as string[]) ?? ['a', 'b', 'c'],
        or_pairs: (r.or_pairs as Array<[number, number]>) ?? [],
        optional_questions: (r.optional_questions as number[]) ?? [],
        pick_best_n: Number(r.pick_best_n ?? 0),
        mandatory_questions: (r.mandatory_questions as number[]) ?? [],
        per_question_max: Number(r.per_question_max ?? 20),
        question_max_overrides: (r.question_max_overrides as Record<string, number>) ?? {},
        max_raw_marks: Number(r.max_raw_marks ?? 100),
        scale_to_marks: Number(r.scale_to_marks ?? 50),
        is_system: Boolean(r.is_system),
      }))
    },
  })

  const allPatterns = useMemo(() => {
    const customCodes = new Set(customPatterns.map((p) => p.code))
    return [...customPatterns, ...BUILTIN_EVALUATION_PATTERNS.filter((b) => !customCodes.has(b.code))]
  }, [customPatterns])

  const { data: bundles = [], isLoading: loadingBundles } = useQuery<BlindBundleRow[]>({
    queryKey: ['blind_eval_bundles', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_blind_evaluation_bundles', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle!.id,
      })
      if (error) throw error
      return (data ?? []) as BlindBundleRow[]
    },
  })

  const activeBundle = useMemo(() => {
    if (selectedBundleId) return bundles.find((b) => b.id === selectedBundleId) ?? bundles[0] ?? null
    return bundles[0] ?? null
  }, [bundles, selectedBundleId])

  useEffect(() => {
    setEvaluatorNameInput(activeBundle?.evaluator_name ?? '')
  }, [activeBundle?.id, activeBundle?.evaluator_name])

  const activePattern = useMemo(
    () =>
      resolvePattern(
        activeBundle?.evaluation_pattern_code,
        activeBundle?.evaluation_pattern_config,
        customPatterns
      ),
    [activeBundle, customPatterns]
  )

  const { data: scripts = [], isLoading: loadingScripts } = useQuery<BlindScriptRow[]>({
    queryKey: ['blind_eval_scripts', institutionId, activeBundle?.id],
    enabled: Boolean(activeBundle?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_blind_evaluation_bundle_scripts', {
        p_institution_id: institutionId,
        p_bundle_id: activeBundle!.id,
      })
      if (error) throw error
      return (data ?? []) as BlindScriptRow[]
    },
  })

  const isBundleLocked = Boolean(
    activeBundle && (activeBundle.status === 'DECODED' || activeBundle.status === 'LOCKED')
  )

  const mpcScripts = useMemo(() => scripts.filter((s) => s.is_malpractice), [scripts])
  const gradableScripts = useMemo(
    () => scripts.filter((s) => !s.is_malpractice && !s.is_absent),
    [scripts]
  )

  // Keep activeScriptId pointed at a valid script in the current bundle
  const activeScriptIndex = useMemo(() => {
    if (gradableScripts.length === 0) return -1
    const idx = gradableScripts.findIndex((s) => s.id === activeScriptId)
    return idx >= 0 ? idx : 0
  }, [gradableScripts, activeScriptId])

  const activeScript = activeScriptIndex >= 0 ? gradableScripts[activeScriptIndex] : null

  useEffect(() => {
    if (gradableScripts.length > 0 && !gradableScripts.some((s) => s.id === activeScriptId)) {
      const firstPending = gradableScripts.find(
        (s) => s.final_see_marks === null && s.see_marks_raw === null
      )
      setActiveScriptId((firstPending ?? gradableScripts[0]).id)
    }
  }, [gradableScripts, activeScriptId])

  const focusFirstMarkInput = useCallback(() => {
    requestAnimationFrame(() => {
      const root = focusWorkspaceRef.current
      if (!root) return
      const first = root.querySelector<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      if (first) {
        first.focus()
        first.select()
      }
    })
  }, [])

  const getDraft = useCallback(
    (s: BlindScriptRow): LocalScriptDraft => {
      return (
        drafts[s.id] ?? {
          questionMarks: s.question_marks_json ?? {},
          directRaw: s.see_marks_raw,
          moderation: s.moderation_marks,
          dirty: false,
        }
      )
    },
    [drafts]
  )

  const updateSubpart = (s: BlindScriptRow, qNum: number, subpart: string, rawText: string) => {
    const val = rawText.trim() === '' ? null : Number(rawText)
    if (val !== null && (Number.isNaN(val) || val < 0)) return
    const cur = getDraft(s)
    const qKey = String(qNum)
    const nextQm: QuestionMarksMap = {
      ...cur.questionMarks,
      [qKey]: { ...(cur.questionMarks[qKey] ?? {}), [subpart]: val },
    }
    setDrafts((prev) => ({
      ...prev,
      [s.id]: { ...cur, questionMarks: nextQm, dirty: true },
    }))
  }

  const updateDirectOrMod = (s: BlindScriptRow, field: 'directRaw' | 'moderation', rawText: string) => {
    const val = rawText.trim() === '' ? null : Number(rawText)
    if (val !== null && (Number.isNaN(val) || val < 0)) return
    const cur = getDraft(s)
    setDrafts((prev) => ({
      ...prev,
      [s.id]: { ...cur, [field]: val, dirty: true },
    }))
  }

  const clearScriptDraft = (s: BlindScriptRow) => {
    setDrafts((prev) => ({
      ...prev,
      [s.id]: { questionMarks: {}, directRaw: null, moderation: null, dirty: true },
    }))
    focusFirstMarkInput()
  }

  const saveScriptMutation = useMutation({
    mutationFn: async ({ script, advanceAfter }: { script: BlindScriptRow; advanceAfter?: boolean }) => {
      const d = getDraft(script)
      const computed = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
      if (computed.exceededQuestions.length > 0) {
        throw new Error(
          `${script.dummy_code}: Question(s) Q${computed.exceededQuestions.join(', Q')} exceed per-question max marks.`
        )
      }
      const { error } = await supabase.rpc('save_blind_script_evaluation', {
        p_institution_id: institutionId,
        p_script_id: script.id,
        p_question_marks_json: d.questionMarks,
        p_see_marks_raw: computed.totalSeeMarks,
        p_moderation_marks: d.moderation,
        p_final_see_marks: computed.finalSeeMarks,
        p_see_marks_scaled: computed.scaledMarks,
        p_evaluator_remarks: script.evaluator_remarks,
      })
      if (error) throw error
      return {
        scriptId: script.id,
        dummyCode: script.dummy_code,
        finalMarks: computed.finalSeeMarks,
        scaledMarks: computed.scaledMarks,
        advanceAfter: Boolean(advanceAfter),
      }
    },
    onSuccess: ({ scriptId, dummyCode, finalMarks, scaledMarks, advanceAfter }) => {
      setErrorMsg(null)
      setNotice(
        `Saved ${dummyCode}${finalMarks !== null ? ` · Final ${finalMarks}/${activePattern.max_raw_marks} (Scaled ${scaledMarks}/${activePattern.scale_to_marks})` : ''}.`
      )
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[scriptId]
        return next
      })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_scripts', institutionId, activeBundle?.id] })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })

      if (advanceAfter && viewMode === 'FOCUS') {
        const curIdx = gradableScripts.findIndex((x) => x.id === scriptId)
        if (curIdx >= 0 && curIdx + 1 < gradableScripts.length) {
          setActiveScriptId(gradableScripts[curIdx + 1].id)
          focusFirstMarkInput()
        }
      }
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Save failed'),
  })

  const saveAllDirtyMutation = useMutation({
    mutationFn: async () => {
      const dirtyRows = scripts.filter((s) => !s.is_malpractice && !s.is_absent && drafts[s.id]?.dirty)
      for (const s of dirtyRows) {
        const d = drafts[s.id]
        const computed = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
        if (computed.exceededQuestions.length > 0) {
          throw new Error(
            `${s.dummy_code}: Q${computed.exceededQuestions.join(', Q')} exceeds max question marks.`
          )
        }
        const { error } = await supabase.rpc('save_blind_script_evaluation', {
          p_institution_id: institutionId,
          p_script_id: s.id,
          p_question_marks_json: d.questionMarks,
          p_see_marks_raw: computed.totalSeeMarks,
          p_moderation_marks: d.moderation,
          p_final_see_marks: computed.finalSeeMarks,
          p_see_marks_scaled: computed.scaledMarks,
          p_evaluator_remarks: s.evaluator_remarks,
        })
        if (error) throw error
      }
      return dirtyRows.length
    },
    onSuccess: (cnt) => {
      setErrorMsg(null)
      setDrafts({})
      setNotice(`Saved question-wise marks for ${cnt} script(s).`)
      queryClient.invalidateQueries({ queryKey: ['blind_eval_scripts', institutionId, activeBundle?.id] })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Bulk save failed'),
  })

  const updateBundlePatternMutation = useMutation({
    mutationFn: async ({
      pattern,
      evaluatorName,
    }: {
      pattern?: EvaluationPatternConfig
      evaluatorName?: string
    }) => {
      if (!activeBundle) return
      const { error } = await supabase.rpc('update_blind_bundle_meta', {
        p_institution_id: institutionId,
        p_bundle_id: activeBundle.id,
        p_evaluator_name: evaluatorName ?? null,
        p_pattern_code: pattern?.code ?? null,
        p_pattern_config: pattern ?? null,
        p_see_max_marks: pattern?.max_raw_marks ?? null,
        p_see_scale_to: pattern?.scale_to_marks ?? null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Updated bundle evaluation pattern / evaluator metadata.')
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Pattern update failed'),
  })

  const saveCustomPatternMutation = useMutation({
    mutationFn: async () => {
      const code = customCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_')
      const name = customName.trim()
      if (!code || !name) throw new Error('Pattern code and label are required.')
      const totalQ = customRuleType === 'DIRECT_OMR' ? 0 : Math.max(1, Math.min(20, Number(customTotalQ) || 8))
      const subparts =
        customRuleType === 'DIRECT_OMR'
          ? []
          : customSubparts
              .split(',')
              .map((x) => x.trim().toLowerCase())
              .filter(Boolean)
      const mandatory = customMandatory
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => !Number.isNaN(n) && n >= 1 && n <= totalQ)
      const mandSet = new Set(mandatory)
      const optional =
        customRuleType === 'BEST_N_PLUS_MANDATORY'
          ? Array.from({ length: totalQ }, (_, i) => i + 1).filter((q) => !mandSet.has(q))
          : []
      const pairs: Array<[number, number]> =
        customRuleType === 'PAIRED_OR'
          ? Array.from({ length: Math.floor(totalQ / 2) }, (_, idx) => [idx * 2 + 1, idx * 2 + 2])
          : []

      const payload: EvaluationPatternConfig = {
        code,
        name,
        rule_type: customRuleType,
        total_questions: totalQ,
        subparts: subparts.length > 0 ? subparts : ['a', 'b', 'c'],
        or_pairs: pairs,
        optional_questions: optional,
        pick_best_n: customRuleType === 'BEST_N_PLUS_MANDATORY' ? Math.max(1, Number(customPickN) || 4) : 0,
        mandatory_questions: mandatory,
        per_question_max: Math.max(1, Number(customPerQMax) || 20),
        question_max_overrides: {},
        max_raw_marks: Math.max(1, Number(customMaxRaw) || 100),
        scale_to_marks: Math.max(1, Number(customScaleTo) || 50),
      }

      const { error } = await supabase.from('exam_evaluation_patterns').upsert(
        {
          institution_id: institutionId,
          ...payload,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        },
        { onConflict: 'institution_id,code' }
      )
      if (error) throw error
      return payload
    },
    onSuccess: (created) => {
      setShowCustomModal(false)
      setCustomCode('')
      setCustomName('')
      setNotice(`Saved custom evaluation pattern "${created.name}".`)
      queryClient.invalidateQueries({ queryKey: ['exam_evaluation_patterns', institutionId] })
      if (activeBundle && !isBundleLocked) {
        updateBundlePatternMutation.mutate({ pattern: created })
      }
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save custom pattern'),
  })

  const selectScriptByIndex = useCallback(
    (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= gradableScripts.length) return
      setActiveScriptId(gradableScripts[nextIdx].id)
      if (viewMode === 'FOCUS') focusFirstMarkInput()
    },
    [gradableScripts, viewMode, focusFirstMarkInput]
  )

  const handleSaveAndAdvance = useCallback(() => {
    if (!activeScript || isBundleLocked || saveScriptMutation.isPending) return
    const d = getDraft(activeScript)
    if (d.dirty) {
      saveScriptMutation.mutate({ script: activeScript, advanceAfter: true })
    } else if (activeScriptIndex + 1 < gradableScripts.length) {
      selectScriptByIndex(activeScriptIndex + 1)
    }
  }, [
    activeScript,
    isBundleLocked,
    saveScriptMutation,
    getDraft,
    activeScriptIndex,
    gradableScripts.length,
    selectScriptByIndex,
  ])

  // Global keyboard shortcuts for zero-mouse lab workflow
  useEffect(() => {
    if (!activeBundle || showCustomModal) return
    const onGlobalKeyDown = (e: globalThis.KeyboardEvent) => {
      // Alt+F -> Toggle Fullscreen / Lab Zen Mode
      if (e.altKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault()
        setIsFullscreen((v) => !v)
        return
      }
      // Escape -> Exit Fullscreen
      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault()
        setIsFullscreen(false)
        return
      }
      // Ctrl+Enter / Cmd+Enter / Ctrl+S / Cmd+S -> Save & Next (Focus) or Save All (Grid)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
        e.preventDefault()
        if (isBundleLocked) return
        if (viewMode === 'FOCUS') {
          handleSaveAndAdvance()
        } else {
          const hasDirty = Object.values(drafts).some((d) => d.dirty)
          if (hasDirty && !saveAllDirtyMutation.isPending) saveAllDirtyMutation.mutate()
        }
        return
      }
      // Alt+ArrowDown / Alt+ArrowUp -> Switch Script in Focus Mode
      if (viewMode === 'FOCUS' && e.altKey && e.key === 'ArrowDown') {
        e.preventDefault()
        selectScriptByIndex(activeScriptIndex + 1)
        return
      }
      if (viewMode === 'FOCUS' && e.altKey && e.key === 'ArrowUp') {
        e.preventDefault()
        selectScriptByIndex(activeScriptIndex - 1)
      }
    }
    window.addEventListener('keydown', onGlobalKeyDown)
    return () => window.removeEventListener('keydown', onGlobalKeyDown)
  }, [
    activeBundle,
    showCustomModal,
    isFullscreen,
    isBundleLocked,
    viewMode,
    drafts,
    activeScriptIndex,
    handleSaveAndAdvance,
    selectScriptByIndex,
    saveAllDirtyMutation,
  ])

  const handleFocusInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Prevent ArrowUp / ArrowDown from silently incrementing or decrementing marks
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      e.preventDefault()
      return
    }

    const root = focusWorkspaceRef.current
    if (!root) return

    // PageDown / Alt+ArrowRight -> Jump to next Module (or Question group)
    if (e.key === 'PageDown' || (e.altKey && e.key === 'ArrowRight')) {
      e.preventDefault()
      const curGroup = Number(e.currentTarget.dataset.evalGroup ?? -1)
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      )
      const nextTarget = allInputs.find((inp) => Number(inp.dataset.evalGroup ?? -1) > curGroup)
      if (nextTarget) {
        nextTarget.focus()
        nextTarget.select()
      }
      return
    }

    // PageUp / Alt+ArrowLeft -> Jump to previous Module (or Question group)
    if (e.key === 'PageUp' || (e.altKey && e.key === 'ArrowLeft')) {
      e.preventDefault()
      const curGroup = Number(e.currentTarget.dataset.evalGroup ?? -1)
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      )
      const prevGroups = allInputs.filter((inp) => Number(inp.dataset.evalGroup ?? -1) < curGroup)
      if (prevGroups.length > 0) {
        const targetGroup = Number(prevGroups[prevGroups.length - 1].dataset.evalGroup ?? -1)
        const firstInGroup = prevGroups.find((inp) => Number(inp.dataset.evalGroup ?? -1) === targetGroup)
        if (firstInGroup) {
          firstInGroup.focus()
          firstInGroup.select()
        }
      }
      return
    }

    // Enter / Shift+Enter -> Move smoothly across mark cells (last cell triggers Save & Next)
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      )
      const curIdx = allInputs.indexOf(e.currentTarget)
      if (curIdx === -1) return
      if (e.shiftKey) {
        if (curIdx > 0) {
          allInputs[curIdx - 1].focus()
          allInputs[curIdx - 1].select()
        }
      } else if (curIdx + 1 < allInputs.length) {
        allInputs[curIdx + 1].focus()
        allInputs[curIdx + 1].select()
      } else {
        handleSaveAndAdvance()
      }
    }
  }

  const handleGridInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      e.preventDefault()
      return
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      const root = gridTableRef.current
      if (!root) return
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-grid-input="true"]:not(:disabled)')
      )
      const curIdx = allInputs.indexOf(e.currentTarget)
      if (curIdx === -1) return
      const nextIdx = e.shiftKey ? curIdx - 1 : curIdx + 1
      if (nextIdx >= 0 && nextIdx < allInputs.length) {
        allInputs[nextIdx].focus()
        allInputs[nextIdx].select()
      }
    }
  }

  const handleImportXlsx = async (file: File) => {
    if (!activeBundle || isBundleLocked) return
    setErrorMsg(null)
    try {
      const parsed = await parseEvaluationWorkbookFile(file, activePattern)
      const byDummy = new Map(scripts.map((s) => [s.dummy_code.trim().toUpperCase(), s]))
      let saved = 0
      let skippedMpc = 0

      for (const row of parsed.rows) {
        const target = byDummy.get(row.dummyCode)
        if (!target) continue
        if (target.is_malpractice || target.is_absent) {
          skippedMpc += 1
          continue
        }
        const { error } = await supabase.rpc('save_blind_script_evaluation', {
          p_institution_id: institutionId,
          p_script_id: target.id,
          p_question_marks_json: row.questionMarks,
          p_see_marks_raw: row.seeMarksRaw,
          p_moderation_marks: row.moderationMarks,
          p_final_see_marks: row.finalSeeMarks,
          p_see_marks_scaled: row.scaledMarks,
          p_evaluator_remarks: target.evaluator_remarks,
        })
        if (!error) saved += 1
      }

      if (parsed.evaluatorName && parsed.evaluatorName !== activeBundle.evaluator_name) {
        await supabase.rpc('update_blind_bundle_meta', {
          p_institution_id: institutionId,
          p_bundle_id: activeBundle.id,
          p_evaluator_name: parsed.evaluatorName,
        })
      }

      setDrafts({})
      setNotice(
        `Imported question-wise marks for ${saved} script(s) into ${activeBundle.bundle_code}` +
          (skippedMpc > 0 ? ` (${skippedMpc} MPC/Absent script(s) skipped)` : '') +
          (parsed.evaluatorName ? ` · Evaluator: ${parsed.evaluatorName}` : '') +
          '.'
      )
      queryClient.invalidateQueries({ queryKey: ['blind_eval_scripts', institutionId, activeBundle.id] })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Workbook import failed')
    }
  }

  const printSignedEvaluationStatement = async () => {
    if (!cycle || !activeBundle) return
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const sigs = await signPrivateAssets([branding.coe_signature_path])
    const coeSigUrl = branding.coe_signature_path ? sigs.get(branding.coe_signature_path) : null
    const evalName = evaluatorNameInput.trim() || activeBundle.evaluator_name || '________________________'

    const rowsHtml = gradableScripts
      .map((s, idx) => {
        const d = getDraft(s)
        const c = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
        const finalVal = c.finalSeeMarks ?? s.final_see_marks ?? s.see_marks_raw
        return `<tr>
          <td style="text-align:center">${idx + 1}</td>
          <td style="font-family:monospace;font-weight:700">${escapeHtml(s.dummy_code)}</td>
          <td style="text-align:center;font-weight:700">${finalVal !== null ? finalVal : ''}</td>
          <td>${escapeHtml(marksToDigitWords(finalVal))}</td>
        </tr>`
      })
      .join('')

    openBrandedPrintWindow({
      title: `${activeBundle.bundle_code}_Signed_Marks_Statement`,
      landscape: false,
      branding,
      watermarkMode: 'fixed',
      bodyHtml: `
        ${renderWatermarkHtml(branding, 'per-page')}
        ${renderBrandedHeaderHtml(
          branding,
          `SEE EVALUATION MARKS STATEMENT (${cycle.name})`,
          `Course: ${activeBundle.effective_course_code} — ${activeBundle.course_title} | Bundle: ${activeBundle.bundle_code} | Pattern: ${activePattern.name}`
        )}
        <table>
          <thead>
            <tr>
              <th style="width:45px;text-align:center">Sl. No.</th>
              <th style="width:180px">Answer Booklet Code</th>
              <th style="width:140px;text-align:center">SEE Marks in Figures (${activePattern.max_raw_marks})</th>
              <th>SEE Marks in Words</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="signatures" style="margin-top:34px">
          ${renderSignatureBlockHtml(`Evaluator: ${evalName}`, null)}
          ${renderSignatureBlockHtml('Chief Valuator / Moderator', null)}
          ${renderSignatureBlockHtml('Controller of Examinations (COE)', coeSigUrl)}
        </div>
      `,
    })
  }

  const dirtyCount = Object.values(drafts).filter((d) => d.dirty).length
  const isDirectOmr = activePattern.rule_type === 'DIRECT_OMR' || activePattern.total_questions === 0
  const subparts = activePattern.subparts.length > 0 ? activePattern.subparts : ['total']

  const completedCount = useMemo(
    () =>
      gradableScripts.filter((s) => s.final_see_marks !== null || s.see_marks_raw !== null).length,
    [gradableScripts]
  )

  const orPairs = useMemo<Array<[number, number]>>(() => {
    if (activePattern.rule_type !== 'PAIRED_OR') return []
    if (activePattern.or_pairs.length > 0) return activePattern.or_pairs
    return Array.from({ length: Math.floor(activePattern.total_questions / 2) }, (_, idx) => [
      idx * 2 + 1,
      idx * 2 + 2,
    ])
  }, [activePattern])

  if (!cycle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Select an Exam Cycle to open the Blind Evaluation Marks-Entry Desk.
      </div>
    )
  }

  const activeDraft = activeScript ? getDraft(activeScript) : null
  const activeComputed =
    activeScript && activeDraft
      ? computeScriptEvaluation(
          activePattern,
          activeDraft.questionMarks,
          activeDraft.directRaw,
          activeDraft.moderation
        )
      : null

  return (
    <div
      className={cn(
        'space-y-4',
        isFullscreen && 'fixed inset-0 z-40 bg-slate-50 overflow-y-auto p-4 md:p-6'
      )}
    >
      {/* Top Header + Mode Switcher + Fullscreen Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Blind Evaluation Marks-Entry Desk — {cycle.code}
          </h2>
          <p className="text-xs text-slate-500">
            Dedicated COE lab marks-entry portal fed from Locked Form A bundles. Student USNs and names are strictly
            masked; Absent scripts are excluded and Malpractice (MPC) scripts are isolated.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setViewMode('FOCUS')
                focusFirstMarkInput()
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-semibold transition',
                viewMode === 'FOCUS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Focus Card
            </button>
            <button
              type="button"
              onClick={() => setViewMode('GRID')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-semibold transition',
                viewMode === 'GRID' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              Full Grid
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title="Toggle Lab Fullscreen Mode (Alt+F)"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>

          {dirtyCount > 0 && !isBundleLocked && (
            <button
              type="button"
              disabled={saveAllDirtyMutation.isPending}
              onClick={() => saveAllDirtyMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {saveAllDirtyMutation.isPending ? 'Saving...' : `Save All (${dirtyCount})`}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-700">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loadingBundles ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading blind evaluation bundles...</div>
      ) : bundles.length === 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
          No bundles available for <strong>{cycle.code}</strong> yet. Lock Form A in{' '}
          <strong>A/B Forms &amp; QPDS</strong> and generate bundles in <strong>Bundles &amp; Decoding</strong> first.
        </div>
      ) : activeBundle ? (
        <>
          {/* Controls Bar: Bundle, QP Pattern Dropdown, Evaluator Name, Excel & Print */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
              <div className="md:col-span-4">
                <label className="block font-semibold text-slate-700 mb-1">Active Bundle (Blind)</label>
                <select
                  value={activeBundle.id}
                  onChange={(e) => {
                    const next = bundles.find((b) => b.id === e.target.value)
                    setSelectedBundleId(e.target.value)
                    setEvaluatorNameInput(next?.evaluator_name ?? '')
                    setDrafts({})
                    setActiveScriptId('')
                  }}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono font-medium"
                >
                  {bundles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bundle_code} · {b.entered_count}/{b.script_count - b.mpc_count} entered ({b.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-5">
                <label className="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <SlidersHorizontal className="h-3 w-3 text-indigo-600" />
                    QP Evaluation Pattern
                  </span>
                  {canConfigurePatterns && (
                    <button
                      type="button"
                      onClick={() => setShowCustomModal(true)}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline inline-flex items-center gap-0.5"
                    >
                      <Plus className="h-3 w-3" /> Custom Pattern
                    </button>
                  )}
                </label>
                <select
                  disabled={isBundleLocked}
                  value={activePattern.code}
                  onChange={(e) => {
                    const picked = allPatterns.find((p) => p.code === e.target.value)
                    if (picked) updateBundlePatternMutation.mutate({ pattern: picked })
                  }}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-medium disabled:bg-slate-100"
                >
                  {allPatterns.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Evaluator Name</label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    disabled={isBundleLocked}
                    placeholder="Evaluator Name"
                    value={evaluatorNameInput}
                    onChange={(e) => setEvaluatorNameInput(e.target.value)}
                    className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    disabled={isBundleLocked}
                    onClick={() =>
                      updateBundlePatternMutation.mutate({
                        evaluatorName: evaluatorNameInput.trim(),
                      })
                    }
                    className="rounded-md bg-slate-900 px-2.5 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-slate-100 px-2 py-1 font-mono font-semibold text-slate-800">
                  {activeBundle.effective_course_code} · {activeBundle.program_code} ({activeBundle.program_level})
                </span>
                {activeBundle.locked_from_form_a && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-1 font-semibold text-emerald-700">
                    <Lock className="h-3 w-3" /> Locked Form A Verified
                  </span>
                )}
                {mpcScripts.length > 0 && (
                  <span className="rounded bg-amber-50 border border-amber-300 px-2 py-1 font-semibold text-amber-800">
                    {mpcScripts.length} MPC Script(s) Isolated
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowShortcuts((v) => !v)}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  <Keyboard className="h-3 w-3 text-indigo-600" />
                  {showShortcuts ? 'Hide Shortcuts' : 'Shortcuts'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportBundleEvaluationWorkbook({
                      institutionName,
                      cycleName: cycle.name,
                      bundleCode: activeBundle.bundle_code,
                      courseCode: activeBundle.effective_course_code,
                      courseTitle: activeBundle.course_title,
                      evaluatorName: evaluatorNameInput.trim() || activeBundle.evaluator_name || '',
                      pattern: activePattern,
                      scripts,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-900 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export .xlsx
                </button>

                <input
                  ref={xlsxInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) handleImportXlsx(f)
                    e.target.value = ''
                  }}
                />
                <button
                  type="button"
                  disabled={isBundleLocked}
                  onClick={() => xlsxInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-medium text-indigo-900 hover:bg-indigo-100 disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import Filled .xlsx
                </button>

                <button
                  type="button"
                  onClick={printSignedEvaluationStatement}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Statement
                </button>
              </div>
            </div>

            {showShortcuts && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800 inline-flex items-center gap-1">
                  <Keyboard className="h-3.5 w-3.5 text-indigo-600" /> Keyboard Flow:
                </span>
                <span>
                  <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Enter</kbd>{' '}
                  Next Box (<kbd className="rounded bg-white border border-slate-300 px-1 py-0.5 font-mono text-[10px]">Shift+Enter</kbd> Prev)
                </span>
                {viewMode === 'FOCUS' && !isDirectOmr && (
                  <span>
                    <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">PgDn</kbd> /{' '}
                    <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Alt+→</kbd> Skip to Next Module
                  </span>
                )}
                <span>
                  <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Ctrl+Enter</kbd> Save &amp; Next Script
                </span>
                {viewMode === 'FOCUS' && (
                  <span>
                    <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Alt+↑/↓</kbd> Prev / Next Script
                  </span>
                )}
                <span>
                  <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Alt+F</kbd> Fullscreen
                </span>
              </div>
            )}
          </div>

          {/* ================================================================
              VIEW MODE 1: FOCUS CARD (ZERO HORIZONTAL SCROLL · KEYBOARD-FIRST)
              ================================================================ */}
          {viewMode === 'FOCUS' ? (
            loadingScripts ? (
              <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
                Loading blind scripts...
              </div>
            ) : !activeScript || !activeDraft || !activeComputed ? (
              <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
                No gradable scripts found in this bundle.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* LEFT PANE: SCRIPT QUEUE & PROGRESS */}
                <div className="lg:col-span-3 rounded-lg border border-slate-200 bg-white overflow-hidden">
                  <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">Script Queue</span>
                      <span className="font-mono font-bold text-indigo-700">
                        {completedCount} / {gradableScripts.length}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{
                          width: `${gradableScripts.length > 0 ? Math.round((completedCount / gradableScripts.length) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    {completedCount < gradableScripts.length && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextPending = gradableScripts.findIndex(
                            (s) => s.final_see_marks === null && s.see_marks_raw === null && !drafts[s.id]?.dirty
                          )
                          if (nextPending >= 0) selectScriptByIndex(nextPending)
                        }}
                        className="w-full rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                      >
                        Jump to First Pending Script
                      </button>
                    )}
                  </div>

                  <div className="max-h-[600px] overflow-y-auto divide-y divide-slate-100">
                    {gradableScripts.map((s, idx) => {
                      const d = getDraft(s)
                      const c = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
                      const isActive = s.id === activeScript.id
                      const hasSaved = s.final_see_marks !== null || s.see_marks_raw !== null
                      const hasErr = c.exceededQuestions.length > 0
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => selectScriptByIndex(idx)}
                          className={cn(
                            'w-full px-3 py-2.5 text-left transition flex items-center justify-between gap-2',
                            isActive
                              ? 'bg-indigo-50 border-l-4 border-l-indigo-600'
                              : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                          )}
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-mono font-bold text-slate-900 truncate">
                              <span className="text-slate-400 mr-1.5">#{idx + 1}</span>
                              {s.dummy_code}
                            </p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {hasErr
                                ? `Exceeds Q${c.exceededQuestions.join(', Q')}`
                                : d.dirty
                                  ? 'Unsaved edits'
                                  : hasSaved
                                    ? 'Saved'
                                    : 'Pending'}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            {c.finalSeeMarks !== null ? (
                              <span
                                className={cn(
                                  'inline-block rounded-md px-2 py-0.5 font-mono text-[11px] font-bold',
                                  hasErr
                                    ? 'bg-red-100 text-red-700'
                                    : d.dirty
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-emerald-100 text-emerald-800'
                                )}
                              >
                                {c.finalSeeMarks} → {c.scaledMarks}
                              </span>
                            ) : (
                              <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                —
                              </span>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* RIGHT PANE: ACTIVE SCRIPT FOCUS CARD */}
                <div
                  ref={focusWorkspaceRef}
                  className="lg:col-span-9 rounded-lg border border-slate-200 bg-white overflow-hidden shadow-xs"
                >
                  {/* Active Script Card Header */}
                  <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="rounded-md bg-white/15 px-2.5 py-1 text-xs font-bold">
                        Script {activeScriptIndex + 1} / {gradableScripts.length}
                      </span>
                      <div>
                        <p className="font-mono text-base font-extrabold tracking-wide text-amber-300">
                          {activeScript.dummy_code}
                        </p>
                        <p className="text-[11px] text-slate-300">{activePattern.name}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isBundleLocked && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Clear entered marks for ${activeScript.dummy_code}?`)) {
                              clearScriptDraft(activeScript)
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Clear
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={activeScriptIndex <= 0}
                        onClick={() => selectScriptByIndex(activeScriptIndex - 1)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-35"
                      >
                        <ChevronLeft className="h-4 w-4" /> Prev
                      </button>
                      <button
                        type="button"
                        disabled={activeScriptIndex >= gradableScripts.length - 1}
                        onClick={() => selectScriptByIndex(activeScriptIndex + 1)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-35"
                      >
                        Next <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Question Entry Body */}
                  <div className="p-4 space-y-3">
                    {isDirectOmr ? (
                      <div className="max-w-md mx-auto py-8 space-y-4 text-center">
                        <label className="block text-sm font-bold text-slate-800">
                          Enter Direct SEE / OMR Marks (0 – {activePattern.max_raw_marks})
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={activePattern.max_raw_marks}
                          step="0.5"
                          disabled={isBundleLocked}
                          data-eval-input="true"
                          data-eval-group={0}
                          value={activeDraft.directRaw ?? ''}
                          placeholder={`0 – ${activePattern.max_raw_marks}`}
                          onFocus={(e) => e.currentTarget.select()}
                          onWheel={(e) => e.currentTarget.blur()}
                          onKeyDown={handleFocusInputKeyDown}
                          onChange={(e) => updateDirectOrMod(activeScript, 'directRaw', e.target.value)}
                          className={cn(
                            'w-48 h-14 mx-auto rounded-lg border-2 border-indigo-300 bg-white px-4 text-center font-mono text-2xl font-extrabold text-slate-900 focus:border-indigo-600 focus:outline-none disabled:bg-slate-100',
                            NO_SPINNER_CLS
                          )}
                        />
                        <p className="text-xs text-slate-500">
                          Press <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono">Enter</kbd>{' '}
                          to move to Moderation, or <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono">Ctrl+Enter</kbd> to Save &amp; Next.
                        </p>
                      </div>
                    ) : activePattern.rule_type === 'PAIRED_OR' ? (
                      <div className="space-y-2.5">
                        {orPairs.map(([qA, qB], modIdx) => (
                          <div
                            key={`${qA}-${qB}`}
                            className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-extrabold uppercase tracking-wide text-indigo-900">
                                Module {modIdx + 1} · Q.{qA} OR Q.{qB}
                              </span>
                              <span className="text-[11px] font-mono font-semibold text-slate-500">
                                Best of pair counts: <strong className="text-emerald-700">{Math.max(activeComputed.questionTotals[qA] ?? 0, activeComputed.questionTotals[qB] ?? 0)}</strong> / {Math.max(getQuestionMax(activePattern, qA), getQuestionMax(activePattern, qB))}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-11 gap-2.5 items-center">
                              <div className="md:col-span-5">
                                <FocusQuestionBox
                                  qNum={qA}
                                  groupIdx={modIdx}
                                  subparts={subparts}
                                  qMax={getQuestionMax(activePattern, qA)}
                                  qValues={activeDraft.questionMarks[String(qA)] ?? {}}
                                  qTotal={activeComputed.questionTotals[qA] ?? 0}
                                  isCounted={activeComputed.countedQuestions.has(qA)}
                                  isExceeded={activeComputed.exceededQuestions.includes(qA)}
                                  isMandatory={false}
                                  disabled={isBundleLocked}
                                  onKeyDown={handleFocusInputKeyDown}
                                  onChange={(sp, val) => updateSubpart(activeScript, qA, sp, val)}
                                />
                              </div>

                              <div className="md:col-span-1 flex items-center justify-center">
                                <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-700">
                                  OR
                                </span>
                              </div>

                              <div className="md:col-span-5">
                                <FocusQuestionBox
                                  qNum={qB}
                                  groupIdx={modIdx}
                                  subparts={subparts}
                                  qMax={getQuestionMax(activePattern, qB)}
                                  qValues={activeDraft.questionMarks[String(qB)] ?? {}}
                                  qTotal={activeComputed.questionTotals[qB] ?? 0}
                                  isCounted={activeComputed.countedQuestions.has(qB)}
                                  isExceeded={activeComputed.exceededQuestions.includes(qB)}
                                  isMandatory={false}
                                  disabled={isBundleLocked}
                                  onKeyDown={handleFocusInputKeyDown}
                                  onChange={(sp, val) => updateSubpart(activeScript, qB, sp, val)}
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      /* BEST_N_PLUS_MANDATORY or SUM_ALL */
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {Array.from({ length: activePattern.total_questions }, (_, idx) => {
                          const qNum = idx + 1
                          const isMand = activePattern.mandatory_questions.includes(qNum)
                          return (
                            <FocusQuestionBox
                              key={qNum}
                              qNum={qNum}
                              groupIdx={idx}
                              subparts={subparts}
                              qMax={getQuestionMax(activePattern, qNum)}
                              qValues={activeDraft.questionMarks[String(qNum)] ?? {}}
                              qTotal={activeComputed.questionTotals[qNum] ?? 0}
                              isCounted={activeComputed.countedQuestions.has(qNum)}
                              isExceeded={activeComputed.exceededQuestions.includes(qNum)}
                              isMandatory={isMand}
                              disabled={isBundleLocked}
                              onKeyDown={handleFocusInputKeyDown}
                              onChange={(sp, val) => updateSubpart(activeScript, qNum, sp, val)}
                            />
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* Pinned Bottom Summary, Moderation & Save Bar */}
                  <div className="sticky bottom-0 px-4 py-3 bg-slate-100 border-t-2 border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <div className="rounded-md bg-white border border-slate-200 px-3 py-1.5">
                        <p className="text-[10px] font-semibold uppercase text-slate-500">
                          Total SEE (/{activePattern.max_raw_marks})
                        </p>
                        <p className="font-mono text-base font-extrabold text-slate-900">
                          {activeComputed.totalSeeMarks ?? '—'}
                        </p>
                      </div>

                      <div className="rounded-md bg-white border border-slate-200 px-2.5 py-1">
                        <label className="block text-[10px] font-semibold uppercase text-slate-500">
                          Moderation
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={activePattern.max_raw_marks}
                          step="0.5"
                          disabled={isBundleLocked}
                          data-eval-input="true"
                          data-eval-group={99}
                          value={activeDraft.moderation ?? ''}
                          placeholder="—"
                          onFocus={(e) => e.currentTarget.select()}
                          onWheel={(e) => e.currentTarget.blur()}
                          onKeyDown={handleFocusInputKeyDown}
                          onChange={(e) => updateDirectOrMod(activeScript, 'moderation', e.target.value)}
                          className={cn(
                            'w-20 rounded border border-slate-300 px-2 py-0.5 text-center font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100',
                            NO_SPINNER_CLS
                          )}
                        />
                      </div>

                      {activeComputed.marksDifference !== null && (
                        <div className="rounded-md bg-white border border-slate-200 px-2.5 py-1.5">
                          <p className="text-[10px] font-semibold uppercase text-slate-500">Diff</p>
                          <p className="font-mono text-sm font-bold text-slate-700">
                            {activeComputed.marksDifference}
                          </p>
                        </div>
                      )}

                      <div className="rounded-md bg-indigo-50 border border-indigo-200 px-3 py-1.5">
                        <p className="text-[10px] font-semibold uppercase text-indigo-700">
                          Final (/{activePattern.max_raw_marks})
                        </p>
                        <p className="font-mono text-base font-extrabold text-indigo-900">
                          {activeComputed.finalSeeMarks ?? '—'}
                        </p>
                      </div>

                      <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-1.5">
                        <p className="text-[10px] font-semibold uppercase text-emerald-700">
                          Scaled (/{activePattern.scale_to_marks})
                        </p>
                        <p className="font-mono text-base font-extrabold text-emerald-800">
                          {activeComputed.scaledMarks ?? '—'}
                        </p>
                      </div>

                      {activeComputed.finalSeeMarks !== null && (
                        <div className="hidden xl:block">
                          <p className="text-[10px] font-semibold uppercase text-slate-500">In Words</p>
                          <p className="text-xs font-bold text-slate-800">
                            {marksToDigitWords(activeComputed.finalSeeMarks)}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={
                          isBundleLocked ||
                          !activeDraft.dirty ||
                          activeComputed.exceededQuestions.length > 0 ||
                          saveScriptMutation.isPending
                        }
                        onClick={() => saveScriptMutation.mutate({ script: activeScript, advanceAfter: false })}
                        className="rounded-md border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-35"
                      >
                        Save Only
                      </button>
                      <button
                        type="button"
                        disabled={
                          isBundleLocked ||
                          activeComputed.exceededQuestions.length > 0 ||
                          saveScriptMutation.isPending ||
                          (!activeDraft.dirty && activeScriptIndex >= gradableScripts.length - 1)
                        }
                        onClick={handleSaveAndAdvance}
                        className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-35"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {saveScriptMutation.isPending
                          ? 'Saving...'
                          : activeScriptIndex + 1 < gradableScripts.length
                            ? activeDraft.dirty
                              ? 'Save & Next Script (Ctrl+Enter)'
                              : 'Next Script →'
                            : 'Save Final Script (Ctrl+Enter)'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )
          ) : (
            /* ================================================================
               VIEW MODE 2: FULL GRID WITH STICKY LEFT & RIGHT COLUMNS
               ================================================================ */
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table ref={gridTableRef} className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="sticky left-0 z-20 bg-slate-100 px-2 py-2 border-r border-slate-200 text-center w-10"
                      >
                        Sl.
                      </th>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="sticky left-10 z-20 bg-slate-100 px-2.5 py-2 border-r border-slate-300 min-w-[165px]"
                      >
                        Coding / Dummy ID
                      </th>
                      {!isDirectOmr &&
                        Array.from({ length: activePattern.total_questions }, (_, idx) => {
                          const qNum = idx + 1
                          const isMand = activePattern.mandatory_questions.includes(qNum)
                          const qMax = getQuestionMax(activePattern, qNum)
                          return (
                            <th
                              key={qNum}
                              colSpan={subparts.length + 1}
                              className={cn(
                                'px-1.5 py-1.5 border-r border-slate-200 text-center font-bold whitespace-nowrap',
                                isMand
                                  ? 'bg-amber-50 text-amber-900'
                                  : Math.floor(idx / 2) % 2 === 0
                                    ? 'bg-slate-50'
                                    : 'bg-indigo-50/40'
                              )}
                            >
                              Q.{qNum} {isMand ? '(MAND)' : ''}{' '}
                              <span className="font-normal text-[10px]">/{qMax}</span>
                            </th>
                          )
                        })}
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="px-2 py-2 border-r border-slate-200 text-center min-w-[76px]"
                      >
                        SEE ({activePattern.max_raw_marks})
                      </th>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="px-2 py-2 border-r border-slate-200 text-center min-w-[74px]"
                      >
                        Mod.
                      </th>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="px-2 py-2 border-r border-slate-200 text-center min-w-[54px]"
                      >
                        Diff
                      </th>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="px-2 py-2 border-r border-slate-200 min-w-[110px]"
                      >
                        In Words
                      </th>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="sticky right-[136px] z-20 bg-indigo-50 px-2 py-2 border-l border-r border-slate-300 text-center w-[72px]"
                      >
                        Final
                      </th>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="sticky right-[64px] z-20 bg-emerald-50 px-2 py-2 border-r border-slate-200 text-center w-[72px]"
                      >
                        Scaled
                      </th>
                      <th
                        rowSpan={isDirectOmr ? 1 : 2}
                        className="sticky right-0 z-20 bg-slate-100 px-2 py-2 text-center w-[64px]"
                      >
                        Save
                      </th>
                    </tr>
                    {!isDirectOmr && (
                      <tr className="bg-slate-50/70 border-t border-slate-200">
                        {Array.from({ length: activePattern.total_questions }, (_, idx) => (
                          <FragmentSubHeaders key={idx + 1} subparts={subparts} />
                        ))}
                      </tr>
                    )}
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingScripts ? (
                      <tr>
                        <td colSpan={50} className="px-4 py-8 text-center text-slate-500">
                          Loading blind scripts...
                        </td>
                      </tr>
                    ) : (
                      gradableScripts.map((s, idx) => {
                        const d = getDraft(s)
                        const computed = computeScriptEvaluation(
                          activePattern,
                          d.questionMarks,
                          d.directRaw,
                          d.moderation
                        )
                        const rowBg = d.dirty ? 'bg-amber-50/40' : 'bg-white'
                        return (
                          <tr key={s.id} className={cn('hover:bg-slate-50', rowBg)}>
                            <td className={cn('sticky left-0 z-10 px-2 py-1.5 border-r border-slate-200 text-center text-slate-500', rowBg)}>
                              {idx + 1}
                            </td>
                            <td className={cn('sticky left-10 z-10 px-2.5 py-1.5 border-r border-slate-300 font-mono font-bold text-slate-900 whitespace-nowrap', rowBg)}>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveScriptId(s.id)
                                  setViewMode('FOCUS')
                                  focusFirstMarkInput()
                                }}
                                title="Open in Focus Card"
                                className="hover:text-indigo-700 hover:underline text-left"
                              >
                                {s.dummy_code}
                              </button>
                            </td>

                            {!isDirectOmr &&
                              Array.from({ length: activePattern.total_questions }, (_, qIdx) => {
                                const qNum = qIdx + 1
                                const qTot = computed.questionTotals[qNum] ?? 0
                                const isCounted = computed.countedQuestions.has(qNum)
                                const isExceeded = computed.exceededQuestions.includes(qNum)
                                return (
                                  <QuestionCells
                                    key={qNum}
                                    qNum={qNum}
                                    subparts={subparts}
                                    qValues={d.questionMarks[String(qNum)] ?? {}}
                                    qTotal={qTot}
                                    isCounted={isCounted}
                                    isExceeded={isExceeded}
                                    disabled={isBundleLocked}
                                    onKeyDown={handleGridInputKeyDown}
                                    onChange={(sp, val) => updateSubpart(s, qNum, sp, val)}
                                  />
                                )
                              })}

                            <td className="px-1.5 py-1.5 border-r border-slate-100 text-center font-mono font-bold">
                              {isDirectOmr ? (
                                <input
                                  type="number"
                                  min={0}
                                  max={activePattern.max_raw_marks}
                                  step="0.5"
                                  disabled={isBundleLocked}
                                  data-grid-input="true"
                                  value={d.directRaw ?? ''}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onWheel={(e) => e.currentTarget.blur()}
                                  onKeyDown={handleGridInputKeyDown}
                                  onChange={(e) => updateDirectOrMod(s, 'directRaw', e.target.value)}
                                  className={cn(
                                    'w-16 h-8 rounded border border-slate-300 px-1.5 text-center font-mono',
                                    NO_SPINNER_CLS
                                  )}
                                />
                              ) : (
                                <span className="text-slate-900">{computed.totalSeeMarks ?? '—'}</span>
                              )}
                            </td>

                            <td className="px-1.5 py-1.5 border-r border-slate-100 text-center">
                              <input
                                type="number"
                                min={0}
                                max={activePattern.max_raw_marks}
                                step="0.5"
                                disabled={isBundleLocked}
                                data-grid-input="true"
                                value={d.moderation ?? ''}
                                placeholder="—"
                                onFocus={(e) => e.currentTarget.select()}
                                onWheel={(e) => e.currentTarget.blur()}
                                onKeyDown={handleGridInputKeyDown}
                                onChange={(e) => updateDirectOrMod(s, 'moderation', e.target.value)}
                                className={cn(
                                  'w-14 h-8 rounded border border-slate-300 px-1 text-center font-mono disabled:bg-slate-100',
                                  NO_SPINNER_CLS
                                )}
                              />
                            </td>

                            <td className="px-1.5 py-1.5 border-r border-slate-100 text-center font-mono text-slate-600">
                              {computed.marksDifference !== null ? computed.marksDifference : '—'}
                            </td>

                            <td className="px-2 py-1.5 border-r border-slate-100 text-slate-600 whitespace-nowrap">
                              {marksToDigitWords(computed.finalSeeMarks)}
                            </td>

                            <td className="sticky right-[136px] z-10 bg-indigo-50/90 px-2 py-1.5 border-l border-r border-slate-300 text-center font-mono font-bold text-indigo-800">
                              {computed.finalSeeMarks ?? '—'}
                            </td>

                            <td className="sticky right-[64px] z-10 bg-emerald-50/90 px-2 py-1.5 border-r border-slate-200 text-center font-mono font-bold text-emerald-700">
                              {computed.scaledMarks ?? '—'}
                            </td>

                            <td className={cn('sticky right-0 z-10 px-2 py-1.5 text-center', rowBg)}>
                              <button
                                type="button"
                                disabled={isBundleLocked || !d.dirty || saveScriptMutation.isPending}
                                onClick={() => saveScriptMutation.mutate({ script: s, advanceAfter: false })}
                                className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-30"
                              >
                                Save
                              </button>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Isolated Malpractice (MPC) Queue */}
          {mpcScripts.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3.5 space-y-2">
              <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                Isolated Malpractice (MPC) Scripts ({mpcScripts.length}) — Blocked from Evaluation
              </p>
              <div className="flex flex-wrap gap-2">
                {mpcScripts.map((m) => (
                  <span
                    key={m.id}
                    className="rounded-md bg-white border border-amber-300 px-2.5 py-1 text-xs font-mono font-semibold text-amber-900"
                  >
                    {m.dummy_code} · MPC / WITHHELD
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* Custom Pattern Builder Modal */}
      {showCustomModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-lg">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Create Configurable QP Evaluation Pattern</h3>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Code *</label>
                  <input
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                    placeholder="MBA_8Q_Q8M"
                    className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono uppercase"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Display Name *</label>
                  <input
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="MBA 8Q · Best 4 of Q1–Q7 + Q8 Case Study"
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Scoring Rule</label>
                <select
                  value={customRuleType}
                  onChange={(e) => setCustomRuleType(e.target.value as EvaluationRuleType)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                >
                  <option value="PAIRED_OR">Paired Modules (OR) — e.g. Max(Q1,Q2) + Max(Q3,Q4)...</option>
                  <option value="BEST_N_PLUS_MANDATORY">
                    Best N Questions + Mandatory Question(s) — e.g. Q1–Q7 Best 4 + Q8 Mandatory
                  </option>
                  <option value="SUM_ALL">Sum All Questions</option>
                  <option value="DIRECT_OMR">Direct Score / OMR (No Question Grid)</option>
                </select>
              </div>

              {customRuleType !== 'DIRECT_OMR' && (
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Total Questions</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={customTotalQ}
                      onChange={(e) => setCustomTotalQ(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Sub-parts (CSV)</label>
                    <input
                      value={customSubparts}
                      onChange={(e) => setCustomSubparts(e.target.value)}
                      placeholder="a,b,c"
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Max Marks / Q</label>
                    <input
                      type="number"
                      min={1}
                      value={customPerQMax}
                      onChange={(e) => setCustomPerQMax(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                </div>
              )}

              {customRuleType === 'BEST_N_PLUS_MANDATORY' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Pick Best N (Optional Pool)</label>
                    <input
                      type="number"
                      min={1}
                      value={customPickN}
                      onChange={(e) => setCustomPickN(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Mandatory Question(s) (CSV)</label>
                    <input
                      value={customMandatory}
                      onChange={(e) => setCustomMandatory(e.target.value)}
                      placeholder="8"
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Max Raw SEE Marks</label>
                  <input
                    type="number"
                    min={1}
                    value={customMaxRaw}
                    onChange={(e) => setCustomMaxRaw(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Scale To Marks</label>
                  <input
                    type="number"
                    min={1}
                    value={customScaleTo}
                    onChange={(e) => setCustomScaleTo(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCustomModal(false)}
                  className="rounded border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saveCustomPatternMutation.isPending}
                  onClick={() => saveCustomPatternMutation.mutate()}
                  className="rounded bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  Save Pattern
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function FocusQuestionBox({
  qNum,
  groupIdx,
  subparts,
  qMax,
  qValues,
  qTotal,
  isCounted,
  isExceeded,
  isMandatory,
  disabled,
  onKeyDown,
  onChange,
}: {
  qNum: number
  groupIdx: number
  subparts: string[]
  qMax: number
  qValues: Record<string, number | null>
  qTotal: number
  isCounted: boolean
  isExceeded: boolean
  isMandatory: boolean
  disabled: boolean
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onChange: (sp: string, val: string) => void
}) {
  const hasMarks = qTotal > 0
  return (
    <div
      className={cn(
        'rounded-lg border p-2.5 transition bg-white',
        isExceeded
          ? 'border-red-400 bg-red-50/40 ring-1 ring-red-300'
          : isCounted
            ? 'border-emerald-400 bg-emerald-50/25'
            : isMandatory
              ? 'border-amber-300 bg-amber-50/20'
              : 'border-slate-200'
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-extrabold text-slate-900">Q.{qNum}</span>
          {isMandatory && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-900">
              MANDATORY
            </span>
          )}
          {isExceeded ? (
            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-extrabold text-red-700">
              EXCEEDS /{qMax}
            </span>
          ) : isCounted ? (
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-800">
              COUNTED
            </span>
          ) : hasMarks ? (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">
              DROPPED
            </span>
          ) : null}
        </div>
        <span
          className={cn(
            'font-mono text-xs font-extrabold',
            isExceeded ? 'text-red-700' : isCounted ? 'text-emerald-700' : 'text-slate-500'
          )}
        >
          {qTotal} / {qMax}
        </span>
      </div>

      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${subparts.length}, minmax(0, 1fr))` }}
      >
        {subparts.map((sp) => (
          <label key={`${qNum}-${sp}`} className="block">
            <span className="block text-[10px] font-bold uppercase text-slate-500 text-center mb-0.5">
              {sp}
            </span>
            <input
              type="number"
              min={0}
              max={qMax}
              step="0.5"
              disabled={disabled}
              data-eval-input="true"
              data-eval-group={groupIdx}
              value={qValues[sp] ?? ''}
              placeholder="—"
              onFocus={(e) => e.currentTarget.select()}
              onWheel={(e) => e.currentTarget.blur()}
              onKeyDown={onKeyDown}
              onChange={(e) => onChange(sp, e.target.value)}
              className={cn(
                'w-full h-10 rounded-md border border-slate-300 bg-white px-2 text-center font-mono text-base font-bold text-slate-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 focus:outline-none disabled:bg-slate-100',
                NO_SPINNER_CLS
              )}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

function FragmentSubHeaders({ subparts }: { subparts: string[] }) {
  return (
    <>
      {subparts.map((sp) => (
        <th key={sp} className="px-1 py-1 text-center font-medium text-slate-500 border-r border-slate-100 w-12">
          {sp}
        </th>
      ))}
      <th className="px-1 py-1 text-center font-semibold text-slate-700 border-r border-slate-200 w-12">Tot</th>
    </>
  )
}

function QuestionCells({
  qNum,
  subparts,
  qValues,
  qTotal,
  isCounted,
  isExceeded,
  disabled,
  onKeyDown,
  onChange,
}: {
  qNum: number
  subparts: string[]
  qValues: Record<string, number | null>
  qTotal: number
  isCounted: boolean
  isExceeded: boolean
  disabled: boolean
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onChange: (sp: string, val: string) => void
}) {
  return (
    <>
      {subparts.map((sp) => (
        <td key={`${qNum}-${sp}`} className="px-1 py-1 border-r border-slate-100 text-center">
          <input
            type="number"
            min={0}
            step="0.5"
            disabled={disabled}
            data-grid-input="true"
            value={qValues[sp] ?? ''}
            onFocus={(e) => e.currentTarget.select()}
            onWheel={(e) => e.currentTarget.blur()}
            onKeyDown={onKeyDown}
            onChange={(e) => onChange(sp, e.target.value)}
            className={cn(
              'w-11 h-8 rounded border border-slate-200 px-1 text-center font-mono text-xs font-semibold focus:border-indigo-500 focus:outline-none disabled:bg-slate-100',
              NO_SPINNER_CLS
            )}
          />
        </td>
      ))}
      <td
        className={cn(
          'px-1.5 py-1 border-r border-slate-200 text-center font-mono font-bold',
          isExceeded
            ? 'bg-red-100 text-red-700'
            : isCounted
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-slate-50/70 text-slate-400'
        )}
      >
        {qTotal}
      </td>
    </>
  )
}
