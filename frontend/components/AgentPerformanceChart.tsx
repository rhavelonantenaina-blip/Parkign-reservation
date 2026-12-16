import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, UserPlus, Users } from 'lucide-react';
import {
  Lang,
  ParkingGarage,
  ReservationRecord,
  StaffAccount,
  TOTAL_SPOTS_PER_GARAGE,
} from '@backend';

interface AgentPerformanceChartProps {
  lang: Lang;
  allGarages: ParkingGarage[];
  staffAccounts: StaffAccount[];
  allReservations: ReservationRecord[];
  canManage: boolean;
  onNavigateAgents: () => void;
}

type ChartMetricMode = 'volumes' | 'rate';
type AgentScope = 'active' | 'all';

interface AgentPerfRow {
  id: string;
  shortLabel: string;
  fullName: string;
  email: string;
  badgeCode: string;
  shiftLabel: string;
  status: StaffAccount['status'];
  garageName: string;
  isPolyvalent: boolean;
  directBookings: number;
  directSpots: number;
  siteActiveBookings: number;
  siteActiveSpots: number;
  siteCompletedBookings: number;
  siteCompletedSpots: number;
  siteCancelledSpots: number;
  managedSpotsTotal: number;
  validationRatePct: number;
}

export function AgentPerformanceChart({
  lang,
  allGarages,
  staffAccounts,
  allReservations,
  canManage,
  onNavigateAgents,
}: AgentPerformanceChartProps) {
  const isFr = lang === 'fr';
  const [metricMode, setMetricMode] = useState<ChartMetricMode>('volumes');
  const [scope, setScope] = useState<AgentScope>('active');

  const garageById = useMemo(() => {
    const map = new Map<string, ParkingGarage>();
    for (const g of allGarages) {
      map.set(g.id, g);
    }
    return map;
  }, [allGarages]);

  const allParkingAgents = useMemo(
    () => staffAccounts.filter((s) => s.role === 'agent_parking'),
    [staffAccounts],
  );

  const visibleAgents = useMemo(() => {
    if (scope === 'active') {
      return allParkingAgents.filter((a) => a.status === 'active');
    }
    return allParkingAgents;
  }, [allParkingAgents, scope]);

  const rows: AgentPerfRow[] = useMemo(() => {
    return visibleAgents.map((agent) => {
      const normalizedEmail = agent.email.trim().toLowerCase();
      const assignedGarage = agent.assignedGarageId
        ? garageById.get(agent.assignedGarageId)
        : undefined;

      let directBookings = 0;
      let directSpots = 0;
      let siteActiveBookings = 0;
      let siteActiveSpots = 0;
      let siteCompletedBookings = 0;
      let siteCompletedSpots = 0;
      let siteCancelledSpots = 0;

      for (const r of allReservations) {
        const spotCount = r.spots.length;
        const isDirectValidator =
          r.status === 'completed' &&
          r.validatedBy?.email?.trim().toLowerCase() === normalizedEmail;

        if (isDirectValidator) {
          directBookings += 1;
          directSpots += spotCount;
        }

        const belongsToAssignedSite =
          Boolean(agent.assignedGarageId) && r.garageId === agent.assignedGarageId;

        if (belongsToAssignedSite) {
          if (r.status === 'active') {
            siteActiveBookings += 1;
            siteActiveSpots += spotCount;
          } else if (r.status === 'completed') {
            siteCompletedBookings += 1;
            siteCompletedSpots += spotCount;
          } else if (r.status === 'cancelled') {
            siteCancelledSpots += spotCount;
          }
        }
      }

      if (!agent.assignedGarageId) {
        siteCompletedBookings = directBookings;
        siteCompletedSpots = directSpots;
      }

      const managedSpotsTotal = siteActiveSpots + Math.max(directSpots, siteCompletedSpots);
      const denominator = siteCompletedSpots + siteActiveSpots + siteCancelledSpots;
      const validationRatePct =
        denominator > 0
          ? Math.round((Math.max(directSpots, siteCompletedSpots) / denominator) * 100)
          : directSpots > 0
            ? 100
            : 0;

      const firstToken = agent.fullName.trim().split(/\s+/)[0] || agent.badgeCode;

      return {
        id: agent.id,
        shortLabel: `${firstToken.slice(0, 10)} (${agent.badgeCode})`,
        fullName: agent.fullName,
        email: agent.email,
        badgeCode: agent.badgeCode,
        shiftLabel: agent.shiftLabel,
        status: agent.status,
        garageName: assignedGarage
          ? assignedGarage.name
          : isFr
            ? 'Tous sites (Polyvalent)'
            : 'All sites',
        isPolyvalent: !agent.assignedGarageId,
        directBookings,
        directSpots,
        siteActiveBookings,
        siteActiveSpots,
        siteCompletedBookings,
        siteCompletedSpots,
        siteCancelledSpots,
        managedSpotsTotal,
        validationRatePct,
      };
    });
  }, [visibleAgents, garageById, allReservations, isFr]);

  const totals = useMemo(() => {
    const totalDirectSpots = rows.reduce((acc, r) => acc + r.directSpots, 0);
    const totalDirectBookings = rows.reduce((acc, r) => acc + r.directBookings, 0);
    const totalActiveSupervised = rows.reduce((acc, r) => acc + r.siteActiveSpots, 0);
    const avgRate =
      rows.length > 0
        ? Math.round(rows.reduce((acc, r) => acc + r.validationRatePct, 0) / rows.length)
        : 0;
    return {
      totalDirectSpots,
      totalDirectBookings,
      totalActiveSupervised,
      avgRate,
    };
  }, [rows]);

  return (
    <section className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
      {/* Header & Controls */}
      <div className="p-5 sm:p-6 border-b border-zinc-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span>{isFr ? 'Supervision SuperAdmin' : 'SuperAdmin Oversight'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-zinc-700">
              {totals.totalDirectBookings}{' '}
              {isFr ? 'validation(s) directe(s)' : 'direct check-out(s)'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-emerald-700 font-semibold">
              {totals.totalActiveSupervised}{' '}
              {isFr ? 'place(s) active(s) suivie(s)' : 'active bays supervised'}
            </span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-bold text-zinc-950">
            {isFr
              ? 'Performance de validation & gestion des places par agent'
              : 'Parking Agent Validation & Bay Management Performance'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Scope filter */}
          <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
            <button
              type="button"
              onClick={() => setScope('active')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                scope === 'active'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {isFr ? 'Actifs' : 'Active'}
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {isFr ? 'Tous' : 'All'} ({allParkingAgents.length})
            </button>
          </div>

          {/* Metric view switch */}
          <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
            <button
              type="button"
              onClick={() => setMetricMode('volumes')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                metricMode === 'volumes'
                  ? 'bg-zinc-950 text-white shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {isFr ? 'Places & Validations' : 'Bays & Check-outs'}
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('rate')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                metricMode === 'rate'
                  ? 'bg-zinc-950 text-white shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {isFr ? 'Taux de clôture (%)' : 'Completion Rate (%)'}
            </button>
          </div>
        </div>
      </div>

      {/* Body */}
      {rows.length === 0 ? (
        <div className="p-10 text-center space-y-3">
          <Users className="w-8 h-8 text-zinc-400 mx-auto" />
          <div className="font-display text-sm font-bold text-zinc-950">
            {isFr
              ? 'Aucun agent de parking enregistré dans ce filtre'
              : 'No parking agents found in this filter'}
          </div>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            {isFr
              ? 'Ajoutez des agents de parking et affectez-les à vos sites pour suivre leurs validations de sorties et la gestion des 30 places.'
              : 'Create parking agents and assign them to facilities to track their bay check-outs.'}
          </p>
          {canManage && (
            <button
              type="button"
              onClick={onNavigateAgents}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 rounded-lg"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{isFr ? 'Ajouter un agent parking' : 'Add parking agent'}</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Chart & Legend */}
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              {metricMode === 'volumes' ? (
                <div className="flex flex-wrap items-center gap-4 text-zinc-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#0f172a]" />
                    <span>
                      {isFr ? 'Places validées par l’agent' : 'Agent-validated bays'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#059669]" />
                    <span>
                      {isFr ? 'Places actives supervisées' : 'Active supervised bays'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#94a3b8]" />
                    <span>
                      {isFr ? 'Total places clôturées (site)' : 'Site completed bays'}
                    </span>
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-4 text-zinc-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#059669]" />
                    <span>
                      {isFr
                        ? `Taux de clôture par agent (moyenne : ${totals.avgRate}%)`
                        : `Completion rate per agent (avg: ${totals.avgRate}%)`}
                    </span>
                  </span>
                </div>
              )}

              <span className="font-mono tabular-nums text-[11px] text-zinc-500">
                {rows.length} {isFr ? 'agent(s) affiché(s)' : 'agent(s) shown'}
              </span>
            </div>

            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {metricMode === 'volumes' ? (
                  <BarChart
                    data={rows}
                    margin={{ top: 8, right: 12, left: -14, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e4e4e7"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 11, fill: '#52525b' }}
                      tickLine={false}
                      axisLine={{ stroke: '#e4e4e7' }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#52525b' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as AgentPerfRow | undefined;
                        if (!row) return null;
                        return (
                          <div className="bg-white border border-zinc-200 rounded-xl p-3 shadow-md text-xs space-y-1.5 min-w-[230px]">
                            <div className="font-semibold text-zinc-950">
                              {row.fullName}{' '}
                              <span className="font-mono text-zinc-500">
                                · {row.badgeCode}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {row.garageName} · {row.shiftLabel}
                            </div>
                            <div className="pt-1.5 border-t border-zinc-100 space-y-1 font-mono tabular-nums">
                              <div className="flex justify-between gap-4">
                                <span className="text-zinc-600">
                                  {isFr ? 'Validations agent :' : 'Agent check-outs:'}
                                </span>
                                <span className="font-bold text-zinc-950">
                                  {row.directSpots} pl. ({row.directBookings} doss.)
                                </span>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-emerald-700">
                                  {isFr ? 'Places actives (site) :' : 'Active bays:'}
                                </span>
                                <span className="font-bold text-emerald-700">
                                  {row.siteActiveSpots} / {TOTAL_SPOTS_PER_GARAGE}
                                </span>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-zinc-500">
                                  {isFr ? 'Clôturées (site) :' : 'Site completed:'}
                                </span>
                                <span className="font-semibold text-zinc-800">
                                  {row.siteCompletedSpots} pl.
                                </span>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-zinc-500">
                                  {isFr ? 'Taux clôture :' : 'Rate:'}
                                </span>
                                <span className="font-bold text-zinc-950">
                                  {row.validationRatePct}%
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="directSpots"
                      fill="#0f172a"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="siteActiveSpots"
                      fill="#059669"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="siteCompletedSpots"
                      fill="#94a3b8"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                ) : (
                  <BarChart
                    data={rows}
                    margin={{ top: 8, right: 12, left: -10, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e4e4e7"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 11, fill: '#52525b' }}
                      tickLine={false}
                      axisLine={{ stroke: '#e4e4e7' }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#52525b' }}
                      tickFormatter={(v: number) => `${v}%`}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as AgentPerfRow | undefined;
                        if (!row) return null;
                        return (
                          <div className="bg-white border border-zinc-200 rounded-xl p-3 shadow-md text-xs space-y-1 min-w-[210px]">
                            <div className="font-semibold text-zinc-950">
                              {row.fullName} ({row.badgeCode})
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {row.garageName}
                            </div>
                            <div className="pt-1 border-t border-zinc-100 font-mono tabular-nums flex justify-between gap-4">
                              <span className="text-zinc-600">
                                {isFr ? 'Efficacité clôture :' : 'Completion rate:'}
                              </span>
                              <span className="font-bold text-emerald-700">
                                {row.validationRatePct}%
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="validationRatePct"
                      fill="#059669"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={42}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Per-Agent Performance Ledger */}
          <div className="border-t border-zinc-200 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">
                    {isFr ? 'Agent & Badge' : 'Agent & Badge'}
                  </th>
                  <th className="py-2.5 px-4 font-semibold">
                    {isFr ? 'Parking tenu' : 'Assigned Site'}
                  </th>
                  <th className="py-2.5 px-4 font-semibold text-right">
                    {isFr ? 'Sorties validées' : 'Direct Check-outs'}
                  </th>
                  <th className="py-2.5 px-4 font-semibold text-right">
                    {isFr ? 'Places actives / 30' : 'Active Bays / 30'}
                  </th>
                  <th className="py-2.5 px-4 font-semibold">
                    {isFr ? 'Taux de validation' : 'Validation Rate'}
                  </th>
                  <th className="py-2.5 px-4 font-semibold text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-zinc-50/80">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-zinc-950">{row.fullName}</div>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {row.badgeCode} · {row.shiftLabel}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-zinc-700 max-w-[200px] truncate">
                      {row.garageName}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <span className="font-bold text-zinc-950">
                        {row.directSpots} pl.
                      </span>
                      <span className="text-zinc-400"> · </span>
                      <span className="text-zinc-600">{row.directBookings} doss.</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {row.isPolyvalent ? (
                        <span className="text-zinc-400">—</span>
                      ) : (
                        <span>
                          <span className="font-bold text-emerald-700">
                            {row.siteActiveSpots}
                          </span>
                          <span className="text-zinc-400">
                            {' '}
                            / {TOTAL_SPOTS_PER_GARAGE}
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5 min-w-[120px]">
                        <div className="flex-1 h-1.5 rounded-full bg-zinc-200 overflow-hidden">
                          <div
                            className="h-full bg-zinc-950 rounded-full transition-all duration-300"
                            style={{ width: `${row.validationRatePct}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-zinc-900 w-9 text-right">
                          {row.validationRatePct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {row.status === 'active' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isFr ? 'Actif' : 'Active'}</span>
                        </span>
                      ) : (
                        <span className="font-semibold text-amber-700">
                          {isFr ? 'Suspendu' : 'Suspended'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
