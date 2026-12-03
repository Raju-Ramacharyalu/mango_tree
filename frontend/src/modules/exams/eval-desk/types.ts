import type { EvaluationPatternConfig, QuestionMarksMap } from '../evaluationPatterns'

export interface BlindBundleRow {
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

export interface BlindScriptRow {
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

export interface LocalScriptDraft {
  questionMarks: QuestionMarksMap
  directRaw: number | null
  moderation: number | null
  dirty: boolean
}

export const NO_SPINNER_CLS =
  '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'
