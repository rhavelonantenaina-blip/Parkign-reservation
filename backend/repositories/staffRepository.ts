import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AuthUserSummary,
  BOOTSTRAPPED_SUPERADMIN_EMAILS,
  Lang,
  PRE_REGISTERED_BACKOFFICE_ACCOUNTS,
  SaveStaffInput,
  StaffAccount,
  StaffRole,
  StaffStatus,
} from '../domain/types';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  reportFirestoreError,
} from '../firebase/client';
import {
  ensurePrimaryEmailPasswordSession,
  provisionStaffAuthAccount,
  validateBackofficePassword,
} from '../services/authService';
import { recordBackofficeAudit } from './auditLogRepository';

export function buildStaffEmailKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
}

export interface ResolvedStaffIdentity {
  role: StaffRole | null;
  account: StaffAccount | null;
  isBootstrappedSuperAdmin: boolean;
  needsEmailVerification: boolean;
}

export async function resolveUserStaffIdentity(
  user: AuthUserSummary | null,
): Promise<ResolvedStaffIdentity> {
  if (!user || !user.email || user.isAnonymous) {
    return {
      role: null,
      account: null,
      isBootstrappedSuperAdmin: false,
      needsEmailVerification: false,
    };
  }

  const normalizedEmail = user.email.trim().toLowerCase();
  const isBootstrapped = BOOTSTRAPPED_SUPERADMIN_EMAILS.includes(normalizedEmail);
  const emailKey = buildStaffEmailKey(normalizedEmail);
  const path = `staffAccounts/${emailKey}`;

  try {
    const snap = await getDoc(doc(db, 'staffAccounts', emailKey));
    if (snap.exists()) {
      const data = snap.data();
      const boundUid = typeof data.authUid === 'string' ? data.authUid : '';
      const account: StaffAccount = {
        id: String(data.id || snap.id),
        email: String(data.email || normalizedEmail),
        authUid: boundUid || undefined,
        fullName: String(data.fullName || user.displayName || normalizedEmail),
        phone: String(data.phone || ''),
        role: (data.role as StaffRole) || 'agent_parking',
        assignedGarageId: String(data.assignedGarageId || ''),
        badgeCode: String(data.badgeCode || 'STF-001'),
        shiftLabel: String(data.shiftLabel || '06:00 – 18:00'),
        status: (data.status as StaffStatus) || 'active',
        createdByUid: String(data.createdByUid || user.uid),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };

      const uidAuthorized =
        (boundUid !== '' && boundUid === user.uid) ||
        (user.emailVerified && (boundUid === '' || boundUid === user.uid));

      if (isBootstrapped && user.emailVerified) {
        return {
          role: 'superadmin',
          account,
          isBootstrappedSuperAdmin: true,
          needsEmailVerification: false,
        };
      }

      if (account.status === 'active' && uidAuthorized) {
        return {
          role: account.role,
          account,
          isBootstrappedSuperAdmin: isBootstrapped,
          needsEmailVerification: false,
        };
      }

      const needsVerif =
        account.status === 'active' &&
        !user.emailVerified &&
        boundUid === '';

      return {
        role: null,
        account,
        isBootstrappedSuperAdmin: false,
        needsEmailVerification: needsVerif,
      };
    }
  } catch (error) {
    if (!user.emailVerified) {
      return {
        role: null,
        account: null,
        isBootstrappedSuperAdmin: false,
        needsEmailVerification: true,
      };
    }
    if (!isBootstrapped) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  if (isBootstrapped && user.emailVerified) {
    return {
      role: 'superadmin',
      account: null,
      isBootstrappedSuperAdmin: true,
      needsEmailVerification: false,
    };
  }

  return {
    role: null,
    account: null,
    isBootstrappedSuperAdmin: false,
    needsEmailVerification: false,
  };
}

export function subscribeStaffAccounts(
  onData: (accounts: StaffAccount[]) => void,
): Unsubscribe {
  const path = 'staffAccounts';
  const q = query(collection(db, path), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const rows: StaffAccount[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          email: String(data.email || ''),
          authUid: typeof data.authUid === 'string' && data.authUid ? data.authUid : undefined,
          fullName: String(data.fullName || ''),
          phone: String(data.phone || ''),
          role: (data.role as StaffRole) || 'agent_parking',
          assignedGarageId: String(data.assignedGarageId || ''),
          badgeCode: String(data.badgeCode || ''),
          shiftLabel: String(data.shiftLabel || ''),
          status: (data.status as StaffStatus) || 'active',
          createdByUid: String(data.createdByUid || ''),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });

      const roleWeight: Record<StaffRole, number> = {
        superadmin: 0,
        admin: 1,
        agent_parking: 2,
      };
      rows.sort((a, b) => roleWeight[a.role] - roleWeight[b.role]);
      onData(rows);
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function saveStaffAccount(params: {
  actor: AuthUserSummary;
  input: SaveStaffInput;
  isUpdate: boolean;
}): Promise<StaffAccount> {
  const { actor, input, isUpdate } = params;
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 120);
  const cleanName = input.fullName.trim().slice(0, 80);
  const cleanPhone = input.phone.trim().slice(0, 24);
  const cleanAuthUid =
    input.authUid && /^[a-zA-Z0-9_\-]+$/.test(input.authUid)
      ? input.authUid.slice(0, 128)
      : '';
  const cleanBadge = input.badgeCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  const cleanShift = input.shiftLabel.trim().slice(0, 40) || '06:00 – 14:00';
  const cleanGarageId = input.assignedGarageId.trim().slice(0, 64);

  if (!cleanEmail.includes('@') || cleanEmail.length < 3) {
    throw new Error('Adresse e-mail valide requise.');
  }
  if (cleanName.length < 2) {
    throw new Error('Le nom complet doit contenir au moins 2 caractères.');
  }
  if (cleanBadge.length < 3) {
    throw new Error('Le code badge doit contenir au moins 3 caractères (ex: AGT-101).');
  }

  const staffId = buildStaffEmailKey(cleanEmail);
  const ref = doc(db, 'staffAccounts', staffId);

  if (isUpdate) {
    const updateData: Record<string, unknown> = {
      fullName: cleanName,
      phone: cleanPhone,
      role: input.role,
      assignedGarageId: cleanGarageId,
      badgeCode: cleanBadge,
      shiftLabel: cleanShift,
      status: input.status,
      updatedAt: serverTimestamp(),
    };
    if (cleanAuthUid) {
      updateData.authUid = cleanAuthUid;
    }
    try {
      await updateDoc(ref, updateData);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `staffAccounts/${staffId}`,
      );
    }
  } else {
    try {
      await setDoc(ref, {
        id: staffId,
        email: cleanEmail,
        ...(cleanAuthUid ? { authUid: cleanAuthUid } : {}),
        fullName: cleanName,
        phone: cleanPhone,
        role: input.role,
        assignedGarageId: cleanGarageId,
        badgeCode: cleanBadge,
        shiftLabel: cleanShift,
        status: input.status,
        createdByUid: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `staffAccounts/${staffId}`,
      );
    }
  }

  return {
    id: staffId,
    email: cleanEmail,
    ...(cleanAuthUid ? { authUid: cleanAuthUid } : {}),
    fullName: cleanName,
    phone: cleanPhone,
    role: input.role,
    assignedGarageId: cleanGarageId,
    badgeCode: cleanBadge,
    shiftLabel: cleanShift,
    status: input.status,
    createdByUid: actor.uid,
  };
}

export async function seedPreRegisteredStaffAccounts(
  actor: AuthUserSummary,
  existingStaffIds: string[],
  passwordsByEmail?: Record<string, string>,
): Promise<{
  insertedCount: number;
  provisionedCredentials: Array<{ email: string; password: string; role: StaffRole }>;
  skippedAuthEmails: string[];
}> {
  const missing = PRE_REGISTERED_BACKOFFICE_ACCOUNTS.filter(
    (preset) => !existingStaffIds.includes(buildStaffEmailKey(preset.email)),
  );
  if (missing.length === 0) {
    return {
      insertedCount: 0,
      provisionedCredentials: [],
      skippedAuthEmails: [],
    };
  }

  const provisionedUids = new Map<string, string>();
  const provisionedCredentials: Array<{
    email: string;
    password: string;
    role: StaffRole;
  }> = [];
  const skippedAuthEmails: string[] = [];

  for (const preset of missing) {
    const emailLower = preset.email.toLowerCase();
    const rawPassword = passwordsByEmail?.[emailLower]?.trim();
    if (!rawPassword) continue;
    const prov = await provisionStaffAuthAccount({
      email: emailLower,
      password: rawPassword,
      fullName: preset.fullName,
      lang: 'fr',
    });
    if (prov.ok === false) {
      throw new Error(prov.error);
    }
    if (prov.status === 'created') {
      provisionedUids.set(emailLower, prov.uid);
      provisionedCredentials.push({
        email: emailLower,
        password: rawPassword,
        role: preset.role,
      });
    } else if (prov.status === 'already_exists') {
      skippedAuthEmails.push(emailLower);
    }
  }

  const batch = writeBatch(db);
  for (const preset of missing) {
    const emailLower = preset.email.toLowerCase();
    const staffId = buildStaffEmailKey(emailLower);
    const ref = doc(db, 'staffAccounts', staffId);
    const isActorPreset = actor.email?.trim().toLowerCase() === emailLower;
    const boundUid =
      provisionedUids.get(emailLower) || (isActorPreset ? actor.uid : undefined);
    batch.set(ref, {
      id: staffId,
      email: emailLower,
      ...(boundUid ? { authUid: boundUid } : {}),
      fullName: preset.fullName,
      phone: preset.phone,
      role: preset.role,
      assignedGarageId: preset.assignedGarageId,
      badgeCode: preset.badgeCode,
      shiftLabel: preset.shiftLabel,
      status: preset.status,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'staffAccounts');
  }
  return {
    insertedCount: missing.length,
    provisionedCredentials,
    skippedAuthEmails,
  };
}

export async function deleteStaffAccount(staffId: string): Promise<void> {
  const path = `staffAccounts/${staffId}`;
  try {
    await deleteDoc(doc(db, 'staffAccounts', staffId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface BackofficeInitInfo {
  initialized: boolean;
  claimedByEmail: string | null;
}

export async function getBackofficeInitInfo(
  options?: { fromServer?: boolean },
): Promise<BackofficeInitInfo> {
  const ref = doc(db, 'system', 'backofficeInit');
  try {
    const snap = options?.fromServer
      ? await getDocFromServer(ref)
      : await getDoc(ref);
    if (!snap.exists()) {
      return { initialized: false, claimedByEmail: null };
    }
    const data = snap.data() as { claimedByEmail?: unknown };
    return {
      initialized: true,
      claimedByEmail:
        typeof data.claimedByEmail === 'string' && data.claimedByEmail
          ? data.claimedByEmail
          : null,
    };
  } catch {
    return { initialized: false, claimedByEmail: null };
  }
}

export async function isBackofficeInitialized(
  options?: { fromServer?: boolean },
): Promise<boolean> {
  const info = await getBackofficeInitInfo(options);
  return info.initialized;
}

export interface BootstrapAdditionalStaffInput {
  fullName: string;
  email: string;
  password: string;
  role: 'superadmin' | 'admin';
  badgeCode?: string;
}

export interface BootstrapBackofficeInput {
  lang: Lang;
  superAdmin: {
    fullName: string;
    email: string;
    password: string;
  };
  secondarySuperAdmin?: {
    fullName: string;
    email: string;
    password: string;
  } | null;
  admin?: {
    fullName: string;
    email: string;
    password: string;
  } | null;
  additionalStaff?: BootstrapAdditionalStaffInput[];
}

export async function bootstrapBackofficeAccounts(
  input: BootstrapBackofficeInput,
): Promise<{
  user: AuthUserSummary;
  superAdminEmail: string;
  secondarySuperAdminEmail: string | null;
  adminEmail: string | null;
  provisionedCredentials: Array<{ email: string; password: string; role: StaffRole }>;
  skippedAuthEmails: string[];
}> {
  const { lang, superAdmin, secondarySuperAdmin, admin, additionalStaff } = input;
  const isFr = lang === 'fr';

  const alreadyInit = await isBackofficeInitialized({ fromServer: true });
  if (alreadyInit) {
    throw new Error(
      isFr
        ? 'Les comptes SuperAdmin et Admin initiaux ont déjà été créés en base. Utilisez la connexion simple.'
        : 'Backoffice initial accounts already exist. Please use standard sign-in.',
    );
  }

  const cleanSuperEmail = superAdmin.email.trim().toLowerCase().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanSuperEmail)) {
    throw new Error(
      isFr
        ? 'Veuillez saisir un e-mail valide pour le compte SuperAdmin.'
        : 'Please enter a valid SuperAdmin email address.',
    );
  }
  const cleanSuperName = (
    superAdmin.fullName.trim() ||
    cleanSuperEmail.split('@')[0] ||
    'SuperAdmin ParkGrid'
  ).slice(0, 80);
  if (cleanSuperName.length < 2) {
    throw new Error(
      isFr
        ? 'Le nom du compte SuperAdmin doit contenir au moins 2 caractères.'
        : 'SuperAdmin full name must be at least 2 characters.',
    );
  }
  const alreadySignedInSameEmail = Boolean(
    auth.currentUser &&
      !auth.currentUser.isAnonymous &&
      auth.currentUser.email?.trim().toLowerCase() === cleanSuperEmail,
  );
  if (!alreadySignedInSameEmail || superAdmin.password.trim() !== '') {
    const superPolicy = validateBackofficePassword(superAdmin.password, lang);
    if (!superPolicy.valid) {
      throw new Error(superPolicy.error);
    }
  }

  let cleanSecondaryName = '';
  let cleanSecondaryEmail = '';
  if (secondarySuperAdmin) {
    cleanSecondaryName = secondarySuperAdmin.fullName.trim().slice(0, 80);
    cleanSecondaryEmail = secondarySuperAdmin.email.trim().toLowerCase().slice(0, 120);
    if (cleanSecondaryName.length < 2) {
      throw new Error(
        isFr
          ? 'Le nom du 2ᵉ SuperAdmin doit contenir au moins 2 caractères.'
          : 'Second SuperAdmin full name must be at least 2 characters.',
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanSecondaryEmail)) {
      throw new Error(
        isFr
          ? 'Veuillez saisir un e-mail valide pour le 2ᵉ SuperAdmin.'
          : 'Please enter a valid second SuperAdmin email address.',
      );
    }
    if (cleanSecondaryEmail === cleanSuperEmail) {
      throw new Error(
        isFr
          ? 'L’e-mail du 2ᵉ SuperAdmin doit être différent du SuperAdmin principal.'
          : 'Second SuperAdmin email must differ from primary SuperAdmin.',
      );
    }
    const secPolicy = validateBackofficePassword(secondarySuperAdmin.password, lang);
    if (!secPolicy.valid) {
      throw new Error(secPolicy.error);
    }
  }

  let cleanAdminName = '';
  let cleanAdminEmail = '';
  if (admin) {
    cleanAdminName = admin.fullName.trim().slice(0, 80);
    cleanAdminEmail = admin.email.trim().toLowerCase().slice(0, 120);
    if (cleanAdminName.length < 2) {
      throw new Error(
        isFr
          ? 'Le nom du compte Admin doit contenir au moins 2 caractères.'
          : 'Admin full name must be at least 2 characters.',
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanAdminEmail)) {
      throw new Error(
        isFr
          ? 'Veuillez saisir un e-mail valide pour le compte Admin.'
          : 'Please enter a valid Admin email address.',
      );
    }
    if (
      cleanAdminEmail === cleanSuperEmail ||
      (cleanSecondaryEmail && cleanAdminEmail === cleanSecondaryEmail)
    ) {
      throw new Error(
        isFr
          ? 'L’adresse e-mail du compte Admin doit être différente des comptes SuperAdmin.'
          : 'Admin email must be different from SuperAdmin emails.',
      );
    }
    const adminPolicy = validateBackofficePassword(admin.password, lang);
    if (!adminPolicy.valid) {
      throw new Error(adminPolicy.error);
    }
  }

  const superAdminUser = await ensurePrimaryEmailPasswordSession({
    fullName: cleanSuperName,
    email: cleanSuperEmail,
    password: superAdmin.password,
    lang,
  });

  const superAdminStaffId = buildStaffEmailKey(cleanSuperEmail);
  const superAdminRef = doc(db, 'staffAccounts', superAdminStaffId);
  const initRef = doc(db, 'system', 'backofficeInit');

  const serverAlreadyInit = await isBackofficeInitialized({ fromServer: true });
  if (serverAlreadyInit) {
    throw new Error(
      isFr
        ? 'Les comptes SuperAdmin et Admin initiaux ont déjà été créés en base. Utilisez la connexion simple.'
        : 'Backoffice initial accounts already exist. Please use standard sign-in.',
    );
  }

  const existingSuperSnap = await getDoc(superAdminRef).catch(() => null);
  if (existingSuperSnap?.exists()) {
    throw new Error(
      isFr
        ? `Le compte SuperAdmin (${cleanSuperEmail}) existe déjà en base. Utilisez l’onglet Connexion.`
        : `SuperAdmin account (${cleanSuperEmail}) already exists. Please use Sign In.`,
    );
  }

  const batch = writeBatch(db);
  batch.set(initRef, {
    claimedByUid: superAdminUser.uid,
    claimedByEmail: cleanSuperEmail,
    createdAt: serverTimestamp(),
  });
  batch.set(superAdminRef, {
    id: superAdminStaffId,
    email: cleanSuperEmail,
    authUid: superAdminUser.uid,
    fullName: cleanSuperName,
    phone: '',
    role: 'superadmin',
    assignedGarageId: '',
    badgeCode: 'SA-001',
    shiftLabel: '08:00 – 18:00',
    status: 'active',
    createdByUid: superAdminUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    const initializedNow = await isBackofficeInitialized({ fromServer: true });
    if (initializedNow) {
      throw new Error(
        isFr
          ? 'Les comptes SuperAdmin et Admin initiaux ont déjà été créés en base. Utilisez la connexion simple.'
          : 'Backoffice initial accounts already exist. Please use standard sign-in.',
      );
    }
    handleFirestoreError(error, OperationType.WRITE, 'system/backofficeInit');
  }

  const provisionedCredentials: Array<{
    email: string;
    password: string;
    role: StaffRole;
  }> = [];
  const skippedAuthEmails: string[] = [];

  const upsertProvisionedStaff = async (params: {
    email: string;
    password: string;
    fullName: string;
    role: 'superadmin' | 'admin';
    badgeCode: string;
  }) => {
    const prov = await provisionStaffAuthAccount({
      email: params.email,
      password: params.password,
      fullName: params.fullName,
      lang,
    });
    if (prov.ok === false) {
      skippedAuthEmails.push(params.email);
    } else if (prov.status === 'already_exists') {
      skippedAuthEmails.push(params.email);
    } else if (prov.status === 'created') {
      provisionedCredentials.push({
        email: params.email,
        password: params.password,
        role: params.role,
      });
    }

    const boundUid = prov.ok && prov.status === 'created' ? prov.uid : undefined;
    const staffId = buildStaffEmailKey(params.email);
    const ref = doc(db, 'staffAccounts', staffId);
    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          ...(boundUid ? { authUid: boundUid } : {}),
          fullName: params.fullName,
          role: params.role,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id: staffId,
          email: params.email,
          ...(boundUid ? { authUid: boundUid } : {}),
          fullName: params.fullName,
          phone: '',
          role: params.role,
          assignedGarageId: '',
          badgeCode: params.badgeCode,
          shiftLabel: '08:00 – 18:00',
          status: 'active',
          createdByUid: superAdminUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `staffAccounts/${staffId}`);
    }
  };

  const extraEntries: Array<{
    email: string;
    password: string;
    fullName: string;
    role: 'superadmin' | 'admin';
    badgeCode: string;
  }> = [];

  if (secondarySuperAdmin) {
    extraEntries.push({
      email: cleanSecondaryEmail,
      password: secondarySuperAdmin.password,
      fullName: cleanSecondaryName,
      role: 'superadmin',
      badgeCode: 'SA-002',
    });
  }

  if (admin) {
    extraEntries.push({
      email: cleanAdminEmail,
      password: admin.password,
      fullName: cleanAdminName,
      role: 'admin',
      badgeCode: 'ADM-001',
    });
  }

  if (additionalStaff?.length) {
    for (const item of additionalStaff) {
      const cleanExtraEmail = item.email.trim().toLowerCase().slice(0, 120);
      const cleanExtraName = item.fullName.trim().slice(0, 80);
      if (
        !cleanExtraEmail ||
        cleanExtraEmail === cleanSuperEmail ||
        extraEntries.some((e) => e.email === cleanExtraEmail)
      ) {
        continue;
      }
      extraEntries.push({
        email: cleanExtraEmail,
        password: item.password,
        fullName: cleanExtraName || cleanExtraEmail,
        role: item.role,
        badgeCode:
          item.badgeCode?.trim().toUpperCase().slice(0, 24) ||
          (item.role === 'superadmin' ? 'SA-002' : 'ADM-001'),
      });
    }
  }

  for (const entry of extraEntries) {
    await upsertProvisionedStaff(entry);
  }

  const insertedEmails = [
    cleanSuperEmail,
    ...extraEntries.map((e) => e.email),
  ];
  await recordBackofficeAudit({
    actor: superAdminUser,
    actorRole: 'superadmin',
    action: 'backoffice_bootstrapped',
    targetType: 'staff',
    targetId: 'system_backofficeInit',
    details: `Initialisation base Backoffice (${insertedEmails.join(', ')})`,
  });

  return {
    user: superAdminUser,
    superAdminEmail: cleanSuperEmail,
    secondarySuperAdminEmail: secondarySuperAdmin ? cleanSecondaryEmail : null,
    adminEmail: admin ? cleanAdminEmail : null,
    provisionedCredentials,
    skippedAuthEmails,
  };
}
