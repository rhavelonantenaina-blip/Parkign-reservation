import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
import {
  AuditLogEntry,
  AuditLogTargetType,
  AuthUserSummary,
  StaffRole,
} from '../domain/types';
import { db, OperationType, reportFirestoreError } from '../firebase/client';

export async function recordBackofficeAudit(params: {
  actor: AuthUserSummary;
  actorRole: StaffRole;
  action: string;
  targetType: AuditLogTargetType;
  targetId: string;
  details: string;
}): Promise<void> {
  const { actor, actorRole, action, targetType, targetId, details } = params;
  if (!actor.uid || !actor.email) return;

  const logRef = doc(collection(db, 'auditLogs'));
  try {
    await setDoc(logRef, {
      id: logRef.id,
      actorUid: actor.uid.slice(0, 128),
      actorEmail: actor.email.trim().toLowerCase().slice(0, 120),
      actorRole,
      action: action.trim().slice(0, 64) || 'action',
      targetType,
      targetId: targetId.trim().slice(0, 128) || 'system',
      details: details.trim().slice(0, 240) || 'Action backoffice',
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit logging must not crash user workflow if offline or restricted
  }
}

export function subscribeAuditLogs(
  onData: (logs: AuditLogEntry[]) => void,
): Unsubscribe {
  const path = 'auditLogs';
  const q = query(
    collection(db, path),
    orderBy('createdAt', 'desc'),
    limit(60),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const rows: AuditLogEntry[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          actorUid: String(data.actorUid || ''),
          actorEmail: String(data.actorEmail || ''),
          actorRole: (data.actorRole as StaffRole) || 'admin',
          action: String(data.action || ''),
          targetType: (data.targetType as AuditLogTargetType) || 'session',
          targetId: String(data.targetId || ''),
          details: String(data.details || ''),
          createdAt: data.createdAt,
        };
      });
      onData(rows);
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, path);
    },
  );
}
