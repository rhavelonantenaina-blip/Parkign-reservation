import { useCallback, useEffect, useState } from 'react';
import {
  AuditLogEntry,
  AuthUserSummary,
  ClientUserProfile,
  getBackofficeInitInfo,
  ReservationRecord,
  resolveUserStaffIdentity,
  StaffAccount,
  StaffRole,
  subscribeAllReservations,
  subscribeAuditLogs,
  subscribeClientProfiles,
  subscribeStaffAccounts,
} from '@backend';

export function useBackofficeAuth(
  authReady: boolean,
  user: AuthUserSummary | null,
  isBackofficeOpen: boolean,
) {
  const [backofficeInitialized, setBackofficeInitialized] = useState<boolean | null>(null);
  const [backofficeClaimedBy, setBackofficeClaimedBy] = useState<string | null>(null);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffRole, setStaffRole] = useState<StaffRole | null>(null);
  const [staffAccount, setStaffAccount] = useState<StaffAccount | null>(null);
  const [isBootstrappedSuperAdmin, setIsBootstrappedSuperAdmin] = useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>([]);
  const [clientProfiles, setClientProfiles] = useState<ClientUserProfile[]>([]);
  const [clientProfilesLoading, setClientProfilesLoading] = useState(false);
  const [clientProfilesError, setClientProfilesError] = useState<string | null>(null);
  const [allReservations, setAllReservations] = useState<ReservationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const refreshIdentity = useCallback(async () => {
    if (!authReady) return;

    const initInfoPromise = getBackofficeInitInfo();

    if (!user?.uid) {
      setStaffRole(null);
      setStaffAccount(null);
      setIsBootstrappedSuperAdmin(false);
      setNeedsEmailVerification(false);
      setStaffError(null);
      setStaffLoading(false);
      const initInfo = await initInfoPromise;
      setBackofficeInitialized(initInfo.initialized);
      setBackofficeClaimedBy(initInfo.claimedByEmail);
      return;
    }

    setStaffLoading(true);
    setStaffError(null);
    try {
      const [initInfo, resolved] = await Promise.all([
        initInfoPromise,
        resolveUserStaffIdentity(user),
      ]);
      setBackofficeInitialized(initInfo.initialized);
      setBackofficeClaimedBy(initInfo.claimedByEmail);
      setStaffRole(resolved.role);
      setStaffAccount(resolved.account);
      setIsBootstrappedSuperAdmin(resolved.isBootstrappedSuperAdmin);
      setNeedsEmailVerification(resolved.needsEmailVerification);
    } catch (err) {
      setStaffRole(null);
      setStaffAccount(null);
      setIsBootstrappedSuperAdmin(false);
      setNeedsEmailVerification(false);
      setStaffError(
        err instanceof Error
          ? err.message
          : 'Impossible de vérifier les droits backoffice.',
      );
      const initInfo = await initInfoPromise.catch(() => null);
      if (initInfo !== null) {
        setBackofficeInitialized(initInfo.initialized);
        setBackofficeClaimedBy(initInfo.claimedByEmail);
      }
    } finally {
      setStaffLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    if (!isBackofficeOpen) return;
    void refreshIdentity();
  }, [isBackofficeOpen, refreshIdentity]);

  const canManageBackoffice =
    isBackofficeOpen &&
    authReady &&
    Boolean(user?.uid) &&
    (staffRole === 'superadmin' || staffRole === 'admin');

  const isSuperAdmin =
    isBackofficeOpen &&
    authReady &&
    Boolean(user?.uid) &&
    staffRole === 'superadmin';

  const canReadOperations =
    isBackofficeOpen && authReady && Boolean(user?.uid) && staffRole !== null;

  useEffect(() => {
    if (!canManageBackoffice) {
      setStaffAccounts([]);
      setAuditLogs([]);
      return;
    }
    const unsubStaff = subscribeStaffAccounts((rows) => {
      setStaffAccounts(rows);
    });
    const unsubLogs = subscribeAuditLogs((logs) => {
      setAuditLogs(logs);
    });
    return () => {
      unsubStaff();
      unsubLogs();
    };
  }, [canManageBackoffice]);

  useEffect(() => {
    if (!isSuperAdmin) {
      setClientProfiles([]);
      setClientProfilesLoading(false);
      setClientProfilesError(null);
      return;
    }
    setClientProfilesLoading(true);
    setClientProfilesError(null);
    return subscribeClientProfiles(
      (profiles) => {
        setClientProfiles(profiles);
        setClientProfilesLoading(false);
        setClientProfilesError(null);
      },
      (err) => {
        setClientProfilesLoading(false);
        setClientProfilesError(err.message);
      },
    );
  }, [isSuperAdmin]);

  const assignedAgentGarageFilter =
    staffRole === 'agent_parking' && staffAccount?.assignedGarageId
      ? staffAccount.assignedGarageId
      : undefined;

  useEffect(() => {
    if (!canReadOperations) {
      setAllReservations([]);
      return;
    }
    return subscribeAllReservations((rows) => {
      setAllReservations(rows);
    }, assignedAgentGarageFilter);
  }, [canReadOperations, assignedAgentGarageFilter]);

  return {
    backofficeInitialized,
    backofficeClaimedBy,
    staffLoading,
    staffRole,
    staffAccount,
    isBootstrappedSuperAdmin,
    needsEmailVerification,
    staffError,
    staffAccounts,
    clientProfiles,
    clientProfilesLoading,
    clientProfilesError,
    allReservations,
    auditLogs,
    refreshIdentity,
  };
}
