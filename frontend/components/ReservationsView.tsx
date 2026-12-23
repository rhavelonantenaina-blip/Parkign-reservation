import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  BellRing,
  CheckCircle2,
  Clock,
  FileDown,
  FileText,
  Loader2,
  LogIn,
  Mail,
  Navigation,
  PlusCircle,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AuthUserSummary,
  cancelReservationWithPolicy,
  computeCartTotals,
  downloadOfficialReceiptsPdf,
  extendReservationWithPolicy,
  formatAriary,
  GARAGES,
  getCancellationEligibility,
  getReservationExpirationTiming,
  Lang,
  ParkingGarage,
  ReservationRecord,
  sendOfficialReceiptsByEmail,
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
  reservationsLoading?: boolean;
  reservationsError?: string | null;
  onRetrySync?: () => void;
  onReservationUpdated?: (updated: ReservationRecord) => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenPass: (reservation: ReservationRecord) => void;
  onStartNavigation?: (reservation: ReservationRecord) => void;
  onGoToMap: () => void;
  onGuestSync?: () => void;
  defaultSmsPhone?: string;
}

type StatusTab = 'all' | 'active' | 'completed' | 'cancelled';

export function ReservationsView({
  lang,
  garages = [],
  user,
  cloudReservations,
  guestReservations,
  reservationsLoading = false,
  reservationsError = null,
  onRetrySync,
  onReservationUpdated,
  onOpenAuth,
  onOpenPass,
  onStartNavigation,
  onGoToMap,
  onGuestSync,
  defaultSmsPhone = '',
}: ReservationsViewProps) {
  const t = getCopy(lang);
  const isFr = lang === 'fr';
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [extendingTarget, setExtendingTarget] =
    useState<ReservationRecord | null>(null);
  const [cancellingTarget, setCancellingTarget] =
    useState<ReservationRecord | null>(null);
  const [smsTarget, setSmsTarget] = useState<ReservationRecord | null>(null);
  const [smsEnabledDraft, setSmsEnabledDraft] = useState<boolean>(true);
  const [smsPhoneDraft, setSmsPhoneDraft] = useState<string>(defaultSmsPhone);
  const [extraSlots, setExtraSlots] = useState<number>(2);
  const [pdfModalReservations, setPdfModalReservations] = useState<
    ReservationRecord[] | null
  >(null);
  const [pdfRecipientEmail, setPdfRecipientEmail] = useState<string>(
    user?.email || '',
  );
  const [sendingEmail, setSendingEmail] = useState(false);
  const [pdfModalNotice, setPdfModalNotice] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const rawList = user ? cloudReservations : guestReservations;

  const countsByStatus = useMemo(() => {
    let active = 0;
    let completed = 0;
    let cancelled = 0;
    for (const item of rawList) {
      if (item.status === 'cancelled') cancelled += 1;
      else if (item.status === 'completed') completed += 1;
      else active += 1;
    }
    return {
      all: rawList.length,
      active,
      completed,
      cancelled,
    };
  }, [rawList]);

  const visibleList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawList.filter((item) => {
      if (statusFilter === 'active' && item.status !== 'active') return false;
      if (statusFilter === 'completed' && item.status !== 'completed') return false;
      if (statusFilter === 'cancelled' && item.status !== 'cancelled') return false;
      if (!q) return true;
      const code = (item.confirmationCode || '').toLowerCase();
      const garageName = (item.garageName || '').toLowerCase();
      const dateStr = item.reservationDate || '';
      const spotsStr = (item.spots ?? [])
        .map((s) => `#${String(s.spotNumber).padStart(2, '0')}`)
        .join(' ');
      return (
        code.includes(q) ||
        garageName.includes(q) ||
        dateStr.includes(q) ||
        spotsStr.includes(q)
      );
    });
  }, [rawList, statusFilter, searchQuery]);

  const openExtendModal = (res: ReservationRecord) => {
    const spots = Array.isArray(res.spots) ? res.spots : [];
    const maxEnd = spots.length ? Math.max(...spots.map((s) => s.endSlot)) : 1;
    const remaining = Math.max(0, 47 - maxEnd);
    const defaultExtra = remaining >= 2 ? 2 : remaining >= 1 ? 1 : 0;
    setExtraSlots(defaultExtra);
    setActionMessage(null);
    setExtendingTarget(res);
  };

  const handleConfirmExtend = async () => {
    if (!extendingTarget || extraSlots <= 0) return;
    setBusyId(extendingTarget.id);
    setActionMessage(null);
    try {
      const targetGarage = garages.find((g) => g.id === extendingTarget.garageId);
      const updated = await extendReservationWithPolicy({
        reservation: extendingTarget,
        extraSlots,
        hourlyRateOverride: targetGarage?.hourlyRate,
      });
      onReservationUpdated?.(updated);
      setActionMessage({
        type: 'success',
        text: isFr
          ? `Réservation ${updated.confirmationCode} prolongée avec succès.`
          : `Reservation ${updated.confirmationCode} extended successfully.`,
      });
      setExtendingTarget(null);
    } catch (err) {
      setActionMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : isFr
              ? 'Impossible de prolonger la réservation.'
              : 'Unable to extend reservation.',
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
      const updated = await cancelReservationWithPolicy(cancellingTarget, lang);
      onReservationUpdated?.(updated);
      setActionMessage({
        type: 'success',
        text: isFr
          ? `Réservation ${updated.confirmationCode} annulée. Les places sont libérées.`
          : `Reservation ${updated.confirmationCode} cancelled. Spots released.`,
      });
      setCancellingTarget(null);
    } catch (err) {
      setActionMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : isFr
              ? 'Impossible d’annuler la réservation.'
              : 'Unable to cancel reservation.',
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
      const updatedSms = await updateReservationSmsReminder({
        reservation: smsTarget,
        enabled: smsEnabledDraft,
        phoneNumber: smsPhoneDraft,
        lang,
      });
      onReservationUpdated?.({
        ...smsTarget,
        smsReminder: updatedSms,
      });
      if (smsTarget.isGuest) {
        onGuestSync?.();
      }
      if (
        updatedSms.enabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => {});
      }
      setActionMessage({
        type: 'success',
        text: updatedSms.enabled
          ? isFr
            ? `Alerte SMS T-15 min programmée vers ${updatedSms.phoneNumber}.`
            : `T-15 min SMS alert scheduled for ${updatedSms.phoneNumber}.`
          : isFr
            ? `Alerte SMS désactivée pour ${smsTarget.confirmationCode}.`
            : `SMS reminder disabled for ${smsTarget.confirmationCode}.`,
      });
      setSmsTarget(null);
    } catch (err) {
      setActionMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : isFr
              ? 'Impossible de mettre à jour le rappel SMS.'
              : 'Unable to update SMS reminder.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const resolveCustomerIdentity = (targets: ReservationRecord[]) => {
    const first = targets[0];
    const customerName =
      user?.displayName ||
      first?.paymentSummary?.cardholderName ||
      (isFr ? 'Client ParkGrid' : 'ParkGrid Driver');
    const customerEmail =
      user?.email || first?.paymentSummary?.receiptEmail || '';
    return { customerName, customerEmail };
  };

  const handleDownloadPdf = (targets: ReservationRecord[]) => {
    if (targets.length === 0) return;
    const { customerName, customerEmail } = resolveCustomerIdentity(targets);
    const result = downloadOfficialReceiptsPdf({
      lang,
      customerName,
      customerEmail: pdfRecipientEmail.trim() || customerEmail,
      reservations: targets,
    });
    setActionMessage({
      type: 'success',
      text: isFr
        ? `PDF officiel téléchargé (${result.filename} · ${result.documentRef}).`
        : `Official PDF downloaded (${result.filename} · ${result.documentRef}).`,
    });
  };

  const openReceiptPdfModal = (targets: ReservationRecord[]) => {
    if (targets.length === 0) return;
    const { customerEmail } = resolveCustomerIdentity(targets);
    setPdfRecipientEmail(user?.email || customerEmail || '');
    setPdfModalNotice(null);
    setPdfModalReservations(targets);
  };

  const handleSendReceiptsEmail = async () => {
    if (!pdfModalReservations || pdfModalReservations.length === 0) return;
    if (!user) {
      setPdfModalNotice({
        type: 'error',
        text: isFr
          ? 'Veuillez vous connecter pour envoyer le récapitulatif PDF par e-mail.'
          : 'Please sign in to send the official PDF summary by email.',
      });
      return;
    }

    const cleanEmail = pdfRecipientEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setPdfModalNotice({
        type: 'error',
        text: isFr
          ? 'Veuillez saisir une adresse e-mail valide.'
          : 'Please enter a valid email address.',
      });
      return;
    }

    setSendingEmail(true);
    setPdfModalNotice(null);
    try {
      const { customerName } = resolveCustomerIdentity(pdfModalReservations);
      const result = await sendOfficialReceiptsByEmail({
        recipientEmail: cleanEmail,
        customerName,
        reservations: pdfModalReservations,
        lang,
      });

      const successText =
        result.provider === 'in_app_dispatch'
          ? isFr
            ? `Récapitulatif officiel ${result.documentRef} préparé pour ${result.recipientEmail}. Téléchargez le PDF ci-dessous pour le conserver immédiatement.`
            : `Official PDF summary ${result.documentRef} prepared for ${result.recipientEmail}. You can also download the file below.`
          : isFr
            ? `Récapitulatif PDF officiel (${result.documentRef}) envoyé à ${result.recipientEmail}.`
            : `Official PDF summary (${result.documentRef}) sent to ${result.recipientEmail}.`;

      setPdfModalNotice({ type: 'success', text: successText });
      setActionMessage({ type: 'success', text: successText });
    } catch (err) {
      setPdfModalNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : isFr
              ? 'Erreur lors de l’envoi par e-mail.'
              : 'Failed to send email.',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  const extendPreview = useMemo(() => {
    if (!extendingTarget) return null;
    const spots = Array.isArray(extendingTarget.spots) ? extendingTarget.spots : [];
    const maxEnd = spots.length ? Math.max(...spots.map((s) => s.endSlot)) : 1;
    const options = [1, 2, 4].filter((slots) => maxEnd + slots <= 47);
    const garage =
      garages.find((g) => g.id === extendingTarget.garageId) ||
      GARAGES.find((g) => g.id === extendingTarget.garageId);
    const rate = garage?.hourlyRate ?? 0;
    const updatedSpots = spots.map((s) => ({
      ...s,
      endSlot: Math.min(47, s.endSlot + extraSlots),
    }));
    const newTotals = computeCartTotals(updatedSpots, rate);
    const extraAmount = Math.max(0, newTotals.totalAmount - extendingTarget.totalAmount);
    return {
      maxEnd,
      options,
      nextEndLabel: slotToLabel(Math.min(47, maxEnd + extraSlots), isFr),
      extraAmount,
      newTotalAmount:
        rate > 0 ? newTotals.totalAmount : extendingTarget.totalAmount,
    };
  }, [extendingTarget, extraSlots, garages, isFr]);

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

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
          {(onRetrySync || onGuestSync) && (
            <button
              type="button"
              disabled={reservationsLoading}
              onClick={() => {
                onGuestSync?.();
                onRetrySync?.();
              }}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-zinc-800 bg-[#f6f6f4] hover:bg-zinc-200 border border-zinc-200 rounded-full transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${reservationsLoading ? 'animate-spin' : ''}`}
              />
              <span>{isFr ? 'Actualiser' : 'Refresh'}</span>
            </button>
          )}

          {!user && (
            <>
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
            </>
          )}
        </div>
      </div>

      {!user && (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-4 text-xs text-zinc-600 leading-relaxed">
          {t.guestBanner}
        </div>
      )}

      {reservationsError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-900 px-4 py-3.5 rounded-2xl text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>
              {isFr
                ? `Erreur de synchronisation des réservations : ${reservationsError}`
                : `Reservation sync error: ${reservationsError}`}
            </span>
          </div>
          {onRetrySync && (
            <button
              type="button"
              onClick={onRetrySync}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-white border border-red-300 text-red-800 hover:bg-red-100 rounded-full shrink-0 self-start sm:self-center"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isFr ? 'Réessayer' : 'Retry'}</span>
            </button>
          )}
        </div>
      )}

      {actionMessage && (
        <div
          role="alert"
          className={`px-4 py-3 rounded-2xl text-xs font-medium border flex items-center justify-between gap-3 ${
            actionMessage.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{actionMessage.text}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            aria-label={t.cancel}
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg hover:bg-black/5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {rawList.length > 0 && (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 rounded-full self-start">
              {(
                [
                  {
                    id: 'all',
                    label: `${isFr ? 'Toutes' : 'All'} (${countsByStatus.all})`,
                  },
                  {
                    id: 'active',
                    label: `${isFr ? 'Actives' : 'Active'} (${countsByStatus.active})`,
                  },
                  {
                    id: 'completed',
                    label: `${isFr ? 'Clôturées' : 'Completed'} (${countsByStatus.completed})`,
                  },
                  {
                    id: 'cancelled',
                    label: `${isFr ? 'Annulées' : 'Cancelled'} (${countsByStatus.cancelled})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3.5 py-1.5 min-h-[36px] text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-zinc-900 text-white shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {visibleList.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(visibleList)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-zinc-900 bg-[#f6f6f4] hover:bg-zinc-200 border border-zinc-200 rounded-full transition-colors whitespace-nowrap shrink-0"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>
                    {isFr
                      ? `Récapitulatif PDF (${visibleList.length})`
                      : `PDF Summary (${visibleList.length})`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => openReceiptPdfModal(visibleList)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap shrink-0"
                >
                  <Mail className="w-3.5 h-3.5 text-lime-300" />
                  <span>{isFr ? 'Envoyer par e-mail' : 'Email PDF'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isFr ? 'Rechercher PRK-... ou site' : 'Search PRK-... or site'
              }
              className="w-full pl-9 pr-3 py-2 min-h-[40px] text-xs bg-[#f6f6f4] border border-zinc-200 rounded-full text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
            />
          </div>
        </div>
      )}

      {reservationsLoading && rawList.length === 0 ? (
        <div className="bg-white border border-zinc-200/80 rounded-[24px] p-12 text-center space-y-3">
          <Loader2 className="w-8 h-8 text-zinc-400 mx-auto animate-spin" />
          <p className="text-sm font-medium text-zinc-600">
            {isFr
              ? 'Synchronisation de vos réservations...'
              : 'Loading your reservations...'}
          </p>
        </div>
      ) : visibleList.length === 0 ? (
        <div className="bg-white border border-zinc-200/80 rounded-[24px] p-12 text-center space-y-4">
          <Receipt className="w-9 h-9 text-zinc-300 mx-auto" />
          <p className="text-sm text-zinc-600">
            {rawList.length > 0
              ? isFr
                ? 'Aucune réservation ne correspond à ce filtre.'
                : 'No reservations match the current filter.'
              : t.noReservations}
          </p>
          {rawList.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setSearchQuery('');
              }}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-zinc-900 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
            >
              {isFr ? 'Afficher toutes les réservations' : 'Show all reservations'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onGoToMap}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
            >
              {isFr ? 'Réserver une place' : 'Book a parking spot'}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleList.map((res) => {
            const safeSpots = Array.isArray(res.spots) ? res.spots : [];
            const eligibility = getCancellationEligibility(
              res.reservationDate,
              safeSpots,
            );
            const timing = getReservationExpirationTiming(
              res.reservationDate,
              safeSpots,
              15,
              nowMs,
              isFr,
            );
            const isCancelled = res.status === 'cancelled';
            const isCompleted = res.status === 'completed';
            const isActive = res.status === 'active';
            const isExpiredActive = isActive && timing.isExpired;

            const minStart = safeSpots.length
              ? Math.min(...safeSpots.map((s) => s.startSlot))
              : 0;
            const maxEnd = safeSpots.length
              ? Math.max(...safeSpots.map((s) => s.endSlot))
              : 1;

            const statusBadgeClass = isCancelled
              ? 'bg-red-100 text-red-700'
              : isCompleted
                ? 'bg-zinc-200 text-zinc-800'
                : isExpiredActive
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-lime-300 text-zinc-950';

            const statusBadgeLabel = isCancelled
              ? t.cancelledLabel
              : isCompleted
                ? isFr
                  ? 'Clôturée'
                  : 'Completed'
                : isExpiredActive
                  ? isFr
                    ? 'Terminée'
                    : 'Ended'
                  : t.activeLabel;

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
                      <span aria-hidden="true" className="text-zinc-300">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-zinc-500">
                        {res.reservationDate}
                      </span>
                    </div>

                    <span
                      className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded uppercase ${statusBadgeClass}`}
                    >
                      {statusBadgeLabel}
                    </span>
                  </div>

                  <h3 className="font-display text-base font-bold text-zinc-900">
                    {res.garageName}
                  </h3>

                  <div className="bg-[#f6f6f4] border border-zinc-200/80 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-xl font-bold text-zinc-900">
                        {slotToLabel(minStart, isFr)}
                      </span>
                      <ArrowRight className="w-4 h-4 text-zinc-400" />
                      <span className="text-xl font-bold text-zinc-900">
                        {slotToLabel(maxEnd, isFr)}
                      </span>
                    </div>
                    <div className="text-right">
                      <div className="font-mono tabular-nums text-sm font-bold text-zinc-900">
                        {formatAriary(res.totalAmount)}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                        {res.totalHours}h · •••• {res.paymentSummary?.last4 || '••••'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums text-zinc-600">
                    {safeSpots.map((s) => (
                      <span key={s.spotNumber}>
                        #{String(s.spotNumber).padStart(2, '0')} (
                        {slotToLabel(s.startSlot, isFr)}–
                        {slotToLabel(s.endSlot, isFr)})
                      </span>
                    ))}
                  </div>

                  {isCompleted && (
                    <div className="rounded-xl px-3 py-2 text-[11px] flex items-center gap-2 bg-zinc-100 border border-zinc-200 text-zinc-700">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>
                        {isFr
                          ? 'Sortie validée par l’agent · Place libérée'
                          : 'Checked out by parking agent · Bay released'}
                      </span>
                    </div>
                  )}

                  {isActive && !timing.isExpired && (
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
                            ? isFr
                              ? `SMS T-15 envoyé (${res.smsReminder.phoneNumber}) · fin dans ${Math.max(1, timing.minutesUntilEnd)} min`
                              : `T-15 SMS sent (${res.smsReminder.phoneNumber}) · ends in ${Math.max(1, timing.minutesUntilEnd)} min`
                            : res.smsReminder?.enabled
                              ? isFr
                                ? `SMS auto à ${timing.reminderTimeLabel} · ${res.smsReminder.phoneNumber}`
                                : `Auto SMS at ${timing.reminderTimeLabel} · ${res.smsReminder.phoneNumber}`
                              : isFr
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
                          ? isFr
                            ? 'Modifier'
                            : 'Edit'
                          : isFr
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
                      <span>{isFr ? 'Pass QR' : 'QR Pass'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openReceiptPdfModal([res])}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-900 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{isFr ? 'Reçu PDF' : 'PDF Receipt'}</span>
                    </button>

                    {isActive && onStartNavigation && (
                      <button
                        type="button"
                        onClick={() => onStartNavigation(res)}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-zinc-950 bg-lime-300 hover:bg-lime-400 rounded-full transition-colors whitespace-nowrap"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>{isFr ? 'Itinéraire GPS' : 'Live route'}</span>
                      </button>
                    )}

                    {user && !res.isGuest && isActive && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === res.id || maxEnd >= 47}
                          title={
                            maxEnd >= 47
                              ? isFr
                                ? 'Créneau déjà étendu jusqu’à la fermeture (23:30).'
                                : 'Already extended until closing time (23:30).'
                              : undefined
                          }
                          onClick={() => openExtendModal(res)}
                          className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-full transition-colors whitespace-nowrap"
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

                  {user && !res.isGuest && isActive && !eligibility.allowed && (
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

      {extendingTarget && extendPreview && (
        <div
          className="fixed inset-0 z-[1200] bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />
            <h3 className="font-display text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Clock className="w-5 h-5 text-emerald-700" />
              {isFr ? 'Prolonger la réservation' : 'Extend reservation'}
            </h3>
            <p className="text-xs text-zinc-600">
              {extendingTarget.confirmationCode} · {extendingTarget.garageName}
            </p>

            {extendPreview.options.length === 0 ? (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs">
                {isFr
                  ? 'Cette réservation atteint déjà la fin de journée (23:30).'
                  : 'This reservation already reaches the end of the day (23:30).'}
              </div>
            ) : (
              <>
                <label className="block space-y-1.5 text-xs font-medium text-zinc-700">
                  <span>
                    {isFr ? 'Durée supplémentaire' : 'Additional time'}
                  </span>
                  <select
                    value={extraSlots}
                    onChange={(e) => setExtraSlots(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-xs border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                  >
                    {extendPreview.options.map((slots) => (
                      <option key={slots} value={slots}>
                        {slots === 1
                          ? '+30 minutes'
                          : slots === 2
                            ? isFr
                              ? '+1 heure (60 min)'
                              : '+1 hour (60 min)'
                            : isFr
                              ? '+2 heures (120 min)'
                              : '+2 hours (120 min)'}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="bg-[#f6f6f4] border border-zinc-200 rounded-xl p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between text-zinc-600">
                    <span>
                      {isFr ? 'Nouvelle heure de départ' : 'New departure time'}
                    </span>
                    <span className="font-mono font-bold text-zinc-900">
                      {extendPreview.nextEndLabel}
                    </span>
                  </div>
                  <div className="flex justify-between text-zinc-600">
                    <span>{isFr ? 'Supplément estimé' : 'Estimated add-on'}</span>
                    <span className="font-mono font-bold text-emerald-700">
                      +{formatAriary(extendPreview.extraAmount)}
                    </span>
                  </div>
                </div>
              </>
            )}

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
                disabled={
                  busyId === extendingTarget.id ||
                  extendPreview.options.length === 0 ||
                  extraSlots <= 0
                }
                onClick={() => void handleConfirmExtend()}
                className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 rounded-full inline-flex items-center gap-2"
              >
                {busyId === extendingTarget.id && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>
                  {isFr ? 'Confirmer la prolongation' : 'Confirm extension'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {cancellingTarget && (
        <div
          className="fixed inset-0 z-[1200] bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />
            <h3 className="font-display text-lg font-bold text-zinc-900">
              {isFr ? 'Confirmer l’annulation ?' : 'Confirm cancellation?'}
            </h3>
            <p className="text-xs text-zinc-600 leading-relaxed">
              {isFr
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
                className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-full inline-flex items-center gap-2"
              >
                {busyId === cancellingTarget.id && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>{t.cancelBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {smsTarget && (
        <div
          className="fixed inset-0 z-[1200] bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />
            <h3 className="font-display text-lg font-bold text-zinc-900 flex items-center gap-2">
              <BellRing className="w-5 h-5 text-emerald-700" />
              {isFr
                ? 'Alerte SMS (15 min avant expiration)'
                : 'SMS Alert (15 min before expiry)'}
            </h3>
            <p className="text-xs text-zinc-600">
              {smsTarget.confirmationCode} · {smsTarget.garageName}
            </p>

            <div className="flex items-center justify-between bg-[#f6f6f4] border border-zinc-200 rounded-2xl p-3.5">
              <span className="text-xs font-semibold text-zinc-900">
                {isFr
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
                  {isFr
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
                {isFr ? 'Enregistrer' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pdfModalReservations && (
        <div
          className="fixed inset-0 z-[1200] bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-zinc-900 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-emerald-700" />
                  <span>
                    {pdfModalReservations.length === 1
                      ? isFr
                        ? 'E-reçu officiel PDF'
                        : 'Official PDF E-Receipt'
                      : isFr
                        ? 'Récapitulatif officiel PDF'
                        : 'Official PDF Summary'}
                  </span>
                </h3>
                <p className="text-xs text-zinc-500 mt-1">
                  {pdfModalReservations.length === 1
                    ? `${pdfModalReservations[0].confirmationCode} · ${pdfModalReservations[0].garageName}`
                    : isFr
                      ? `${pdfModalReservations.length} réservations incluses · Total valide ${formatAriary(
                          pdfModalReservations
                            .filter((r) => r.status !== 'cancelled')
                            .reduce((s, r) => s + r.totalAmount, 0),
                        )}`
                      : `${pdfModalReservations.length} reservations included · Valid total ${formatAriary(
                          pdfModalReservations
                            .filter((r) => r.status !== 'cancelled')
                            .reduce((s, r) => s + r.totalAmount, 0),
                        )}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPdfModalReservations(null)}
                aria-label={t.cancel}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pdfModalNotice && (
              <div
                role="status"
                className={`rounded-xl px-3.5 py-2.5 text-xs border leading-relaxed ${
                  pdfModalNotice.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                {pdfModalNotice.text}
              </div>
            )}

            <div className="bg-[#f6f6f4] border border-zinc-200 rounded-2xl p-4 space-y-3">
              <label className="block space-y-1.5 text-xs font-medium text-zinc-700">
                <span>
                  {isFr
                    ? 'Adresse e-mail de réception'
                    : 'Recipient email address'}
                </span>
                <input
                  type="email"
                  value={pdfRecipientEmail}
                  onChange={(e) => setPdfRecipientEmail(e.target.value)}
                  placeholder="client@exemple.mg"
                  className="w-full px-3.5 py-2.5 min-h-[42px] text-xs border border-zinc-200 rounded-xl bg-white text-zinc-900 focus:outline-none focus:border-zinc-900"
                />
              </label>

              {!user && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  <span>
                    {isFr
                      ? 'Connectez-vous pour activer l’envoi par e-mail.'
                      : 'Sign in to enable email delivery.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPdfModalReservations(null);
                      onOpenAuth('login');
                    }}
                    className="font-semibold underline whitespace-nowrap shrink-0"
                  >
                    {t.signInGoogle}
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={sendingEmail || !user}
                onClick={() => void handleSendReceiptsEmail()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 rounded-full transition-colors"
              >
                {sendingEmail ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Mail className="w-4 h-4 text-lime-300" />
                )}
                <span>
                  {isFr
                    ? 'Envoyer le PDF officiel par e-mail'
                    : 'Send official PDF by email'}
                </span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleDownloadPdf(pdfModalReservations)}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-zinc-950 bg-lime-300 hover:bg-lime-400 rounded-full transition-colors"
              >
                <FileDown className="w-4 h-4" />
                <span>{isFr ? 'Télécharger le PDF' : 'Download PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPdfModalReservations(null)}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
