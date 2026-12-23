import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  query,
  Unsubscribe,
  where,
} from 'firebase/firestore';
import { SpotLockRecord } from '../domain/types';
import {
  db,
  handleFirestoreError,
  OperationType,
  reportFirestoreError,
} from '../firebase/client';

export function buildLockId(
  garageId: string,
  reservationDate: string,
  spotNumber: number,
  reservationId: string,
): string {
  return `${garageId}_${reservationDate}_s${spotNumber}_${reservationId}`;
}

function mapSpotLockDoc(data: Record<string, unknown>): SpotLockRecord {
  return {
    lockId: String(data.lockId ?? ''),
    reservationId: String(data.reservationId ?? ''),
    userId: String(data.userId ?? ''),
    garageId: String(data.garageId ?? ''),
    reservationDate: String(data.reservationDate ?? ''),
    spotNumber: Number(data.spotNumber ?? 0),
    startSlot: Number(data.startSlot ?? 0),
    endSlot: Number(data.endSlot ?? 1),
    status: data.status === 'released' ? 'released' : 'reserved',
  };
}

export function subscribeGarageSpotLocks(
  garageId: string,
  reservationDate: string,
  onData: (locks: SpotLockRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'spotLocks';
  const q = query(
    collection(db, path),
    where('garageId', '==', garageId),
    where('status', '==', 'reserved'),
    limit(250),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const locks: SpotLockRecord[] = snapshot.docs
        .map((d) => mapSpotLockDoc(d.data() as Record<string, unknown>))
        .filter((lock) => lock.reservationDate === reservationDate);
      onData(locks);
    },
    (error) => {
      const err = reportFirestoreError(error, OperationType.LIST, path);
      onError?.(err);
    },
  );
}

export async function fetchActiveSpotLocks(
  garageId: string,
  reservationDate: string,
): Promise<SpotLockRecord[]> {
  const lockQuery = query(
    collection(db, 'spotLocks'),
    where('garageId', '==', garageId),
    where('status', '==', 'reserved'),
    limit(250),
  );

  try {
    const snap = await getDocs(lockQuery);
    return snap.docs
      .map((d) => mapSpotLockDoc(d.data() as Record<string, unknown>))
      .filter((lock) => lock.reservationDate === reservationDate);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'spotLocks');
  }
}
