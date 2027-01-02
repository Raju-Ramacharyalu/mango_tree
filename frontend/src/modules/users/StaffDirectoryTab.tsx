import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  Camera,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Layers,
  PenLine,
  Pencil,
  Plus,
  Power,
  Printer,
  RefreshCw,
  Search,
  Upload,
  User,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { useInstitutionPolicy } from '@/services/institutionPolicy'
import { PRIVATE_ASSETS_BUCKET, signPrivateAssets } from '@/modules/exams/printBranding'
import type { StaffProfileRecord } from '@/types/users'
import {
  STAFF_CATEGORY_OPTIONS,
  buildStaffPinCsv,
  formatStaffPortalReadiness,
  generateFourDigitPin,
  normalizeStaffCategory,
  parseBulkStaffCsvRows,
  sanitizeStaffPinInput,
  type StaffCategoryCode,
} from './staffPinHelpers'
import {
  groupStaffIdCards,
  paginateStaffIdCardsForA4,
  printStaffIdCardsGrid,
  type StaffIdCardPayload,
} from './staffIdCardEngine'

interface StaffDirectoryTabProps {
  institutionId: string
  canManage: boolean
}

export function StaffDirectoryTab({ institutionId, canManage }: StaffDirectoryTabProps) {
  const queryClient = useQueryClient()
  const activeAcademicYear = useAppStore((s) => s.activeAcademicYear)
  const { data: instPolicy } = useInstitutionPolicy(institutionId)
  const csvInputRef = useRef<HTMLInputElement | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)

  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState('ALL')
  const [catFilter, setCatFilter] = useState<'ALL' | StaffCategoryCode>('ALL')
  const [revealAllPins, setRevealAllPins] = useState(false)
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({})
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)

  // Staff ID Card Print Studio state
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [idModalOpen, setIdModalOpen] = useState(false)
  const [idSplitByGroup, setIdSplitByGroup] = useState(true)
  const [idIncludeSig, setIdIncludeSig] = useState(true)
  const [idSigLabel, setIdSigLabel] = useState('Principal')
  const [idFooterDomain, setIdFooterDomain] = useState('')
  const [idValidity, setIdValidity] = useState(() => (activeAcademicYear ? `AY ${activeAcademicYear}` : ''))
  const [isPrintingIds, setIsPrintingIds] = useState(false)

  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<StaffProfileRecord | null>(null)
  const [employeeCode, setEmployeeCode] = useState('')
  const [fullName, setFullName] = useState('')
  const [staffCategory, setStaffCategory] = useState<StaffCategoryCode>('TEACHING')
  const [designation, setDesignation] = useState('Assistant Professor')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [deptLabel, setDeptLabel] = useState('')
  const [branchLabel, setBranchLabel] = useState('')
  const [staffPin, setStaffPin] = useState('')
  const [isEvaluator, setIsEvaluator] = useState(false)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [existingPhotoPath, setExistingPhotoPath] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (instPolicy?.website_domain && !idFooterDomain) {
      setIdFooterDomain(instPolicy.website_domain)
    }
  }, [instPolicy?.website_domain, idFooterDomain])

  const { data: staff = [], isLoading } = useQuery({
    queryKey: ['staff-profiles', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('staff_profiles')
        .select('*')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .order('full_name')
      if (error) throw error
      return (data ?? []) as StaffProfileRecord[]
    },
  })

  useEffect(() => {
    const paths = staff.map((s) => s.photo_url).filter((p): p is string => Boolean(p && p.trim()))
    if (paths.length === 0) {
      setPhotoUrls({})
      return
    }
    let cancelled = false
    signPrivateAssets(paths, 600).then((map) => {
      if (cancelled) return
      const next: Record<string, string> = {}
      for (const s of staff) {
        if (s.photo_url && map.has(s.photo_url.trim())) {
          next[s.id] = map.get(s.photo_url.trim())!
        }
      }
      setPhotoUrls(next)
    })
    return () => {
      cancelled = true
    }
  }, [staff])

  const invalidateStaffCaches = () => {
    queryClient.invalidateQueries({ queryKey: ['staff-profiles', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['faculty_staff_directory', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['faculty_staff_360_profile', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['principal_office_brief', institutionId] })
  }

  const branchOptions = useMemo(() => {
    const set = new Set<string>()
    for (const s of staff) {
      const key = (s.branch_label || s.department_label || '').trim().toUpperCase()
      if (key) set.add(key)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [staff])

  const categoryCounts = useMemo(() => {
    const counts: Record<StaffCategoryCode, number> = {
      TEACHING: 0,
      TECHNICAL_LAB: 0,
      ADMINISTRATIVE: 0,
      NON_TEACHING: 0,
    }
    for (const s of staff) {
      if (!s.is_active) continue
      const c = normalizeStaffCategory(s.staff_category, s.designation)
      counts[c] += 1
    }
    return counts
  }, [staff])

  const missingPinCount = useMemo(
    () => staff.filter((s) => s.is_active && !(s.staff_pin ?? '').trim()).length,
    [staff]
  )

  const openCreate = () => {
    setEditing(null)
    setFormError(null)
    setEmployeeCode('')
    setFullName('')
    setStaffCategory('TEACHING')
    setDesignation('Assistant Professor')
    setEmail('')
    setPhone('')
    setDeptLabel('')
    setBranchLabel('')
    setStaffPin(generateFourDigitPin())
    setIsEvaluator(false)
    setPhotoFile(null)
    setPhotoPreview(null)
    setExistingPhotoPath(null)
    setModalOpen(true)
  }

  const openEdit = (row: StaffProfileRecord) => {
    setEditing(row)
    setFormError(null)
    setEmployeeCode(row.employee_code)
    setFullName(row.full_name)
    setStaffCategory(normalizeStaffCategory(row.staff_category, row.designation))
    setDesignation(row.designation)
    setEmail(row.email ?? '')
    setPhone(row.phone ?? '')
    setDeptLabel(row.department_label ?? '')
    setBranchLabel(row.branch_label ?? '')
    setStaffPin((row.staff_pin ?? '').trim())
    setIsEvaluator(row.is_evaluator)
    setPhotoFile(null)
    setExistingPhotoPath(row.photo_url ?? null)
    setPhotoPreview(photoUrls[row.id] ?? null)
    setModalOpen(true)
  }

  const handlePhotoPick = (file: File) => {
    if (file.size > 3 * 1024 * 1024) {
      setFormError('Staff photo must be under 3 MB (JPG, PNG, or WebP).')
      return
    }
    setFormError(null)
    setPhotoFile(file)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoPreview(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      setFormError(null)
      const cleanCode = employeeCode.trim().toUpperCase()
      if (!cleanCode || !fullName.trim() || !designation.trim()) {
        throw new Error('Employee code, full name, and designation are required.')
      }
      const cleanPin = sanitizeStaffPinInput(staffPin)
      if (cleanPin && cleanPin.length < 4) {
        throw new Error('Portal / Vault PIN must be at least 4 digits (or leave blank).')
      }

      let finalPhotoPath = existingPhotoPath
      if (photoFile) {
        const ext = (photoFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
        const safeStem = cleanCode.replace(/[^A-Z0-9_-]/g, '')
        const storagePath = `${institutionId}/staff/${safeStem}.${ext}`
        const { error: upErr } = await supabase.storage
          .from(PRIVATE_ASSETS_BUCKET)
          .upload(storagePath, photoFile, { upsert: true, contentType: photoFile.type || 'image/jpeg' })
        if (upErr) throw new Error(`Photo upload failed: ${upErr.message}`)
        finalPhotoPath = storagePath
      }

      const payload = {
        institution_id: institutionId,
        employee_code: cleanCode,
        full_name: fullName.trim(),
        staff_category: staffCategory,
        designation: designation.trim(),
        email: email.trim().toLowerCase() || null,
        phone: phone.trim() || null,
        department_label: deptLabel.trim().toUpperCase() || null,
        branch_label: branchLabel.trim().toUpperCase() || null,
        staff_pin: cleanPin || null,
        photo_url: finalPhotoPath,
        is_evaluator: isEvaluator,
      }
      if (editing) {
        const { error } = await supabase.from('staff_profiles').update(payload).eq('id', editing.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('staff_profiles').insert(payload)
        if (error) throw error
      }
    },
    onSuccess: () => {
      invalidateStaffCaches()
      setModalOpen(false)
      setNotice('Staff profile & photo saved.')
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Failed to save staff profile'),
  })

  const regeneratePinMutation = useMutation({
    mutationFn: async (row: StaffProfileRecord) => {
      const nextPin = generateFourDigitPin()
      const { error } = await supabase
        .from('staff_profiles')
        .update({ staff_pin: nextPin })
        .eq('id', row.id)
        .eq('institution_id', institutionId)
      if (error) throw error
      return { row, nextPin }
    },
    onSuccess: ({ row, nextPin }) => {
      invalidateStaffCaches()
      setRevealedIds((prev) => ({ ...prev, [row.id]: true }))
      setNotice(`Issued new 4-digit PIN (${nextPin}) for ${row.employee_code} — ${row.full_name}.`)
    },
  })

  const generateMissingPinsMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('generate_missing_staff_pins', {
        p_institution_id: institutionId,
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: (count) => {
      invalidateStaffCaches()
      setNotice(
        count > 0
          ? `Generated 4-digit Portal / Vault PINs for ${count} staff profile(s).`
          : 'All active staff profiles already have a 4-digit PIN.'
      )
    },
  })

  const toggleActiveMutation = useMutation({
    mutationFn: async (row: StaffProfileRecord) => {
      const { error } = await supabase
        .from('staff_profiles')
        .update({ is_active: !row.is_active })
        .eq('id', row.id)
      if (error) throw error
    },
    onSuccess: () => invalidateStaffCaches(),
  })

  const handleDownloadBulkTemplate = () => {
    const csv =
      '\uFEFFemployee_code,full_name,staff_category,designation,department_label,branch_label,email,phone,is_evaluator\r\n' +
      'OFF001,Ramesh Kumar,ADMINISTRATIVE,Office Superintendent,PRINCIPAL OFFICE,ADMIN,office@institution.edu,9845000001,No\r\n' +
      'LAB001,Kavitha S,TECHNICAL_LAB,Lab Instructor,COMPUTER SCIENCE,CS,kavitha.lab@institution.edu,9845000002,No\r\n' +
      'SUP001,Manjunath R,NON_TEACHING,Exam Section Attender,EXAMINATION SECTION,COE,,9845000003,No\r\n'
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'Bulk_Staff_Import_Template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleBulkCsvUpload = (file: File) => {
    setBulkBusy(true)
    setNotice(null)
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          const { valid, skipped } = parseBulkStaffCsvRows(parsed.data)
          if (valid.length === 0) {
            setNotice('No valid staff rows found. Ensure CSV headers include employee_code and full_name.')
            return
          }
          const existingByCode = new Map(staff.map((s) => [s.employee_code.trim().toUpperCase(), s]))
          let inserted = 0
          let updated = 0
          for (const row of valid) {
            const hit = existingByCode.get(row.employee_code)
            if (hit) {
              const { error } = await supabase
                .from('staff_profiles')
                .update({
                  full_name: row.full_name,
                  staff_category: row.staff_category,
                  designation: row.designation,
                  department_label: row.department_label ?? hit.department_label,
                  branch_label: row.branch_label ?? hit.branch_label,
                  email: row.email ?? hit.email,
                  phone: row.phone ?? hit.phone,
                  is_evaluator: row.is_evaluator,
                  staff_pin: (hit.staff_pin ?? '').trim() || row.staff_pin,
                })
                .eq('id', hit.id)
              if (!error) updated += 1
            } else {
              const { error } = await supabase.from('staff_profiles').insert({
                institution_id: institutionId,
                employee_code: row.employee_code,
                full_name: row.full_name,
                staff_category: row.staff_category,
                designation: row.designation,
                department_label: row.department_label,
                branch_label: row.branch_label,
                email: row.email,
                phone: row.phone,
                is_evaluator: row.is_evaluator,
                staff_pin: row.staff_pin,
                is_active: true,
              })
              if (!error) inserted += 1
            }
          }
          invalidateStaffCaches()
          setNotice(
            `Bulk Staff Import Complete: ${inserted} added, ${updated} updated${skipped > 0 ? `, ${skipped} skipped` : ''}.`
          )
        } finally {
          setBulkBusy(false)
        }
      },
      error: () => {
        setBulkBusy(false)
        setNotice('Could not parse CSV file.')
      },
    })
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return staff.filter((s) => {
      const cat = normalizeStaffCategory(s.staff_category, s.designation)
      if (catFilter !== 'ALL' && cat !== catFilter) return false
      if (deptFilter !== 'ALL') {
        const key = (s.branch_label || s.department_label || '').trim().toUpperCase()
        if (key !== deptFilter) return false
      }
      if (!q) return true
      return (
        s.full_name.toLowerCase().includes(q) ||
        s.employee_code.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q) ||
        (s.department_label ?? '').toLowerCase().includes(q) ||
        (s.branch_label ?? '').toLowerCase().includes(q) ||
        (s.email ?? '').toLowerCase().includes(q)
      )
    })
  }, [staff, catFilter, deptFilter, search])

  const selectedStaffRows = useMemo(
    () => staff.filter((s) => Boolean(selectedIds[s.id])),
    [staff, selectedIds]
  )

  const idPrintTargetRows = useMemo(
    () => (selectedStaffRows.length > 0 ? selectedStaffRows : filtered.filter((s) => s.is_active)),
    [selectedStaffRows, filtered]
  )

  const idGroupBatches = useMemo(() => groupStaffIdCards(idPrintTargetRows), [idPrintTargetRows])
  const idPagesEstimate = useMemo(
    () =>
      paginateStaffIdCardsForA4(idPrintTargetRows, {
        splitByGroup: idSplitByGroup && idGroupBatches.length > 1,
      }).length,
    [idPrintTargetRows, idSplitByGroup, idGroupBatches.length]
  )
  const idPhotosLinkedCount = useMemo(
    () => idPrintTargetRows.filter((s) => Boolean(s.photo_url?.trim())).length,
    [idPrintTargetRows]
  )

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((s) => Boolean(selectedIds[s.id]))

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = { ...prev }
        for (const s of filtered) delete next[s.id]
        return next
      })
    } else {
      setSelectedIds((prev) => {
        const next = { ...prev }
        for (const s of filtered) next[s.id] = true
        return next
      })
    }
  }

  const handlePrintStaffIds = async (rows: StaffIdCardPayload[], single = false) => {
    if (rows.length === 0) return
    setIsPrintingIds(true)
    try {
      await printStaffIdCardsGrid({
        institutionId,
        cards: rows,
        splitByGroup: single ? false : idSplitByGroup,
        includeSignature: idIncludeSig,
        signatoryLabel: idSigLabel,
        footerDomain: idFooterDomain,
        validityLabel: idValidity,
        categoryFilter: catFilter,
        deptFilter,
      })
    } finally {
      setIsPrintingIds(false)
    }
  }

  const handleCopyPin = (row: StaffProfileRecord) => {
    const pin = (row.staff_pin ?? '').trim()
    if (!pin) return
    navigator.clipboard?.writeText(`${row.employee_code} / PIN: ${pin}`)
    setCopiedId(row.id)
    window.setTimeout(() => setCopiedId((cur) => (cur === row.id ? null : cur)), 1500)
  }

  const handleExportPinsCsv = () => {
    if (filtered.length === 0) return
    const csv = buildStaffPinCsv(filtered)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Staff_Portal_PINs_${catFilter}_${deptFilter}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 hover:text-emerald-950">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Category Summary Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCatFilter('ALL')}
            className={`rounded-full border px-3 py-1 font-semibold transition ${
              catFilter === 'ALL'
                ? 'bg-[#1A1C4B] text-white border-[#1A1C4B]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            All Active (
            {categoryCounts.TEACHING +
              categoryCounts.TECHNICAL_LAB +
              categoryCounts.ADMINISTRATIVE +
              categoryCounts.NON_TEACHING}
            )
          </button>
          {STAFF_CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setCatFilter(opt.value)}
              className={`rounded-full border px-3 py-1 font-semibold transition ${
                catFilter === opt.value
                  ? 'bg-[#1A1C4B] text-white border-[#1A1C4B]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {opt.label} ({categoryCounts[opt.value]})
            </button>
          ))}
        </div>

        {selectedStaffRows.length > 0 && (
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 text-indigo-900 font-semibold">
            <span>{selectedStaffRows.length} selected for ID batch</span>
            <button
              type="button"
              onClick={() => setSelectedIds({})}
              className="text-indigo-700 hover:underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="bg-white rounded-lg border border-slate-200 shadow-xs">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search staff by ID, name, designation, or dept..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <select
              aria-label="Filter by Department or Branch"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Branches / Units</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleBulkCsvUpload(f)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                disabled={idPrintTargetRows.length === 0}
                onClick={() => setIdModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#1A1C4B] hover:bg-indigo-900 text-white text-xs font-semibold disabled:opacity-40"
                title="Open 12-Up A4 Staff ID Card Print Studio (48x68mm Portrait)"
              >
                <CreditCard className="h-3.5 w-3.5 text-amber-300" />
                Print ID Cards ({idPrintTargetRows.length})
              </button>
              <button
                type="button"
                onClick={handleDownloadBulkTemplate}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                title="Download CSV template for Non-Teaching, Lab & Teaching bulk import"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                CSV Template
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-900 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {bulkBusy ? 'Importing...' : 'Bulk Import'}
              </button>
              <button
                type="button"
                onClick={() => setRevealAllPins((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                {revealAllPins ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {revealAllPins ? 'Hide PINs' : 'Show PINs'}
              </button>
              {missingPinCount > 0 && (
                <button
                  type="button"
                  disabled={generateMissingPinsMutation.isPending}
                  onClick={() => generateMissingPinsMutation.mutate()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Issue PINs ({missingPinCount})
                </button>
              )}
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleExportPinsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                PIN CSV
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <Plus className="h-4 w-4" />
                Add Staff
              </button>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="p-6 text-sm text-slate-500">Loading staff directory...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No staff profiles match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  {canManage && (
                    <th className="px-3 py-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all filtered staff for ID printing"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                    </th>
                  )}
                  <th className="px-4 py-3">Staff Code</th>
                  <th className="px-4 py-3">Name &amp; Contact</th>
                  <th className="px-4 py-3">Category &amp; Designation</th>
                  <th className="px-4 py-3">Dept / Branch</th>
                  {canManage && <th className="px-4 py-3">Portal &amp; 4-Digit PIN</th>}
                  <th className="px-4 py-3">Status</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => {
                  const pinVal = (s.staff_pin ?? '').trim()
                  const isVisible = revealAllPins || Boolean(revealedIds[s.id])
                  const readiness = formatStaffPortalReadiness(Boolean(s.user_id), Boolean(pinVal))
                  const cat = normalizeStaffCategory(s.staff_category, s.designation)
                  const catMeta = STAFF_CATEGORY_OPTIONS.find((o) => o.value === cat) ?? STAFF_CATEGORY_OPTIONS[0]
                  const avatarUrl = photoUrls[s.id]
                  const isChecked = Boolean(selectedIds[s.id])
                  return (
                    <tr key={s.id} className={isChecked ? 'bg-indigo-50/40' : 'hover:bg-slate-50'}>
                      {canManage && (
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${s.employee_code}`}
                            checked={isChecked}
                            onChange={() =>
                              setSelectedIds((prev) => {
                                const next = { ...prev }
                                if (next[s.id]) delete next[s.id]
                                else next[s.id] = true
                                return next
                              })
                            }
                            className="rounded border-slate-300 text-indigo-600"
                          />
                        </td>
                      )}
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700">{s.employee_code}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="h-9 w-9 rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                            {avatarUrl ? (
                              <img src={avatarUrl} alt={s.full_name} className="h-full w-full object-cover object-top" />
                            ) : (
                              <User className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                          <div>
                            <p className="font-medium text-slate-900">{s.full_name}</p>
                            <p className="text-xs text-slate-500">
                              {s.email ?? 'No email'}
                              {s.phone ? ` · ${s.phone}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeCls}`}>
                          {catMeta.short}
                        </span>
                        <p className="text-slate-700 mt-1">{s.designation}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {[s.department_label, s.branch_label].filter(Boolean).join(' / ') || '—'}
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-xs">
                          <div className="flex items-center gap-1.5">
                            {pinVal ? (
                              <>
                                <span className="font-mono font-bold text-indigo-950 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5 tracking-widest">
                                  {isVisible ? pinVal : '••••'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setRevealedIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))}
                                  className="p-1 rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                  title={isVisible ? 'Hide PIN' : 'Reveal PIN'}
                                >
                                  {isVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPin(s)}
                                  className="p-1 rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                  title="Copy Employee ID & PIN"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                {copiedId === s.id && (
                                  <span className="text-[10px] font-semibold text-emerald-700">Copied</span>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] font-medium text-rose-700">No PIN</span>
                            )}
                            <button
                              type="button"
                              disabled={regeneratePinMutation.isPending}
                              onClick={() => {
                                if (
                                  !pinVal ||
                                  window.confirm(`Generate a new 4-digit PIN for ${s.employee_code} (${s.full_name})?`)
                                ) {
                                  regeneratePinMutation.mutate(s)
                                }
                              }}
                              className="p-1 rounded text-slate-500 hover:bg-amber-100 hover:text-amber-900"
                              title={pinVal ? 'Regenerate 4-digit PIN' : 'Generate 4-digit PIN'}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <p
                            className={`text-[10px] font-semibold mt-1 ${
                              readiness.tone === 'emerald'
                                ? 'text-emerald-700'
                                : readiness.tone === 'amber'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                            }`}
                          >
                            Portal: {readiness.label}
                          </p>
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                            s.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {s.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isPrintingIds}
                            onClick={() => void handlePrintStaffIds([s], true)}
                            className="p-1.5 rounded text-indigo-700 hover:bg-indigo-50"
                            title="Print Single 48×68mm Staff ID Card"
                          >
                            <CreditCard className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="p-1.5 rounded text-slate-600 hover:bg-slate-100"
                            title="Edit Staff Profile & Photo"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleActiveMutation.mutate(s)}
                            className="p-1.5 rounded text-slate-600 hover:bg-slate-100"
                            title={s.is_active ? 'Deactivate' : 'Activate'}
                          >
                            <Power className="h-4 w-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 12-Up Staff ID Card Print Studio Modal */}
      {idModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-lg my-4">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-slate-900">
                  12-Up Faculty &amp; Staff ID Card Studio (48×68mm A4)
                </h2>
              </div>
              <button type="button" onClick={() => setIdModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="rounded-lg bg-indigo-50/70 border border-indigo-200 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-indigo-950">
                    {selectedStaffRows.length > 0
                      ? `Printing ${idPrintTargetRows.length} Selected Staff Profile(s)`
                      : `Printing All ${idPrintTargetRows.length} Active Filtered Staff`}
                  </p>
                  <p className="text-[11px] text-indigo-800 mt-0.5">
                    {idPagesEstimate} A4 portrait {idPagesEstimate === 1 ? 'sheet' : 'sheets'} (3×4 grid) ·{' '}
                    {idPhotosLinkedCount}/{idPrintTargetRows.length} passport photos linked
                  </p>
                </div>
                <span className="rounded-full bg-[#1A1C4B] text-amber-300 px-2.5 py-1 text-[10px] font-bold">
                  {idGroupBatches.length} Group(s)
                </span>
              </div>

              <div className="space-y-2.5">
                <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={idSplitByGroup}
                    onChange={(e) => setIdSplitByGroup(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <Layers className="h-3.5 w-3.5 text-indigo-600" />
                  Start each Staff Category / Department on a fresh A4 sheet (easier distribution)
                </label>
                <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={idIncludeSig}
                    onChange={(e) => setIdIncludeSig(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <PenLine className="h-3.5 w-3.5 text-indigo-600" />
                  Attach Principal Digital Signature on cards
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Signatory Label</label>
                  <input
                    value={idSigLabel}
                    onChange={(e) => setIdSigLabel(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Footer Website</label>
                  <input
                    value={idFooterDomain}
                    onChange={(e) => setIdFooterDomain(e.target.value)}
                    placeholder="institution.edu"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Validity Tag (Optional)</label>
                  <input
                    value={idValidity}
                    onChange={(e) => setIdValidity(e.target.value)}
                    placeholder="e.g., AY 2026-27"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                <span className="rounded px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: '#17A2B8' }}>
                  FACULTY
                </span>
                <span className="rounded px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: '#0D9488' }}>
                  TECH / LAB
                </span>
                <span className="rounded px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: '#B45309' }}>
                  ADMIN / OFFICE
                </span>
                <span className="rounded px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: '#475569' }}>
                  SUPPORT STAFF
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIdModalOpen(false)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isPrintingIds || idPrintTargetRows.length === 0}
                  onClick={async () => {
                    await handlePrintStaffIds(idPrintTargetRows, false)
                    setIdModalOpen(false)
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1A1C4B] hover:bg-indigo-900 text-white font-semibold disabled:opacity-40"
                >
                  <Printer className="h-3.5 w-3.5 text-amber-300" />
                  {isPrintingIds
                    ? 'Signing Staff Photos...'
                    : `Print / Save PDF (${idPrintTargetRows.length} Cards · ${idPagesEstimate} A4)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Staff Profile Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-lg my-4">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Staff Profile' : 'Add Staff Profile'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {/* Staff Photo Picker */}
              <div className="flex items-center gap-4 p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="h-16 w-14 rounded-lg bg-white border border-slate-300 overflow-hidden flex items-center justify-center shrink-0">
                  {photoPreview ? (
                    <img src={photoPreview} alt="Staff preview" className="h-full w-full object-cover object-top" />
                  ) : (
                    <User className="h-7 w-7 text-slate-400" />
                  )}
                </div>
                <div className="space-y-1.5 text-xs">
                  <p className="font-semibold text-slate-800">Staff Passport Photo</p>
                  <p className="text-slate-500">Shown on 12-Up Staff ID Cards, Staff Directory &amp; 360° Dossier.</p>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) handlePhotoPick(f)
                      e.target.value = ''
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {photoPreview ? 'Change Photo' : 'Upload Photo (JPG/PNG)'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Staff / Faculty Code *</label>
                  <input
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="e.g., CS2601 or OFF01"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Staff Category *</label>
                  <select
                    value={staffCategory}
                    onChange={(e) => setStaffCategory(e.target.value as StaffCategoryCode)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {STAFF_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Designation *</label>
                  <input
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder="e.g., Assistant Professor / Office Clerk"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@institution.edu"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department / Section</label>
                  <input
                    value={deptLabel}
                    onChange={(e) => setDeptLabel(e.target.value)}
                    placeholder="e.g., CSE / COE OFFICE"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Branch / Unit Code</label>
                  <input
                    value={branchLabel}
                    onChange={(e) => setBranchLabel(e.target.value)}
                    placeholder="e.g., CS / ADMIN"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">4-Digit Portal PIN</label>
                  <div className="flex gap-1">
                    <input
                      value={staffPin}
                      onChange={(e) => setStaffPin(sanitizeStaffPinInput(e.target.value))}
                      placeholder="4 digits"
                      inputMode="numeric"
                      maxLength={6}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => setStaffPin(generateFourDigitPin())}
                      className="px-2 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700"
                      title="Generate random 4-digit PIN"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={isEvaluator}
                  onChange={(e) => setIsEvaluator(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Eligible as Valuation / Exam Evaluator
              </label>

              {formError && <div className="p-3 rounded bg-red-50 text-xs text-red-700">{formError}</div>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                  className="px-4 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50"
                >
                  {saveMutation.isPending ? 'Saving...' : 'Save Staff Profile'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
