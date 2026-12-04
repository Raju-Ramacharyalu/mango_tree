import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, X } from 'lucide-react'
import type {
  AdmissionEntryType,
  AdmissionFeeHead,
  AdmissionPaymentMode,
  AdmissionsGroupScope,
} from './types'
import { getQuotasForInstitution, SOURCE_CHANNELS } from './helpers'
import { getQuotaLabel, normalizeAdmittingPrograms } from './programDisplay'

export interface CreateApplicationFormPayload {
  targetInstitutionId: string
  academicYear: string
  fullName: string
  phone: string
  email: string
  dob: string
  gender: string
  parentName: string
  parentPhone: string
  city: string
  sourceChannel: string
  counselorName: string
  targetProgramId: string
  targetProgramCode: string
  entryType: AdmissionEntryType
  admissionQuota: string
  qualifyingExam: string
  qualifyingPercentage: string
  entranceRank: string
  routedToRole: string
  prospectusFeeAmount: string
  applicationFeeAmount: string
  initialPaymentAmount: string
  initialPaymentHead: AdmissionFeeHead
  initialPaymentMode: AdmissionPaymentMode
  initialPaymentRef: string
  remarks: string
}

interface Props {
  scope: AdmissionsGroupScope
  defaultInstitutionId: string
  defaultAcademicYear: string
  defaultCounselorName: string
  isSubmitting: boolean
  errorMsg: string | null
  onClose: () => void
  onSubmit: (payload: CreateApplicationFormPayload) => void
}

export function NewEnquiryModal({
  scope,
  defaultInstitutionId,
  defaultAcademicYear,
  defaultCounselorName,
  isSubmitting,
  errorMsg,
  onClose,
  onSubmit,
}: Props) {
  const [targetInstitutionId, setTargetInstitutionId] = useState(
    defaultInstitutionId || scope.institutions[0]?.id || ''
  )
  const [academicYear, setAcademicYear] = useState(defaultAcademicYear)
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [dob, setDob] = useState('')
  const [gender, setGender] = useState('MALE')
  const [parentName, setParentName] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [city, setCity] = useState('Bengaluru')
  const [sourceChannel, setSourceChannel] = useState('WALK_IN')
  const [counselorName, setCounselorName] = useState(defaultCounselorName)
  const [targetProgramId, setTargetProgramId] = useState('')
  const [entryType, setEntryType] = useState<AdmissionEntryType>('REGULAR')
  const [admissionQuota, setAdmissionQuota] = useState('MANAGEMENT')
  const [qualifyingExam, setQualifyingExam] = useState('12th / II PUC')
  const [qualifyingPercentage, setQualifyingPercentage] = useState('')
  const [entranceRank, setEntranceRank] = useState('')
  const [routedToRole, setRoutedToRole] = useState('ADMISSIONS_HEAD')
  const [prospectusFeeAmount, setProspectusFeeAmount] = useState('500')
  const [applicationFeeAmount, setApplicationFeeAmount] = useState('500')
  const [initialPaymentAmount, setInitialPaymentAmount] = useState('')
  const [initialPaymentHead, setInitialPaymentHead] = useState<AdmissionFeeHead>('PROSPECTUS')
  const [initialPaymentMode, setInitialPaymentMode] = useState<AdmissionPaymentMode>('UPI')
  const [initialPaymentRef, setInitialPaymentRef] = useState('')
  const [remarks, setRemarks] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const selectedInst = useMemo(
    () => scope.institutions.find((i) => i.id === targetInstitutionId) ?? scope.institutions[0] ?? null,
    [scope.institutions, targetInstitutionId]
  )

  const instPrograms = useMemo(
    () => normalizeAdmittingPrograms(scope.programs.filter((p) => p.institution_id === targetInstitutionId)),
    [scope.programs, targetInstitutionId]
  )

  const quotaOptions = useMemo(() => getQuotasForInstitution(selectedInst), [selectedInst])

  useEffect(() => {
    if (!instPrograms.some((p) => p.id === targetProgramId)) {
      setTargetProgramId(instPrograms[0]?.id ?? '')
    }
  }, [instPrograms, targetProgramId])

  useEffect(() => {
    if (!quotaOptions.includes(admissionQuota)) {
      setAdmissionQuota(quotaOptions[0] ?? 'MANAGEMENT')
    }
  }, [quotaOptions, admissionQuota])

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault()
    if (!targetInstitutionId) {
      setLocalError('Choose the target college (e.g. AMCEC or BU Degree College).')
      return
    }
    if (!fullName.trim() || !phone.trim()) {
      setLocalError('Applicant full name and mobile number are required.')
      return
    }
    setLocalError(null)
    const prog = instPrograms.find((p) => p.id === targetProgramId)
    onSubmit({
      targetInstitutionId,
      academicYear,
      fullName: fullName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      dob,
      gender,
      parentName: parentName.trim(),
      parentPhone: parentPhone.trim(),
      city: city.trim(),
      sourceChannel,
      counselorName: counselorName.trim(),
      targetProgramId,
      targetProgramCode: prog?.code ?? '',
      entryType,
      admissionQuota,
      qualifyingExam: qualifyingExam.trim(),
      qualifyingPercentage,
      entranceRank: entranceRank.trim(),
      routedToRole,
      prospectusFeeAmount,
      applicationFeeAmount,
      initialPaymentAmount,
      initialPaymentHead,
      initialPaymentMode,
      initialPaymentRef: initialPaymentRef.trim(),
      remarks: remarks.trim(),
    })
  }

  const displayError = localError || errorMsg

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <form
        onSubmit={handleConfirm}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl bg-white shadow-xl border border-slate-200 p-5 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">New Student Enquiry / Application Intake</h3>
            <p className="text-xs text-slate-500">
              Route applicant to the target college in your group, issue prospectus/application fee, and track approval.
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
          <p className="font-bold text-indigo-950">1. College &amp; Program Routing</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Target College / Institution *</label>
              <select
                value={targetInstitutionId}
                onChange={(e) => setTargetInstitutionId(e.target.value)}
                className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold"
              >
                {scope.institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.code} — {inst.name}
                    {inst.university_affiliation ? ` (${inst.university_affiliation})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Admission Year *</label>
              <input
                type="text"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Interested Program</label>
              <select
                value={targetProgramId}
                onChange={(e) => setTargetProgramId(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Undecided / General</option>
                {instPrograms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName} ({p.shortTag} · {p.level})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Admission Quota</label>
              <select
                value={admissionQuota}
                onChange={(e) => setAdmissionQuota(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                {quotaOptions.map((q) => (
                  <option key={q} value={q}>
                    {getQuotaLabel(q)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Entry Type &amp; Route Approval To</label>
              <div className="flex gap-1">
                <select
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as AdmissionEntryType)}
                  className="w-1/2 rounded border border-slate-300 bg-white px-1.5 py-1.5"
                >
                  <option value="REGULAR">Regular</option>
                  <option value="LATERAL">Lateral</option>
                  <option value="PG">PG</option>
                  <option value="TRANSFER">Transfer</option>
                </select>
                <select
                  value={routedToRole}
                  onChange={(e) => setRoutedToRole(e.target.value)}
                  className="w-1/2 rounded border border-slate-300 bg-white px-1.5 py-1.5"
                >
                  <option value="ADMISSIONS_HEAD">Adm. Head</option>
                  <option value="PRINCIPAL_DIRECTOR">Principal</option>
                  <option value="MANAGEMENT_EXEC">Management</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Applicant Full Name *</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="As per 10th / SSLC marks card"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Mobile Number *</label>
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@email.com"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Parent / Guardian Name</label>
            <input
              value={parentName}
              onChange={(e) => setParentName(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Parent Phone</label>
            <input
              value={parentPhone}
              onChange={(e) => setParentPhone(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">DOB</label>
              <input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Gender</label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Qualifying Exam &amp; %</label>
            <div className="flex gap-1">
              <input
                value={qualifyingExam}
                onChange={(e) => setQualifyingExam(e.target.value)}
                placeholder="12th / PUC"
                className="w-2/3 rounded border border-slate-300 px-2 py-1.5"
              />
              <input
                type="number"
                step="0.01"
                min={0}
                max={100}
                value={qualifyingPercentage}
                onChange={(e) => setQualifyingPercentage(e.target.value)}
                placeholder="%"
                className="w-1/3 rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Entrance Rank (CET/COMEDK/PGCET)</label>
            <input
              value={entranceRank}
              onChange={(e) => setEntranceRank(e.target.value)}
              placeholder="Optional rank"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Source &amp; Counselor</label>
            <div className="flex gap-1">
              <select
                value={sourceChannel}
                onChange={(e) => setSourceChannel(e.target.value)}
                className="w-1/2 rounded border border-slate-300 bg-white px-1.5 py-1.5"
              >
                {SOURCE_CHANNELS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                value={counselorName}
                onChange={(e) => setCounselorName(e.target.value)}
                placeholder="Counselor"
                className="w-1/2 rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">City</label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Counselor Remarks</label>
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Hostel/transport interest, scholarship note, follow-up date..."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
          <p className="font-bold text-slate-800">2. Prospectus / Application Fee (Optional Immediate Collection)</p>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Prospectus Fee (₹)</label>
              <input
                type="number"
                min={0}
                value={prospectusFeeAmount}
                onChange={(e) => setProspectusFeeAmount(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Application Fee (₹)</label>
              <input
                type="number"
                min={0}
                value={applicationFeeAmount}
                onChange={(e) => setApplicationFeeAmount(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-emerald-700 mb-1">Collect Now (₹)</label>
              <input
                type="number"
                min={0}
                value={initialPaymentAmount}
                onChange={(e) => setInitialPaymentAmount(e.target.value)}
                placeholder="0 = Enquiry only"
                className="w-full rounded border border-emerald-300 bg-white px-2 py-1 font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Fee Head</label>
              <select
                value={initialPaymentHead}
                onChange={(e) => setInitialPaymentHead(e.target.value as AdmissionFeeHead)}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-1"
              >
                <option value="PROSPECTUS">Prospectus</option>
                <option value="APPLICATION">Application</option>
                <option value="REGISTRATION">Registration</option>
                <option value="SEAT_BLOCKING">Seat Blocking</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Mode</label>
              <select
                value={initialPaymentMode}
                onChange={(e) => setInitialPaymentMode(e.target.value as AdmissionPaymentMode)}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-1"
              >
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="NEFT_RTGS">NEFT/RTGS</option>
                <option value="DD_CHEQUE">DD/Cheque</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">UTR / Ref</label>
              <input
                value={initialPaymentRef}
                onChange={(e) => setInitialPaymentRef(e.target.value)}
                placeholder="Optional ref"
                className="w-full rounded border border-slate-300 bg-white px-2 py-1"
              />
            </div>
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
            {isSubmitting ? 'Saving Application...' : 'Save Enquiry / Application'}
          </button>
        </div>
      </form>
    </div>
  )
}
