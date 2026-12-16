import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Building2,
  CalendarCheck,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  formatAriary,
  Lang,
  ParkingGarage,
  ReservationRecord,
  slotToLabel,
  StaffAccount,
  TOTAL_SPOTS_PER_GARAGE,
} from '@backend';

import { AgentPerformanceChart } from './AgentPerformanceChart';

interface BackofficeOverviewProps {
  lang: Lang;
  isSuperAdmin: boolean;
  allGarages: ParkingGarage[];
  staffAccounts: StaffAccount[];
  allReservations: ReservationRecord[];
  canManage: boolean;
  onNavigateTab: (tab: 'overview' | 'agents' | 'garages' | 'reservations') => void;
  onAssignAgentToGarage: (garageId: string) => void;
}

export function BackofficeOverview({
  lang,
  isSuperAdmin,
  allGarages,
  staffAccounts,
  allReservations,
  canManage,
  onNavigateTab,
  onAssignAgentToGarage,
}: BackofficeOverviewProps) {
  const isFr = lang === 'fr';

  const activeGarages = useMemo(
    () => allGarages.filter((g) => (g.status ?? 'active') === 'active'),
    [allGarages],
  );

  const activeAgents = useMemo(
    () =>
      staffAccounts.filter(
        (s) => s.status === 'active' && s.role === 'agent_parking',
      ),
    [staffAccounts],
  );

  const activeAdmins = useMemo(
    () =>
      staffAccounts.filter(
        (s) =>
          s.status === 'active' &&
          (s.role === 'admin' || s.role === 'superadmin'),
      ),
    [staffAccounts],
  );

  const agentCountsByGarage = useMemo(() => {
    const map = new Map<string, number>();
    for (const agent of activeAgents) {
      if (!agent.assignedGarageId) continue;
      map.set(agent.assignedGarageId, (map.get(agent.assignedGarageId) ?? 0) + 1);
    }
    return map;
  }, [activeAgents]);

  const uncoveredCount = useMemo(
    () => allGarages.filter((g) => (agentCountsByGarage.get(g.id) ?? 0) === 0).length,
    [allGarages, agentCountsByGarage],
  );

  const coveredCount = allGarages.length - uncoveredCount;
  const coveragePct =
    allGarages.length > 0 ? Math.round((coveredCount / allGarages.length) * 100) : 0;

  const activeBookings = useMemo(
    () => allReservations.filter((r) => r.status === 'active'),
    [allReservations],
  );

  const totalRevenue = useMemo(
    () =>
      allReservations
        .filter((r) => r.status !== 'cancelled')
        .reduce((sum, r) => sum + r.totalAmount, 0),
    [allReservations],
  );

  const sitePerformanceData = useMemo(() => {
    const revMap = new Map<string, { revenue: number; bookings: number }>();
    for (const r of allReservations) {
      if (r.status === 'cancelled') continue;
      const entry = revMap.get(r.garageId) ?? { revenue: 0, bookings: 0 };
      entry.revenue += r.totalAmount;
      entry.bookings += 1;
      revMap.set(r.garageId, entry);
    }

    return allGarages.map((g) => {
      const stats = revMap.get(g.id) ?? { revenue: 0, bookings: 0 };
      const shortName = g.name
        .replace(/^Parking\s+/i, '')
        .split(/[\s—]+/)[0]
        .slice(0, 14);
      return {
        id: g.id,
        name: shortName,
        fullName: g.name,
        revenueK: Math.round(stats.revenue / 1000),
        revenueMga: stats.revenue,
        bookings: stats.bookings,
        agents: agentCountsByGarage.get(g.id) ?? 0,
      };
    });
  }, [allGarages, allReservations, agentCountsByGarage]);

  const recentReservations = useMemo(
    () => allReservations.slice(0, 6),
    [allReservations],
  );

  return (
    <div className="space-y-6">
      {/* 4-Column Operational KPI Strip */}
      <div className="bg-white border border-zinc-200 rounded-2xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200">
        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Volume encaissé (hors annulations)' : 'Gross Revenue (MGA)'}</span>
            <CalendarCheck className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {formatAriary(totalRevenue)}
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            {allReservations.length} {isFr ? 'réservations enregistrées' : 'total bookings'}
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Réservations actives' : 'Active Bookings'}</span>
            <Building2 className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {activeBookings.length}
          </div>
          <div className="text-xs text-emerald-700 font-medium font-mono tabular-nums">
            {activeGarages.length * TOTAL_SPOTS_PER_GARAGE}{' '}
            {isFr ? 'places totales disponibles' : 'total managed bays'}
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Couverture des parkings' : 'Site Staffing Coverage'}</span>
            <Users className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {coveredCount}
            <span className="text-sm font-normal text-zinc-400"> / {allGarages.length}</span>
            <span className="ml-2 text-xs font-semibold text-zinc-600">({coveragePct}%)</span>
          </div>
          <div className="text-xs text-zinc-500">
            {uncoveredCount > 0 ? (
              <span className="text-amber-700 font-medium">
                {uncoveredCount} {isFr ? 'site(s) sans agent' : 'site(s) unassigned'}
              </span>
            ) : (
              <span className="text-emerald-700 font-medium">
                {isFr ? 'Tous les sites dotés d’agents' : 'All sites staffed'}
              </span>
            )}
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Effectif Backoffice & Terrain' : 'Active Workforce'}</span>
            <UserPlus className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {activeAgents.length + activeAdmins.length}
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            {activeAgents.length} {isFr ? 'agent(s) parking' : 'agents'} · {activeAdmins.length}{' '}
            admin(s)
          </div>
        </div>
      </div>

      {/* SuperAdmin Agent Validation & Spot Management Summary Chart */}
      {isSuperAdmin && (
        <AgentPerformanceChart
          lang={lang}
          allGarages={allGarages}
          staffAccounts={staffAccounts}
          allReservations={allReservations}
          canManage={canManage}
          onNavigateAgents={() => onNavigateTab('agents')}
        />
      )}

      {/* Main Analytics + Site Staffing Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Revenue & Bookings by Parking Chart (7 cols) */}
        <div className="xl:col-span-7 bg-white border border-zinc-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-zinc-950">
                {isFr
                  ? 'Performance financière par parking (k Ar)'
                  : 'Revenue Performance by Parking Site (k MGA)'}
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {isFr
                  ? 'Revenus cumulés des réservations cloud hors annulations'
                  : 'Cumulative cloud booking volume excluding cancellations'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('reservations')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-700 hover:text-zinc-950 whitespace-nowrap"
            >
              <span>{isFr ? 'Journal complet' : 'Full ledger'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={sitePerformanceData}
                margin={{ top: 8, right: 12, left: -10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#52525b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#e4e4e7' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#52525b' }}
                  tickFormatter={(v: number) => `${v}k`}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #e4e4e7',
                    borderRadius: '10px',
                    fontSize: '12px',
                    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.06)',
                  }}
                  formatter={(_value, _name, item) => {
                    const payload = item?.payload as
                      | { revenueMga?: number; bookings?: number }
                      | undefined;
                    return [
                      `${formatAriary(payload?.revenueMga ?? 0)} (${payload?.bookings ?? 0} rés.)`,
                      isFr ? 'Volume' : 'Revenue',
                    ];
                  }}
                />
                <Bar
                  dataKey="revenueK"
                  fill="#0f172a"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={44}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Site Staffing & Uncovered Alerts Matrix (5 cols) */}
        <div className="xl:col-span-5 bg-white border border-zinc-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-zinc-950">
                {isFr ? 'Dotation en agents par site' : 'Site Staffing Matrix'}
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {isFr
                  ? 'Visibilité temps réel des sites couverts et postes ouverts'
                  : 'Live view of covered facilities and open agent slots'}
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => onNavigateTab('agents')}
                className="text-xs font-semibold text-zinc-900 hover:underline whitespace-nowrap"
              >
                {isFr ? 'Gérer agents →' : 'Manage →'}
              </button>
            )}
          </div>

          <div className="divide-y divide-zinc-100">
            {allGarages.map((g) => {
              const count = agentCountsByGarage.get(g.id) ?? 0;
              const isActive = (g.status ?? 'active') === 'active';
              return (
                <div
                  key={g.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 truncate">
                      {g.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 font-mono tabular-nums truncate">
                      {g.city} · {formatAriary(g.hourlyRate)}/h ·{' '}
                      {isActive
                        ? isFr
                          ? 'En ligne'
                          : 'Live'
                        : 'Maintenance'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {count > 0 ? (
                      <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700">
                        {count} {isFr ? 'agent' : 'agent'}
                        {count > 1 ? 's' : ''}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>{isFr ? '0 agent' : 'Open'}</span>
                      </span>
                    )}

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => onAssignAgentToGarage(g.id)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        {count === 0
                          ? isFr
                            ? 'Affecter'
                            : 'Assign'
                          : isFr
                            ? '+ Agent'
                            : '+ Agent'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Activity Ledger */}
      <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-zinc-950">
              {isFr ? 'Activité récente des réservations' : 'Recent Reservation Activity'}
            </h2>
            <p className="text-xs text-zinc-500">
              {isFr
                ? 'Dernières transactions client et statut des rappels SMS T-15 min'
                : 'Latest driver bookings and T-15 min SMS alert status'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('reservations')}
            className="text-xs font-semibold text-zinc-700 hover:text-zinc-950 whitespace-nowrap"
          >
            {isFr ? 'Voir tout →' : 'View all →'}
          </button>
        </div>

        {recentReservations.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            {isFr
              ? 'Aucune réservation enregistrée sur le cloud pour le moment.'
              : 'No cloud reservations recorded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[720px]">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Code</th>
                  <th className="py-2.5 px-4 font-semibold">Client</th>
                  <th className="py-2.5 px-4 font-semibold">Parking</th>
                  <th className="py-2.5 px-4 font-semibold">
                    {isFr ? 'Créneau & Places' : 'Window & Bays'}
                  </th>
                  <th className="py-2.5 px-4 font-semibold text-right">Montant</th>
                  <th className="py-2.5 px-4 font-semibold">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {recentReservations.map((r) => {
                  const firstSlot = r.spots[0]?.startSlot ?? 0;
                  const lastSlot = r.spots[0]?.endSlot ?? 1;
                  return (
                    <tr key={r.id} className="hover:bg-zinc-50/80">
                      <td className="py-2.5 px-4 font-mono font-semibold text-zinc-900">
                        {r.confirmationCode}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="font-medium text-zinc-900">
                          {r.paymentSummary.cardholderName}
                        </span>
                        <span className="text-zinc-400"> · </span>
                        <span className="text-zinc-500">
                          {r.paymentSummary.receiptEmail}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-zinc-700 truncate max-w-[180px]">
                        {r.garageName}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-zinc-600">
                        {r.reservationDate} · {slotToLabel(firstSlot, isFr)}–
                        {slotToLabel(lastSlot, isFr)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-zinc-900">
                        {formatAriary(r.totalAmount)}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`font-semibold ${
                            r.status === 'active'
                              ? 'text-emerald-700'
                              : r.status === 'completed'
                                ? 'text-zinc-600'
                                : 'text-red-600'
                          }`}
                        >
                          {r.status === 'active'
                            ? isFr
                              ? 'Active'
                              : 'Active'
                            : r.status === 'completed'
                              ? isFr
                                ? 'Clôturée'
                                : 'Completed'
                              : isFr
                                ? 'Annulée'
                                : 'Cancelled'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
