export interface EntranceExamOption {
  code: string
  label: string
  quota_value: string
  fee_routes: string[]
  entry_level?: 'UG_PUC' | 'UG_DIPLOMA' | 'PG_DEGREE'
}

export interface SeatCategoryOption {
  code: string
  label: string
  fee_route_override?: string
}

export interface CounsellingRoundOption {
  id: 'ROUND_1' | 'ROUND_2' | 'ROUND_3_EXTENDED' | 'DIRECT' | 'WALK_IN'
  label: string
}

export interface KioskBrandingCopy {
  estimator_title: string
  estimator_disclaimer: string
  green_lane_title: string
  standee_headline: string
  standee_subheadline: string
  rank_input_label: string
}

export interface InstitutionAdmissionsMasters {
  institution_id?: string
  preset_applied: string
  entrance_exams_json: EntranceExamOption[]
  seat_categories_json: SeatCategoryOption[]
  counselling_rounds_json: CounsellingRoundOption[]
  kiosk_branding_json: KioskBrandingCopy
}

export type AdmissionsPresetKey =
  | 'GENERIC_NATIONAL'
  | 'KA_ENGG_DEGREE'
  | 'MH_CET_ENGG'
  | 'AP_TS_EAPCET'
  | 'PU_SCHOOL'

export const DEFAULT_COUNSELLING_ROUNDS: CounsellingRoundOption[] = [
  { id: 'ROUND_1', label: 'Counselling — Round 1' },
  { id: 'ROUND_2', label: 'Counselling — Round 2' },
  { id: 'ROUND_3_EXTENDED', label: 'Counselling — Round 3 / Extended' },
  { id: 'DIRECT', label: 'Direct / Management / Merit' },
  { id: 'WALK_IN', label: 'General Campus Walk-In' },
]

export const DEFAULT_KIOSK_BRANDING: KioskBrandingCopy = {
  estimator_title: 'Entrance Cutoff & Fee Estimator',
  estimator_disclaimer:
    'Cutoff bands are indicative references based on prior counselling rounds; actual allotment depends on official counselling authority. Year-1 fee estimates exclude optional hostel/transport.',
  green_lane_title: 'Seat Allotted (Counselling / Entrance / Merit)',
  standee_headline: 'ZERO-WAIT ADMISSIONS SELF-REGISTRATION',
  standee_subheadline: 'Scan QR to Check Cutoffs, Fees & Get Your Instant Counselling Token',
  rank_input_label: 'Entrance Exam Rank / Score',
}

export const ADMISSIONS_MASTER_PRESETS: Record<
  AdmissionsPresetKey,
  { name: string; description: string; config: InstitutionAdmissionsMasters }
> = {
  GENERIC_NATIONAL: {
    name: 'Generic National / Multi-State (JEE · CUET · GATE · CAT)',
    description: 'All-India entrance exams, standard GEN/EWS/OBC-NCL/SC/ST/TFW categories, and neutral kiosk copy.',
    config: {
      preset_applied: 'GENERIC_NATIONAL',
      entrance_exams_json: [
        { code: 'JEE_MAIN', label: 'JEE Main (UG Engineering)', quota_value: 'GOVT_QUOTA', fee_routes: ['JEE_MAIN', 'GOVT_QUOTA', 'MERIT'], entry_level: 'UG_PUC' },
        { code: 'CUET_UG', label: 'CUET UG (Degree / Honours)', quota_value: 'MERIT', fee_routes: ['CUET', 'MERIT'], entry_level: 'UG_PUC' },
        { code: 'GATE_PG', label: 'GATE / PG Entrance (M.Tech / PG)', quota_value: 'GOVT_QUOTA', fee_routes: ['GATE', 'GOVT_QUOTA', 'MERIT'], entry_level: 'PG_DEGREE' },
        { code: 'CAT_MAT', label: 'CAT / MAT / CMAT (MBA)', quota_value: 'MERIT', fee_routes: ['MERIT', 'MANAGEMENT'], entry_level: 'PG_DEGREE' },
        { code: 'LATERAL', label: 'Lateral Entry Entrance', quota_value: 'LATERAL', fee_routes: ['LATERAL', 'MERIT'], entry_level: 'UG_DIPLOMA' },
      ],
      seat_categories_json: [
        { code: 'GEN', label: 'General / Open Merit' },
        { code: 'EWS', label: 'EWS (Economically Weaker Section)' },
        { code: 'OBC_NCL', label: 'OBC (Non-Creamy Layer)' },
        { code: 'SC', label: 'SC (Scheduled Caste)' },
        { code: 'ST', label: 'ST (Scheduled Tribe)' },
        { code: 'TFW', label: 'TFW (Tuition Fee Waiver)', fee_route_override: 'SCHOLARSHIP' },
        { code: 'ALL', label: 'All Categories' },
      ],
      counselling_rounds_json: DEFAULT_COUNSELLING_ROUNDS,
      kiosk_branding_json: DEFAULT_KIOSK_BRANDING,
    },
  },
  KA_ENGG_DEGREE: {
    name: 'Karnataka Engineering & PG (KCET · COMEDK · PGCET · DCET)',
    description: 'KEA KCET, COMEDK UGET, Karnataka PGCET, DCET lateral, and GM/2AG/2BG/3AG/3BG/SCG/STG/SNQ categories.',
    config: {
      preset_applied: 'KA_ENGG_DEGREE',
      entrance_exams_json: [
        { code: 'KCET', label: 'KCET (UG Engineering)', quota_value: 'CET', fee_routes: ['KCET'], entry_level: 'UG_PUC' },
        { code: 'COMEDK', label: 'COMEDK UGET', quota_value: 'COMEDK', fee_routes: ['COMEDK'], entry_level: 'UG_PUC' },
        { code: 'PGCET', label: 'PGCET (MBA / MCA / M.Tech)', quota_value: 'PGCET', fee_routes: ['PGCET'], entry_level: 'PG_DEGREE' },
        { code: 'DCET', label: 'DCET (Lateral Entry)', quota_value: 'LATERAL', fee_routes: ['LATERAL', 'KCET'], entry_level: 'UG_DIPLOMA' },
      ],
      seat_categories_json: [
        { code: 'GM', label: 'GM (General Merit)' },
        { code: '2AG', label: '2A (Category 2AG)' },
        { code: '2BG', label: '2B (Category 2BG)' },
        { code: '3AG', label: '3A (Category 3AG)' },
        { code: '3BG', label: '3B (Category 3BG)' },
        { code: '1G', label: 'Cat-1 (1G)' },
        { code: 'SCG', label: 'SC (SCG)' },
        { code: 'STG', label: 'ST (STG)' },
        { code: 'SNQ', label: 'SNQ (Supernumerary Quota)', fee_route_override: 'SNQ' },
      ],
      counselling_rounds_json: [
        { id: 'ROUND_1', label: 'KEA / COMEDK — Round 1' },
        { id: 'ROUND_2', label: 'KEA / COMEDK — Round 2' },
        { id: 'ROUND_3_EXTENDED', label: 'KEA / COMEDK — Round 3 / Extended' },
        { id: 'DIRECT', label: 'Direct / Management / Merit' },
        { id: 'WALK_IN', label: 'General Campus Walk-In' },
      ],
      kiosk_branding_json: {
        estimator_title: 'KCET / COMEDK / PGCET Cutoff & Fee Estimator',
        estimator_disclaimer:
          'Cutoff bands are indicative references based on prior counselling rounds; actual allotment depends on KEA / COMEDK official counselling. Year-1 fee estimates exclude optional hostel/transport.',
        green_lane_title: 'Seat Allotted (KEA / COMEDK / PGCET / Merit)',
        standee_headline: 'ZERO-WAIT ADMISSIONS SELF-REGISTRATION',
        standee_subheadline: 'KCET / COMEDK / PGCET / Degree Admissions — Scan & Get Instant Token',
        rank_input_label: 'KCET / COMEDK / PGCET Rank',
      },
    },
  },
  MH_CET_ENGG: {
    name: 'Maharashtra CAP (MHT-CET · JEE · MAH-MBA/MCA)',
    description: 'Maharashtra CAP counselling exams, OPEN/OBC/EWS/SEBC/SC/ST/TFWS categories & CAP rounds.',
    config: {
      preset_applied: 'MH_CET_ENGG',
      entrance_exams_json: [
        { code: 'MHT_CET', label: 'MHT-CET (UG Engineering)', quota_value: 'GOVT_QUOTA', fee_routes: ['MHT_CET', 'GOVT_QUOTA'], entry_level: 'UG_PUC' },
        { code: 'JEE_MAIN', label: 'JEE Main (All-India Quota)', quota_value: 'MERIT', fee_routes: ['JEE_MAIN', 'MERIT'], entry_level: 'UG_PUC' },
        { code: 'MAH_PG', label: 'MAH-MBA / MCA / M.Tech CET', quota_value: 'GOVT_QUOTA', fee_routes: ['MAH_PG', 'GOVT_QUOTA'], entry_level: 'PG_DEGREE' },
        { code: 'DSE_CAP', label: 'Direct Second Year (DSE CAP)', quota_value: 'LATERAL', fee_routes: ['LATERAL', 'MHT_CET'], entry_level: 'UG_DIPLOMA' },
      ],
      seat_categories_json: [
        { code: 'OPEN', label: 'Open / General' },
        { code: 'OBC', label: 'OBC' },
        { code: 'EWS', label: 'EWS' },
        { code: 'SEBC', label: 'SEBC' },
        { code: 'SC', label: 'SC' },
        { code: 'ST', label: 'ST' },
        { code: 'TFWS', label: 'TFWS (Tuition Fee Waiver)', fee_route_override: 'SCHOLARSHIP' },
      ],
      counselling_rounds_json: [
        { id: 'ROUND_1', label: 'CAP — Round 1' },
        { id: 'ROUND_2', label: 'CAP — Round 2' },
        { id: 'ROUND_3_EXTENDED', label: 'CAP — Round 3 / Spot Round' },
        { id: 'DIRECT', label: 'Institute Level / Management' },
        { id: 'WALK_IN', label: 'General Campus Walk-In' },
      ],
      kiosk_branding_json: {
        ...DEFAULT_KIOSK_BRANDING,
        estimator_title: 'MHT-CET / JEE CAP Cutoff & Fee Estimator',
        standee_subheadline: 'MHT-CET / JEE / CAP Admissions — Scan & Get Instant Token',
      },
    },
  },
  AP_TS_EAPCET: {
    name: 'AP / Telangana (EAPCET · ICET · PGECET · ECET)',
    description: 'EAPCET, ICET, PGECET, ECET lateral entry, and OC/BC-A..E/SC/ST/EWS categories.',
    config: {
      preset_applied: 'AP_TS_EAPCET',
      entrance_exams_json: [
        { code: 'EAPCET', label: 'EAPCET / EAMCET (UG)', quota_value: 'GOVT_QUOTA', fee_routes: ['EAPCET', 'GOVT_QUOTA'], entry_level: 'UG_PUC' },
        { code: 'ICET', label: 'ICET (MBA / MCA)', quota_value: 'GOVT_QUOTA', fee_routes: ['ICET', 'GOVT_QUOTA'], entry_level: 'PG_DEGREE' },
        { code: 'PGECET', label: 'PGECET (M.Tech / M.Pharm)', quota_value: 'GOVT_QUOTA', fee_routes: ['PGECET', 'GOVT_QUOTA'], entry_level: 'PG_DEGREE' },
        { code: 'ECET', label: 'ECET (Lateral Entry)', quota_value: 'LATERAL', fee_routes: ['LATERAL', 'EAPCET'], entry_level: 'UG_DIPLOMA' },
      ],
      seat_categories_json: [
        { code: 'OC', label: 'OC (Open Category)' },
        { code: 'EWS', label: 'EWS' },
        { code: 'BC_A', label: 'BC-A' },
        { code: 'BC_B', label: 'BC-B' },
        { code: 'BC_D', label: 'BC-D' },
        { code: 'SC', label: 'SC' },
        { code: 'ST', label: 'ST' },
      ],
      counselling_rounds_json: [
        { id: 'ROUND_1', label: 'Convener Quota — Phase 1' },
        { id: 'ROUND_2', label: 'Convener Quota — Phase 2' },
        { id: 'ROUND_3_EXTENDED', label: 'Final / Spot Counselling' },
        { id: 'DIRECT', label: 'Category-B / Management' },
        { id: 'WALK_IN', label: 'General Campus Walk-In' },
      ],
      kiosk_branding_json: {
        ...DEFAULT_KIOSK_BRANDING,
        estimator_title: 'EAPCET / ICET / PGECET Cutoff & Fee Estimator',
        standee_subheadline: 'EAPCET / ICET / Category-B Admissions — Scan & Get Instant Token',
      },
    },
  },
  PU_SCHOOL: {
    name: 'PU College / K-12 / Junior College',
    description: 'Board merit / school entrance test, General/RTE/Sibling categories, and walk-in kiosk copy.',
    config: {
      preset_applied: 'PU_SCHOOL',
      entrance_exams_json: [
        { code: 'BOARD_MERIT', label: '10th / Board Merit Rank', quota_value: 'GENERAL', fee_routes: ['GENERAL', 'MERIT'], entry_level: 'UG_PUC' },
        { code: 'ENTRANCE_TEST', label: 'Institution Entrance Test', quota_value: 'GENERAL', fee_routes: ['GENERAL', 'MANAGEMENT'], entry_level: 'UG_PUC' },
        { code: 'RTE_GOVT', label: 'RTE / Government Quota', quota_value: 'RTE_GOVT', fee_routes: ['RTE_GOVT'], entry_level: 'UG_PUC' },
      ],
      seat_categories_json: [
        { code: 'GEN', label: 'General Merit' },
        { code: 'RTE', label: 'RTE / Govt Sponsored', fee_route_override: 'RTE_GOVT' },
        { code: 'SIBLING', label: 'Sibling / Staff Ward', fee_route_override: 'SIBLING' },
        { code: 'ALL', label: 'All Categories' },
      ],
      counselling_rounds_json: [
        { id: 'ROUND_1', label: 'Merit List — Round 1' },
        { id: 'ROUND_2', label: 'Merit List — Round 2' },
        { id: 'ROUND_3_EXTENDED', label: 'Waitlist / Late Intake' },
        { id: 'DIRECT', label: 'Direct Admission' },
        { id: 'WALK_IN', label: 'Campus Visit / Walk-In' },
      ],
      kiosk_branding_json: {
        estimator_title: 'Stream Eligibility & Annual Fee Estimator',
        estimator_disclaimer:
          'Eligibility bands are indicative based on prior intake cutoffs. Annual fee estimates exclude optional transport/hostel.',
        green_lane_title: 'Admission Confirmed / Merit List Selected',
        standee_headline: 'ADMISSIONS OPEN — SELF-REGISTRATION',
        standee_subheadline: 'Scan QR for Stream Fees, Campus Tour & Instant Counselling Token',
        rank_input_label: 'Board Percentage / Entrance Rank',
      },
    },
  },
}

export function normalizeAdmissionCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function resolveInstitutionAdmissionsMasters(
  raw: Partial<InstitutionAdmissionsMasters> | null | undefined
): InstitutionAdmissionsMasters {
  const fallback = ADMISSIONS_MASTER_PRESETS.GENERIC_NATIONAL.config
  if (!raw) return fallback
  return {
    institution_id: raw.institution_id,
    preset_applied: raw.preset_applied?.trim() || 'CUSTOM',
    entrance_exams_json:
      Array.isArray(raw.entrance_exams_json) && raw.entrance_exams_json.length > 0
        ? raw.entrance_exams_json
        : fallback.entrance_exams_json,
    seat_categories_json:
      Array.isArray(raw.seat_categories_json) && raw.seat_categories_json.length > 0
        ? raw.seat_categories_json
        : fallback.seat_categories_json,
    counselling_rounds_json:
      Array.isArray(raw.counselling_rounds_json) && raw.counselling_rounds_json.length > 0
        ? raw.counselling_rounds_json
        : fallback.counselling_rounds_json,
    kiosk_branding_json: {
      ...DEFAULT_KIOSK_BRANDING,
      ...(raw.kiosk_branding_json ?? {}),
    },
  }
}
