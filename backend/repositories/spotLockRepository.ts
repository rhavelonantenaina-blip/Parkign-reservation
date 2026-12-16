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
import { db, handleFirestoreError, OperationType } from '../firebase/client';

export function buildLockId(
  garageId: string,
  reservationDate: string,
  spotNumber: number,
  reservationId: string,
): string {
  return `${garageId}_${reservationDate}_s${spotNumber}_${reservationId}`;
}

export function subscribeGarageSpotLocks(
  garageId: string,
  reservationDate: string,
  onData: (locks: SpotLockRecord[]) => void,
): Unsubscribe {
  const path = 'spotLocks';
  const q = query(
    collection(db, path),
    where('garageId', '==', garageId),
    where('reservationDate', '==', reservationDate),
    where('status', '==', 'reserved'),
    limit(100),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const locks: SpotLockRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          lockId: String(data.lockId),
          reservationId: String(data.reservationId),
          userId: String(data.userId),
          garageId: String(data.garageId),
          reservationDate: String(data.reservationDate),
          spotNumber: Number(data.spotNumber),
          startSlot: Number(data.startSlot),
          endSlot: Number(data.endSlot),
          status: data.status === 'released' ? 'released' : 'reserved',
        };
      });
      onData(locks);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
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
    where('reservationDate', '==', reservationDate),
    where('status', '==', 'reserved'),
    limit(100),
  );

  try {
    const snap = await getDocs(lockQuery);
    return snap.docs.map((d) => d.data() as SpotLockRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'spotLocks');
  }
}
