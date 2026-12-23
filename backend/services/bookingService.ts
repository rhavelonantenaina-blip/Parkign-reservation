import { GARAGES } from '../domain/garagesCatalog';
import {
  getCancellationEligibility,
  slotToLabel,
} from '../domain/scheduling';
import {
  AuthUserSummary,
  Lang,
  ParkingGarage,
  PaymentFormInput,
  ReservationRecord,
  SmsReminderConfig,
  SpotSelection,
} from '../domain/types';
import {
  normalizeSmsPhone,
  validatePaymentInput,
  validateSmsPhone,
} from '../domain/validation';
import { updateGuestReservationSmsReminder } from '../repositories/guestStorageRepository';
import {
  cancelCloudReservation,
  createCloudReservation,
  extendCloudReservation,
  updateCloudReservationSmsReminder,
} from '../repositories/reservationRepository';

function buildInitialSmsReminder(input: PaymentFormInput): SmsReminderConfig {
  if (!input.smsReminderEnabled) {
    return {
      enabled: false,
      phoneNumber: '',
      leadMinutes: 15,
      status: 'disabled',
      sentAtIso: '',
    };
  }
  const rawPhone =
    input.smsPhone?.trim() ||
    (input.channel && input.channel !== 'card' ? input.mobilePhone || '' : '');
  return {
    enabled: true,
    phoneNumber: normalizeSmsPhone(rawPhone),
    leadMinutes: 15,
    status: 'scheduled',
    sentAtIso: '',
  };
}

export async function submitReservationCheckout(params: {
  lang: Lang;
  user: AuthUserSummary | null;
  garage: ParkingGarage;
  reservationDate: string;
  cart: SpotSelection[];
  paymentInput: PaymentFormInput;
}): Promise<ReservationRecord> {
  const { lang, user, garage, reservationDate, cart, paymentInput } = params;

  if (!user || !user.uid || user.isAnonymous) {
    throw new Error(
      lang === 'fr'
        ? 'Compte requis : veuillez vous connecter ou créer un compte avant de réserver une place.'
        : 'Account required: please sign in or create an account before booking a parking spot.',
    );
  }

  const validation = validatePaymentInput(paymentInput, lang);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const smsReminder = buildInitialSmsReminder(paymentInput);

  return createCloudReservation({
    user,
    garage,
    reservationDate,
    spots: cart,
    paymentSummary: validation.summary,
    smsReminder,
  });
}

export async function extendReservationWithPolicy(params: {
  reservation: ReservationRecord;
  extraSlots: number;
  hourlyRateOverride?: number;
}): Promise<ReservationRecord> {
  const garage =
    GARAGES.find((g) => g.id === params.reservation.garageId) || GARAGES[0];
  return extendCloudReservation({
    reservation: params.reservation,
    garageHourlyRate: params.hourlyRateOverride ?? garage.hourlyRate,
    extraSlots: params.extraSlots,
  });
}

export async function cancelReservationWithPolicy(
  reservation: ReservationRecord,
  lang: Lang,
): Promise<ReservationRecord> {
  const eligibility = getCancellationEligibility(
    reservation.reservationDate,
    reservation.spots,
  );
  if (!eligibility.allowed) {
    throw new Error(
      lang === 'fr'
        ? 'Annulation impossible à moins d’1 h du début (règle T - 1 h).'
        : 'Cancellation is closed within 1 hour of start time (T - 1h policy).',
    );
  }
  return cancelCloudReservation(reservation);
}

export async function updateReservationSmsReminder(params: {
  reservation: ReservationRecord;
  enabled: boolean;
  phoneNumber: string;
  lang: Lang;
}): Promise<SmsReminderConfig> {
  const { reservation, enabled, phoneNumber, lang } = params;
  let nextReminder: SmsReminderConfig;

  if (enabled) {
    const check = validateSmsPhone(phoneNumber, lang);
    if (!check.valid) {
      throw new Error(check.error);
    }
    nextReminder = {
      enabled: true,
      phoneNumber: check.phone,
      leadMinutes: 15,
      status: 'scheduled',
      sentAtIso: '',
    };
  } else {
    nextReminder = {
      enabled: false,
      phoneNumber: '',
      leadMinutes: 15,
      status: 'disabled',
      sentAtIso: '',
    };
  }

  if (reservation.isGuest) {
    updateGuestReservationSmsReminder(reservation.id, nextReminder);
  } else {
    await updateCloudReservationSmsReminder(reservation.id, nextReminder);
  }

  return nextReminder;
}

export interface SmsDispatchOutcome {
  provider: string;
  formattedPhone: string;
  smsReminder: SmsReminderConfig;
}

export async function dispatchAndMarkSmsReminder(params: {
  reservation: ReservationRecord;
  lang: Lang;
}): Promise<SmsDispatchOutcome | null> {
  const { reservation, lang } = params;
  const current = reservation.smsReminder;
  if (!current || !current.enabled || current.status === 'sent' || !current.phoneNumber) {
    return null;
  }

  const maxEndSlot = reservation.spots.length
    ? Math.max(...reservation.spots.map((s) => s.endSlot))
    : 1;
  const endTimeLabel = slotToLabel(maxEndSlot, lang === 'fr');
  const spotLabel = reservation.spots
    .map((s) => `#${String(s.spotNumber).padStart(2, '0')}`)
    .join(', ');

  let provider = 'in_app_dispatch';
  let formattedPhone = current.phoneNumber;

  try {
    const resp = await fetch('/api/sms/send-reminder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reservationId: reservation.id,
        confirmationCode: reservation.confirmationCode,
        phoneNumber: current.phoneNumber,
        garageName: reservation.garageName,
        endTimeLabel,
        spotLabel,
        lang,
      }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as {
        provider?: string;
        formattedPhone?: string;
      };
      if (json.provider) provider = json.provider;
      if (json.formattedPhone) formattedPhone = json.formattedPhone;
    }
  } catch {
    // Graceful fallback if offline
  }

  const nextReminder: SmsReminderConfig = {
    enabled: true,
    phoneNumber: current.phoneNumber,
    leadMinutes: 15,
    status: 'sent',
    sentAtIso: new Date().toISOString(),
  };

  try {
    if (reservation.isGuest) {
      updateGuestReservationSmsReminder(reservation.id, nextReminder);
    } else {
      await updateCloudReservationSmsReminder(reservation.id, nextReminder);
    }
  } catch {
    // Keep UI state clean even if concurrent cancellation happened
  }

  return {
    provider,
    formattedPhone,
    smsReminder: nextReminder,
  };
}
