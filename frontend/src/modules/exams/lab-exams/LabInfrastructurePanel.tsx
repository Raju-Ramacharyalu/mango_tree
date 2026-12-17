import { useState, type ComponentProps } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import { OpenBookSelect } from '@/components/OpenBookSelect'
import { cn } from '@/utils/cn'
import {
  LAB_TYPES,
  type LabFacilityRow,
  type LabStaffOption,
  type LabType,
  type LabUnitOption,
  type SaveLabFacilityPayload,
} from './types'

interface Props {
  canManage: boolean
  labs: LabFacilityRow[]
  loadingLabs: boolean
  units: LabUnitOption[]
  unitById: Map<string, LabUnitOption>
  staffById: Map<string, LabStaffOption>
  staffOptions: ComponentProps<typeof OpenBookSelect>['options']
  isSavingLab: boolean
  onSaveLab: (payload: SaveLabFacilityPayload, onDone: () => void) => void
  onDeleteLab: (id: string) => void
}

export function LabInfrastructurePanel({
  canManage,
  labs,
  loadingLabs,
  units,
  unitById,
  staffById,
  staffOptions,
  isSavingLab,
  onSaveLab,
  onDeleteLab,
}: Props) {
  const [labCode, setLabCode] = useState('')
  const [labName, setLabName] = useState('')
  const [labType, setLabType] = useState<LabType>('COMPUTER')
  const [labUnitId, setLabUnitId] = useState('')
  const [labBlock, setLabBlock] = useState('')
  const [labRoom, setLabRoom] = useState('')
  const [totalStations, setTotalStations] = useState('36')
  const [workingStations, setWorkingStations] = useState('34')
  const [examCap, setExamCap] = useState('25')
  const [labTags, setLabTags] = useState('')
  const [labInchargeId, setLabInchargeId] = useState('')

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Plus className="h-4 w-4 text-indigo-600" /> Add / Update Laboratory Facility
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lab Code *</label>
              <input
                placeholder="e.g. CS-LAB-01"
                value={labCode}
                onChange={(e) => setLabCode(e.target.value.toUpperCase())}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Lab Name *</label>
              <input
                placeholder="e.g. Data Structures & Algorithms Lab"
                value={labName}
                onChange={(e) => setLabName(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lab Type</label>
              <OpenBookSelect
                value={labType}
                onChange={(v) => v && setLabType(v as LabType)}
                options={LAB_TYPES.map((t) => ({ value: t, label: t, folder: 'Lab Facility Types' }))}
                allowClear={false}
                searchPlaceholder="Search lab type..."
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Department</label>
              <OpenBookSelect
                value={labUnitId}
                onChange={setLabUnitId}
                options={[
                  { value: '', label: 'General / Common', folder: 'Departments' },
                  ...units.map((u) => ({
                    value: u.id,
                    label: `${u.code} — ${u.name}`,
                    folder: 'Departments',
                    searchText: `${u.code} ${u.name}`.toLowerCase(),
                  })),
                ]}
                placeholder="General / Common"
                searchPlaceholder="Search department..."
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Block / Room</label>
              <div className="flex gap-1">
                <input
                  placeholder="Block"
                  value={labBlock}
                  onChange={(e) => setLabBlock(e.target.value)}
                  className="w-1/2 rounded border border-slate-300 px-2 py-1.5"
                />
                <input
                  placeholder="Room"
                  value={labRoom}
                  onChange={(e) => setLabRoom(e.target.value)}
                  className="w-1/2 rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Total Stations</label>
              <input
                type="number"
                min={1}
                value={totalStations}
                onChange={(e) => setTotalStations(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Working Stations</label>
              <input
                type="number"
                min={0}
                value={workingStations}
                onChange={(e) => setWorkingStations(e.target.value)}
                className="w-full rounded border border-emerald-300 bg-emerald-50/30 px-2 py-1.5 font-semibold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Exam Usable Cap *</label>
              <input
                type="number"
                min={1}
                value={examCap}
                onChange={(e) => setExamCap(e.target.value)}
                className="w-full rounded border border-indigo-300 bg-indigo-50/30 px-2 py-1.5 font-bold"
                title="Leave 3–6 spare working stations for mid-exam PC/hardware faults"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Software / Equipment Tags</label>
              <input
                placeholder="e.g. Python, Keil uVision, AutoCAD, CROs"
                value={labTags}
                onChange={(e) => setLabTags(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lab In-Charge</label>
              <OpenBookSelect
                value={labInchargeId}
                onChange={setLabInchargeId}
                options={staffOptions}
                placeholder="Optional staff..."
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSavingLab}
              onClick={() =>
                onSaveLab(
                  {
                    labCode,
                    labName,
                    labType,
                    labUnitId,
                    labBlock,
                    labRoom,
                    totalStations,
                    workingStations,
                    examCap,
                    labTags,
                    labInchargeId,
                  },
                  () => {
                    setLabCode('')
                    setLabName('')
                    setLabTags('')
                  }
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" /> Save Lab Facility
            </button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Lab Code &amp; Name</th>
              <th className="px-4 py-2.5">Dept / Type</th>
              <th className="px-4 py-2.5 text-center">Stations (Working / Total)</th>
              <th className="px-4 py-2.5 text-center">Exam Cap &amp; Spare Buffer</th>
              <th className="px-4 py-2.5">Software / In-Charge</th>
              {canManage && <th className="px-4 py-2.5 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loadingLabs ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Loading labs...
                </td>
              </tr>
            ) : labs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No laboratory facilities added yet. Add your first lab above.
                </td>
              </tr>
            ) : (
              labs.map((l) => {
                const spare = Math.max(0, l.working_stations - l.exam_usable_capacity)
                const unit = l.academic_unit_id ? unitById.get(l.academic_unit_id) : null
                const incharge = l.incharge_staff_id ? staffById.get(l.incharge_staff_id) : null
                return (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <span className="font-mono font-bold text-indigo-900">{l.lab_code}</span>
                      <p className="text-slate-700 font-medium">{l.lab_name}</p>
                      {(l.block_name || l.room_number) && (
                        <p className="text-[10px] text-slate-500">
                          {[l.block_name, l.room_number].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {l.lab_type}
                      </span>
                      <p className="text-[11px] text-slate-500 mt-0.5">{unit?.code ?? 'Common'}</p>
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono">
                      <strong className="text-emerald-700">{l.working_stations}</strong> / {l.total_stations}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono font-bold text-indigo-900">
                        Max {l.exam_usable_capacity}
                      </span>
                      <p className={cn('text-[10px] mt-0.5', spare >= 2 ? 'text-emerald-700' : 'text-amber-700')}>
                        {spare} spare station{spare === 1 ? '' : 's'}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      <p className="truncate max-w-[200px]">{l.software_equipment_tags || '—'}</p>
                      {incharge && <p className="text-[10px] text-slate-500">In-Charge: {incharge.full_name}</p>}
                    </td>
                    {canManage && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete lab ${l.lab_code}?`)) onDeleteLab(l.id)
                          }}
                          className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
