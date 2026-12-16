import {
  collection,
  doc,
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
import { generateConfirmationCode, hasSpotConflict } from '../domain/scheduling';
import {
  AuthUserSummary,
  ParkingGarage,
  PaymentSummary,
  ReservationRecord,
  ReservationValidationMeta,
  SmsReminderConfig,
  SpotSelection,
  StaffRole,
} from '../domain/types';
import { db, handleFirestoreError, OperationType } from '../firebase/client';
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

export function subscribeUserReservations(
  userId: string,
  onData: (reservations: ReservationRecord[]) => void,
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
      const rows: ReservationRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          userId: String(data.userId),
          confirmationCode: String(data.confirmationCode),
          garageId: String(data.garageId),
          garageName: String(data.garageName),
          reservationDate: String(data.reservationDate),
          spots: Array.isArray(data.spots) ? (data.spots as SpotSelection[]) : [],
          totalHours: Number(data.totalHours),
          totalAmount: Number(data.totalAmount),
          paymentSummary: data.paymentSummary as PaymentSummary,
          status: data.status as ReservationRecord['status'],
          smsReminder: parseSmsReminder(data.smsReminder),
          validatedBy: parseValidationMeta(data.validatedBy),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      rows.sort((a, b) => (b.reservationDate > a.reservationDate ? 1 : -1));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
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
  if (spots.length < 1 || spots.length > 3) {
    throw new Error('Reservation must contain between 1 and 3 spots.');
  }

  const activeLocks = await fetchActiveSpotLocks(garage.id, reservationDate);
  for (const s of spots) {
    if (hasSpotConflict(activeLocks, s.spotNumber, s.startSlot, s.endSlot)) {
      throw new Error(`Spot ${s.spotNumber} is no longer available for that time range.`);
    }
  }

  const reservationRef = doc(collection(db, 'reservations'));
  const reservationId = reservationRef.id;
  const confirmationCode = generateConfirmationCode();
  const { totalHours, totalAmount } = computeCartTotals(spots, garage.hourlyRate);

  const sanitizedSpots: SpotSelection[] = spots.map((s) => ({
    spotNumber: Number(s.spotNumber),
    startSlot: Number(s.startSlot),
    endSlot: Number(s.endSlot),
  }));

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
}): Promise<void> {
  const { reservation, garageHourlyRate, extraSlots } = params;
  if (reservation.status !== 'active') {
    throw new Error('Only active reservations can be extended.');
  }

  const extendedSpots: SpotSelection[] = reservation.spots.map((s) => {
    const nextEnd = s.endSlot + extraSlots;
    if (nextEnd > 47) {
      throw new Error(`Spot ${s.spotNumber} cannot extend past 23:30.`);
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
        `Spot ${s.spotNumber} has an adjacent booking and cannot be extended.`,
      );
    }
  }

  const { totalHours, totalAmount } = computeCartTotals(
    extendedSpots,
    garageHourlyRate,
  );

  const batch = writeBatch(db);
  const resRef = doc(db, 'reservations', reservation.id);
  const resUpdate: Record<string, unknown> = {
    spots: extendedSpots,
    totalHours,
    totalAmount,
    updatedAt: serverTimestamp(),
  };
  if (reservation.smsReminder?.enabled) {
    resUpdate.smsReminder = {
      ...reservation.smsReminder,
      status: 'scheduled',
      sentAtIso: '',
    };
  }
  batch.update(resRef, resUpdate);

  for (const s of extendedSpots) {
    const lockId = buildLockId(
      reservation.garageId,
      reservation.reservationDate,
      s.spotNumber,
      reservation.id,
    );
    const lockRef = doc(db, 'spotLocks', lockId);
    batch.update(lockRef, {
      endSlot: s.endSlot,
      updatedAt: serverTimestamp(),
    });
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

export async function cancelCloudReservation(
  reservation: ReservationRecord,
): Promise<void> {
  if (reservation.status !== 'active') return;
  const batch = writeBatch(db);
  const resRef = doc(db, 'reservations', reservation.id);
  batch.update(resRef, {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });

  for (const s of reservation.spots) {
    const lockId = buildLockId(
      reservation.garageId,
      reservation.reservationDate,
      s.spotNumber,
      reservation.id,
    );
    const lockRef = doc(db, 'spotLocks', lockId);
    batch.update(lockRef, {
      status: 'released',
      updatedAt: serverTimestamp(),
    });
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

export function subscribeAllReservations(
  onData: (reservations: ReservationRecord[]) => void,
  garageIdFilter?: string,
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
      const rows: ReservationRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          userId: String(data.userId),
          confirmationCode: String(data.confirmationCode),
          garageId: String(data.garageId),
          garageName: String(data.garageName),
          reservationDate: String(data.reservationDate),
          spots: Array.isArray(data.spots) ? (data.spots as SpotSelection[]) : [],
          totalHours: Number(data.totalHours),
          totalAmount: Number(data.totalAmount),
          paymentSummary: data.paymentSummary as PaymentSummary,
          status: data.status as ReservationRecord['status'],
          smsReminder: parseSmsReminder(data.smsReminder),
          validatedBy: parseValidationMeta(data.validatedBy),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      rows.sort((a, b) => (b.reservationDate > a.reservationDate ? 1 : -1));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function updateBackofficeReservationStatus(
  reservation: ReservationRecord,
  nextStatus: 'cancelled' | 'completed',
  actor?: ReservationValidationMeta,
): Promise<void> {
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

  if (reservation.status === 'active') {
    for (const s of reservation.spots) {
      const lockId = buildLockId(
        reservation.garageId,
        reservation.reservationDate,
        s.spotNumber,
        reservation.id,
      );
      const lockRef = doc(db, 'spotLocks', lockId);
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
