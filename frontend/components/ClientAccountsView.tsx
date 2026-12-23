import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck,
  Download,
  Eye,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AuthUserSummary,
  BOOTSTRAPPED_SUPERADMIN_EMAILS,
  ClientUserProfile,
  formatAriary,
  Lang,
  recordBackofficeAudit,
  ReservationRecord,
  slotToLabel,
  StaffAccount,
  StaffRole,
} from '@backend';

interface ClientAccountsViewProps {
  lang: Lang;
  actor: AuthUserSummary;
  staffRole: StaffRole;
  clientProfiles: ClientUserProfile[];
  loading: boolean;
  error: string | null;
  staffAccounts: StaffAccount[];
  allReservations: ReservationRecord[];
  globalSearch: string;
}

type ClientFilter = 'all' | 'with_bookings' | 'active_now' | 'no_bookings';

interface EnrichedClientRow extends ClientUserProfile {
  isStaffEmail: boolean;
  effectivePhone: string;
  reservations: ReservationRecord[];
  totalBookings: number;
  activeBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  totalSpentMga: number;
  lastReservationDate: string;
}

function sanitizeCsvCell(value: string): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function formatIsoDate(iso: string, isFr: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(isFr ? 'fr-FR' : 'en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatIsoDateTime(iso: string, isFr: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(isFr ? 'fr-FR' : 'en-US', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ClientAccountsView({
  lang,
  actor,
  staffRole,
  clientProfiles,
  loading,
  error,
  staffAccounts,
  allReservations,
  globalSearch,
}: ClientAccountsViewProps) {
  const isFr = lang === 'fr';
  const [filter, setFilter] = useState<ClientFilter>('all');
  const [includeStaffProfiles, setIncludeStaffProfiles] = useState(false);
  const [selectedClient, setSelectedClient] = useState<EnrichedClientRow | null>(null);

  const staffEmailSet = useMemo(() => {
    const set = new Set<string>();
    for (const email of BOOTSTRAPPED_SUPERADMIN_EMAILS) {
      set.add(email.toLowerCase());
    }
    for (const staff of staffAccounts) {
      if (staff.email) set.add(staff.email.toLowerCase());
    }
    return set;
  }, [staffAccounts]);

  const reservationsByUid = useMemo(() => {
    const map = new Map<string, ReservationRecord[]>();
    for (const res of allReservations) {
      if (!res.userId) continue;
      const list = map.get(res.userId) ?? [];
      list.push(res);
      map.set(res.userId, list);
    }
    return map;
  }, [allReservations]);

  const enrichedClients = useMemo<EnrichedClientRow[]>(() => {
    return clientProfiles.map((profile) => {
      const emailLower = profile.email.toLowerCase();
      const isStaffEmail = emailLower !== '' && staffEmailSet.has(emailLower);
      const userRes = reservationsByUid.get(profile.uid) ?? [];
      const activeBookings = userRes.filter((r) => r.status === 'active').length;
      const completedBookings = userRes.filter((r) => r.status === 'completed').length;
      const cancelledBookings = userRes.filter((r) => r.status === 'cancelled').length;
      const totalSpentMga = userRes
        .filter((r) => r.status !== 'cancelled')
        .reduce((sum, r) => sum + r.totalAmount, 0);
      const lastReservationDate = userRes[0]?.reservationDate ?? '';
      const smsFallback =
        userRes.find((r) => r.smsReminder?.phoneNumber)?.smsReminder?.phoneNumber ?? '';

      return {
        ...profile,
        isStaffEmail,
        effectivePhone: profile.phoneNumber || smsFallback,
        reservations: userRes,
        totalBookings: userRes.length,
        activeBookings,
        completedBookings,
        cancelledBookings,
        totalSpentMga,
        lastReservationDate,
      };
    });
  }, [clientProfiles, staffEmailSet, reservationsByUid]);

  const baseScopeClients = useMemo(() => {
    return includeStaffProfiles
      ? enrichedClients
      : enrichedClients.filter((c) => !c.isStaffEmail);
  }, [enrichedClients, includeStaffProfiles]);

  const kpis = useMemo(() => {
    const pureClients = enrichedClients.filter((c) => !c.isStaffEmail);
    const withBookings = pureClients.filter((c) => c.totalBookings > 0).length;
    const activeNow = pureClients.filter((c) => c.activeBookings > 0).length;
    const totalVolumeMga = pureClients.reduce((sum, c) => sum + c.totalSpentMga, 0);
    return {
      totalClients: pureClients.length,
      withBookings,
      activeNow,
      totalVolumeMga,
    };
  }, [enrichedClients]);

  const filteredClients = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return baseScopeClients.filter((c) => {
      if (filter === 'with_bookings' && c.totalBookings === 0) return false;
      if (filter === 'active_now' && c.activeBookings === 0) return false;
      if (filter === 'no_bookings' && c.totalBookings > 0) return false;
      if (!q) return true;
      return (
        c.displayName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.effectivePhone.toLowerCase().includes(q) ||
        c.uid.toLowerCase().includes(q)
      );
    });
  }, [baseScopeClients, filter, globalSearch]);

  const handleExportCsv = () => {
    const headers = [
      'UID',
      'Nom',
      'Email',
      'Telephone',
      'Type',
      'Reservations_Total',
      'Reservations_Actives',
      'Volume_MGA',
      'Derniere_Reservation',
      'Inscription_ISO',
    ];
    const rows = filteredClients.map((c) =>
      [
        c.uid,
        c.displayName,
        c.email,
        c.effectivePhone || '-',
        c.isStaffEmail ? 'Staff/Client' : 'Client',
        String(c.totalBookings),
        String(c.activeBookings),
        String(c.totalSpentMga),
        c.lastReservationDate || '-',
        c.createdAtIso || '-',
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );
    const csv = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parkgrid-comptes-clients-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    void recordBackofficeAudit({
      actor,
      actorRole: staffRole,
      action: 'clients_csv_export',
      targetType: 'session',
      targetId: 'users_directory',
      details: `Export CSV de ${filteredClients.length} compte(s) client(s)`,
    });
  };

  const staffProfileCount = enrichedClients.filter((c) => c.isStaffEmail).length;

  return (
    <div className="space-y-6">
      {/* 4-Metric Client Accounts KPI Strip */}
      <div className="bg-white border border-zinc-200 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200">
        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Comptes clients inscrits' : 'Registered Client Accounts'}</span>
            <Users className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {kpis.totalClients}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Clients ayant réservé' : 'Clients with Bookings'}</span>
            <UserCheck className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {kpis.withBookings}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Stationnements en cours' : 'Active Parkers'}</span>
            <CalendarCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700">
            {kpis.activeNow}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Volume cumulé clients' : 'Client Spend Volume'}</span>
            <ShieldCheck className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {formatAriary(kpis.totalVolumeMga)}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-xs text-red-900 flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter & Export Toolbar */}
      <div className="bg-white border border-zinc-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 rounded-lg">
            {(
              [
                { id: 'all', label: isFr ? 'Tous' : 'All' },
                {
                  id: 'with_bookings',
                  label: isFr ? 'Avec réservations' : 'With bookings',
                },
                {
                  id: 'active_now',
                  label: isFr ? 'Actifs en cours' : 'Active now',
                },
                {
                  id: 'no_bookings',
                  label: isFr ? 'Sans réservation' : 'No bookings',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  filter === opt.id
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {staffProfileCount > 0 && (
            <label className="inline-flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none px-2">
              <input
                type="checkbox"
                checked={includeStaffProfiles}
                onChange={(e) => setIncludeStaffProfiles(e.target.checked)}
                className="accent-zinc-950 rounded"
              />
              <span>
                {isFr
                  ? `Inclure comptes staff (${staffProfileCount})`
                  : `Include staff profiles (${staffProfileCount})`}
              </span>
            </label>
          )}
        </div>

        <button
          type="button"
          disabled={filteredClients.length === 0}
          onClick={handleExportCsv}
          className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 disabled:opacity-50 rounded-lg whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{isFr ? 'Exporter CSV' : 'Export CSV'}</span>
        </button>
      </div>

      {/* Client Accounts Table */}
      <div className="bg-white border border-zinc-200 rounded-2xl overflow-x-auto">
        {loading && clientProfiles.length === 0 ? (
          <div className="py-12 px-6 flex items-center justify-center gap-2.5 text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>
              {isFr
                ? 'Chargement des comptes clients depuis Firestore…'
                : 'Loading client accounts from Firestore…'}
            </span>
          </div>
        ) : (
          <table className="w-full text-left text-xs min-w-[860px]">
            <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
              <tr>
                <th className="py-3 px-4 font-semibold">
                  {isFr ? 'Client & E-mail' : 'Client & Email'}
                </th>
                <th className="py-3 px-4 font-semibold">
                  {isFr ? 'Téléphone' : 'Phone'}
                </th>
                <th className="py-3 px-4 font-semibold text-right">
                  {isFr ? 'Réservations' : 'Bookings'}
                </th>
                <th className="py-3 px-4 font-semibold text-right">
                  {isFr ? 'Volume payé' : 'Total Spent'}
                </th>
                <th className="py-3 px-4 font-semibold">
                  {isFr ? 'Inscription' : 'Registered'}
                </th>
                <th className="py-3 px-4 font-semibold">
                  {isFr ? 'Dernière activité' : 'Last Activity'}
                </th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredClients.map((client) => (
                <tr key={client.uid} className="hover:bg-zinc-50/70">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-zinc-950">
                        {client.displayName}
                      </span>
                      {client.isStaffEmail && (
                        <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-zinc-900 text-white rounded">
                          Staff
                        </span>
                      )}
                    </div>
                    <div className="text-zinc-500 flex items-center gap-1 mt-0.5">
                      <Mail className="w-3 h-3 text-zinc-400 shrink-0" />
                      <span className="truncate max-w-[230px]">
                        {client.email || '—'}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-zinc-700">
                    {client.effectivePhone ? (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3 text-zinc-400" />
                        <span>{client.effectivePhone}</span>
                      </span>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    <span className="font-bold text-zinc-950">
                      {client.totalBookings}
                    </span>
                    {client.activeBookings > 0 && (
                      <span className="ml-1.5 text-[11px] font-semibold text-emerald-700">
                        ({client.activeBookings}{' '}
                        {isFr ? 'act.' : 'act'})
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-zinc-900">
                    {formatAriary(client.totalSpentMga)}
                  </td>
                  <td className="py-3 px-4 text-zinc-600 whitespace-nowrap">
                    {formatIsoDate(client.createdAtIso, isFr)}
                  </td>
                  <td className="py-3 px-4 text-zinc-600 whitespace-nowrap">
                    {formatIsoDateTime(client.updatedAtIso || client.createdAtIso, isFr)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedClient(client)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-semibold whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isFr ? 'Détails' : 'Details'}</span>
                    </button>
                  </td>
                </tr>
              ))}
              {filteredClients.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 px-6 text-center text-zinc-500">
                    {isFr
                      ? 'Aucun compte client ne correspond à ces critères.'
                      : 'No client accounts match these filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Client Account Detail Modal */}
      {selectedClient && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-zinc-200 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-zinc-950 truncate">
                  {selectedClient.displayName}
                </h2>
                <p className="text-xs text-zinc-500 font-mono truncate">
                  {selectedClient.email} · UID: {selectedClient.uid}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedClient(null)}
                aria-label={isFr ? 'Fermer' : 'Close'}
                className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                  <div className="text-zinc-500">
                    {isFr ? 'Téléphone' : 'Phone'}
                  </div>
                  <div className="font-mono font-semibold text-zinc-950 mt-0.5 truncate">
                    {selectedClient.effectivePhone || '—'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                  <div className="text-zinc-500">
                    {isFr ? 'Réservations' : 'Bookings'}
                  </div>
                  <div className="font-mono font-bold text-zinc-950 mt-0.5">
                    {selectedClient.totalBookings} ({selectedClient.activeBookings}{' '}
                    {isFr ? 'act.' : 'act'})
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                  <div className="text-zinc-500">
                    {isFr ? 'Total payé' : 'Total Spent'}
                  </div>
                  <div className="font-mono font-bold text-zinc-950 mt-0.5">
                    {formatAriary(selectedClient.totalSpentMga)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                  <div className="text-zinc-500">
                    {isFr ? 'Inscrit le' : 'Registered'}
                  </div>
                  <div className="font-semibold text-zinc-950 mt-0.5">
                    {formatIsoDate(selectedClient.createdAtIso, isFr)}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="font-display font-bold text-sm text-zinc-950">
                  {isFr
                    ? `Historique des réservations (${selectedClient.reservations.length})`
                    : `Reservation History (${selectedClient.reservations.length})`}
                </h3>

                {selectedClient.reservations.length === 0 ? (
                  <div className="p-5 rounded-xl bg-zinc-50 border border-zinc-200 text-center text-zinc-500">
                    {isFr
                      ? 'Aucune réservation enregistrée pour ce compte client.'
                      : 'No reservations recorded for this client account.'}
                  </div>
                ) : (
                  <div className="border border-zinc-200 rounded-xl overflow-hidden divide-y divide-zinc-100">
                    {selectedClient.reservations.map((r) => (
                      <div
                        key={r.id}
                        className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-zinc-950">
                              {r.confirmationCode}
                            </span>
                            <span className="text-zinc-700 font-medium truncate">
                              {r.garageName}
                            </span>
                          </div>
                          <div className="text-[11px] text-zinc-500 font-mono">
                            {r.reservationDate} ·{' '}
                            {r.spots
                              .map(
                                (s) =>
                                  `P${String(s.spotNumber).padStart(2, '0')} (${slotToLabel(s.startSlot, isFr)}–${slotToLabel(s.endSlot, isFr)})`,
                              )
                              .join(', ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono font-bold text-zinc-950">
                            {formatAriary(r.totalAmount)}
                          </span>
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
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
