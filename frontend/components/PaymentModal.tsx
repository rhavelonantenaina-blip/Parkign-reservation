import { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FileDown,
  Loader2,
  Lock,
  LogIn,
  Navigation,
  Printer,
  QrCode,
  ShieldAlert,
  Smartphone,
  UserPlus,
  Wifi,
  X,
} from 'lucide-react';
import {
  AuthUserSummary,
  computeCartTotals,
  downloadOfficialReceiptsPdf,
  formatAriary,
  getReservationExpirationTiming,
  Lang,
  ParkingGarage,
  PaymentChannel,
  ReservationRecord,
  slotToLabel,
  SpotSelection,
  submitReservationCheckout,
  WeatherTelemetry,
} from '@backend';
import { getCopy } from '../i18n/translations';
import { WeatherBackdropLayer } from './WeatherBackdrop';

interface PaymentModalProps {
  lang: Lang;
  user: AuthUserSummary | null;
  garage: ParkingGarage;
  reservationDate: string;
  cart: SpotSelection[];
  defaultChannel: PaymentChannel;
  defaultSmsPhone?: string;
  defaultSmsEnabled?: boolean;
  onChangeChannel: (channel: PaymentChannel) => void;
  onSaveSmsPreference?: (smsPhone: string, smsEnabled: boolean) => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onSuccess: (receipt: ReservationRecord) => void;
  onOpenPass: (receipt: ReservationRecord) => void;
  onStartNavigation?: (receipt: ReservationRecord) => void;
  onViewReservations?: () => void;
  onClose: () => void;
  weather?: WeatherTelemetry | null;
}

const CHANNEL_META: Record<
  PaymentChannel,
  { labelFr: string; labelEn: string; prefix: string; accent: string }
> = {
  mvola: {
    labelFr: 'MVola',
    labelEn: 'MVola',
    prefix: '034 / 038',
    accent: 'from-zinc-900 via-emerald-950 to-zinc-900',
  },
  orange_money: {
    labelFr: 'Orange Money',
    labelEn: 'Orange Money',
    prefix: '032 / 037',
    accent: 'from-zinc-900 via-amber-950 to-zinc-900',
  },
  airtel_money: {
    labelFr: 'Airtel Money',
    labelEn: 'Airtel Money',
    prefix: '033',
    accent: 'from-zinc-900 via-red-950 to-zinc-900',
  },
  card: {
    labelFr: 'Carte bancaire',
    labelEn: 'Payment card',
    prefix: 'Visa / Mastercard',
    accent: 'from-zinc-900 via-zinc-800 to-zinc-900',
  },
};

export function PaymentModal({
  lang,
  user,
  garage,
  reservationDate,
  cart,
  defaultChannel,
  defaultSmsPhone = '',
  defaultSmsEnabled = true,
  onChangeChannel,
  onSaveSmsPreference,
  onOpenAuth,
  onSuccess,
  onOpenPass,
  onStartNavigation,
  onViewReservations,
  onClose,
  weather = null,
}: PaymentModalProps) {
  const t = getCopy(lang);
  const isFr = lang === 'fr';
  const [channel, setChannel] = useState<PaymentChannel>(defaultChannel);
  const [cardholderName, setCardholderName] = useState(user?.displayName || '');
  const [receiptEmail, setReceiptEmail] = useState(user?.email || '');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [mobilePhone, setMobilePhone] = useState(defaultSmsPhone);
  const [smsReminderEnabled, setSmsReminderEnabled] = useState<boolean>(defaultSmsEnabled);
  const [smsPhone, setSmsPhone] = useState<string>(defaultSmsPhone);
  const [smsPhoneEdited, setSmsPhoneEdited] = useState<boolean>(Boolean(defaultSmsPhone));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmedReceipt, setConfirmedReceipt] =
    useState<ReservationRecord | null>(null);

  useEffect(() => {
    if (user?.displayName && !cardholderName.trim()) {
      setCardholderName(user.displayName);
    }
    if (user?.email && !receiptEmail.trim()) {
      setReceiptEmail(user.email);
    }
  }, [user, cardholderName, receiptEmail]);

  useEffect(() => {
    if (defaultSmsPhone && !smsPhoneEdited) {
      setSmsPhone(defaultSmsPhone);
      if (!mobilePhone.trim()) {
        setMobilePhone(defaultSmsPhone);
      }
    }
  }, [defaultSmsPhone, smsPhoneEdited, mobilePhone]);

  const expirationTiming = useMemo(
    () => getReservationExpirationTiming(reservationDate, cart, 15, Date.now(), isFr),
    [reservationDate, cart, isFr],
  );

  const handleToggleSmsReminder = (nextEnabled: boolean) => {
    setSmsReminderEnabled(nextEnabled);
    setErrorMsg(null);
    if (
      nextEnabled &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      void Notification.requestPermission().catch(() => {});
    }
  };

  const handleSelectChannel = (next: PaymentChannel) => {
    setChannel(next);
    setErrorMsg(null);
    onChangeChannel(next);
  };

  const { totalHours, subtotal, serviceFee, totalAmount } = useMemo(
    () => computeCartTotals(cart, garage.hourlyRate),
    [cart, garage.hourlyRate],
  );

  const cleanDigitsCard = cardNumber.replace(/\D/g, '');
  const cleanDigitsPhone = mobilePhone.replace(/\D/g, '');
  const maskedPreview =
    channel === 'card'
      ? cleanDigitsCard.length >= 4
        ? `•••• •••• •••• ${cleanDigitsCard.slice(-4)}`
        : '•••• •••• •••• 2468'
      : cleanDigitsPhone.length >= 4
        ? `${cleanDigitsPhone.slice(0, 3)} •• ••• ${cleanDigitsPhone.slice(-4)}`
        : '034 •• ••• 2468';

  const cleanDigitsExpiry = expiry.replace(/\D/g, '');
  const expiryPreview =
    cleanDigitsExpiry.length === 4
      ? `${cleanDigitsExpiry.slice(0, 2)}/${cleanDigitsExpiry.slice(2, 4)}`
      : '08/28';

  const isMaintenance = (garage.status ?? 'active') === 'maintenance';
  const isCartEmpty = cart.length === 0;

  const handleSubmitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isMaintenance) {
      setErrorMsg(
        isFr
          ? `${garage.name} vient de passer en maintenance. Sélectionnez un autre parking.`
          : `${garage.name} is currently under maintenance. Please pick another site.`,
      );
      return;
    }

    if (isCartEmpty) {
      setErrorMsg(
        isFr
          ? 'Votre panier est vide ou les places ont été réservées entre-temps. Veuillez sélectionner au moins une place.'
          : 'Your cart is empty or those spots were just reserved. Please select at least one spot.',
      );
      return;
    }

    setSubmitting(true);

    try {
      const effectiveSmsPhone =
        smsPhone.trim() || (channel !== 'card' ? mobilePhone.trim() : '');
      const receipt = await submitReservationCheckout({
        lang,
        user,
        garage,
        reservationDate,
        cart,
        paymentInput: {
          channel,
          cardholderName,
          receiptEmail,
          cardNumber,
          expiry,
          cvv,
          mobilePhone,
          smsReminderEnabled,
          smsPhone: effectiveSmsPhone,
        },
      });
      onSaveSmsPreference?.(
        effectiveSmsPhone || defaultSmsPhone,
        smsReminderEnabled,
      );
      setConfirmedReceipt(receipt);
      onSuccess(receipt);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isFr
            ? 'La validation du paiement a échoué. Veuillez réessayer.'
            : 'Payment validation failed. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <WeatherBackdropLayer
        weather={weather}
        variant="modal"
        lang={lang}
        cityLabel={garage.name}
        showSkyBadge
      />
      <div className="relative z-10 bg-white/95 backdrop-blur-xl border border-white/60 rounded-t-3xl sm:rounded-3xl max-w-xl w-full p-6 sm:p-8 shadow-[0_24px_80px_-16px_rgba(9,9,11,0.5)] space-y-5 max-h-[92vh] overflow-y-auto text-zinc-900">
        <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />

        {confirmedReceipt ? (
          <div className="space-y-5 text-center sm:text-left">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-3">
                <div className="w-12 h-12 rounded-2xl bg-lime-300 text-zinc-950 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-zinc-900">
                    {t.receiptTitle}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {isFr
                      ? `Reçu électronique généré pour ${confirmedReceipt.paymentSummary?.receiptEmail || user?.email || ''}`
                      : `E-receipt issued for ${confirmedReceipt.paymentSummary?.receiptEmail || user?.email || ''}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center text-zinc-400 hover:text-zinc-800 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-[#f6f6f4] border border-zinc-200 rounded-2xl p-5 space-y-4 text-left">
              <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
                <span className="text-xs text-zinc-500">
                  {t.confirmationCodeLabel}
                </span>
                <span className="font-mono text-base font-bold text-emerald-700 tracking-wider">
                  {confirmedReceipt.confirmationCode}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-zinc-500">
                    {isFr ? 'Établissement' : 'Garage'}
                  </div>
                  <div className="font-semibold text-zinc-900 mt-0.5">
                    {confirmedReceipt.garageName}
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Date</div>
                  <div className="font-mono tabular-nums font-semibold text-zinc-900 mt-0.5">
                    {confirmedReceipt.reservationDate}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-zinc-200 pt-3">
                <div className="text-xs font-medium text-zinc-600">
                  {isFr ? 'Places réservées' : 'Reserved spots'}
                </div>
                {(confirmedReceipt.spots ?? []).map((s) => (
                  <div
                    key={s.spotNumber}
                    className="flex justify-between text-xs font-mono tabular-nums text-zinc-800"
                  >
                    <span>#{String(s.spotNumber).padStart(2, '0')}</span>
                    <span>
                      {slotToLabel(s.startSlot, isFr)} –{' '}
                      {slotToLabel(s.endSlot, isFr)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between border-t border-zinc-200 pt-3 text-sm font-bold text-zinc-900">
                <span>
                  {isFr
                    ? `Payé (Compte •••• ${confirmedReceipt.paymentSummary?.last4 || '0000'})`
                    : `Paid (Account •••• ${confirmedReceipt.paymentSummary?.last4 || '0000'})`}
                </span>
                <span className="font-mono tabular-nums">
                  {formatAriary(confirmedReceipt.totalAmount)}
                </span>
              </div>

              {confirmedReceipt.smsReminder?.enabled && (
                <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-[11px] text-emerald-900">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <BellRing className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    {isFr
                      ? `SMS auto T-15 min programmé à ${expirationTiming.reminderTimeLabel}`
                      : `Auto T-15 min SMS scheduled at ${expirationTiming.reminderTimeLabel}`}
                  </span>
                  <span className="font-mono font-bold">
                    {confirmedReceipt.smsReminder.phoneNumber}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(confirmedReceipt.confirmationCode);
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 2000);
                  } catch {
                    // ignore clipboard restrictions
                  }
                }}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>
                  {copiedCode
                    ? isFr
                      ? 'Code copié'
                      : 'Code copied'
                    : isFr
                      ? 'Copier'
                      : 'Copy'}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadOfficialReceiptsPdf({
                    lang,
                    customerName:
                      confirmedReceipt.paymentSummary?.cardholderName ||
                      user?.displayName ||
                      'Client ParkGrid',
                    customerEmail:
                      confirmedReceipt.paymentSummary?.receiptEmail ||
                      user?.email ||
                      '',
                    reservations: [confirmedReceipt],
                  })
                }
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
              >
                <FileDown className="w-4 h-4" />
                <span>{isFr ? 'Reçu PDF' : 'PDF Receipt'}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>{isFr ? 'Imprimer' : 'Print'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPass(confirmedReceipt);
                }}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-zinc-900 bg-lime-300 hover:bg-lime-400 rounded-full transition-colors"
              >
                <QrCode className="w-4 h-4" />
                <span>{isFr ? 'Pass QR' : 'QR Pass'}</span>
              </button>
              {onStartNavigation && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartNavigation(confirmedReceipt);
                  }}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-full transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                  <span>{isFr ? 'Itinéraire GPS' : 'Live route'}</span>
                </button>
              )}
              {onViewReservations ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewReservations();
                  }}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
                >
                  <CalendarCheck className="w-4 h-4" />
                  <span>{isFr ? 'Voir mes réservations' : 'View reservations'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
                >
                  {isFr ? 'Terminer' : 'Done'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitCheckout} className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-zinc-900">
                  {t.paymentTitle}
                </h2>
                <p className="text-xs text-zinc-500 mt-1">
                  {garage.name} · {reservationDate} · {cart.length}{' '}
                  {isFr ? 'place(s)' : 'spot(s)'} ·{' '}
                  <span className="font-mono tabular-nums font-bold text-zinc-900">
                    {formatAriary(totalAmount)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-zinc-800 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isCartEmpty && (
              <div
                role="alert"
                className="bg-amber-50 border border-amber-200 text-amber-950 px-3.5 py-2.5 rounded-xl text-xs font-medium"
              >
                {isFr
                  ? 'Votre sélection est vide ou vient d’être mise à jour. Revenez à la grille pour choisir une place disponible.'
                  : 'Your spot selection is empty or was updated. Return to the grid to pick an available bay.'}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-zinc-100 rounded-2xl">
              {(
                ['mvola', 'orange_money', 'airtel_money', 'card'] as PaymentChannel[]
              ).map((item) => {
                const meta = CHANNEL_META[item];
                const active = channel === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => handleSelectChannel(item)}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-zinc-900 text-white shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {isFr ? meta.labelFr : meta.labelEn}
                  </button>
                );
              })}
            </div>

            <div
              className={`bg-gradient-to-br ${CHANNEL_META[channel].accent} text-white rounded-2xl p-5 space-y-4 shadow-md`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-300">
                  {isFr
                    ? CHANNEL_META[channel].labelFr
                    : CHANNEL_META[channel].labelEn}{' '}
                  · {CHANNEL_META[channel].prefix}
                </span>
                {channel === 'card' ? (
                  <Wifi className="w-4 h-4 text-zinc-400 rotate-90" />
                ) : (
                  <Smartphone className="w-4 h-4 text-lime-300" />
                )}
              </div>

              <div className="font-mono tabular-nums text-lg sm:text-xl tracking-widest font-semibold">
                {maskedPreview}
              </div>

              <div className="flex items-end justify-between text-xs">
                <div>
                  <div className="text-[10px] text-zinc-400">
                    {isFr ? 'Titulaire' : 'Account holder'}
                  </div>
                  <div className="font-medium mt-0.5 truncate max-w-[180px]">
                    {cardholderName.trim() || 'Rakoto Jean'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-zinc-400">
                    {channel === 'card'
                      ? isFr
                        ? 'Expire'
                        : 'Expires'
                      : isFr
                        ? 'Devise'
                        : 'Currency'}
                  </div>
                  <div className="font-mono tabular-nums font-medium mt-0.5 text-lime-300">
                    {channel === 'card' ? expiryPreview : 'Ariary (MGA)'}
                  </div>
                </div>
              </div>
            </div>

            {!user ? (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 space-y-3">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold">
                      {isFr
                        ? 'Compte requis avant de réserver'
                        : 'Account required before booking'}
                    </div>
                    <p className="leading-relaxed text-amber-900">{t.guestBanner}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-300 rounded-full transition-colors"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{t.signInGoogle}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('signup')}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{t.signUpCta}</span>
                  </button>
                </div>
              </div>
            ) : null}

            {errorMsg && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 text-red-800 px-3.5 py-2.5 rounded-xl text-xs font-medium"
              >
                {errorMsg}
              </div>
            )}

            <div className="space-y-3">
              <label className="block space-y-1 text-xs font-medium text-zinc-700">
                <span>{t.cardholderLabel}</span>
                <input
                  type="text"
                  required
                  value={cardholderName}
                  onChange={(e) => setCardholderName(e.target.value)}
                  placeholder="Rakoto Jean"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-zinc-700">
                <span>{t.emailLabel}</span>
                <input
                  type="email"
                  required
                  value={receiptEmail}
                  onChange={(e) => setReceiptEmail(e.target.value)}
                  placeholder="rakoto@ankatso.mg"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                />
              </label>

              {channel === 'card' ? (
                <>
                  <label className="block space-y-1 text-xs font-medium text-zinc-700">
                    <span>{t.cardNumberLabel}</span>
                    <div className="relative">
                      <CreditCard className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        placeholder="4532 0192 8831 4410"
                        className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] font-mono text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1 text-xs font-medium text-zinc-700">
                      <span>{t.expiryLabel}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={5}
                        required
                        value={expiry}
                        onChange={(e) => setExpiry(e.target.value)}
                        placeholder="0828"
                        className="w-full px-3.5 py-2.5 min-h-[44px] font-mono text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                    </label>

                    <label className="block space-y-1 text-xs font-medium text-zinc-700">
                      <span>{t.cvvLabel}</span>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        required
                        value={cvv}
                        onChange={(e) => setCvv(e.target.value)}
                        placeholder="412"
                        className="w-full px-3.5 py-2.5 min-h-[44px] font-mono text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                    </label>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs font-medium text-zinc-700">
                    <span>
                      {isFr ? 'Numéro Mobile Money' : 'Mobile Money number'}
                    </span>
                    <div className="relative">
                      <Smartphone className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                      <input
                        type="tel"
                        inputMode="numeric"
                        required
                        value={mobilePhone}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMobilePhone(val);
                          if (!smsPhoneEdited) {
                            setSmsPhone(val);
                          }
                        }}
                        placeholder="034 12 345 67"
                        className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] font-mono text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </label>

                  <label className="block space-y-1 text-xs font-medium text-zinc-700">
                    <span>
                      {isFr ? 'Code secret (4 chiffres)' : 'Wallet PIN (4 digits)'}
                    </span>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      required
                      value={cvv}
                      onChange={(e) => setCvv(e.target.value)}
                      placeholder="1234"
                      className="w-full px-3.5 py-2.5 min-h-[44px] font-mono text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 focus:outline-none focus:border-zinc-900"
                    />
                  </label>
                </div>
              )}

              {/* Automatic SMS T-15 min reminder option */}
              <div className="bg-[#f6f6f4] border border-zinc-200/90 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-zinc-900 text-lime-300 flex items-center justify-center shrink-0 mt-0.5">
                      <BellRing className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-zinc-900">
                        {isFr
                          ? 'Notification SMS automatique (T - 15 min)'
                          : 'Automatic SMS alert (15 min before end)'}
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {isFr
                          ? `Envoi automatique prévu à ${expirationTiming.reminderTimeLabel} avant expiration (${expirationTiming.endTimeLabel}).`
                          : `Scheduled automatically at ${expirationTiming.reminderTimeLabel} before expiry (${expirationTiming.endTimeLabel}).`}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={smsReminderEnabled}
                    onClick={() => handleToggleSmsReminder(!smsReminderEnabled)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      smsReminderEnabled ? 'bg-zinc-900' : 'bg-zinc-300'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                        smsReminderEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {smsReminderEnabled && (
                  <label className="block space-y-1 text-[11px] font-medium text-zinc-600">
                    <span>
                      {isFr
                        ? 'Numéro SMS à alerter (Madagascar ou +261)'
                        : 'SMS mobile number (Madagascar or E.164)'}
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={smsPhone}
                      onChange={(e) => {
                        setSmsPhoneEdited(true);
                        setSmsPhone(e.target.value);
                      }}
                      placeholder="034 12 345 67"
                      className="w-full px-3.5 py-2 min-h-[40px] font-mono text-xs border border-zinc-200 rounded-xl bg-white text-zinc-900 focus:outline-none focus:border-zinc-900"
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="bg-[#f6f6f4] border border-zinc-200 rounded-xl p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between text-zinc-600">
                <span>
                  {totalHours}h × {formatAriary(garage.hourlyRate)}/h
                </span>
                <span className="font-mono tabular-nums">{formatAriary(subtotal)}</span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>{isFr ? 'Frais de plateforme (8%)' : 'Service fee (8%)'}</span>
                <span className="font-mono tabular-nums">{formatAriary(serviceFee)}</span>
              </div>
              <div className="flex justify-between font-bold text-zinc-900 pt-1.5 border-t border-zinc-200">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatAriary(totalAmount)}</span>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-colors"
              >
                {t.backToGrid}
              </button>

              {user ? (
                <button
                  type="submit"
                  disabled={submitting || isCartEmpty || isMaintenance}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] disabled:opacity-60 rounded-full transition-all"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                  <span>
                    {isFr ? 'Payer maintenant' : t.confirmPayment}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-all"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {isFr
                      ? 'Créer un compte pour réserver'
                      : 'Sign up to reserve'}
                  </span>
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
