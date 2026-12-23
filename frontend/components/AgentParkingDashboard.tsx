import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  Power,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import {
  AuthUserSummary,
  formatAriary,
  getTodayDateString,
  Lang,
  ParkingGarage,
  ReservationRecord,
  slotToLabel,
  SpotLockRecord,
  StaffAccount,
  StaffRole,
  subscribeGarageSpotLocks,
  TOTAL_SPOTS_PER_GARAGE,
  updateBackofficeReservationStatus,
  updateGarageAvailabilityStatus,
} from '@backend';

interface AgentParkingDashboardProps {
  lang: Lang;
  actor: AuthUserSummary;
  staffRole: StaffRole;
  staffAccount: StaffAccount | null;
  allGarages: ParkingGarage[];
  cloudGarageIds: string[];
  allReservations: ReservationRecord[];
  globalSearch: string;
  onFeedback: (msg: { tone: 'success' | 'error'; text: string } | null) => void;
}

type AvailabilityFilter = 'all' | 'free' | 'occupied';
type InspectionMode = 'live' | 'custom';

function computeCurrentHalfHourSlot(): number {
  const now = new Date();
  const slot = Math.floor((now.getHours() * 60 + now.getMinutes()) / 30);
  return Math.max(0, Math.min(46, slot));
}

export function AgentParkingDashboard({
  lang,
  actor,
  staffRole,
  staffAccount,
  allGarages,
  cloudGarageIds,
  allReservations,
  globalSearch,
  onFeedback,
}: AgentParkingDashboardProps) {
  const isFr = lang === 'fr';
  const todayStr = getTodayDateString();
  const isAdminOrSuper = staffRole === 'superadmin' || staffRole === 'admin';
  const assignedGarageId = staffAccount?.assignedGarageId || '';
  const isPolyvalent = isAdminOrSuper || assignedGarageId === '';

  const [selectedGarageId, setSelectedGarageId] = useState<string>(() => {
    if (assignedGarageId && allGarages.some((g) => g.id === assignedGarageId)) {
      return assignedGarageId;
    }
    return allGarages[0]?.id || '';
  });

  useEffect(() => {
    if (assignedGarageId && allGarages.some((g) => g.id === assignedGarageId)) {
      setSelectedGarageId(assignedGarageId);
    } else if (!allGarages.some((g) => g.id === selectedGarageId) && allGarages[0]) {
      setSelectedGarageId(allGarages[0].id);
    }
  }, [assignedGarageId, allGarages, selectedGarageId]);

  const targetGarage = useMemo(
    () =>
      allGarages.find((g) => g.id === selectedGarageId) ||
      allGarages[0] ||
      null,
    [allGarages, selectedGarageId],
  );

  const [inspectMode, setInspectMode] = useState<InspectionMode>('live');
  const [inspectDate, setInspectDate] = useState<string>(todayStr);
  const [nowSlot, setNowSlot] = useState<number>(() => computeCurrentHalfHourSlot());
  const [customStartSlot, setCustomStartSlot] = useState<number>(() =>
    computeCurrentHalfHourSlot(),
  );
  const [customEndSlot, setCustomEndSlot] = useState<number>(() =>
    Math.min(47, computeCurrentHalfHourSlot() + 4),
  );
  const [bayFilter, setBayFilter] = useState<AvailabilityFilter>('all');
  const [selectedSpotNumber, setSelectedSpotNumber] = useState<number>(1);
  const [spotLocks, setSpotLocks] = useState<SpotLockRecord[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSlot(computeCurrentHalfHourSlot());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!targetGarage?.id) {
      setSpotLocks([]);
      return;
    }
    const effectiveDate = inspectMode === 'live' ? todayStr : inspectDate;
    return subscribeGarageSpotLocks(targetGarage.id, effectiveDate, (locks) => {
      setSpotLocks(locks);
    });
  }, [targetGarage?.id, inspectMode, inspectDate, todayStr]);

  const effectiveDate = inspectMode === 'live' ? todayStr : inspectDate;
  const activeStartSlot = inspectMode === 'live' ? nowSlot : customStartSlot;
  const activeEndSlot =
    inspectMode === 'live' ? Math.min(47, nowSlot + 1) : customEndSlot;

  const reservationById = useMemo(() => {
    const map = new Map<string, ReservationRecord>();
    for (const r of allReservations) {
      map.set(r.id, r);
    }
    return map;
  }, [allReservations]);

  const bayStates = useMemo(() => {
    const total = targetGarage?.totalSpots || TOTAL_SPOTS_PER_GARAGE;
    const isGarageClosed = (targetGarage?.status ?? 'active') === 'maintenance';

    return Array.from({ length: total }, (_, idx) => {
      const spotNumber = idx + 1;
      const locksForBay = spotLocks
        .filter((l) => l.status === 'reserved' && l.spotNumber === spotNumber)
        .sort((a, b) => a.startSlot - b.startSlot);

      const activeLock =
        locksForBay.find(
          (l) => l.startSlot < activeEndSlot && activeStartSlot < l.endSlot,
        ) || null;

      const upcomingLock =
        locksForBay.find((l) => l.startSlot >= activeEndSlot) || null;

      const activeReservation = activeLock
        ? reservationById.get(activeLock.reservationId) || null
        : null;

      const isOccupied = Boolean(activeLock);
      const isAvailable = !isGarageClosed && !isOccupied;

      return {
        spotNumber,
        isAvailable,
        isOccupied,
        isGarageClosed,
        activeLock,
        upcomingLock,
        locksForBay,
        activeReservation,
      };
    });
  }, [targetGarage, spotLocks, activeStartSlot, activeEndSlot, reservationById]);

  const visibleBays = useMemo(() => {
    return bayStates.filter((bay) => {
      if (bayFilter === 'free') return bay.isAvailable;
      if (bayFilter === 'occupied') return bay.isOccupied;
      return true;
    });
  }, [bayStates, bayFilter]);

  const selectedBay = useMemo(
    () =>
      bayStates.find((b) => b.spotNumber === selectedSpotNumber) ||
      bayStates[0] ||
      null,
    [bayStates, selectedSpotNumber],
  );

  const siteActiveReservations = useMemo(() => {
    if (!targetGarage) return [];
    const q = globalSearch.trim().toLowerCase();
    return allReservations
      .filter((r) => r.garageId === targetGarage.id && r.status === 'active')
      .filter((r) => {
        if (!q) return true;
        return (
          r.confirmationCode.toLowerCase().includes(q) ||
          (r.paymentSummary?.cardholderName || '').toLowerCase().includes(q) ||
          r.spots.some((s) => `#${s.spotNumber}`.includes(q) || String(s.spotNumber) === q)
        );
      })
      .sort((a, b) => {
        if (a.reservationDate !== b.reservationDate) {
          return a.reservationDate.localeCompare(b.reservationDate);
        }
        const aStart = a.spots[0]?.startSlot ?? 0;
        const bStart = b.spots[0]?.startSlot ?? 0;
        return aStart - bStart;
      });
  }, [allReservations, targetGarage, globalSearch]);

  const nextReleaseInfo = useMemo(() => {
    const endSlots = bayStates
      .filter((b) => b.isOccupied && b.activeLock)
      .map((b) => ({
        spotNumber: b.spotNumber,
        endSlot: b.activeLock!.endSlot,
      }))
      .sort((a, b) => a.endSlot - b.endSlot);
    return endSlots[0] || null;
  }, [bayStates]);

  if (!targetGarage) {
    return (
      <div className="bg-white border border-zinc-200 rounded-2xl p-10 text-center space-y-2">
        <Building2 className="w-8 h-8 text-zinc-400 mx-auto" />
        <div className="font-display text-base font-bold text-zinc-950">
          {isFr ? 'Aucun parking configuré' : 'No parking facility configured'}
        </div>
        <p className="text-xs text-zinc-500">
          {isFr
            ? 'Demandez à un administrateur de vous affecter un site actif.'
            : 'Ask an administrator to assign an active facility.'}
        </p>
      </div>
    );
  }

  const isMaintenance = (targetGarage.status ?? 'active') === 'maintenance';
  const totalSpots = targetGarage.totalSpots || TOTAL_SPOTS_PER_GARAGE;
  const occupiedCount = bayStates.filter((b) => b.isOccupied).length;
  const freeCount = isMaintenance ? 0 : totalSpots - occupiedCount;
  const occupiedPct = Math.round((occupiedCount / totalSpots) * 100);

  const canOperateGarage =
    isAdminOrSuper ||
    (staffRole === 'agent_parking' &&
      (assignedGarageId === '' || assignedGarageId === targetGarage.id));

  const availabilityVerdict: 'available' | 'full' | 'closed' = isMaintenance
    ? 'closed'
    : freeCount === 0
      ? 'full'
      : 'available';

  const handleToggleAvailability = async () => {
    if (!canOperateGarage) return;
    const nextStatus = isMaintenance ? 'active' : 'maintenance';
    setBusyKey('toggle_garage_status');
    onFeedback(null);
    try {
      await updateGarageAvailabilityStatus({
        actor,
        garage: targetGarage,
        nextStatus,
        isExistingCloudDoc: cloudGarageIds.includes(targetGarage.id),
      });
      onFeedback({
        tone: 'success',
        text:
          nextStatus === 'active'
            ? isFr
              ? `${targetGarage.name} est maintenant marqué DISPONIBLE côté client.`
              : `${targetGarage.name} is now marked AVAILABLE to drivers.`
            : isFr
              ? `${targetGarage.name} est marqué INDISPONIBLE (Maintenance / Fermé) côté client.`
              : `${targetGarage.name} is now marked UNAVAILABLE (Maintenance).`,
      });
    } catch (err) {
      onFeedback({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : isFr
              ? 'Impossible de modifier la disponibilité du parking.'
              : 'Unable to update garage availability.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleReleaseReservation = async (res: ReservationRecord) => {
    if (!canOperateGarage || res.status !== 'active') return;
    setBusyKey(`release_${res.id}`);
    onFeedback(null);
    try {
      await updateBackofficeReservationStatus(res, 'completed', {
        uid: actor.uid,
        email: actor.email || '',
        name: staffAccount?.fullName || actor.displayName || actor.email || 'Agent',
        role: staffRole,
      });
      onFeedback({
        tone: 'success',
        text: isFr
          ? `Sortie validée pour ${res.confirmationCode} — place(s) ${res.spots.map((s) => `#${String(s.spotNumber).padStart(2, '0')}`).join(', ')} immédiatement disponible(s).`
          : `Checked out ${res.confirmationCode} — bay(s) released.`,
      });
    } catch (err) {
      onFeedback({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : isFr
              ? 'Erreur lors de la libération de la place.'
              : 'Failed to release parking bay.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Primary Availability Verdict & Site Control Banner */}
      <div className="bg-white border border-zinc-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span>
              {staffRole === 'agent_parking'
                ? isFr
                  ? 'Poste Agent Parking'
                  : 'Parking Agent Desk'
                : isFr
                  ? 'Supervision terrain'
                  : 'Field Supervision'}
            </span>
            {staffAccount?.badgeCode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-zinc-700">
                  {staffAccount.badgeCode}
                </span>
              </>
            )}
            {staffAccount?.shiftLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{staffAccount.shiftLabel}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-zinc-950 truncate">
              {targetGarage.name}
            </h1>
            {isPolyvalent && allGarages.length > 1 && (
              <select
                value={targetGarage.id}
                onChange={(e) => setSelectedGarageId(e.target.value)}
                aria-label={isFr ? 'Changer de parking' : 'Switch parking site'}
                className="px-3 py-1.5 text-xs font-semibold bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-900 max-w-[240px]"
              >
                {allGarages.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <p className="text-xs text-zinc-500">
            {targetGarage.address} · {targetGarage.hours} ·{' '}
            <span className="font-mono font-semibold text-zinc-700">
              {formatAriary(targetGarage.hourlyRate)}/h
            </span>
          </p>
        </div>

        {/* Explicit Real-Time Parking Availability Verdict + Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
          <div
            className={`px-4 py-3 rounded-xl border flex items-center gap-3 ${
              availabilityVerdict === 'available'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : availabilityVerdict === 'full'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-red-50 border-red-200 text-red-950'
            }`}
          >
            {availabilityVerdict === 'available' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : availabilityVerdict === 'full' ? (
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-red-600 shrink-0" />
            )}
            <div>
              <div className="text-xs font-bold">
                {availabilityVerdict === 'available'
                  ? isFr
                    ? `PARKING DISPONIBLE · ${freeCount} / ${totalSpots} places libres`
                    : `AVAILABLE · ${freeCount} / ${totalSpots} bays open`
                  : availabilityVerdict === 'full'
                    ? isFr
                      ? 'PARKING COMPLET · 0 place disponible'
                      : 'PARKING FULL · 0 bays available'
                    : isFr
                      ? 'PARKING INDISPONIBLE · Fermé / Maintenance'
                      : 'UNAVAILABLE · Closed / Maintenance'}
              </div>
              <div className="text-[11px] opacity-80">
                {availabilityVerdict === 'available'
                  ? isFr
                    ? `En direct (${slotToLabel(activeStartSlot, isFr)}–${slotToLabel(activeEndSlot, isFr)}) · Réservable par les clients`
                    : `Live (${slotToLabel(activeStartSlot, isFr)}–${slotToLabel(activeEndSlot, isFr)}) · Open to drivers`
                  : availabilityVerdict === 'full'
                    ? isFr
                      ? 'Toutes les places sont occupées sur ce créneau'
                      : 'All bays are occupied during this window'
                    : isFr
                      ? 'Masqué sur la carte client jusqu’à réouverture'
                      : 'Hidden from client map until reopened'}
              </div>
            </div>
          </div>

          {canOperateGarage && (
            <button
              type="button"
              disabled={busyKey === 'toggle_garage_status'}
              onClick={() => void handleToggleAvailability()}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                isMaintenance
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-zinc-950 hover:bg-zinc-800 text-white'
              }`}
            >
              <Power className="w-4 h-4 shrink-0" />
              <span>
                {isMaintenance
                  ? isFr
                    ? 'Rendre disponible'
                    : 'Reopen parking'
                  : isFr
                    ? 'Passer en indisponible'
                    : 'Mark unavailable'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 2. 4-Metric Operational Bar */}
      <div className="bg-white border border-zinc-200 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200">
        <div className="p-5 space-y-1">
          <div className="text-xs text-zinc-500">
            {isFr ? 'État actuel du site' : 'Site Status'}
          </div>
          <div
            className={`font-display text-xl font-bold ${
              availabilityVerdict === 'available'
                ? 'text-emerald-700'
                : availabilityVerdict === 'full'
                  ? 'text-amber-700'
                  : 'text-red-600'
            }`}
          >
            {availabilityVerdict === 'available'
              ? isFr
                ? 'Disponible'
                : 'Available'
              : availabilityVerdict === 'full'
                ? isFr
                  ? 'Complet'
                  : 'Full'
                : isFr
                  ? 'Indisponible'
                  : 'Closed'}
          </div>
          <div className="text-[11px] text-zinc-500">
            {isMaintenance
              ? isFr
                ? 'Maintenance active'
                : 'Maintenance active'
              : isFr
                ? 'Ouvert aux réservations'
                : 'Accepting bookings'}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="text-xs text-zinc-500">
            {isFr ? 'Places disponibles' : 'Open Bays'}
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {freeCount} <span className="text-sm font-normal text-zinc-400">/ {totalSpots}</span>
          </div>
          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
            {slotToLabel(activeStartSlot, isFr)}–{slotToLabel(activeEndSlot, isFr)}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="text-xs text-zinc-500">
            {isFr ? 'Occupation sur créneau' : 'Slot Occupancy'}
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {occupiedPct}%
          </div>
          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
            {occupiedCount} {isFr ? 'place(s) occupée(s)' : 'bay(s) occupied'}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="text-xs text-zinc-500">
            {isFr ? 'Prochaine libération' : 'Next Release'}
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {nextReleaseInfo ? slotToLabel(nextReleaseInfo.endSlot, isFr) : '—'}
          </div>
          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
            {nextReleaseInfo
              ? isFr
                ? `Place #${String(nextReleaseInfo.spotNumber).padStart(2, '0')} · ${siteActiveReservations.length} active(s)`
                : `Bay #${String(nextReleaseInfo.spotNumber).padStart(2, '0')}`
              : isFr
                ? `${siteActiveReservations.length} réservation(s) active(s)`
                : `${siteActiveReservations.length} active booking(s)`}
          </div>
        </div>
      </div>

      {/* 3. 7 / 5 Operational Split: 30-Bay Plan + Bay Inspector & Departures */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: 30-Bay Interactive Availability Plan */}
        <div className="xl:col-span-7 bg-white border border-zinc-200 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-zinc-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-zinc-950">
                  {isFr
                    ? 'Plan des 30 places en temps réel'
                    : 'Live 30-Bay Availability Map'}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {isFr
                    ? 'Cliquez sur une place pour consulter le véhicule ou valider une sortie'
                    : 'Click any bay to inspect details or release a vehicle'}
                </p>
              </div>

              {/* Live vs Custom Time Slot Switch */}
              <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setInspectMode('live')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                    inspectMode === 'live'
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {isFr
                      ? `En direct (${slotToLabel(nowSlot, true)})`
                      : `Live (${slotToLabel(nowSlot, false)})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectMode('custom')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                    inspectMode === 'custom'
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{isFr ? 'Par créneau' : 'By slot'}</span>
                </button>
              </div>
            </div>

            {inspectMode === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-zinc-500">Date</span>
                  <input
                    type="date"
                    value={inspectDate}
                    onChange={(e) => setInspectDate(e.target.value || todayStr)}
                    className="w-full px-3 py-1.5 font-mono bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-zinc-500">
                    {isFr ? 'Début' : 'Start'}
                  </span>
                  <select
                    value={customStartSlot}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setCustomStartSlot(next);
                      if (customEndSlot <= next) {
                        setCustomEndSlot(Math.min(47, next + 2));
                      }
                    }}
                    className="w-full px-3 py-1.5 font-mono bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-900"
                  >
                    {Array.from({ length: 47 }, (_, s) => (
                      <option key={s} value={s}>
                        {slotToLabel(s, isFr)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-zinc-500">
                    {isFr ? 'Fin' : 'End'}
                  </span>
                  <select
                    value={customEndSlot}
                    onChange={(e) => setCustomEndSlot(Number(e.target.value))}
                    className="w-full px-3 py-1.5 font-mono bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-900"
                  >
                    {Array.from({ length: 47 - customStartSlot }, (_, idx) => {
                      const s = customStartSlot + 1 + idx;
                      return (
                        <option key={s} value={s}>
                          {slotToLabel(s, isFr)}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>
            )}

            {/* Filter & Legend Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
                {(
                  [
                    {
                      id: 'all',
                      label: `${isFr ? 'Toutes' : 'All'} (${totalSpots})`,
                    },
                    {
                      id: 'free',
                      label: `${isFr ? 'Disponibles' : 'Open'} (${freeCount})`,
                    },
                    {
                      id: 'occupied',
                      label: `${isFr ? 'Occupées' : 'Occupied'} (${occupiedCount})`,
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBayFilter(opt.id)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      bayFilter === opt.id
                        ? 'bg-white text-zinc-950 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                {effectiveDate} · {slotToLabel(activeStartSlot, isFr)}–
                {slotToLabel(activeEndSlot, isFr)}
              </div>
            </div>
          </div>

          {/* 30-Bay Grid */}
          <div className="p-5">
            {visibleBays.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                {isFr
                  ? 'Aucune place dans ce filtre sur le créneau sélectionné.'
                  : 'No bays match this filter in the selected window.'}
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
                {visibleBays.map((bay) => {
                  const isSelected = selectedSpotNumber === bay.spotNumber;
                  return (
                    <button
                      key={bay.spotNumber}
                      type="button"
                      onClick={() => setSelectedSpotNumber(bay.spotNumber)}
                      className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between min-h-[78px] ${
                        isSelected
                          ? 'ring-2 ring-zinc-950 border-zinc-950 bg-zinc-50'
                          : bay.isGarageClosed
                            ? 'bg-red-50/70 border-red-200 hover:bg-red-50'
                            : bay.isOccupied
                              ? 'bg-amber-50/80 border-amber-200 hover:bg-amber-50'
                              : 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono tabular-nums text-xs font-bold text-zinc-950">
                          #{String(bay.spotNumber).padStart(2, '0')}
                        </span>
                        {bay.isGarageClosed || bay.isOccupied ? (
                          <Lock
                            className={`w-3.5 h-3.5 ${
                              bay.isGarageClosed ? 'text-red-600' : 'text-amber-600'
                            }`}
                          />
                        ) : (
                          <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                      </div>

                      <div className="mt-2">
                        <div
                          className={`text-[11px] font-semibold leading-tight ${
                            bay.isGarageClosed
                              ? 'text-red-700'
                              : bay.isOccupied
                                ? 'text-amber-800'
                                : 'text-emerald-700'
                          }`}
                        >
                          {bay.isGarageClosed
                            ? isFr
                              ? 'Fermé'
                              : 'Closed'
                            : bay.isOccupied
                              ? isFr
                                ? 'Occupée'
                                : 'Occupied'
                              : isFr
                                ? 'Disponible'
                                : 'Open'}
                        </div>
                        <div className="font-mono tabular-nums text-[10px] text-zinc-500 mt-0.5 truncate">
                          {bay.activeLock
                            ? `→ ${slotToLabel(bay.activeLock.endSlot, isFr)}`
                            : bay.upcomingLock
                              ? `${isFr ? 'Rés.' : 'Next'} ${slotToLabel(bay.upcomingLock.startSlot, isFr)}`
                              : isFr
                                ? 'Libre'
                                : 'Free'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Sticky Bay Inspector & Active Site Queue */}
        <div className="xl:col-span-5 space-y-6 xl:sticky xl:top-24">
          {/* Selected Bay Detail */}
          {selectedBay && (
            <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-zinc-950">
                    {isFr
                      ? `Détail Place #${String(selectedBay.spotNumber).padStart(2, '0')}`
                      : `Bay #${String(selectedBay.spotNumber).padStart(2, '0')} Detail`}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {targetGarage.name}
                  </p>
                </div>

                <span
                  className={`text-xs font-bold ${
                    selectedBay.isGarageClosed
                      ? 'text-red-600'
                      : selectedBay.isOccupied
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  {selectedBay.isGarageClosed
                    ? isFr
                      ? 'Indisponible'
                      : 'Closed'
                    : selectedBay.isOccupied
                      ? isFr
                        ? 'Occupée'
                        : 'Occupied'
                      : isFr
                        ? 'Disponible'
                        : 'Available'}
                </span>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {selectedBay.activeLock ? (
                  <div className="space-y-3">
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-1.5">
                      <div className="font-semibold text-amber-950">
                        {isFr
                          ? `Occupée de ${slotToLabel(selectedBay.activeLock.startSlot, true)} à ${slotToLabel(selectedBay.activeLock.endSlot, true)}`
                          : `Occupied ${slotToLabel(selectedBay.activeLock.startSlot, false)}–${slotToLabel(selectedBay.activeLock.endSlot, false)}`}
                      </div>
                      {selectedBay.activeReservation ? (
                        <div className="text-[11px] text-amber-900 space-y-0.5">
                          <div>
                            <span className="font-mono font-bold">
                              {selectedBay.activeReservation.confirmationCode}
                            </span>{' '}
                            · {selectedBay.activeReservation.paymentSummary?.cardholderName || 'Client'}
                          </div>
                          {selectedBay.activeReservation.smsReminder?.enabled && (
                            <div className="font-mono text-emerald-800">
                              SMS T-15 : {selectedBay.activeReservation.smsReminder.phoneNumber} (
                              {selectedBay.activeReservation.smsReminder.status})
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-[11px] text-amber-800 font-mono">
                          Verrou #{selectedBay.activeLock.reservationId.slice(0, 10)}
                        </div>
                      )}
                    </div>

                    {selectedBay.activeReservation &&
                      selectedBay.activeReservation.status === 'active' &&
                      canOperateGarage && (
                        <button
                          type="button"
                          disabled={
                            busyKey === `release_${selectedBay.activeReservation.id}`
                          }
                          onClick={() =>
                            void handleReleaseReservation(selectedBay.activeReservation!)
                          }
                          className="w-full min-h-[42px] px-4 py-2.5 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {isFr
                              ? 'Valider la sortie & libérer la place'
                              : 'Confirm departure & release bay'}
                          </span>
                        </button>
                      )}
                  </div>
                ) : (
                  <div
                    className={`rounded-xl border p-3.5 space-y-1 ${
                      selectedBay.isGarageClosed
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    <div className="font-semibold">
                      {selectedBay.isGarageClosed
                        ? isFr
                          ? 'Place bloquée (parking en maintenance)'
                          : 'Bay blocked (garage in maintenance)'
                        : selectedBay.upcomingLock
                          ? isFr
                            ? `Place disponible jusqu’à ${slotToLabel(selectedBay.upcomingLock.startSlot, true)}`
                            : `Available until ${slotToLabel(selectedBay.upcomingLock.startSlot, false)}`
                          : isFr
                            ? 'Place disponible sur toute la journée'
                            : 'Available all day'}
                    </div>
                    <p className="text-[11px] opacity-80">
                      {selectedBay.isGarageClosed
                        ? isFr
                          ? 'Rouvrez le parking ci-dessus pour autoriser les nouvelles arrivées.'
                          : 'Reopen the parking site above to accept arrivals.'
                        : isFr
                          ? 'Prête à accueillir un véhicule.'
                          : 'Ready for incoming vehicle.'}
                    </p>
                  </div>
                )}

                {selectedBay.locksForBay.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-semibold text-zinc-500">
                      {isFr
                        ? `Planning du jour (${effectiveDate})`
                        : `Schedule (${effectiveDate})`}
                    </div>
                    <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-xl">
                      {selectedBay.locksForBay.map((lock) => {
                        const res = reservationById.get(lock.reservationId);
                        return (
                          <div
                            key={lock.lockId}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-mono tabular-nums font-semibold text-zinc-900">
                              {slotToLabel(lock.startSlot, isFr)}–
                              {slotToLabel(lock.endSlot, isFr)}
                            </span>
                            <span className="text-zinc-600 truncate">
                              {res
                                ? `${res.confirmationCode} · ${res.paymentSummary?.cardholderName || 'Client'}`
                                : lock.reservationId.slice(0, 12)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Active Site Queue */}
          <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold text-zinc-950">
                  {isFr
                    ? 'Véhicules attendus & en poste'
                    : 'Active & Upcoming Site Bookings'}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {siteActiveReservations.length}{' '}
                  {isFr ? 'dossier(s) actif(s) sur ce parking' : 'active on this site'}
                </p>
              </div>
            </div>

            {siteActiveReservations.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                {isFr
                  ? 'Aucune réservation active sur ce parking pour le moment.'
                  : 'No active bookings for this parking facility.'}
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 max-h-[340px] overflow-y-auto">
                {siteActiveReservations.map((r) => {
                  const firstSlot = r.spots[0]?.startSlot ?? 0;
                  const lastSlot = r.spots[0]?.endSlot ?? 1;
                  return (
                    <div
                      key={r.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-zinc-50/80"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-zinc-950">
                            {r.confirmationCode}
                          </span>
                          <span className="text-zinc-300">·</span>
                          <span className="font-semibold text-zinc-800 truncate">
                            {r.paymentSummary?.cardholderName || 'Client'}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-zinc-500">
                          {r.reservationDate} · {slotToLabel(firstSlot, isFr)}–
                          {slotToLabel(lastSlot, isFr)} ·{' '}
                          <span className="text-zinc-900 font-semibold">
                            {r.spots
                              .map((s) => `#${String(s.spotNumber).padStart(2, '0')}`)
                              .join(', ')}
                          </span>
                        </div>
                      </div>

                      {canOperateGarage && (
                        <button
                          type="button"
                          disabled={busyKey === `release_${r.id}`}
                          onClick={() => void handleReleaseReservation(r)}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-950 hover:text-white text-zinc-900 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
                        >
                          {isFr ? 'Libérer' : 'Check out'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
