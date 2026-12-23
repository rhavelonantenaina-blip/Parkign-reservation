import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { computeCartTotals } from '../domain/pricing';
import {
  generateConfirmationCode,
  getTodayDateString,
  hasSpotConflict,
  isBookingWindowPast,
} from '../domain/scheduling';
import {
  AuthUserSummary,
  ParkingGarage,
  PaymentSummary,
  ReservationRecord,
  ReservationStatus,
  ReservationValidationMeta,
  SmsReminderConfig,
  SpotSelection,
  StaffRole,
} from '../domain/types';
import {
  db,
  handleFirestoreError,
  OperationType,
  reportFirestoreError,
} from '../firebase/client';
import { buildLockId, fetchActiveSpotLocks } from './spotLockRepository';

function parseValidationMeta(raw: unknown): ReservationValidationMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  if (typeof v.uid !== 'string' || typeof v.email !== 'string') return undefined;
  const role: StaffRole =
    v.role === 'superadmin' || v.role === 'admin' || v.role === 'agent_parking'
      ? v.role
      : 'agent_parking';
  return {
    uid: v.uid,
    email: v.email,
    name: typeof v.name === 'string' && v.name ? v.name : v.email,
    role,
  };
}

function parseSmsReminder(raw: unknown): SmsReminderConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const enabled = Boolean(r.enabled);
  const status =
    r.status === 'scheduled' || r.status === 'sent' || r.status === 'disabled'
      ? r.status
      : enabled
        ? 'scheduled'
        : 'disabled';
  return {
    enabled,
    phoneNumber: typeof r.phoneNumber === 'string' ? r.phoneNumber : '',
    leadMinutes: Number(r.leadMinutes) === 15 ? 15 : 15,
    status,
    sentAtIso: typeof r.sentAtIso === 'string' ? r.sentAtIso : '',
  };
}

function parseSpots(raw: unknown): SpotSelection[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): SpotSelection | null => {
      if (!entry || typeof entry !== 'object') return null;
      const e = entry as Record<string, unknown>;
      const spotNumber = Math.trunc(Number(e.spotNumber));
      const startSlot = Math.trunc(Number(e.startSlot));
      const endSlot = Math.trunc(Number(e.endSlot));
      if (
        !Number.isFinite(spotNumber) ||
        spotNumber < 1 ||
        spotNumber > 30 ||
        !Number.isFinite(startSlot) ||
        startSlot < 0 ||
        startSlot > 46 ||
        !Number.isFinite(endSlot) ||
        endSlot <= startSlot ||
        endSlot > 47
      ) {
        return null;
      }
      return { spotNumber, startSlot, endSlot };
    })
    .filter((item): item is SpotSelection => item !== null);
}

function parsePaymentSummary(raw: unknown): PaymentSummary {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawLast4 = typeof obj.last4 === 'string' ? obj.last4 : '';
  const rawExpiry = typeof obj.expiry === 'string' ? obj.expiry : '';
  return {
    cardholderName:
      typeof obj.cardholderName === 'string' && obj.cardholderName.trim()
        ? obj.cardholderName.trim()
        : 'Client ParkGrid',
    last4: /^\d{4}$/.test(rawLast4) ? rawLast4 : '0000',
    expiry: /^\d{4}$/.test(rawExpiry) ? rawExpiry : '1229',
    receiptEmail:
      typeof obj.receiptEmail === 'string' ? obj.receiptEmail.trim() : '',
  };
}

function extractTimestampMs(val: unknown, fallbackIso?: string): number {
  if (val && typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      if (Number.isFinite(ms)) return ms;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  if (fallbackIso) {
    const parsed = Date.parse(fallbackIso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function parseReservationStatus(raw: unknown): ReservationStatus {
  if (raw === 'cancelled' || raw === 'completed' || raw === 'active') {
    return raw;
  }
  return 'active';
}

function normalizeReservationDoc(
  docId: string,
  data: Record<string, unknown>,
): ReservationRecord {
  const createdAtIso =
    typeof data.createdAtIso === 'string' ? data.createdAtIso : undefined;
  return {
    id: typeof data.id === 'string' && data.id ? data.id : docId,
    userId: String(data.userId ?? ''),
    confirmationCode:
      typeof data.confirmationCode === 'string' && data.confirmationCode
        ? data.confirmationCode
        : `PRK-${docId.slice(0, 6).toUpperCase()}`,
    garageId: String(data.garageId ?? ''),
    garageName:
      typeof data.garageName === 'string' && data.garageName
        ? data.garageName
        : 'Parking ParkGrid',
    reservationDate:
      typeof data.reservationDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.reservationDate)
        ? data.reservationDate
        : getTodayDateString(),
    spots: parseSpots(data.spots),
    totalHours: Number.isFinite(Number(data.totalHours)) ? Number(data.totalHours) : 1,
    totalAmount: Number.isFinite(Number(data.totalAmount)) ? Number(data.totalAmount) : 0,
    paymentSummary: parsePaymentSummary(data.paymentSummary),
    status: parseReservationStatus(data.status),
    smsReminder: parseSmsReminder(data.smsReminder),
    validatedBy: parseValidationMeta(data.validatedBy),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    createdAtIso,
  };
}

export function compareReservationsDesc(
  a: ReservationRecord,
  b: ReservationRecord,
): number {
  const dateDiff = b.reservationDate.localeCompare(a.reservationDate);
  if (dateDiff !== 0) return dateDiff;

  const createdDiff =
    extractTimestampMs(b.createdAt, b.createdAtIso) -
    extractTimestampMs(a.createdAt, a.createdAtIso);
  if (createdDiff !== 0) return createdDiff;

  return a.confirmationCode.localeCompare(b.confirmationCode);
}

export function subscribeUserReservations(
  userId: string,
  onData: (reservations: ReservationRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'reservations';
  const q = query(
    collection(db, path),
    where('userId', '==', userId),
    limit(50),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) =>
        normalizeReservationDoc(d.id, d.data() as Record<string, unknown>),
      );
      rows.sort(compareReservationsDesc);
      onData(rows);
    },
    (error) => {
      const err = reportFirestoreError(error, OperationType.LIST, path);
      onError?.(err);
    },
  );
}

export async function createCloudReservation(params: {
  user: AuthUserSummary;
  garage: ParkingGarage;
  reservationDate: string;
  spots: SpotSelection[];
  paymentSummary: PaymentSummary;
  smsReminder: SmsReminderConfig;
}): Promise<ReservationRecord> {
  const { user, garage, reservationDate, spots, paymentSummary, smsReminder } =
    params;

  if ((garage.status ?? 'active') === 'maintenance') {
    throw new Error(
      'Ce parking est temporairement fermé pour maintenance. Choisissez un autre site.',
    );
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(reservationDate)) {
    throw new Error('Format de date invalide (AAAA-MM-JJ requis).');
  }

  const todayStr = getTodayDateString();
  if (reservationDate < todayStr) {
    throw new Error('Impossible de réserver sur une date passée.');
  }

  if (spots.length < 1 || spots.length > 3) {
    throw new Error('Reservation must contain between 1 and 3 spots.');
  }

  const sanitizedSpots: SpotSelection[] = spots.map((s) => ({
    spotNumber: Math.trunc(Number(s.spotNumber)),
    startSlot: Math.trunc(Number(s.startSlot)),
    endSlot: Math.trunc(Number(s.endSlot)),
  }));

  for (const s of sanitizedSpots) {
    if (
      !Number.isFinite(s.spotNumber) ||
      s.spotNumber < 1 ||
      s.spotNumber > 30 ||
      !Number.isFinite(s.startSlot) ||
      s.startSlot < 0 ||
      s.startSlot > 46 ||
      !Number.isFinite(s.endSlot) ||
      s.endSlot <= s.startSlot ||
      s.endSlot > 47
    ) {
      throw new Error(`Créneau horaire invalide pour la place #${s.spotNumber}.`);
    }
    if (isBookingWindowPast(reservationDate, s.endSlot)) {
      throw new Error(
        `Le créneau de la place #${String(s.spotNumber).padStart(2, '0')} est déjà dépassé pour aujourd’hui. Veuillez choisir un horaire ultérieur.`,
      );
    }
  }

  const activeLocks = await fetchActiveSpotLocks(garage.id, reservationDate);
  for (const s of sanitizedSpots) {
    if (hasSpotConflict(activeLocks, s.spotNumber, s.startSlot, s.endSlot)) {
      throw new Error(
        `La place #${String(s.spotNumber).padStart(2, '0')} vient d’être réservée sur ce créneau.`,
      );
    }
  }

  const reservationRef = doc(collection(db, 'reservations'));
  const reservationId = reservationRef.id;
  const confirmationCode = generateConfirmationCode();
  const { totalHours, totalAmount } = computeCartTotals(
    sanitizedSpots,
    garage.hourlyRate,
  );

  const reservationPayload = {
    id: reservationId,
    userId: user.uid,
    confirmationCode,
    garageId: garage.id,
    garageName: garage.name.slice(0, 100),
    reservationDate,
    spots: sanitizedSpots,
    totalHours,
    totalAmount,
    paymentSummary: {
      cardholderName: paymentSummary.cardholderName.trim().slice(0, 80),
      last4: paymentSummary.last4.slice(-4),
      expiry: paymentSummary.expiry.slice(0, 4),
      receiptEmail: paymentSummary.receiptEmail.trim().slice(0, 120),
    },
    status: 'active' as const,
    smsReminder,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(reservationRef, reservationPayload);

  for (const s of sanitizedSpots) {
    const lockId = buildLockId(garage.id, reservationDate, s.spotNumber, reservationId);
    const lockRef = doc(db, 'spotLocks', lockId);
    batch.set(lockRef, {
      lockId,
      reservationId,
      userId: user.uid,
      garageId: garage.id,
      reservationDate,
      spotNumber: s.spotNumber,
      startSlot: s.startSlot,
      endSlot: s.endSlot,
      status: 'reserved',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `reservations/${reservationId}`);
  }

  return {
    ...reservationPayload,
    createdAtIso: new Date().toISOString(),
  };
}

export async function extendCloudReservation(params: {
  reservation: ReservationRecord;
  garageHourlyRate: number;
  extraSlots: number;
}): Promise<ReservationRecord> {
  const { reservation, garageHourlyRate, extraSlots } = params;
  if (reservation.status !== 'active') {
    throw new Error('Only active reservations can be extended.');
  }
  if (!reservation.spots.length) {
    throw new Error('Aucune place trouvée sur cette réservation.');
  }

  const extendedSpots: SpotSelection[] = reservation.spots.map((s) => {
    const nextEnd = s.endSlot + extraSlots;
    if (nextEnd > 47) {
      throw new Error(
        `La place #${String(s.spotNumber).padStart(2, '0')} ne peut pas dépasser 23:30.`,
      );
    }
    return {
      spotNumber: s.spotNumber,
      startSlot: s.startSlot,
      endSlot: nextEnd,
    };
  });

  const activeLocks = await fetchActiveSpotLocks(
    reservation.garageId,
    reservation.reservationDate,
  );

  for (const s of extendedSpots) {
    if (
      hasSpotConflict(
        activeLocks,
        s.spotNumber,
        s.startSlot,
        s.endSlot,
        reservation.id,
      )
    ) {
      throw new Error(
        `La place #${String(s.spotNumber).padStart(2, '0')} possède déjà une réservation adjacente.`,
      );
    }
  }

  const { totalHours, totalAmount } = computeCartTotals(
    extendedSpots,
    garageHourlyRate,
  );

  const nextSmsReminder = reservation.smsReminder?.enabled
    ? {
        ...reservation.smsReminder,
        status: 'scheduled' as const,
        sentAtIso: '',
      }
    : reservation.smsReminder;

  const lockChecks = await Promise.all(
    extendedSpots.map(async (s) => {
      const lockId = buildLockId(
        reservation.garageId,
        reservation.reservationDate,
        s.spotNumber,
        reservation.id,
      );
      const lockRef = doc(db, 'spotLocks', lockId);
      const snap = await getDoc(lockRef).catch(() => null);
      return { spot: s, lockId, lockRef, snap };
    }),
  );

  const batch = writeBatch(db);
  const resRef = doc(db, 'reservations', reservation.id);
  const resUpdate: Record<string, unknown> = {
    spots: extendedSpots,
    totalHours,
    totalAmount,
    updatedAt: serverTimestamp(),
  };
  if (nextSmsReminder && reservation.smsReminder?.enabled) {
    resUpdate.smsReminder = nextSmsReminder;
  }
  batch.update(resRef, resUpdate);

  for (const { spot, lockId, lockRef, snap } of lockChecks) {
    if (snap && snap.exists()) {
      if (snap.data()?.status === 'reserved') {
        batch.update(lockRef, {
          endSlot: spot.endSlot,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      batch.set(lockRef, {
        lockId,
        reservationId: reservation.id,
        userId: reservation.userId,
        garageId: reservation.garageId,
        reservationDate: reservation.reservationDate,
        spotNumber: spot.spotNumber,
        startSlot: spot.startSlot,
        endSlot: spot.endSlot,
        status: 'reserved',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `reservations/${reservation.id}`,
    );
  }

  return {
    ...reservation,
    spots: extendedSpots,
    totalHours,
    totalAmount,
    smsReminder: nextSmsReminder,
  };
}

export async function cancelCloudReservation(
  reservation: ReservationRecord,
): Promise<ReservationRecord> {
  if (reservation.status !== 'active') return reservation;

  const lockChecks = await Promise.all(
    reservation.spots.map(async (s) => {
      const lockId = buildLockId(
        reservation.garageId,
        reservation.reservationDate,
        s.spotNumber,
        reservation.id,
      );
      const lockRef = doc(db, 'spotLocks', lockId);
      const snap = await getDoc(lockRef).catch(() => null);
      return { lockRef, snap };
    }),
  );

  const batch = writeBatch(db);
  const resRef = doc(db, 'reservations', reservation.id);
  batch.update(resRef, {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });

  for (const { lockRef, snap } of lockChecks) {
    if (snap && snap.exists() && snap.data()?.status === 'reserved') {
      batch.update(lockRef, {
        status: 'released',
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `reservations/${reservation.id}`,
    );
  }

  return {
    ...reservation,
    status: 'cancelled',
  };
}

export function subscribeAllReservations(
  onData: (reservations: ReservationRecord[]) => void,
  garageIdFilter?: string,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'reservations';
  const q = garageIdFilter
    ? query(
        collection(db, path),
        where('garageId', '==', garageIdFilter),
        limit(100),
      )
    : query(collection(db, path), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) =>
        normalizeReservationDoc(d.id, d.data() as Record<string, unknown>),
      );
      rows.sort(compareReservationsDesc);
      onData(rows);
    },
    (error) => {
      const err = reportFirestoreError(error, OperationType.LIST, path);
      onError?.(err);
    },
  );
}

export async function updateBackofficeReservationStatus(
  reservation: ReservationRecord,
  nextStatus: 'cancelled' | 'completed',
  actor?: ReservationValidationMeta,
): Promise<void> {
  const lockChecks =
    reservation.status === 'active'
      ? await Promise.all(
          reservation.spots.map(async (s) => {
            const lockId = buildLockId(
              reservation.garageId,
              reservation.reservationDate,
              s.spotNumber,
              reservation.id,
            );
            const lockRef = doc(db, 'spotLocks', lockId);
            const snap = await getDoc(lockRef).catch(() => null);
            return { lockRef, snap };
          }),
        )
      : [];

  const batch = writeBatch(db);
  const resRef = doc(db, 'reservations', reservation.id);
  const updatePayload: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };

  if (actor && actor.uid && actor.email) {
    updatePayload.validatedBy = {
      uid: actor.uid.slice(0, 128),
      email: actor.email.trim().toLowerCase().slice(0, 120),
      name: (actor.name.trim() || actor.email).slice(0, 80),
      role: actor.role,
    };
  }

  batch.update(resRef, updatePayload);

  for (const { lockRef, snap } of lockChecks) {
    if (snap && snap.exists() && snap.data()?.status === 'reserved') {
      batch.update(lockRef, {
        status: 'released',
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `reservations/${reservation.id}`,
    );
  }
}

export async function updateCloudReservationSmsReminder(
  reservationId: string,
  smsReminder: SmsReminderConfig,
): Promise<void> {
  const path = `reservations/${reservationId}`;
  try {
    await updateDoc(doc(db, 'reservations', reservationId), {
      smsReminder,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
