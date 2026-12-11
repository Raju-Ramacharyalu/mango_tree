import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, X } from 'lucide-react'
import type { HrGroupScope, StaffCategory } from './types'
import { DESIGNATION_OPTIONS, HR_SOURCE_CHANNELS } from './helpers'

export interface CreateCandidateFormPayload {
  targetInstitutionId: string
  academicUnitId: string
  vacancyId: string
  staffCategory: StaffCategory
  designationApplied: string
  fullName: string
  phone: string
  email: string
  qualification: string
  specialization: string
  experienceYears: string
  currentOrganization: string
  expectedCtc: string
  noticePeriodDays: string
  sourceChannel: string
  interviewDate: string
  remarks: string
}

interface Props {
  scope: HrGroupScope
  defaultInstitutionId: string
  defaultVacancyId?: string
  isSubmitting: boolean
  errorMsg: string | null
  onClose: () => void
  onSubmit: (payload: CreateCandidateFormPayload) => void
}

export function NewCandidateModal({
  scope,
  defaultInstitutionId,
  defaultVacancyId = '',
  isSubmitting,
  errorMsg,
  onClose,
  onSubmit,
}: Props) {
  const initialVac = scope.vacancies.find((v) => v.id === defaultVacancyId) ?? null
  const [targetInstitutionId, setTargetInstitutionId] = useState(
    initialVac?.institution_id || defaultInstitutionId || scope.institutions[0]?.id || ''
  )
  const [vacancyId, setVacancyId] = useState(initialVac?.id ?? '')
  const [academicUnitId, setAcademicUnitId] = useState(initialVac?.academic_unit_id ?? '')
  const [staffCategory, setStaffCategory] = useState<StaffCategory>('TEACHING')
  const [designationApplied, setDesignationApplied] = useState(initialVac?.designation ?? 'Assistant Professor')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [qualification, setQualification] = useState('M.Tech / Ph.D')
  const [specialization, setSpecialization] = useState(initialVac?.specialization ?? '')
  const [experienceYears, setExperienceYears] = useState('2')
  const [currentOrganization, setCurrentOrganization] = useState('')
  const [expectedCtc, setExpectedCtc] = useState('')
  const [noticePeriodDays, setNoticePeriodDays] = useState('30')
  const [sourceChannel, setSourceChannel] = useState('WALK_IN')
  const [interviewDate, setInterviewDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [remarks, setRemarks] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const instUnits = useMemo(
    () => scope.units.filter((u) => u.institution_id === targetInstitutionId),
    [scope.units, targetInstitutionId]
  )
  const instVacancies = useMemo(
    () => scope.vacancies.filter((v) => v.institution_id === targetInstitutionId),
    [scope.vacancies, targetInstitutionId]
  )

  useEffect(() => {
    if (academicUnitId && !instUnits.some((u) => u.id === academicUnitId)) {
      setAcademicUnitId('')
    }
    if (vacancyId && !instVacancies.some((v) => v.id === vacancyId)) {
      setVacancyId('')
    }
  }, [instUnits, instVacancies, academicUnitId, vacancyId])

  const handleSelectVacancy = (id: string) => {
    setVacancyId(id)
    const vac = instVacancies.find((v) => v.id === id)
    if (vac) {
      setAcademicUnitId(vac.academic_unit_id)
      setDesignationApplied(vac.designation)
      if (vac.specialization) setSpecialization(vac.specialization)
      if (vac.designation.toLowerCase().includes('lab') || vac.designation.toLowerCase().includes('technical')) {
        setStaffCategory('TECHNICAL_LAB')
      } else {
        setStaffCategory('TEACHING')
      }
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!targetInstitutionId) {
      setLocalError('Select the target college.')
      return
    }
    if (!fullName.trim() || !phone.trim()) {
      setLocalError('Candidate name and mobile number are required.')
      return
    }
    setLocalError(null)
    onSubmit({
      targetInstitutionId,
      academicUnitId,
      vacancyId,
      staffCategory,
      designationApplied: designationApplied.trim() || 'Assistant Professor',
      fullName: fullName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      qualification: qualification.trim(),
      specialization: specialization.trim(),
      experienceYears,
      currentOrganization: currentOrganization.trim(),
      expectedCtc,
      noticePeriodDays,
      sourceChannel,
      interviewDate,
      remarks: remarks.trim(),
    })
  }

  const displayError = localError || errorMsg

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl bg-white shadow-xl border border-slate-200 p-5 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Log Candidate — Faculty / Staff Recruitment</h3>
            <p className="text-xs text-slate-500">
              Record walk-in or referred candidates for your institution or sibling campuses and link them to open cadre gaps.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        {displayError && (
          <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {displayError}
          </div>
        )}

        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5">
          <p className="font-bold text-indigo-950">1. College, Department &amp; Vacancy Mapping</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Target College *</label>
              <select
                value={targetInstitutionId}
                onChange={(e) => setTargetInstitutionId(e.target.value)}
                className="w-full rounded border border-indigo-300 bg-white px-2 py-1.5 font-semibold"
              >
                {scope.institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.code} — {inst.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Link Open Cadre Vacancy (Optional)</label>
              <select
                value={vacancyId}
                onChange={(e) => handleSelectVacancy(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">General / Unlinked Opening</option>
                {instVacancies.map((v) => {
                  const u = instUnits.find((x) => x.id === v.academic_unit_id)
                  return (
                    <option key={v.id} value={v.id}>
                      [{u?.code ?? 'Dept'}] {v.designation} — {v.specialization} ({v.positions_count} pos · {v.status})
                    </option>
                  )
                })}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Department / Unit</label>
              <select
                value={academicUnitId}
                onChange={(e) => setAcademicUnitId(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Admin / General</option>
                {instUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Staff Category</label>
              <select
                value={staffCategory}
                onChange={(e) => setStaffCategory(e.target.value as StaffCategory)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="TEACHING">Teaching Faculty</option>
                <option value="TECHNICAL_LAB">Technical / Lab Staff</option>
                <option value="NON_TEACHING_ADMIN">Non-Teaching / Admin / Front Office</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Role / Designation *</label>
              <select
                value={designationApplied}
                onChange={(e) => setDesignationApplied(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                {DESIGNATION_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Candidate Full Name *</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Dr. / Prof. / Mr. / Ms."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Mobile *</label>
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit phone"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="candidate@email.com"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Highest Qualification</label>
            <input
              value={qualification}
              onChange={(e) => setQualification(e.target.value)}
              placeholder="e.g. Ph.D, M.Tech, M.Sc, MBA"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Specialization / Subject</label>
            <input
              value={specialization}
              onChange={(e) => setSpecialization(e.target.value)}
              placeholder="e.g. VLSI, Data Science, Commerce"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Exp (Yrs)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Notice (Days)</label>
              <input
                type="number"
                min={0}
                value={noticePeriodDays}
                onChange={(e) => setNoticePeriodDays(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Current Institution / Employer</label>
            <input
              value={currentOrganization}
              onChange={(e) => setCurrentOrganization(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Expected Monthly Salary (₹)</label>
            <input
              type="number"
              min={0}
              value={expectedCtc}
              onChange={(e) => setExpectedCtc(e.target.value)}
              placeholder="Optional"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Source</label>
              <select
                value={sourceChannel}
                onChange={(e) => setSourceChannel(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-1.5"
              >
                {HR_SOURCE_CHANNELS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Interview Date</label>
              <input
                type="date"
                value={interviewDate}
                onChange={(e) => setInterviewDate(e.target.value)}
                className="w-full rounded border border-slate-300 px-1.5 py-1.5"
              />
            </div>
          </div>
          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">Initial Notes</label>
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Subjects handled, availability for demo lecture, references..."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isSubmitting ? 'Saving Candidate...' : 'Add to Recruitment Pipeline'}
          </button>
        </div>
      </form>
    </div>
  )
}
