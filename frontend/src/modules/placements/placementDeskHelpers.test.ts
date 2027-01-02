import { describe, expect, it } from 'vitest'
import {
  buildNaacCriterion5Csv,
  buildNextDriveCode,
  buildRecruiterShortlistUrl,
  rankCohortForDrive,
  summarizePlacementOutcomes,
  type CohortStudentCopoRow,
  type PlacementApplicationRecord,
  type PlacementDriveRecord,
} from './placementDeskHelpers'

const sampleCohort: CohortStudentCopoRow[] = [
  {
    student_id: 's1',
    registration_number: '1AM23CS001',
    full_name: 'Aarav Sharma',
    email: 'aarav@amc.edu',
    phone: null,
    photo_url: null,
    program_code: 'CS',
    program_name: 'CSE',
    current_sem: 7,
    section_name: 'A',
    cgpa: 8.8,
    passed_courses: 36,
    active_backlogs: 0,
    po_scores: { PO2: 88, PO3: 90, PO5: 92 },
    headline: 'Full-Stack Builder',
    career_track: 'SOFTWARE',
    skills: ['Python', 'React', 'PostgreSQL'],
    github_url: 'https://github.com/aarav',
    linkedin_url: null,
    portfolio_url: null,
    open_to_internships: true,
    open_to_placements: true,
    total_achievements: 3,
    verified_achievements: 2,
    verified_projects: 2,
    verified_internships: 0,
    verified_certs: 0,
  },
  {
    student_id: 's2',
    registration_number: '1AM23CS002',
    full_name: 'Diya Nair',
    email: 'diya@amc.edu',
    phone: null,
    photo_url: null,
    program_code: 'CS',
    program_name: 'CSE',
    current_sem: 7,
    section_name: 'A',
    cgpa: 6.1,
    passed_courses: 32,
    active_backlogs: 1,
    po_scores: { PO2: 64, PO3: 62, PO5: 60 },
    headline: null,
    career_track: 'UNDECIDED',
    skills: ['Java'],
    github_url: null,
    linkedin_url: null,
    portfolio_url: null,
    open_to_internships: true,
    open_to_placements: true,
    total_achievements: 0,
    verified_achievements: 0,
    verified_projects: 0,
    verified_internships: 0,
    verified_certs: 0,
  },
  {
    student_id: 's3',
    registration_number: '1AM23ME001',
    full_name: 'Rohan Rao',
    email: null,
    phone: null,
    photo_url: null,
    program_code: 'ME',
    program_name: 'Mechanical',
    current_sem: 7,
    section_name: 'A',
    cgpa: 8.5,
    passed_courses: 36,
    active_backlogs: 0,
    po_scores: { PO1: 86, PO3: 84 },
    headline: null,
    career_track: 'CORE_ENGINEERING',
    skills: ['CAD'],
    github_url: null,
    linkedin_url: null,
    portfolio_url: null,
    open_to_internships: true,
    open_to_placements: true,
    total_achievements: 1,
    verified_achievements: 1,
    verified_projects: 1,
    verified_internships: 0,
    verified_certs: 0,
  },
]

const sampleDrive: PlacementDriveRecord = {
  id: 'd1',
  institution_id: 'inst1',
  drive_code: 'DRV-27-001',
  academic_year: '2026-27',
  company_name: 'Bosch Global Software',
  role_title: 'Associate Software Engineer',
  drive_type: 'FULL_TIME',
  ctc_lpa: 8.5,
  stipend_monthly: null,
  location: 'Bengaluru',
  eligible_branches: ['CS', 'EC'],
  eligible_semesters: [7, 8],
  min_cgpa: 7.0,
  max_active_backlogs: 0,
  target_outcomes: ['PO2', 'PO3', 'PO5'],
  required_skills: ['Python', 'React'],
  min_verified_projects: 1,
  drive_date: '2027-02-10',
  registration_deadline: '2027-02-05',
  status: 'OPEN',
  recruiter_share_token: 'abcdef1234567890abcdef',
  share_enabled: true,
  description: null,
  created_at: '2027-01-02',
}

describe('placementDeskHelpers', () => {
  it('generates sequential drive codes and clean recruiter share URLs', () => {
    expect(buildNextDriveCode(['DRV-27-001', 'DRV-27-004'], '27')).toBe('DRV-27-005')
    expect(buildRecruiterShortlistUrl('https://campus.app/', 'tok123')).toBe(
      'https://campus.app/recruiter-shortlist?token=tok123'
    )
  })

  it('filters by branch/semester and ranks eligible CO-PO matches ahead of ineligible rows', () => {
    const ranked = rankCohortForDrive(sampleCohort, sampleDrive)
    expect(ranked).toHaveLength(2)
    expect(ranked[0].student.registration_number).toBe('1AM23CS001')
    expect(ranked[0].isEligible).toBe(true)
    expect(ranked[0].fitScore).toBeGreaterThan(85)
    expect(ranked[1].student.registration_number).toBe('1AM23CS002')
    expect(ranked[1].isEligible).toBe(false)
  })

  it('summarizes NAAC Criterion 5 placement KPIs and builds BOM-prefixed CSV', () => {
    const apps: PlacementApplicationRecord[] = [
      {
        id: 'a1',
        institution_id: 'inst1',
        drive_id: 'd1',
        student_id: 's1',
        stage: 'OFFERED',
        fit_score_snapshot: 91.5,
        offered_ctc_lpa: 9.0,
        offer_letter_ref: 'BGSW/2027/01',
        remarks: null,
        applied_at: '2027-01-02T10:00:00Z',
      },
    ]
    const drivesMap = new Map([[sampleDrive.id, sampleDrive]])
    const stuMap = new Map(sampleCohort.map((s) => [s.student_id, s]))

    const kpi = summarizePlacementOutcomes(apps, drivesMap)
    expect(kpi).toEqual({
      totalApplications: 1,
      shortlistedCount: 1,
      offersCount: 1,
      uniquePlacedStudents: 1,
      highestCtcLpa: 9,
      avgCtcLpa: 9,
    })

    const csv = buildNaacCriterion5Csv(apps, drivesMap, stuMap)
    expect(csv.startsWith('\uFEFFAcademic_Year,Drive_Code,Company_Name,')).toBe(true)
    expect(csv).toContain('"Bosch Global Software","Associate Software Engineer","FULL_TIME","1AM23CS001"')
  })
})
