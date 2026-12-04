import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Library, X } from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { PlatformLatexEquation } from '@/types/qpVault'
import { renderMathToHtmlString } from '@/modules/qp-vault/vaultCrypto'

interface Props {
  onInsert: (latexCode: string) => void
  onClose: () => void
}

export function IaFormulaLibraryModal({ onInsert, onClose }: Props) {
  const [formulaSearch, setFormulaSearch] = useState('')
  const [formulaCat, setFormulaCat] = useState('ALL')

  const { data: formulas = [] } = useQuery<PlatformLatexEquation[]>({
    queryKey: ['platform_latex_equations'],
    staleTime: 600_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('platform_latex_equations')
        .select('*')
        .order('category')
        .order('title')
      if (error) throw error
      return (data ?? []) as PlatformLatexEquation[]
    },
  })

  const filteredFormulas = useMemo(() => {
    const q = formulaSearch.trim().toLowerCase()
    return formulas.filter((f) => {
      if (formulaCat !== 'ALL' && f.category !== formulaCat) return false
      if (q && !`${f.title} ${f.description} ${f.latex_code}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [formulas, formulaSearch, formulaCat])

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-indigo-900 flex items-center gap-1.5">
            <Library className="h-4 w-4" /> Engineering &amp; Math Formula Library
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex gap-2">
          <input
            type="text"
            placeholder="Search formula..."
            value={formulaSearch}
            onChange={(e) => setFormulaSearch(e.target.value)}
            className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
          <select
            value={formulaCat}
            onChange={(e) => setFormulaCat(e.target.value)}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Categories</option>
            {Array.from(new Set(formulas.map((f) => f.category))).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {filteredFormulas.map((f) => (
            <div key={f.id} className="rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase text-indigo-600">{f.category}</span>
                <p className="text-xs font-bold text-slate-900">{f.title}</p>
                <div
                  className="mt-1 text-xs"
                  dangerouslySetInnerHTML={{ __html: renderMathToHtmlString(f.latex_code) }}
                />
              </div>
              <button
                type="button"
                onClick={() => onInsert(f.latex_code)}
                className="rounded bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 shrink-0"
              >
                Insert
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
