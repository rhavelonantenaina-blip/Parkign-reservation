import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Ban,
  BellRing,
  Clock,
  LogIn,
  Navigation,
  PlusCircle,
  QrCode,
  Receipt,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  AuthUserSummary,
  cancelReservationWithPolicy,
  extendReservationWithPolicy,
  formatAriary,
  getCancellationEligibility,
  getReservationExpirationTiming,
  Lang,
  ParkingGarage,
  ReservationRecord,
  slotToLabel,
  updateReservationSmsReminder,
} from '@backend';
import { getCopy } from '../i18n/translations';

interface ReservationsViewProps {
  lang: Lang;
  garages?: ParkingGarage[];
  user: AuthUserSummary | null;
  cloudReservations: ReservationRecord[];
  guestReservations: ReservationRecord[];
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenPass: (reservation: ReservationRecord) => void;
  onStartNavigation?: (reservation: ReservationRecord) => void;
  onGoToMap: () => void;
  onGuestSync?: () => void;
  defaultSmsPhone?: string;
}

export function ReservationsView({
  lang,
  garages = [],
  user,
  cloudReservations,
  guestReservations,
  onOpenAuth,
  onOpenPass,
  onStartNavigation,
  onGoToMap,
  onGuestSync,
  defaultSmsPhone = '',
}: ReservationsViewProps) {
  const t = getCopy(lang);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'cancelled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [extendingTarget, setExtendingTarget] =
    useState<ReservationRecord | null>(null);
  const [cancellingTarget, setCancellingTarget] =
    useState<ReservationRecord | null>(null);
  const [smsTarget, setSmsTarget] = useState<ReservationRecord | null>(null);
  const [smsEnabledDraft, setSmsEnabledDraft] = useState<boolean>(true);
  const [smsPhoneDraft, setSmsPhoneDraft] = useState<string>(defaultSmsPhone);
  const [extraSlots, setExtraSlots] = useState<number>(2);
  const [actionMessage, setActionMessage] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const rawList = user ? cloudReservations : guestReservations;
  const visibleList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawList.filter((item) => {
      if (statusFilter === 'active' && item.status !== 'active') return false;
      if (statusFilter === 'cancelled' && item.status !== 'cancelled') return false;
      if (!q) return true;
      return (
        item.confirmationCode.toLowerCase().includes(q) ||
        item.garageName.toLowerCase().includes(q) ||
        item.reservationDate.includes(q)
      );
    });
  }, [rawList, statusFilter, searchQuery]);

  const handleConfirmExtend = async () => {
    if (!extendingTarget) return;
    setBusyId(extendingTarget.id);
    setActionMessage(null);
    try {
      const targetGarage = garages.find((g) => g.id === extendingTarget.garageId);
      await extendReservationWithPolicy({
        reservation: extendingTarget,
        extraSlots,
        hourlyRateOverride: targetGarage?.hourlyRate,
      });
      setActionMessage({
        type: 'success',
        text:
          lang === 'fr'
            ? `Réservation ${extendingTarget.confirmationCode} prolongée avec succès.`
            : `Reservation ${extendingTarget.confirmationCode} extended successfully.`,
      });
      setExtendingTarget(null);
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to extend reservation.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancellingTarget) return;
    setBusyId(cancellingTarget.id);
    setActionMessage(null);
    try {
      await cancelReservationWithPolicy(cancellingTarget, lang);
      setActionMessage({
        type: 'success',
        text:
          lang === 'fr'
            ? `Réservation ${cancellingTarget.confirmationCode} annulée. Les places sont libérées.`
            : `Reservation ${cancellingTarget.confirmationCode} cancelled. Spots released.`,
      });
      setCancellingTarget(null);
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel reservation.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const openSmsConfig = (res: ReservationRecord) => {
    setSmsTarget(res);
    setSmsEnabledDraft(res.smsReminder?.enabled ?? true);
    setSmsPhoneDraft(res.smsReminder?.phoneNumber || defaultSmsPhone);
    setActionMessage(null);
  };

  const handleSaveSmsConfig = async () => {
    if (!smsTarget) return;
    setBusyId(smsTarget.id);
    setActionMessage(null);
    try {
      const updated = await updateReservationSmsReminder({
        reservation: smsTarget,
        enabled: smsEnabledDraft,
        phoneNumber: smsPhoneDraft,
        lang,
      });
      if (smsTarget.isGuest) {
        onGuestSync?.();
      }
      if (
        updated.enabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => {});
      }
      setActionMessage({
        type: 'success',
        text: updated.enabled
          ? lang === 'fr'
            ? `Alerte SMS T-15 min programmée vers ${updated.phoneNumber}.`
            : `T-15 min SMS alert scheduled for ${updated.phoneNumber}.`
          : lang === 'fr'
            ? `Alerte SMS désactivée pour ${smsTarget.confirmationCode}.`
            : `SMS reminder disabled for ${smsTarget.confirmationCode}.`,
      });
      setSmsTarget(null);
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update SMS reminder.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-5">
      <div className="bg-white border border-zinc-200/80 rounded-[24px] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 tracking-tight">
            {t.myReservationsTitle}
          </h1>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-zinc-500">
            {user ? (
              <>
                <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>
                  {t.authModeLabel} · {user.email}
                </span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                <span>{t.guestModeLabel}</span>
              </>
            )}
          </div>
        </div>

        {!user && (
          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-300 rounded-full transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              <span>{t.signInGoogle}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('signup')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>{t.signUpCta}</span>
            </button>
          </div>
        )}
      </div>

      {!user && (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-4 text-xs text-zinc-600 leading-relaxed">
          {t.guestBanner}
        </div>
      )}

      {actionMessage && (
        <div
          role="alert"
          className={`px-4 py-3 rounded-2xl text-xs font-medium border ${
            actionMessage.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {rawList.length > 0 && (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-full self-start">
            {(
              [
                { id: 'all', fr: 'Toutes', en: 'All' },
                { id: 'active', fr: 'Actives', en: 'Active' },
                { id: 'cancelled', fr: 'Annulées', en: 'Cancelled' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-4 py-1.5 min-h-[36px] text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {lang === 'fr' ? tab.fr : tab.en}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === 'fr'
                  ? 'Rechercher PRK-... ou site'
                  : 'Search PRK-... or site'
              }
              className="w-full pl-9 pr-3 py-2 min-h-[40px] text-xs bg-[#f6f6f4] border border-zinc-200 rounded-full text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
            />
          </div>
        </div>
      )}

      {visibleList.length === 0 ? (
        <div className="bg-white border border-zinc-200/80 rounded-[24px] p-12 text-center space-y-4">
          <Receipt className="w-9 h-9 text-zinc-300 mx-auto" />
          <p className="text-sm text-zinc-600">{t.noReservations}</p>
          <button
            type="button"
            onClick={onGoToMap}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
          >
            {lang === 'fr' ? 'Réserver une place' : 'Book a parking spot'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleList.map((res) => {
            const eligibility = getCancellationEligibility(
              res.reservationDate,
              res.spots,
            );
            const timing = getReservationExpirationTiming(
              res.reservationDate,
              res.spots,
              15,
              Date.now(),
              lang === 'fr',
            );
            const isCancelled = res.status === 'cancelled';
            const minStart = res.spots.length
              ? Math.min(...res.spots.map((s) => s.startSlot))
              : 0;
            const maxEnd = res.spots.length
              ? Math.max(...res.spots.map((s) => s.endSlot))
              : 1;

            return (
              <article
                key={res.id}
                className="bg-white border border-zinc-200/80 rounded-[24px] p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-zinc-900">
                        {res.confirmationCode}
                      </span>
                      <span aria-hidden="true" className="text-zinc-300">·</span>
                      <span className="font-mono tabular-nums text-zinc-500">
                        {res.reservationDate}
                      </span>
                    </div>

                    <span
                      className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                        isCancelled
                          ? 'bg-red-100 text-red-700'
                          : 'bg-lime-300 text-zinc-950'
                      }`}
                    >
                      {isCancelled ? t.cancelledLabel : t.activeLabel}
                    </span>
                  </div>

                  <h3 className="font-display text-base font-bold text-zinc-900">
                    {res.garageName}
                  </h3>

                  <div className="bg-[#f6f6f4] border border-zinc-200/80 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-xl font-bold text-zinc-900">
                        {slotToLabel(minStart, lang === 'fr')}
                      </span>
                      <ArrowRight className="w-4 h-4 text-zinc-400" />
                      <span className="text-xl font-bold text-zinc-900">
                        {slotToLabel(maxEnd, lang === 'fr')}
                      </span>
                    </div>
                    <div className="text-right">
                      <div className="font-mono tabular-nums text-sm font-bold text-zinc-900">
                        {formatAriary(res.totalAmount)}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                        {res.totalHours}h · •••• {res.paymentSummary.last4}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums text-zinc-600">
                    {res.spots.map((s) => (
                      <span key={s.spotNumber}>
                        #{String(s.spotNumber).padStart(2, '0')} ({slotToLabel(s.startSlot, lang === 'fr')}–{slotToLabel(s.endSlot, lang === 'fr')})
                      </span>
                    ))}
                  </div>

                  {res.status === 'active' && !timing.isExpired && (
                    <div
                      className={`rounded-xl px-3 py-2 text-[11px] flex items-center justify-between gap-2 border ${
                        res.smsReminder?.status === 'sent'
                          ? 'bg-amber-50 border-amber-200 text-amber-950'
                          : res.smsReminder?.enabled
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-[#f6f6f4] border-zinc-200 text-zinc-600'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <BellRing className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {res.smsReminder?.status === 'sent'
                            ? lang === 'fr'
                              ? `SMS T-15 envoyé (${res.smsReminder.phoneNumber}) · fin dans ${Math.max(1, timing.minutesUntilEnd)} min`
                              : `T-15 SMS sent (${res.smsReminder.phoneNumber}) · ends in ${Math.max(1, timing.minutesUntilEnd)} min`
                            : res.smsReminder?.enabled
                              ? lang === 'fr'
                                ? `SMS auto à ${timing.reminderTimeLabel} · ${res.smsReminder.phoneNumber}`
                                : `Auto SMS at ${timing.reminderTimeLabel} · ${res.smsReminder.phoneNumber}`
                              : lang === 'fr'
                                ? 'Alerte SMS 15 min désactivée'
                                : '15-min SMS alert off'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => openSmsConfig(res)}
                        className="font-semibold underline underline-offset-2 shrink-0 hover:opacity-80"
                      >
                        {res.smsReminder?.enabled
                          ? lang === 'fr'
                            ? 'Modifier'
                            : 'Edit'
                          : lang === 'fr'
                            ? 'Activer'
                            : 'Enable'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-3 border-t border-zinc-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPass(res)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{lang === 'fr' ? 'Pass QR' : 'QR Pass'}</span>
                    </button>

                    {!isCancelled && onStartNavigation && (
                      <button
                        type="button"
                        onClick={() => onStartNavigation(res)}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-zinc-950 bg-lime-300 hover:bg-lime-400 rounded-full transition-colors whitespace-nowrap"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'fr' ? 'Itinéraire GPS' : 'Live route'}
                        </span>
                      </button>
                    )}

                    {user && !res.isGuest && !isCancelled && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === res.id}
                          onClick={() => {
                            setExtraSlots(2);
                            setExtendingTarget(res);
                          }}
                          className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors whitespace-nowrap"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          {t.extendBtn}
                        </button>

                        <button
                          type="button"
                          disabled={!eligibility.allowed || busyId === res.id}
                          title={
                            eligibility.allowed ? undefined : t.cancelBlockedHint
                          }
                          onClick={() => setCancellingTarget(res)}
                          className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 disabled:opacity-45 disabled:cursor-not-allowed rounded-full transition-colors whitespace-nowrap"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {t.cancelBtn}
                        </button>
                      </>
                    )}
                  </div>

                  {user && !res.isGuest && !isCancelled && !eligibility.allowed && (
                    <p className="text-[11px] text-zinc-500">
                      {t.cancelBlockedHint}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {extendingTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />
            <h3 className="font-display text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Clock className="w-5 h-5 text-emerald-700" />
              {lang === 'fr' ? 'Prolonger la réservation' : 'Extend reservation'}
            </h3>
            <p className="text-xs text-zinc-600">
              {extendingTarget.confirmationCode} · {extendingTarget.garageName}
            </p>

            <label className="block space-y-1.5 text-xs font-medium text-zinc-700">
              <span>{lang === 'fr' ? 'Durée supplémentaire' : 'Additional time'}</span>
              <select
                value={extraSlots}
                onChange={(e) => setExtraSlots(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-xs border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
              >
                <option value={1}>+30 minutes</option>
                <option value={2}>{lang === 'fr' ? '+1 heure (60 min)' : '+1 hour (60 min)'}</option>
                <option value={4}>{lang === 'fr' ? '+2 heures (120 min)' : '+2 hours (120 min)'}</option>
              </select>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExtendingTarget(null)}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={busyId === extendingTarget.id}
                onClick={() => void handleConfirmExtend()}
                className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full"
              >
                {lang === 'fr' ? 'Confirmer la prolongation' : 'Confirm extension'}
              </button>
            </div>
          </div>
        </div>
      )}

      {cancellingTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />
            <h3 className="font-display text-lg font-bold text-zinc-900">
              {lang === 'fr'
                ? 'Confirmer l’annulation ?'
                : 'Confirm cancellation?'}
            </h3>
            <p className="text-xs text-zinc-600 leading-relaxed">
              {lang === 'fr'
                ? `La réservation ${cancellingTarget.confirmationCode} sera annulée et les places seront immédiatement libérées pour les autres conducteurs.`
                : `Reservation ${cancellingTarget.confirmationCode} will be cancelled and its spots released immediately for other drivers.`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancellingTarget(null)}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={busyId === cancellingTarget.id}
                onClick={() => void handleConfirmCancel()}
                className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-full"
              >
                {t.cancelBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {smsTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />
            <h3 className="font-display text-lg font-bold text-zinc-900 flex items-center gap-2">
              <BellRing className="w-5 h-5 text-emerald-700" />
              {lang === 'fr'
                ? 'Alerte SMS (15 min avant expiration)'
                : 'SMS Alert (15 min before expiry)'}
            </h3>
            <p className="text-xs text-zinc-600">
              {smsTarget.confirmationCode} · {smsTarget.garageName}
            </p>

            <div className="flex items-center justify-between bg-[#f6f6f4] border border-zinc-200 rounded-2xl p-3.5">
              <span className="text-xs font-semibold text-zinc-900">
                {lang === 'fr'
                  ? 'Activer le rappel automatique T-15 min'
                  : 'Enable automatic T-15 min reminder'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={smsEnabledDraft}
                onClick={() => setSmsEnabledDraft((v) => !v)}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  smsEnabledDraft ? 'bg-zinc-900' : 'bg-zinc-300'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                    smsEnabledDraft ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {smsEnabledDraft && (
              <label className="block space-y-1.5 text-xs font-medium text-zinc-700">
                <span>
                  {lang === 'fr'
                    ? 'Numéro mobile à notifier'
                    : 'Mobile number to alert'}
                </span>
                <input
                  type="tel"
                  inputMode="tel"
                  value={smsPhoneDraft}
                  onChange={(e) => setSmsPhoneDraft(e.target.value)}
                  placeholder="034 12 345 67"
                  className="w-full px-3.5 py-2.5 min-h-[44px] font-mono text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                />
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSmsTarget(null)}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={busyId === smsTarget.id}
                onClick={() => void handleSaveSmsConfig()}
                className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full"
              >
                {lang === 'fr' ? 'Enregistrer' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
