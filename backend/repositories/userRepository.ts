import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { AuthUserSummary } from '../domain/types';
import { db, handleFirestoreError, OperationType } from '../firebase/client';

const inFlightProfileOps = new Map<string, Promise<void>>();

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
