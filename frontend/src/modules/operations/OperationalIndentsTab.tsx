import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Package,
  Plus,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Sparkles,
  Trash2,
  Send,
  Truck,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { ExamCycle } from '@/types/exams'
import { cn } from '@/utils/cn'

type StoreCategory = 'EXAM_STORES' | 'ACADEMIC_STATIONERY' | 'LAB_CONSUMABLES' | 'PRINTING_FORMS'

interface StoreItemRow {
  id: string
  item_code: string
  item_name: string
  category: StoreCategory
  unit_label: string
  unit_cost: number
  stock_quantity: number
  reorder_level: number
  ledger_code: string
  is_active: boolean
}

interface IndentLineItem {
  id: string
  item_code: string
  item_name: string
  category: string
  ledger_code: string
  requested_qty: number
  issued_qty: number
  unit_cost: number
  line_total: number
}

interface IndentRow {
  id: string
  indent_number: string
  academic_year: string
  cycle_code: string | null
  department_name: string
  requester_name: string
  purpose: string
  status: 'SUBMITTED' | 'APPROVED' | 'ISSUED' | 'PROCUREMENT_REQUIRED' | 'REJECTED'
  estimated_total: number
  remarks: string | null
  created_at: string
  issued_at: string | null
  operational_indent_items?: IndentLineItem[]
}

interface Props {
  institutionId: string
  cycle: ExamCycle | null
  canCreateIndent: boolean
  canApproveOrIssue: boolean
}

const STARTER_STORE_CATALOG_TEMPLATE: Array<{
  item_code: string
  item_name: string
  category: StoreCategory
  unit_label: string
  unit_cost: number
  stock_quantity: number
  reorder_level: number
  ledger_code: string
}> = [
  { item_code: 'EXM-BKLT-32', item_name: 'Barcoded Main Answer Booklet (32 Pages)', category: 'EXAM_STORES', unit_label: 'Booklet', unit_cost: 18, stock_quantity: 5000, reorder_level: 1000, ledger_code: 'EXAM-STORES-BKLT' },
  { item_code: 'EXM-SUPP-08', item_name: 'Supplementary Answer Sheet (8 Pages)', category: 'EXAM_STORES', unit_label: 'Sheet', unit_cost: 6, stock_quantity: 2000, reorder_level: 400, ledger_code: 'EXAM-STORES-BKLT' },
  { item_code: 'EXM-BLUEBK', item_name: 'Internal Assessment (IA) Bluebook', category: 'EXAM_STORES', unit_label: 'Booklet', unit_cost: 10, stock_quantity: 4000, reorder_level: 800, ledger_code: 'EXAM-STORES-IA' },
  { item_code: 'EXM-OMR-50', item_name: '50-Question OMR Response Sheet', category: 'EXAM_STORES', unit_label: 'Sheet', unit_cost: 4, stock_quantity: 3000, reorder_level: 500, ledger_code: 'EXAM-STORES-OMR' },
  { item_code: 'EXM-CAD-GRID', item_name: 'A4 Isometric / Square CAD Grid Sheet', category: 'EXAM_STORES', unit_label: 'Sheet', unit_cost: 3, stock_quantity: 1000, reorder_level: 200, ledger_code: 'EXAM-STORES-CAD' },
  { item_code: 'EXM-CLOTH-ENV', item_name: 'Cloth-Lined Script Bundle Cover & Seal', category: 'EXAM_STORES', unit_label: 'Pack', unit_cost: 25, stock_quantity: 600, reorder_level: 150, ledger_code: 'EXAM-STORES-PACK' },
  { item_code: 'LAB-REC-BOOK', item_name: 'Department Laboratory Record Book', category: 'ACADEMIC_STATIONERY', unit_label: 'Book', unit_cost: 55, stock_quantity: 1200, reorder_level: 250, ledger_code: 'ACAD-LAB-RECORDS' },
  { item_code: 'LAB-OBS-BOOK', item_name: 'Laboratory Observation Book', category: 'ACADEMIC_STATIONERY', unit_label: 'Book', unit_cost: 30, stock_quantity: 1200, reorder_level: 250, ledger_code: 'ACAD-LAB-RECORDS' },
  { item_code: 'STN-A4-REAM', item_name: 'A4 75 GSM Copier Paper Ream (500 Sheets)', category: 'ACADEMIC_STATIONERY', unit_label: 'Ream', unit_cost: 280, stock_quantity: 120, reorder_level: 25, ledger_code: 'OPEX-STATIONERY' },
  { item_code: 'STN-MARKER', item_name: 'Whiteboard Marker Pack (Black/Blue/Red)', category: 'ACADEMIC_STATIONERY', unit_label: 'Box', unit_cost: 180, stock_quantity: 80, reorder_level: 20, ledger_code: 'OPEX-STATIONERY' },
]

export function OperationalIndentsTab({ institutionId, cycle, canCreateIndent, canApproveOrIssue }: Props) {
  const queryClient = useQueryClient()
  const { session, profile, activeAcademicYear } = useAppStore()

  const [subTab, setSubTab] = useState<'INDENTS' | 'CATALOG'>('INDENTS')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // New Indent Cart state
  const [deptName, setDeptName] = useState('COE Office')
  const [purpose, setPurpose] = useState('')
  const [pickItemId, setPickItemId] = useState('')
  const [pickQty, setPickQty] = useState('50')
  const [cart, setCart] = useState<Array<{ item: StoreItemRow; qty: number }>>([])

  // New Catalog Item state
  const [newCode, setNewCode] = useState('')
  const [newName, setNewName] = useState('')
  const [newCat, setNewCat] = useState<StoreCategory>('EXAM_STORES')
  const [newUnit, setNewUnit] = useState('Nos')
  const [newCost, setNewCost] = useState('10')
  const [newStock, setNewStock] = useState('500')
  const [newReorder, setNewReorder] = useState('100')
  const [newLedger, setNewLedger] = useState('OPEX-STATIONERY')

  const { data: items = [], isLoading: loadingItems } = useQuery<StoreItemRow[]>({
    queryKey: ['operational_store_items', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('operational_store_items')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .order('category')
        .order('item_code')
      if (error) throw error
      return (data ?? []) as StoreItemRow[]
    },
  })

  const { data: indents = [], isLoading: loadingIndents } = useQuery<IndentRow[]>({
    queryKey: ['operational_indents', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('operational_indents')
        .select('*, operational_indent_items(*)')
        .eq('institution_id', institutionId)
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw error
      return (data ?? []) as unknown as IndentRow[]
    },
  })

  const seedCatalogMutation = useMutation({
    mutationFn: async () => {
      const rows = STARTER_STORE_CATALOG_TEMPLATE.map((it) => ({
        ...it,
        institution_id: institutionId,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      }))
      const { error } = await supabase
        .from('operational_store_items')
        .upsert(rows, { onConflict: 'institution_id,item_code' })
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Seeded standard Exam Stores & Academic Stationery catalog (10 items).')
      queryClient.invalidateQueries({ queryKey: ['operational_store_items', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Seed failed'),
  })

  const addItemMutation = useMutation({
    mutationFn: async () => {
      if (!newCode.trim() || !newName.trim()) throw new Error('Item Code and Name are required.')
      const { error } = await supabase.from('operational_store_items').upsert(
        {
          institution_id: institutionId,
          item_code: newCode.trim().toUpperCase(),
          item_name: newName.trim(),
          category: newCat,
          unit_label: newUnit.trim() || 'Nos',
          unit_cost: Math.max(0, Number(newCost) || 0),
          stock_quantity: Math.max(0, Number(newStock) || 0),
          reorder_level: Math.max(0, Number(newReorder) || 0),
          ledger_code: newLedger.trim().toUpperCase() || 'OPEX-STATIONERY',
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        },
        { onConflict: 'institution_id,item_code' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setNewCode('')
      setNewName('')
      setNotice('Saved stationery / store item.')
      queryClient.invalidateQueries({ queryKey: ['operational_store_items', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save item'),
  })

  const restockMutation = useMutation({
    mutationFn: async ({ id, addQty }: { id: string; addQty: number }) => {
      const it = items.find((x) => x.id === id)
      if (!it) return
      const { error } = await supabase
        .from('operational_store_items')
        .update({ stock_quantity: it.stock_quantity + addQty, updated_by: session?.user.id ?? null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Stock quantity updated.')
      queryClient.invalidateQueries({ queryKey: ['operational_store_items', institutionId] })
    },
  })

  const submitIndentMutation = useMutation({
    mutationFn: async () => {
      if (!deptName.trim()) throw new Error('Enter requesting Department / Office.')
      if (cart.length === 0) throw new Error('Add at least one item to the indent.')
      const indentNo = `IND-${new Date().getFullYear().toString().slice(-2)}-${String(indents.length + 1).padStart(4, '0')}-${Math.floor(10 + Math.random() * 89)}`
      const estTotal = cart.reduce((s, c) => s + c.qty * Number(c.item.unit_cost), 0)

      const { data: hdr, error: hdrErr } = await supabase
        .from('operational_indents')
        .insert({
          institution_id: institutionId,
          indent_number: indentNo,
          academic_year: activeAcademicYear,
          exam_cycle_id: cycle?.id ?? null,
          cycle_code: cycle?.code ?? null,
          department_name: deptName.trim(),
          requested_by: session?.user.id ?? null,
          requester_name: profile?.full_name ?? profile?.email ?? 'HOD / COE',
          purpose: purpose.trim() || `${activeAcademicYear} Operational Requirement`,
          status: 'SUBMITTED',
          estimated_total: estTotal,
        })
        .select('id')
        .single()
      if (hdrErr) throw hdrErr

      const lineRows = cart.map((c) => ({
        institution_id: institutionId,
        indent_id: hdr.id as string,
        item_id: c.item.id,
        item_code: c.item.item_code,
        item_name: c.item.item_name,
        category: c.item.category,
        ledger_code: c.item.ledger_code,
        requested_qty: c.qty,
        issued_qty: 0,
        unit_cost: c.item.unit_cost,
        line_total: c.qty * Number(c.item.unit_cost),
      }))
      const { error: lineErr } = await supabase.from('operational_indent_items').insert(lineRows)
      if (lineErr) throw lineErr
      return indentNo
    },
    onSuccess: (indentNo) => {
      setCart([])
      setPurpose('')
      setErrorMsg(null)
      setNotice(`Submitted Indent ${indentNo} for Principal / Stores approval.`)
      queryClient.invalidateQueries({ queryKey: ['operational_indents', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Indent submission failed'),
  })

  const fulfillMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'APPROVE' | 'ISSUE' | 'REJECT' }) => {
      const { data, error } = await supabase.rpc('fulfill_operational_indent', {
        p_institution_id: institutionId,
        p_indent_id: id,
        p_action: action,
      })
      if (error) throw error
      return data as { indent_number: string; status: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Indent ${res.indent_number} updated → ${res.status}.`)
      queryClient.invalidateQueries({ queryKey: ['operational_indents', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['operational_store_items', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Action failed'),
  })

  const exportFinanceSpendCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const header =
      'Indent_No,Date,Issued_Date,Department,Exam_Cycle,Category,Ledger_Code,Item_Code,Item_Name,Req_Qty,Issued_Qty,Unit_Cost,Total_Cost,Status'
    const lines: string[] = [header]
    for (const ind of indents) {
      for (const li of ind.operational_indent_items ?? []) {
        lines.push(
          [
            ind.indent_number,
            ind.created_at.slice(0, 10),
            ind.issued_at ? ind.issued_at.slice(0, 10) : '',
            ind.department_name,
            ind.cycle_code ?? '',
            li.category,
            li.ledger_code,
            li.item_code,
            li.item_name,
            li.requested_qty,
            li.issued_qty,
            li.unit_cost,
            li.line_total,
            ind.status,
          ]
            .map(esc)
            .join(',')
        )
      }
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Dept_COE_Operational_Spend_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const lowStockCount = useMemo(() => items.filter((i) => i.stock_quantity <= i.reorder_level).length, [items])

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('INDENTS')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition',
              subTab === 'INDENTS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Department &amp; COE Indents ({indents.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('CATALOG')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition',
              subTab === 'CATALOG' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Stationery &amp; Exam Stores Stock ({items.length}{lowStockCount > 0 ? ` · ${lowStockCount} Low` : ''})
          </button>
        </div>

        <button
          type="button"
          onClick={exportFinanceSpendCsv}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" /> Export Dept-Wise Spend CSV (Finance)
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      {subTab === 'CATALOG' ? (
        <div className="space-y-4">
          {canApproveOrIssue && (
            <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Package className="h-4 w-4 text-indigo-600" />
                  Exam Stores &amp; Stationery Catalog
                </h3>
                {items.length === 0 && (
                  <button
                    type="button"
                    disabled={seedCatalogMutation.isPending}
                    onClick={() => seedCatalogMutation.mutate()}
                    className="inline-flex items-center gap-1 rounded bg-indigo-600 px-3 py-1 font-bold text-white hover:bg-indigo-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> 1-Click Seed Standard Exam &amp; Lab Items (10)
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-10 gap-2 items-end">
                <input placeholder="Code *" value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase())} className="rounded border border-slate-300 px-2 py-1.5 font-mono uppercase" />
                <input placeholder="Item Name *" value={newName} onChange={(e) => setNewName(e.target.value)} className="col-span-2 rounded border border-slate-300 px-2 py-1.5" />
                <select value={newCat} onChange={(e) => setNewCat(e.target.value as StoreCategory)} className="rounded border border-slate-300 bg-white px-2 py-1.5">
                  <option value="EXAM_STORES">Exam Stores</option>
                  <option value="ACADEMIC_STATIONERY">Stationery</option>
                  <option value="LAB_CONSUMABLES">Lab Consumables</option>
                  <option value="PRINTING_FORMS">Printing/Forms</option>
                </select>
                <input placeholder="Unit (Nos)" value={newUnit} onChange={(e) => setNewUnit(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5" />
                <input type="number" placeholder="Cost ₹" value={newCost} onChange={(e) => setNewCost(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5" />
                <input type="number" placeholder="Stock" value={newStock} onChange={(e) => setNewStock(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5" />
                <input type="number" placeholder="Reorder" value={newReorder} onChange={(e) => setNewReorder(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5" />
                <input placeholder="Ledger" value={newLedger} onChange={(e) => setNewLedger(e.target.value.toUpperCase())} className="rounded border border-slate-300 px-2 py-1.5 font-mono uppercase" />
                <button
                  type="button"
                  disabled={addItemMutation.isPending}
                  onClick={() => addItemMutation.mutate()}
                  className="rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
                >
                  Save Item
                </button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Code &amp; Item</th>
                  <th className="px-3 py-2.5">Category / Ledger</th>
                  <th className="px-3 py-2.5 text-center">Unit Cost</th>
                  <th className="px-3 py-2.5 text-center">In Stock</th>
                  {canApproveOrIssue && <th className="px-3 py-2.5 text-right">Stock-In</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingItems ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">Loading catalog...</td></tr>
                ) : items.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No store items yet. Click <strong>1-Click Seed Standard Exam &amp; Lab Items</strong> above.</td></tr>
                ) : (
                  items.map((it) => {
                    const isLow = it.stock_quantity <= it.reorder_level
                    return (
                      <tr key={it.id} className={isLow ? 'bg-amber-50/50' : ''}>
                        <td className="px-3 py-2">
                          <span className="font-mono font-bold text-indigo-900">{it.item_code}</span>
                          <p className="font-medium text-slate-800">{it.item_name}</p>
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">{it.category}</span>
                          <p className="font-mono text-[10px] text-slate-500 mt-0.5">{it.ledger_code}</p>
                        </td>
                        <td className="px-3 py-2 text-center font-mono">₹{it.unit_cost}/{it.unit_label}</td>
                        <td className="px-3 py-2 text-center">
                          <span className={cn('rounded-full px-2 py-0.5 font-mono font-bold', isLow ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800')}>
                            {it.stock_quantity} {it.unit_label}s {isLow ? '(LOW)' : ''}
                          </span>
                        </td>
                        {canApproveOrIssue && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                const qty = Number(window.prompt(`Add received stock quantity for ${it.item_name}:`, '500'))
                                if (qty > 0) restockMutation.mutate({ id: it.id, addQty: qty })
                              }}
                              className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                            >
                              + Stock In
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
      ) : (
        /* INDENTS SUBMISSION & APPROVAL QUEUE */
        <div className="space-y-4">
          {canCreateIndent && (
            <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Plus className="h-4 w-4 text-indigo-600" />
                  Raise Departmental / COE Operational Indent {cycle ? `(Linked to ${cycle.code})` : ''}
                </h3>
                {items.length === 0 && canApproveOrIssue && (
                  <button
                    type="button"
                    onClick={() => seedCatalogMutation.mutate()}
                    className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Seed Catalog First
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Dept / Office *</label>
                  <input value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="COE / CSE / ECE" className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Item from Stores Catalog</label>
                  <select value={pickItemId} onChange={(e) => setPickItemId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    <option value="">Select item (Booklets, Bluebooks, Lab Records, A4)...</option>
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        [{it.category}] {it.item_name} (₹{it.unit_cost} · Stock: {it.stock_quantity})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Quantity</label>
                  <input type="number" min={1} value={pickQty} onChange={(e) => setPickQty(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 font-bold" />
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      const found = items.find((i) => i.id === pickItemId)
                      const q = Math.max(1, Number(pickQty) || 1)
                      if (!found) return
                      setCart((prev) => [...prev.filter((x) => x.item.id !== found.id), { item: found, qty: q }])
                      setPickItemId('')
                    }}
                    className="w-full rounded border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-bold text-indigo-900 hover:bg-indigo-100"
                  >
                    + Add Line
                  </button>
                </div>
                <div>
                  <button
                    type="button"
                    disabled={cart.length === 0 || submitIndentMutation.isPending}
                    onClick={() => submitIndentMutation.mutate()}
                    className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" /> Submit ({cart.length})
                  </button>
                </div>
              </div>

              <input
                placeholder="Purpose / Exam or Lab requirement note (e.g. Semester SEE Answer Booklets & IA Bluebooks)..."
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />

              {cart.length > 0 && (
                <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5 space-y-1">
                  {cart.map((c) => (
                    <div key={c.item.id} className="flex items-center justify-between">
                      <span><strong>{c.item.item_name}</strong> × {c.qty} {c.item.unit_label}s</span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold">₹{(c.qty * Number(c.item.unit_cost)).toLocaleString('en-IN')}</span>
                        <button type="button" onClick={() => setCart((p) => p.filter((x) => x.item.id !== c.item.id))} className="text-red-500">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Indent &amp; Dept</th>
                  <th className="px-3 py-2.5">Requested Items</th>
                  <th className="px-3 py-2.5 text-center">Est. Value</th>
                  <th className="px-3 py-2.5">Status</th>
                  {canApproveOrIssue && <th className="px-3 py-2.5 text-right">Principal / Stores Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingIndents ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">Loading indents...</td></tr>
                ) : indents.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No operational indents raised yet.</td></tr>
                ) : (
                  indents.map((ind) => (
                    <tr key={ind.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <span className="font-mono font-bold text-indigo-900">{ind.indent_number}</span>
                        <p className="font-semibold text-slate-900">{ind.department_name}</p>
                        <p className="text-[10px] text-slate-500">{ind.purpose} · {ind.created_at.slice(0, 10)}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        {(ind.operational_indent_items ?? []).map((li) => (
                          <p key={li.id} className="text-[11px] text-slate-700">
                            <strong>{li.requested_qty}×</strong> {li.item_name}
                          </p>
                        ))}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-extrabold text-slate-900">
                        ₹{Number(ind.estimated_total).toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            ind.status === 'ISSUED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : ind.status === 'APPROVED'
                                ? 'bg-indigo-100 text-indigo-900'
                                : ind.status === 'PROCUREMENT_REQUIRED'
                                  ? 'bg-amber-100 text-amber-900'
                                  : ind.status === 'REJECTED'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-slate-100 text-slate-700'
                          )}
                        >
                          {ind.status.replace('_', ' ')}
                        </span>
                        {ind.remarks && <p className="text-[10px] text-slate-500 mt-0.5">{ind.remarks}</p>}
                      </td>
                      {canApproveOrIssue && (
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {ind.status === 'SUBMITTED' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => fulfillMutation.mutate({ id: ind.id, action: 'APPROVE' })}
                                  className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => fulfillMutation.mutate({ id: ind.id, action: 'REJECT' })}
                                  className="rounded border border-red-300 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {(ind.status === 'APPROVED' || ind.status === 'PROCUREMENT_REQUIRED') && (
                              <button
                                type="button"
                                onClick={() => fulfillMutation.mutate({ id: ind.id, action: 'ISSUE' })}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                              >
                                <Truck className="h-3 w-3" /> Issue Stock
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
