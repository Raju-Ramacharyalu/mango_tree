import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Plus, Power, RefreshCw, Shield, Building2, Landmark, GraduationCap } from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { InstitutionRoleRecord } from '@/types/users'
import {
  OFFICE_GROUP_LABELS,
  ORG_TIER_META,
  PERMISSION_CATALOG,
  resolveRoleOrgMeta,
  type OrgTierCode,
} from './rbacCatalog'
import { cn } from '@/utils/cn'

interface RolesPermissionsTabProps {
  institutionId: string
  canManage: boolean
}

const TIER_ORDER: OrgTierCode[] = ['ORGANIZATION_TRUST', 'INSTITUTION_OFFICE', 'ACADEMIC_DEPARTMENT']

const TIER_ICONS: Record<OrgTierCode, typeof Building2> = {
  ORGANIZATION_TRUST: Building2,
  INSTITUTION_OFFICE: Landmark,
  ACADEMIC_DEPARTMENT: GraduationCap,
}

export function RolesPermissionsTab({ institutionId, canManage }: RolesPermissionsTabProps) {
  const queryClient = useQueryClient()
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null)
  const [tierFilter, setTierFilter] = useState<'ALL' | OrgTierCode>('ALL')
  const [newCode, setNewCode] = useState('')
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newOrgTier, setNewOrgTier] = useState<OrgTierCode>('INSTITUTION_OFFICE')
  const [newOfficeGroup, setNewOfficeGroup] = useState('GENERAL')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: roles = [], isLoading } = useQuery({
    queryKey: ['institution-roles-perms', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('institution_roles')
        .select('*, role_permissions(id, permission_code)')
        .eq('institution_id', institutionId)
        .order('is_system', { ascending: false })
        .order('name')
      if (error) throw error
      return (data ?? []) as unknown as InstitutionRoleRecord[]
    },
  })

  const enrichedRoles = useMemo(
    () =>
      roles.map((role) => ({
        role,
        meta: resolveRoleOrgMeta(role),
      })),
    [roles]
  )

  const filteredRoles = useMemo(
    () => enrichedRoles.filter((r) => tierFilter === 'ALL' || r.meta.org_tier === tierFilter),
    [enrichedRoles, tierFilter]
  )

  const groupedRoles = useMemo(() => {
    const map = new Map<OrgTierCode, typeof enrichedRoles>()
    for (const tier of TIER_ORDER) map.set(tier, [])
    for (const item of filteredRoles) {
      map.get(item.meta.org_tier)?.push(item)
    }
    return map
  }, [filteredRoles])

  const tierCounts = useMemo(() => {
    const counts: Record<OrgTierCode, number> = {
      ORGANIZATION_TRUST: 0,
      INSTITUTION_OFFICE: 0,
      ACADEMIC_DEPARTMENT: 0,
    }
    for (const item of enrichedRoles) counts[item.meta.org_tier] += 1
    return counts
  }, [enrichedRoles])

  const activeEntry =
    filteredRoles.find((r) => r.role.id === selectedRoleId) ?? filteredRoles[0] ?? enrichedRoles[0] ?? null
  const activeRole = activeEntry?.role ?? null
  const activeMeta = activeEntry?.meta ?? null

  const activePermMap = new Map(
    (activeRole?.role_permissions ?? []).map((p) => [p.permission_code, p.id])
  )

  const groupedPermissions = useMemo(() => {
    const groups = new Map<string, typeof PERMISSION_CATALOG>()
    for (const p of PERMISSION_CATALOG) {
      const list = groups.get(p.group) ?? []
      list.push(p)
      groups.set(p.group, list)
    }
    return Array.from(groups.entries())
  }, [])

  const createRoleMutation = useMutation({
    mutationFn: async () => {
      setErrorMsg(null)
      setNotice(null)
      const code = newCode.trim().toUpperCase().replace(/\s+/g, '_')
      const name = newName.trim()
      if (!code || !name) throw new Error('Role code and display name are required.')
      const { error } = await supabase.from('institution_roles').insert({
        institution_id: institutionId,
        code,
        name,
        description: newDesc.trim() || null,
        org_tier: newOrgTier,
        office_group: newOfficeGroup,
        is_system: false,
      })
      if (error) throw error
      return name
    },
    onSuccess: (name) => {
      setNewCode('')
      setNewName('')
      setNewDesc('')
      setNotice(`Created custom role "${name}".`)
      queryClient.invalidateQueries({ queryKey: ['institution-roles-perms', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to create role'),
  })

  const seedDefaultsMutation = useMutation({
    mutationFn: async () => {
      setErrorMsg(null)
      const { data, error } = await supabase.rpc('seed_phase_b_roles_and_permissions', {
        p_institution_id: institutionId,
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: (count) => {
      setNotice(
        count > 0
          ? `Seeded ${count} default permission grant(s) and updated 3-tier office classifications.`
          : 'All default 3-tier roles and permissions are already synced.'
      )
      queryClient.invalidateQueries({ queryKey: ['institution-roles-perms', institutionId] })
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to sync default permissions'
      setErrorMsg(
        msg.includes('seed_phase_b_roles_and_permissions')
          ? 'Run supabase/migrations/0073_rbac_tiers_special_courses_and_elective_mapping.sql in Supabase SQL Editor first.'
          : msg
      )
    },
  })

  const toggleRoleActiveMutation = useMutation({
    mutationFn: async (role: InstitutionRoleRecord) => {
      const { error } = await supabase
        .from('institution_roles')
        .update({ is_active: !role.is_active })
        .eq('id', role.id)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['institution-roles-perms', institutionId] }),
  })

  const togglePermissionMutation = useMutation({
    mutationFn: async ({ roleId, permCode, existingId }: { roleId: string; permCode: string; existingId?: string }) => {
      if (existingId) {
        const { error } = await supabase.from('role_permissions').delete().eq('id', existingId)
        if (error) throw error
      } else {
        const { error } = await supabase.from('role_permissions').insert({
          institution_role_id: roleId,
          permission_code: permCode,
        })
        if (error) throw error
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['institution-roles-perms', institutionId] }),
  })

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
        <button
          type="button"
          onClick={() => setTierFilter('ALL')}
          className={cn(
            'text-left rounded-lg border p-3 bg-white transition',
            tierFilter === 'ALL' ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200 hover:bg-slate-50'
          )}
        >
          <p className="text-[10px] font-bold uppercase text-slate-500">All 3 Tiers</p>
          <p className="text-lg font-extrabold text-slate-900 mt-0.5">{roles.length} Roles</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Organization, Institution &amp; Dept</p>
        </button>

        {TIER_ORDER.map((tier) => {
          const info = ORG_TIER_META[tier]
          const Icon = TIER_ICONS[tier]
          return (
            <button
              key={tier}
              type="button"
              onClick={() => setTierFilter(tier)}
              className={cn(
                'text-left rounded-lg border p-3 bg-white transition',
                tierFilter === tier ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200 hover:bg-slate-50'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold', info.badgeCls)}>
                  <Icon className="h-3 w-3" />
                  {info.shortLabel}
                </span>
                <span className="font-mono font-bold text-slate-800">{tierCounts[tier]}</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">{info.description}</p>
            </button>
          )
        })}
      </div>

      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {canManage && (
        <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Create Custom Office / Department Role</h2>
            <button
              type="button"
              disabled={seedDefaultsMutation.isPending}
              onClick={() => seedDefaultsMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {seedDefaultsMutation.isPending ? 'Syncing...' : 'Sync Default 3-Tier Permissions'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
            <input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="Code (e.g. PLACEMENT_OFFICER)"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
            />
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Role Display Name"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 sm:col-span-2"
            />
            <select
              value={newOrgTier}
              onChange={(e) => setNewOrgTier(e.target.value as OrgTierCode)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
            >
              {TIER_ORDER.map((t) => (
                <option key={t} value={t}>
                  {ORG_TIER_META[t].shortLabel}
                </option>
              ))}
            </select>
            <select
              value={newOfficeGroup}
              onChange={(e) => setNewOfficeGroup(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
            >
              {Object.entries(OFFICE_GROUP_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => createRoleMutation.mutate()}
              disabled={createRoleMutation.isPending}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Role
            </button>
          </div>
          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Optional description of office / department responsibilities"
            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden max-h-[680px] overflow-y-auto">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600 sticky top-0 z-10">
            Scoped Office &amp; Dept Roles ({filteredRoles.length})
          </div>
          {isLoading ? (
            <div className="p-4 text-xs text-slate-500">Loading roles...</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {TIER_ORDER.map((tier) => {
                const items = groupedRoles.get(tier) ?? []
                if (items.length === 0) return null
                const info = ORG_TIER_META[tier]
                return (
                  <div key={tier}>
                    <div className="px-3 py-1.5 bg-slate-100/80 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      {info.label} ({items.length})
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {items.map(({ role, meta }) => (
                        <li
                          key={role.id}
                          onClick={() => setSelectedRoleId(role.id)}
                          className={cn(
                            'px-4 py-2.5 cursor-pointer flex items-center justify-between gap-2 transition',
                            activeRole?.id === role.id ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Shield className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                              <p className="text-xs font-semibold text-slate-900 truncate">{role.name}</p>
                            </div>
                            <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {role.code} · {(role.role_permissions ?? []).length} permissions
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {OFFICE_GROUP_LABELS[meta.office_group] ?? meta.office_group}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={cn(
                                'px-2 py-0.5 rounded-full text-[10px] font-semibold',
                                role.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                              )}
                            >
                              {role.is_active ? 'Active' : 'Off'}
                            </span>
                            {canManage && !role.is_system && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  toggleRoleActiveMutation.mutate(role)
                                }}
                                className="p-1 rounded text-slate-500 hover:bg-slate-200"
                                title={role.is_active ? 'Deactivate role' : 'Activate role'}
                              >
                                <Power className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 bg-white rounded-lg border border-slate-200 shadow-xs p-5">
          {!activeRole || !activeMeta ? (
            <p className="text-sm text-slate-500">Select a role to configure permissions.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">{activeRole.name}</h3>
                    <span
                      className={cn(
                        'rounded border px-2 py-0.5 text-[10px] font-bold',
                        ORG_TIER_META[activeMeta.org_tier].badgeCls
                      )}
                    >
                      {ORG_TIER_META[activeMeta.org_tier].shortLabel}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {OFFICE_GROUP_LABELS[activeMeta.office_group] ?? activeMeta.office_group}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    {activeRole.code} · {(activeRole.role_permissions ?? []).length} active permission(s)
                  </p>
                  {activeRole.description && (
                    <p className="text-xs text-slate-600 mt-1">{activeRole.description}</p>
                  )}
                </div>
                {activeRole.is_system && (
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-xs font-medium">
                    System Role
                  </span>
                )}
              </div>

              <div className="space-y-4">
                {groupedPermissions.map(([groupName, perms]) => (
                  <div key={groupName} className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      {groupName}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {perms.map((perm) => {
                        const existingId = activePermMap.get(perm.code)
                        const enabled = Boolean(existingId)
                        return (
                          <button
                            key={perm.code}
                            type="button"
                            disabled={!canManage || togglePermissionMutation.isPending}
                            onClick={() =>
                              togglePermissionMutation.mutate({
                                roleId: activeRole.id,
                                permCode: perm.code,
                                existingId,
                              })
                            }
                            className={cn(
                              'text-left p-2.5 rounded-lg border transition flex items-start gap-2.5 disabled:opacity-60',
                              enabled
                                ? 'border-indigo-300 bg-indigo-50/50'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            )}
                          >
                            <span
                              className={cn(
                                'mt-0.5 h-4 w-4 rounded flex items-center justify-center shrink-0 border',
                                enabled
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'border-slate-300 bg-white'
                              )}
                            >
                              {enabled && <Check className="h-3 w-3" />}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900">{perm.label}</p>
                              <p className="text-[10px] font-mono text-slate-500">{perm.code}</p>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
