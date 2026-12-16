import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Lock,
  LogIn,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AuthUserSummary,
  computeCartTotals,
  formatAriary,
  GARAGES,
  getTodayDateString,
  hasSpotConflict,
  Lang,
  MAX_SIMULTANEOUS_SPOTS,
  ParkingGarage,
  slotToLabel,
  SpotLockRecord,
  SpotSelection,
  TOTAL_SPOTS_PER_GARAGE,
} from '@backend';
import { getCopy } from '../i18n/translations';

interface SpotGridViewProps {
  lang: Lang;
  user: AuthUserSummary | null;
  garages?: ParkingGarage[];
  garage: ParkingGarage;
  onChangeGarage: (garage: ParkingGarage) => void;
  reservationDate: string;
  onChangeDate: (date: string) => void;
  inspectWindow: { startSlot: number; endSlot: number };
  onChangeInspectWindow: (next: { startSlot: number; endSlot: number }) => void;
  activeLocks: SpotLockRecord[];
  cart: SpotSelection[];
  onUpdateCart: (next: SpotSelection[]) => void;
  onProceedPayment: () => void;
  onOpenAuth: (mode: 'login' | 'signup', bookingContext?: boolean) => void;
  onBackToMap: () => void;
}

const SLOT_INDICES = Array.from({ length: 48 }, (_, i) => i);

function TopDownCarGraphic({
  variant,
}: {
  variant: 'locked' | 'selected';
}) {
  const bodyColor = variant === 'selected' ? '#bef264' : '#cbd5e1';
  const roofColor = variant === 'selected' ? '#18181b' : '#475569';
  const glassColor = variant === 'selected' ? '#ecfccb' : '#e2e8f0';

  return (
    <svg
      viewBox="0 0 80 38"
      className="w-14 h-7 shrink-0"
      fill="none"
      aria-hidden="true"
    >
      <rect x="6" y="5" width="68" height="28" rx="9" fill={bodyColor} />
      <rect x="19" y="8" width="38" height="22" rx="6" fill={roofColor} />
      <path
        d="M52 10 L62 12 C64 13, 64 25, 62 26 L52 28 Z"
        fill={glassColor}
        opacity="0.9"
      />
      <path
        d="M23 10 L15 12 C13 13, 13 25, 15 26 L23 28 Z"
        fill={glassColor}
        opacity="0.7"
      />
      <rect x="68" y="8" width="4" height="5" rx="1.5" fill="#fde047" />
      <rect x="68" y="25" width="4" height="5" rx="1.5" fill="#fde047" />
    </svg>
  );
}

export function SpotGridView({
  lang,
  user,
  garages = GARAGES,
  garage,
  onChangeGarage,
  reservationDate,
  onChangeDate,
  inspectWindow,
  onChangeInspectWindow,
  activeLocks,
  cart,
  onUpdateCart,
  onProceedPayment,
  onOpenAuth,
  onBackToMap,
}: SpotGridViewProps) {
  const t = getCopy(lang);
  const isFr = lang === 'fr';
  const inspectStart = inspectWindow.startSlot;
  const inspectEnd = inspectWindow.endSlot;

  const [editingSpot, setEditingSpot] = useState<number | null>(null);
  const [modalStart, setModalStart] = useState<number>(18);
  const [modalEnd, setModalEnd] = useState<number>(24);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const todayStr = getTodayDateString();
  const spots = useMemo(
    () => Array.from({ length: TOTAL_SPOTS_PER_GARAGE }, (_, i) => i + 1),
    [],
  );

  const openSpotCount = useMemo(() => {
    return spots.filter(
      (num) => !hasSpotConflict(activeLocks, num, inspectStart, inspectEnd),
    ).length;
  }, [spots, activeLocks, inspectStart, inspectEnd]);

  const { totalHours, subtotal, serviceFee, totalAmount } = useMemo(
    () => computeCartTotals(cart, garage.hourlyRate),
    [cart, garage.hourlyRate],
  );

  const handleOpenSpotModal = (spotNumber: number) => {
    setFeedbackError(null);
    if (!user) {
      onOpenAuth('login', true);
      return;
    }
    const alreadyInCart = cart.find((item) => item.spotNumber === spotNumber);
    if (!alreadyInCart && cart.length >= MAX_SIMULTANEOUS_SPOTS) {
      setFeedbackError(t.maxLimitError);
      return;
    }
    setEditingSpot(spotNumber);
    setModalStart(alreadyInCart ? alreadyInCart.startSlot : inspectStart);
    setModalEnd(alreadyInCart ? alreadyInCart.endSlot : inspectEnd);
  };

  const handleConfirmSpot = () => {
    if (editingSpot === null) return;
    if (modalEnd <= modalStart) {
      setFeedbackError(t.invalidTimeError);
      return;
    }
    if (hasSpotConflict(activeLocks, editingSpot, modalStart, modalEnd)) {
      setFeedbackError(t.conflictError);
      return;
    }

    const exists = cart.some((item) => item.spotNumber === editingSpot);
    if (!exists && cart.length >= MAX_SIMULTANEOUS_SPOTS) {
      setFeedbackError(t.maxLimitError);
      return;
    }

    const next = exists
      ? cart.map((item) =>
          item.spotNumber === editingSpot
            ? { spotNumber: editingSpot, startSlot: modalStart, endSlot: modalEnd }
            : item,
        )
      : [
          ...cart,
          { spotNumber: editingSpot, startSlot: modalStart, endSlot: modalEnd },
        ];

    onUpdateCart(next);
    setEditingSpot(null);
    setFeedbackError(null);
  };

  const handleRemoveFromCart = (spotNumber: number) => {
    onUpdateCart(cart.filter((item) => item.spotNumber !== spotNumber));
    setFeedbackError(null);
  };

  const aisles = [
    {
      code: 'A',
      label: isFr ? 'Zone A · Entrée Principale (01–10)' : 'Zone A · Main Entry (01–10)',
      leftRow: spots.slice(0, 5),
      rightRow: spots.slice(5, 10),
    },
    {
      code: 'B',
      label: isFr ? 'Zone B · Voie Centrale (11–20)' : 'Zone B · Central Lane (11–20)',
      leftRow: spots.slice(10, 15),
      rightRow: spots.slice(15, 20),
    },
    {
      code: 'C',
      label: isFr ? 'Zone C · Accès Direct (21–30)' : 'Zone C · Express Access (21–30)',
      leftRow: spots.slice(20, 25),
      rightRow: spots.slice(25, 30),
    },
  ];

  const renderParkingStall = (spotNum: number, bayCode: string) => {
    const inCart = cart.find((c) => c.spotNumber === spotNum);
    const isLocked = hasSpotConflict(
      activeLocks,
      spotNum,
      inspectStart,
      inspectEnd,
    );

    return (
      <button
        key={spotNum}
        type="button"
        disabled={isLocked && !inCart}
        onClick={() => handleOpenSpotModal(spotNum)}
        className={`h-[72px] rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition-all active:scale-[0.98] ${
          inCart
            ? 'bg-zinc-900 border-zinc-900 text-white shadow-sm'
            : isLocked
              ? 'bg-zinc-100 border-zinc-200 text-zinc-400 cursor-not-allowed'
              : 'bg-white border-dashed border-zinc-300 text-zinc-900 hover:border-solid hover:border-zinc-900 hover:bg-zinc-50'
        }`}
      >
        <div className="text-left min-w-0">
          <div className="font-mono tabular-nums text-xs font-bold">
            {bayCode}-{String(spotNum).padStart(2, '0')}
          </div>
          {inCart ? (
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-lime-300 mt-0.5">
              <Check className="w-3 h-3 shrink-0" />
              <span>{slotToLabel(inCart.startSlot, isFr)}</span>
            </div>
          ) : isLocked ? (
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 mt-0.5">
              <Lock className="w-3 h-3 shrink-0" />
              <span>{t.reserved}</span>
            </div>
          ) : (
            <div className="text-[11px] font-semibold text-emerald-700 mt-0.5">
              {t.available}
            </div>
          )}
        </div>

        {inCart ? (
          <TopDownCarGraphic variant="selected" />
        ) : isLocked ? (
          <TopDownCarGraphic variant="locked" />
        ) : (
          <span className="font-mono tabular-nums text-[11px] font-semibold text-zinc-600">
            {formatAriary(garage.hourlyRate)}
          </span>
        )}
      </button>
    );
  };

  return (
    <section className="space-y-5">
      <div className="bg-white rounded-[24px] border border-zinc-200/80 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBackToMap}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 transition-colors min-h-[32px]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {isFr ? 'Retour à la carte' : 'Back to map'}
          </button>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 tracking-tight">
            {garage.name}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1 text-zinc-900 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              {isFr ? 'Site sécurisé 24/7' : '24/7 Secured'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{garage.address}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-zinc-900 font-semibold">
              {formatAriary(garage.hourlyRate)}/h
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-emerald-700 font-semibold">
              {openSpotCount}/{TOTAL_SPOTS_PER_GARAGE} {t.spotsAvailableNow}
            </span>
          </div>
        </div>

        <label className="text-xs text-zinc-600 flex items-center gap-2 bg-[#f6f6f4] border border-zinc-200 rounded-xl px-3.5 py-2.5 min-h-[44px] self-start md:self-auto">
          <span>{isFr ? 'Site' : 'Site'}</span>
          <select
            value={garage.id}
            onChange={(e) => {
              const found = garages.find((g) => g.id === e.target.value);
              if (found) onChangeGarage(found);
            }}
            className="text-xs font-semibold text-zinc-900 bg-transparent focus:outline-none"
          >
            {garages.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="bg-white border border-zinc-200/80 rounded-[24px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs font-medium text-zinc-700">
            <Calendar className="w-4 h-4 text-zinc-700" />
            <span>{t.dateLabel}</span>
            <input
              type="date"
              min={todayStr}
              value={reservationDate}
              onChange={(e) => onChangeDate(e.target.value)}
              className="ml-1 px-3 py-2 min-h-[40px] text-xs font-mono border border-zinc-200 rounded-xl text-zinc-900 bg-[#f6f6f4] focus:outline-none focus:border-zinc-900"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-700">
            <Clock className="w-4 h-4 text-zinc-700" />
            <span className="font-medium">{t.filterStartLabel}</span>
            <select
              value={inspectStart}
              onChange={(e) => {
                const val = Number(e.target.value);
                const nextEnd = inspectEnd <= val ? Math.min(47, val + 2) : inspectEnd;
                onChangeInspectWindow({ startSlot: val, endSlot: nextEnd });
              }}
              className="px-2.5 py-2 min-h-[40px] font-mono text-xs border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
            >
              {SLOT_INDICES.slice(0, 47).map((idx) => (
                <option key={idx} value={idx}>
                  {slotToLabel(idx, isFr)}
                </option>
              ))}
            </select>
            <span className="font-medium">{t.filterEndLabel}</span>
            <select
              value={inspectEnd}
              onChange={(e) =>
                onChangeInspectWindow({
                  startSlot: inspectStart,
                  endSlot: Number(e.target.value),
                })
              }
              className="px-2.5 py-2 min-h-[40px] font-mono text-xs border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
            >
              {SLOT_INDICES.slice(inspectStart + 1).map((idx) => (
                <option key={idx} value={idx}>
                  {slotToLabel(idx, isFr)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded bg-white border border-dashed border-zinc-400 inline-block" />
            {t.available}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded bg-zinc-900 inline-block" />
            {t.inCart}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded bg-zinc-200 border border-zinc-300 inline-block" />
            {t.reserved}
          </span>
        </div>
      </div>

      {feedbackError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-2xl text-xs font-medium flex items-center justify-between"
        >
          <span>{feedbackError}</span>
          <button
            type="button"
            onClick={() => setFeedbackError(null)}
            className="text-red-700 hover:text-red-900 min-h-[36px] min-w-[36px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white border border-zinc-200/80 rounded-[24px] p-5 sm:p-6 space-y-6 shadow-xs">
          {aisles.map((aisle) => (
            <div key={aisle.code} className="space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-800">
                <span>{aisle.label}</span>
                <span className="font-mono text-[11px] text-zinc-400">
                  {isFr ? 'Plan vue aérienne' : 'Overhead bay map'}
                </span>
              </div>

              <div className="bg-[#f6f6f4] border border-zinc-200/80 rounded-2xl p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-11 gap-2.5 items-stretch">
                <div className="sm:col-span-5 grid grid-cols-1 gap-2">
                  {aisle.leftRow.map((spotNum) =>
                    renderParkingStall(spotNum, aisle.code),
                  )}
                </div>

                <div className="sm:col-span-1 flex sm:flex-col items-center justify-between py-2 px-3 sm:px-0 bg-[#ecece8] border border-zinc-200 rounded-xl text-[10px] font-mono font-semibold text-zinc-500">
                  <span>{isFr ? 'ENTRÉE' : 'ENTRY'}</span>
                  <div className="h-px w-12 sm:w-px sm:h-full border-t sm:border-t-0 sm:border-l border-dashed border-zinc-400 my-1" />
                  <span>{isFr ? 'SORTIE' : 'EXIT'}</span>
                </div>

                <div className="sm:col-span-5 grid grid-cols-1 gap-2">
                  {aisle.rightRow.map((spotNum) =>
                    renderParkingStall(spotNum, aisle.code),
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <aside className="lg:col-span-4 bg-white border border-zinc-200/80 rounded-[24px] p-5 sm:p-6 space-y-4 shadow-xs lg:sticky lg:top-24">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900">
                {t.selectedSpotsLabel} ({cart.length}/{MAX_SIMULTANEOUS_SPOTS})
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">{t.maxSpotsHint}</p>
            </div>
          </div>

          {cart.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center leading-relaxed">
              {t.emptyCartPrompt}
            </p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {cart.map((item) => {
                const hrs = (item.endSlot - item.startSlot) / 2;
                const price = hrs * garage.hourlyRate;
                return (
                  <div
                    key={item.spotNumber}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 font-mono tabular-nums">
                        {isFr ? 'Place' : 'Spot'} #{String(item.spotNumber).padStart(2, '0')}
                      </div>
                      <div className="text-xs text-zinc-500 font-mono tabular-nums">
                        {slotToLabel(item.startSlot, isFr)} –{' '}
                        {slotToLabel(item.endSlot, isFr)} ({hrs}h)
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-sm font-semibold text-zinc-900">
                        {formatAriary(price)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFromCart(item.spotNumber)}
                        aria-label={`Remove spot ${item.spotNumber}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-red-600 rounded-xl transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="border-t border-zinc-100 pt-4 space-y-2 text-xs">
            <div className="flex justify-between text-zinc-600">
              <span>{isFr ? 'Durée cumulée' : 'Total spot-hours'}</span>
              <span className="font-mono tabular-nums">{totalHours}h</span>
            </div>
            <div className="flex justify-between text-zinc-600">
              <span>{isFr ? 'Sous-total' : 'Subtotal'}</span>
              <span className="font-mono tabular-nums">{formatAriary(subtotal)}</span>
            </div>
            <div className="flex justify-between text-zinc-600">
              <span>{isFr ? 'Frais de service (8%)' : 'Service fee (8%)'}</span>
              <span className="font-mono tabular-nums">{formatAriary(serviceFee)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-zinc-900 pt-2 border-t border-zinc-100">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatAriary(totalAmount)}</span>
            </div>
          </div>

          {!user && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-950 space-y-2.5">
              <div className="font-semibold">
                {isFr
                  ? 'Compte requis avant de réserver'
                  : 'Account required before booking'}
              </div>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                {isFr
                  ? 'Connectez-vous ou créez un compte pour valider votre réservation et obtenir votre Pass QR.'
                  : 'Sign in or create an account to confirm your reservation and get your QR Pass.'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onOpenAuth('login', true)}
                  className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-300 rounded-full transition-colors whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{t.signInGoogle}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup', true)}
                  className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t.signUpCta}</span>
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={onProceedPayment}
            className="w-full min-h-[48px] py-3 px-4 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] disabled:bg-zinc-200 disabled:text-zinc-400 rounded-full transition-all whitespace-nowrap"
          >
            {!user && cart.length > 0
              ? isFr
                ? 'Se connecter / Créer un compte pour payer'
                : 'Sign in / Sign up to pay'
              : t.proceedPayment}
          </button>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            <span>
              {isFr
                ? 'Annulation gratuite jusqu’à T-1h · Verrouillage cloud'
                : 'Free cancellation until T-1h · Cloud spot lock'}
            </span>
          </div>
        </aside>
      </div>

      {editingSpot !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl">
            <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />

            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-zinc-900">
                {t.addSpotTitle} #{String(editingSpot).padStart(2, '0')}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSpot(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-zinc-800 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-zinc-500">
              {garage.name} · {reservationDate} · {formatAriary(garage.hourlyRate)}/h
            </div>

            <div className="grid grid-cols-2 gap-4">
              <label className="block space-y-1.5 text-xs font-medium text-zinc-700">
                <span>{t.startTime}</span>
                <select
                  value={modalStart}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setModalStart(val);
                    if (modalEnd <= val) setModalEnd(Math.min(47, val + 1));
                  }}
                  className="w-full px-3 py-2.5 min-h-[44px] font-mono text-xs border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                >
                  {SLOT_INDICES.slice(0, 47).map((idx) => (
                    <option key={idx} value={idx}>
                      {slotToLabel(idx, isFr)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5 text-xs font-medium text-zinc-700">
                <span>{t.endTime}</span>
                <select
                  value={modalEnd}
                  onChange={(e) => setModalEnd(Number(e.target.value))}
                  className="w-full px-3 py-2.5 min-h-[44px] font-mono text-xs border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                >
                  {SLOT_INDICES.slice(modalStart + 1).map((idx) => (
                    <option key={idx} value={idx}>
                      {slotToLabel(idx, isFr)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {modalEnd > modalStart && (
              <div className="bg-[#f6f6f4] border border-zinc-200 rounded-xl px-4 py-3 flex items-center justify-between text-xs">
                <span className="text-zinc-600">
                  {isFr ? 'Durée sélectionnée' : 'Selected duration'} :{' '}
                  <strong className="font-mono tabular-nums text-zinc-900">
                    {(modalEnd - modalStart) / 2}h
                  </strong>
                </span>
                <span className="font-mono tabular-nums font-bold text-zinc-900">
                  {formatAriary(((modalEnd - modalStart) / 2) * garage.hourlyRate)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setEditingSpot(null)}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={handleConfirmSpot}
                className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
              >
                {t.addToCart}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
