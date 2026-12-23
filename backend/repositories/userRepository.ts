import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
} from 'firebase/firestore';
import { AuthUserSummary, ClientUserProfile } from '../domain/types';
import {
  db,
  handleFirestoreError,
  OperationType,
  reportFirestoreError,
} from '../firebase/client';

const inFlightProfileOps = new Map<string, Promise<void>>();

function toTimestampMeta(raw: unknown): { ms: number; iso: string } {
  if (!raw) return { ms: 0, iso: '' };
  if (typeof raw === 'object') {
    const ts = raw as { toDate?: () => Date; seconds?: number };
    const date =
      typeof ts.toDate === 'function'
        ? ts.toDate()
        : typeof ts.seconds === 'number'
          ? new Date(ts.seconds * 1000)
          : null;
    if (date && !Number.isNaN(date.getTime())) {
      return { ms: date.getTime(), iso: date.toISOString() };
    }
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
      return { ms: parsed, iso: new Date(parsed).toISOString() };
    }
  }
  return { ms: 0, iso: '' };
}

export async function ensureUserProfile(
  user: AuthUserSummary,
  options?: { phoneNumber?: string },
): Promise<void> {
  if (!user.uid || !user.email) return;

  const previous = inFlightProfileOps.get(user.uid) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const userRef = doc(db, 'users', user.uid);
      const cleanName = (user.displayName || user.email!.split('@')[0] || 'Driver')
        .trim()
        .slice(0, 80);
      const cleanPhone = options?.phoneNumber?.trim().slice(0, 24) || '';

      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: cleanName,
            email: user.email!.trim().slice(0, 120),
            ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (
          cleanPhone ||
          (user.displayName && snap.data()?.displayName !== cleanName)
        ) {
          const existingData = snap.data() as {
            displayName?: string;
            phoneNumber?: string;
          };
          const updates: Record<string, unknown> = {
            displayName: cleanName || existingData.displayName || 'Driver',
            updatedAt: serverTimestamp(),
          };
          if (cleanPhone) {
            updates.phoneNumber = cleanPhone;
          }
          await updateDoc(userRef, updates);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
      }
    });

  inFlightProfileOps.set(user.uid, next);
  try {
    await next;
  } finally {
    if (inFlightProfileOps.get(user.uid) === next) {
      inFlightProfileOps.delete(user.uid);
    }
  }
}

export async function fetchUserPhoneNumber(uid: string): Promise<string> {
  if (!uid) return '';
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return '';
    const data = snap.data() as { phoneNumber?: unknown };
    return typeof data.phoneNumber === 'string' ? data.phoneNumber : '';
  } catch {
    return '';
  }
}

export function subscribeClientProfiles(
  onData: (profiles: ClientUserProfile[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const q = query(collection(db, 'users'), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const profiles: ClientUserProfile[] = snapshot.docs.map((snap) => {
        const data = snap.data() as Record<string, unknown>;
        const created = toTimestampMeta(data.createdAt);
        const updated = toTimestampMeta(data.updatedAt);
        const uid = typeof data.uid === 'string' && data.uid ? data.uid : snap.id;
        const email = typeof data.email === 'string' ? data.email.trim() : '';
        const displayName =
          typeof data.displayName === 'string' && data.displayName.trim()
            ? data.displayName.trim()
            : email.split('@')[0] || 'Client';
        const phoneNumber =
          typeof data.phoneNumber === 'string' ? data.phoneNumber.trim() : '';

        return {
          uid,
          displayName,
          email,
          phoneNumber,
          createdAtIso: created.iso,
          updatedAtIso: updated.iso,
          createdAtMs: created.ms,
          updatedAtMs: updated.ms,
        };
      });

      profiles.sort((a, b) => {
        const bTime = b.updatedAtMs || b.createdAtMs;
        const aTime = a.updatedAtMs || a.createdAtMs;
        if (bTime !== aTime) return bTime - aTime;
        return a.displayName.localeCompare(b.displayName);
      });

      onData(profiles);
    },
    (error) => {
      const reported = reportFirestoreError(error, OperationType.LIST, 'users');
      if (onError) {
        const isPerm =
          error instanceof Error &&
          error.message.toLowerCase().includes('permission');
        onError(
          new Error(
            isPerm
              ? 'Accès refusé à la liste des comptes clients (droits SuperAdmin requis).'
              : reported.message,
          ),
        );
      }
    },
  );
}
