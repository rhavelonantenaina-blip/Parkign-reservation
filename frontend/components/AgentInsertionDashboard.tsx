import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AuthUserSummary,
  buildStaffEmailKey,
  deleteStaffAccount,
  formatAriary,
  Lang,
  ParkingGarage,
  PRE_REGISTERED_BACKOFFICE_ACCOUNTS,
  provisionStaffAuthAccount,
  recordBackofficeAudit,
  SaveStaffInput,
  saveStaffAccount,
  seedPreRegisteredStaffAccounts,
  StaffAccount,
  StaffRole,
  StaffStatus,
  TOTAL_SPOTS_PER_GARAGE,
  validateBackofficePassword,
} from '@backend';
import { AgentCoverageMap } from './AgentCoverageMap';

interface AgentInsertionDashboardProps {
  lang: Lang;
  actor: AuthUserSummary;
  actorRole: StaffRole;
  isSuperAdmin: boolean;
  allGarages: ParkingGarage[];
  staffAccounts: StaffAccount[];
  globalSearch: string;
  preselectedGarageId?: string | null;
  onFeedback: (feedback: { tone: 'success' | 'error'; text: string } | null) => void;
  onOpenGaragesTab: () => void;
}

const SHIFT_PRESETS: Array<{
  value: string;
  shortLabel: string;
  labelFr: string;
  labelEn: string;
}> = [
  { value: '06:00 – 14:00', shortLabel: '06h–14h', labelFr: 'Matin', labelEn: 'Morning' },
  { value: '14:00 – 22:00', shortLabel: '14h–22h', labelFr: 'Soir', labelEn: 'Evening' },
  { value: '22:00 – 06:00', shortLabel: '22h–06h', labelFr: 'Nuit', labelEn: 'Night' },
  { value: '08:00 – 18:00', shortLabel: '08h–18h', labelFr: 'Journée', labelEn: 'Day' },
];

const ROLE_LABELS: Record<StaffRole, { fr: string; en: string }> = {
  superadmin: { fr: 'SuperAdmin', en: 'SuperAdmin' },
  admin: { fr: 'Admin', en: 'Admin' },
  agent_parking: { fr: 'Agent Parking', en: 'Parking Agent' },
};

function computeNextBadgeCode(
  staffAccounts: StaffAccount[],
  role: StaffRole = 'agent_parking',
): string {
  const prefix = role === 'superadmin' ? 'SA' : role === 'admin' ? 'ADM' : 'AGT';
  const base = role === 'agent_parking' ? 100 : 0;
  let maxNum = base;
  for (const s of staffAccounts) {
    if (!s.badgeCode.startsWith(`${prefix}-`)) continue;
    const match = s.badgeCode.match(/(\d+)$/);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  const nextVal = maxNum + 1;
  return `${prefix}-${role === 'agent_parking' ? nextVal : String(nextVal).padStart(3, '0')}`;
}

function generateStrongPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const bytes = new Uint32Array(length);
  window.crypto.getRandomValues(bytes);

  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < length; i++) {
    chars.push(all[bytes[i] % all.length]);
  }
  // Fisher-Yates shuffle using crypto randomness
  const shuffleBytes = new Uint32Array(chars.length);
  window.crypto.getRandomValues(shuffleBytes);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffleBytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function AgentInsertionDashboard({
  lang,
  actor,
  actorRole,
  isSuperAdmin,
  allGarages,
  staffAccounts,
  globalSearch,
  preselectedGarageId,
  onFeedback,
  onOpenGaragesTab,
}: AgentInsertionDashboardProps) {
  const isFr = lang === 'fr';
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [rosterFilter, setRosterFilter] = useState<'all' | 'active' | 'suspended' | 'admins'>('all');
  const [onlyUncovered, setOnlyUncovered] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [initialPassword, setInitialPassword] = useState('');
  const [showInitialPassword, setShowInitialPassword] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    password: string;
    role: StaffRole;
  } | null>(null);
  const [copiedCred, setCopiedCred] = useState(false);

  const [pendingDeleteStaff, setPendingDeleteStaff] = useState<StaffAccount | null>(null);
  const [pendingSuperAdminConfirm, setPendingSuperAdminConfirm] = useState(false);

  const [seedModalOpen, setSeedModalOpen] = useState(false);
  const [seedPasswords, setSeedPasswords] = useState<Record<string, string>>({});
  const [showSeedPasswords, setShowSeedPasswords] = useState(true);
  const [batchProvisionedCredentials, setBatchProvisionedCredentials] = useState<
    Array<{ email: string; password: string; role: StaffRole }>
  >([]);
  const [copiedBatchCred, setCopiedBatchCred] = useState(false);

  const [form, setForm] = useState<SaveStaffInput>(() => ({
    email: '',
    fullName: '',
    phone: '',
    role: 'agent_parking',
    assignedGarageId: preselectedGarageId || allGarages[0]?.id || '',
    badgeCode: computeNextBadgeCode(staffAccounts, 'agent_parking'),
    shiftLabel: '06:00 – 14:00',
    status: 'active',
  }));

  useEffect(() => {
    if (preselectedGarageId) {
      setEditingStaffId(null);
      setForm((prev) => ({
        ...prev,
        role: 'agent_parking',
        assignedGarageId: preselectedGarageId,
      }));
    }
  }, [preselectedGarageId]);

  useEffect(() => {
    if (
      form.role === 'agent_parking' &&
      !form.assignedGarageId &&
      allGarages.length > 0 &&
      !editingStaffId
    ) {
      setForm((prev) => ({ ...prev, assignedGarageId: allGarages[0].id }));
    }
  }, [allGarages, form.assignedGarageId, form.role, editingStaffId]);

  const missingPreRegisteredPresets = useMemo(() => {
    const existingIds = new Set(staffAccounts.map((s) => s.id));
    return PRE_REGISTERED_BACKOFFICE_ACCOUNTS.filter(
      (preset) => !existingIds.has(buildStaffEmailKey(preset.email)),
    );
  }, [staffAccounts]);

  const missingPreRegisteredCount = missingPreRegisteredPresets.length;

  const agentCountsByGarage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of staffAccounts) {
      if (s.status !== 'active' || s.role !== 'agent_parking' || !s.assignedGarageId) {
        continue;
      }
      counts.set(s.assignedGarageId, (counts.get(s.assignedGarageId) ?? 0) + 1);
    }
    return counts;
  }, [staffAccounts]);

  const uncoveredGarages = useMemo(
    () => allGarages.filter((g) => (agentCountsByGarage.get(g.id) ?? 0) === 0),
    [allGarages, agentCountsByGarage],
  );

  const targetGarage = useMemo(
    () =>
      allGarages.find((g) => g.id === form.assignedGarageId) ??
      allGarages[0] ??
      null,
    [allGarages, form.assignedGarageId],
  );

  const parkingAgents = useMemo(
    () => staffAccounts.filter((s) => s.role === 'agent_parking'),
    [staffAccounts],
  );

  const adminAccountsCount = useMemo(
    () => staffAccounts.filter((s) => s.role === 'superadmin' || s.role === 'admin').length,
    [staffAccounts],
  );

  const filteredRoster = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return staffAccounts.filter((s) => {
      if (rosterFilter === 'active' && s.status !== 'active') return false;
      if (rosterFilter === 'suspended' && s.status !== 'suspended') return false;
      if (rosterFilter === 'admins' && s.role === 'agent_parking') return false;
      if (!q) return true;
      const garageName =
        allGarages.find((g) => g.id === s.assignedGarageId)?.name.toLowerCase() ?? '';
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.badgeCode.toLowerCase().includes(q) ||
        garageName.includes(q)
      );
    });
  }, [staffAccounts, rosterFilter, globalSearch, allGarages]);

  const existingDuplicate = useMemo(() => {
    if (editingStaffId) return null;
    const clean = form.email.trim().toLowerCase();
    if (!clean) return null;
    return staffAccounts.find((s) => s.email.toLowerCase() === clean) ?? null;
  }, [editingStaffId, form.email, staffAccounts]);

  const shiftCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const preset of SHIFT_PRESETS) map.set(preset.value, 0);
    for (const s of staffAccounts) {
      if (s.status !== 'active' || s.role !== 'agent_parking') continue;
      map.set(s.shiftLabel, (map.get(s.shiftLabel) ?? 0) + 1);
    }
    return map;
  }, [staffAccounts]);

  const activeAgentsCount = parkingAgents.filter((a) => a.status === 'active').length;
  const coveredCount = allGarages.length - uncoveredGarages.length;
  const coveragePct =
    allGarages.length > 0 ? Math.round((coveredCount / allGarages.length) * 100) : 0;

  const actorEmailLower = (actor.email || '').trim().toLowerCase();

  const resetToNewStaff = (
    preferredRole: StaffRole = 'agent_parking',
    preferredGarageId?: string,
  ) => {
    setEditingStaffId(null);
    setInitialPassword('');
    setForm({
      email: '',
      fullName: '',
      phone: '',
      role: preferredRole,
      assignedGarageId:
        preferredRole === 'agent_parking'
          ? preferredGarageId ?? form.assignedGarageId ?? allGarages[0]?.id ?? ''
          : '',
      badgeCode: computeNextBadgeCode(staffAccounts, preferredRole),
      shiftLabel:
        preferredRole === 'agent_parking'
          ? form.shiftLabel || '06:00 – 14:00'
          : '08:00 – 18:00',
      status: 'active',
    });
    nameInputRef.current?.focus();
  };

  const handleSelectRoleInForm = (nextRole: StaffRole) => {
    if (!isSuperAdmin && nextRole !== 'agent_parking') return;
    setForm((prev) => {
      const isDefaultPrefix =
        prev.badgeCode.startsWith('AGT-') ||
        prev.badgeCode.startsWith('ADM-') ||
        prev.badgeCode.startsWith('SA-');
      return {
        ...prev,
        role: nextRole,
        assignedGarageId:
          nextRole === 'agent_parking'
            ? prev.assignedGarageId || allGarages[0]?.id || ''
            : '',
        badgeCode:
          !editingStaffId && isDefaultPrefix
            ? computeNextBadgeCode(staffAccounts, nextRole)
            : prev.badgeCode,
      };
    });
  };

  const loadAgentForEdit = (s: StaffAccount) => {
    setEditingStaffId(s.id);
    setInitialPassword('');
    setForm({
      email: s.email,
      authUid: s.authUid,
      fullName: s.fullName,
      phone: s.phone,
      role: s.role,
      assignedGarageId: s.assignedGarageId,
      badgeCode: s.badgeCode,
      shiftLabel: s.shiftLabel,
      status: s.status,
    });
    onFeedback(null);
    nameInputRef.current?.focus();
  };

  const handleAssignFirstUncovered = () => {
    const firstUncovered = uncoveredGarages[0];
    if (!firstUncovered) return;
    resetToNewStaff('agent_parking', firstUncovered.id);
    onFeedback({
      tone: 'success',
      text: isFr
        ? `Site sans agent sélectionné : ${firstUncovered.name}. Complétez la fiche à droite.`
        : `Selected uncovered site: ${firstUncovered.name}.`,
    });
  };

  const openSeedPreRegisteredModal = () => {
    if (!isSuperAdmin || missingPreRegisteredPresets.length === 0) return;
    const defaults: Record<string, string> = {};
    for (const preset of missingPreRegisteredPresets) {
      defaults[preset.email.toLowerCase()] = generateStrongPassword(12);
    }
    setSeedPasswords(defaults);
    setShowSeedPasswords(true);
    setSeedModalOpen(true);
    onFeedback(null);
  };

  const executeSeedPreRegistered = async (e: FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;

    const passwordsByEmail: Record<string, string> = {};
    for (const preset of missingPreRegisteredPresets) {
      const emailLower = preset.email.toLowerCase();
      const rawPass = (seedPasswords[emailLower] || '').trim();
      if (!rawPass) continue;
      const check = validateBackofficePassword(rawPass, lang);
      if (!check.valid) {
        onFeedback({
          tone: 'error',
          text: `${preset.email} : ${check.error}`,
        });
        return;
      }
      passwordsByEmail[emailLower] = rawPass;
    }

    setBusyAction('seed_staff');
    onFeedback(null);
    setBatchProvisionedCredentials([]);

    try {
      const { insertedCount, provisionedCredentials, skippedAuthEmails } =
        await seedPreRegisteredStaffAccounts(
          actor,
          staffAccounts.map((s) => s.id),
          passwordsByEmail,
        );
      if (insertedCount > 0) {
        await recordBackofficeAudit({
          actor,
          actorRole,
          action: 'staff_preseeded',
          targetType: 'staff',
          targetId: 'pre_registered_batch',
          details: `${insertedCount} compte(s) pré-enregistré(s) inséré(s) en base (${provisionedCredentials.length} accès Email/Mot de passe activé(s)).`,
        });
      }
      if (provisionedCredentials.length > 0) {
        setBatchProvisionedCredentials(provisionedCredentials);
      }
      setSeedModalOpen(false);
      onFeedback({
        tone: 'success',
        text:
          insertedCount > 0
            ? isFr
              ? `${insertedCount} compte(s) pré-enregistré(s) inséré(s) en base de données${skippedAuthEmails.length > 0 ? ` (${skippedAuthEmails.join(', ')} déjà actif(s) dans Auth)` : ''}.`
              : `${insertedCount} pre-registered account(s) inserted into database.`
            : isFr
              ? 'Tous les comptes SuperAdmin / Admin pré-enregistrés sont déjà présents.'
              : 'All pre-registered accounts are already synced.',
      });
    } catch (err) {
      onFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la synchronisation.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const executeStaffSave = async () => {
    const passwordTrimmed = initialPassword.trim();
    if (!editingStaffId && passwordTrimmed) {
      const check = validateBackofficePassword(passwordTrimmed, lang);
      if (!check.valid) {
        onFeedback({ tone: 'error', text: check.error });
        return;
      }
    }

    setBusyAction('save_agent');
    onFeedback(null);
    setCreatedCredentials(null);

    try {
      let boundAuthUid = form.authUid;
      let provisionedPasswordShown: string | null = null;

      if (!editingStaffId && passwordTrimmed) {
        const prov = await provisionStaffAuthAccount({
          email: form.email,
          password: passwordTrimmed,
          fullName: form.fullName,
          lang,
        });
        if (prov.ok === false) {
          onFeedback({ tone: 'error', text: prov.error });
          setBusyAction(null);
          return;
        }
        if (prov.status === 'created') {
          boundAuthUid = prov.uid;
          provisionedPasswordShown = passwordTrimmed;
        }
      }

      const saved = await saveStaffAccount({
        actor,
        input: {
          ...form,
          authUid: boundAuthUid,
        },
        isUpdate: Boolean(editingStaffId),
      });

      await recordBackofficeAudit({
        actor,
        actorRole,
        action: editingStaffId ? 'staff_updated' : 'staff_created',
        targetType: 'staff',
        targetId: saved.id,
        details: `${saved.role.toUpperCase()} · ${saved.email} (${saved.badgeCode})${boundAuthUid ? ' · UID lié' : ''}`,
      });

      if (provisionedPasswordShown) {
        setCreatedCredentials({
          email: saved.email,
          password: provisionedPasswordShown,
          role: saved.role,
        });
      }

      const garageLabel =
        allGarages.find((g) => g.id === saved.assignedGarageId)?.name ||
        (isFr ? 'Tous les sites' : 'All sites');

      onFeedback({
        tone: 'success',
        text: editingStaffId
          ? isFr
            ? `Fiche de ${saved.fullName} (${saved.badgeCode}) mise à jour.`
            : `Updated ${saved.fullName} (${saved.badgeCode}).`
          : saved.role === 'agent_parking'
            ? isFr
              ? `Nouvel agent ${saved.fullName} (${saved.badgeCode}) affecté au parking ${garageLabel}.`
              : `Assigned ${saved.fullName} (${saved.badgeCode}) to ${garageLabel}.`
            : isFr
              ? `Compte ${ROLE_LABELS[saved.role][lang]} créé pour ${saved.fullName} (${saved.email}).`
              : `${ROLE_LABELS[saved.role][lang]} account created for ${saved.fullName}.`,
      });

      if (!editingStaffId) {
        setInitialPassword('');
        setForm({
          email: '',
          fullName: '',
          phone: '',
          role: saved.role,
          assignedGarageId:
            saved.role === 'agent_parking'
              ? saved.assignedGarageId || allGarages[0]?.id || ''
              : '',
          badgeCode: computeNextBadgeCode([...staffAccounts, saved], saved.role),
          shiftLabel: saved.shiftLabel,
          status: 'active',
        });
      } else {
        setEditingStaffId(null);
      }
    } catch (err) {
      onFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin && form.role !== 'agent_parking') {
      onFeedback({
        tone: 'error',
        text: isFr
          ? 'Seul un SuperAdmin peut créer ou modifier un rôle Admin / SuperAdmin.'
          : 'Only a SuperAdmin can manage Admin/SuperAdmin roles.',
      });
      return;
    }

    if (existingDuplicate) {
      onFeedback({
        tone: 'error',
        text: isFr
          ? `L’e-mail ${existingDuplicate.email} est déjà enregistré. Cliquez « Charger la fiche » pour modifier.`
          : `${existingDuplicate.email} already exists. Click "Load record" to edit.`,
      });
      return;
    }

    const cleanEmail = form.email.trim().toLowerCase();
    if (
      editingStaffId &&
      cleanEmail === actorEmailLower &&
      (form.status !== 'active' || form.role !== actorRole)
    ) {
      onFeedback({
        tone: 'error',
        text: isFr
          ? 'Protection anti-verrouillage : vous ne pouvez pas rétrograder ni suspendre votre propre compte.'
          : 'Self-lockout guard: you cannot demote or suspend your own active account.',
      });
      return;
    }

    if (form.role === 'superadmin' && !editingStaffId) {
      setPendingSuperAdminConfirm(true);
      return;
    }

    await executeStaffSave();
  };

  const handleToggleStatus = async (s: StaffAccount) => {
    const canEdit = isSuperAdmin || s.role === 'agent_parking';
    if (!canEdit) return;
    if (s.email.toLowerCase() === actorEmailLower) {
      onFeedback({
        tone: 'error',
        text: isFr
          ? 'Impossible de suspendre votre propre session active.'
          : 'Cannot suspend your own active account.',
      });
      return;
    }
    const nextStatus: StaffStatus = s.status === 'active' ? 'suspended' : 'active';
    setBusyAction(`toggle_${s.id}`);
    onFeedback(null);
    try {
      await saveStaffAccount({
        actor,
        input: {
          email: s.email,
          authUid: s.authUid,
          fullName: s.fullName,
          phone: s.phone,
          role: s.role,
          assignedGarageId: s.assignedGarageId,
          badgeCode: s.badgeCode,
          shiftLabel: s.shiftLabel,
          status: nextStatus,
        },
        isUpdate: true,
      });
      await recordBackofficeAudit({
        actor,
        actorRole,
        action: 'staff_status_changed',
        targetType: 'staff',
        targetId: s.id,
        details: `${s.email} passé en statut « ${nextStatus} »`,
      });
      onFeedback({
        tone: 'success',
        text:
          nextStatus === 'active'
            ? isFr
              ? `${s.fullName} réactivé sur son poste.`
              : `${s.fullName} reactivated.`
            : isFr
              ? `${s.fullName} suspendu immédiatement.`
              : `${s.fullName} suspended.`,
      });
    } catch (err) {
      onFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Action refusée.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const confirmDeleteStaff = async () => {
    const s = pendingDeleteStaff;
    if (!s) return;
    setPendingDeleteStaff(null);
    const canEdit = isSuperAdmin || s.role === 'agent_parking';
    if (!canEdit || s.email.toLowerCase() === actorEmailLower) return;

    setBusyAction(`del_${s.id}`);
    onFeedback(null);
    try {
      await deleteStaffAccount(s.id);
      await recordBackofficeAudit({
        actor,
        actorRole,
        action: 'staff_revoked',
        targetType: 'staff',
        targetId: s.id,
        details: `Habilitation ${s.role} révoquée pour ${s.email}`,
      });
      if (editingStaffId === s.id) {
        resetToNewStaff('agent_parking');
      }
      onFeedback({
        tone: 'success',
        text: isFr
          ? `Habilitation de ${s.fullName} révoquée.`
          : `${s.fullName} removed from staff registry.`,
      });
    } catch (err) {
      onFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Suppression refusée.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const copyCredentials = async () => {
    if (!createdCredentials) return;
    const text = `Email: ${createdCredentials.email}\nMot de passe: ${createdCredentials.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCred(true);
      setTimeout(() => setCopiedCred(false), 2000);
    } catch {
      // Clipboard blocked in sandbox
    }
  };

  const copyBatchCredentials = async () => {
    if (batchProvisionedCredentials.length === 0) return;
    const text = batchProvisionedCredentials
      .map((c) => `${c.role.toUpperCase()} | ${c.email} | Mot de passe: ${c.password}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBatchCred(true);
      setTimeout(() => setCopiedBatchCred(false), 2000);
    } catch {
      // Clipboard blocked in sandbox
    }
  };

  return (
    <div className="space-y-6">
      {/* SuperAdmin Pre-Registered Accounts Database Sync Strip */}
      {isSuperAdmin && (
        <div className="bg-zinc-950 text-white rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-lime-300">
              <Database className="w-4 h-4" />
              <span>
                {isFr
                  ? 'Base de données Backoffice · SuperAdmin & Admin pré-enregistrés'
                  : 'Backoffice Database · Pre-registered SuperAdmin & Admin Accounts'}
              </span>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              {isFr
                ? `${adminAccountsCount} compte(s) Admin/SuperAdmin actif(s) en base. Créez de nouveaux accès Email/Mot de passe à droite ou synchronisez les comptes pré-enregistrés.`
                : `${adminAccountsCount} Admin/SuperAdmin account(s) stored in Firestore. Create new Email/Password logins on the right or sync defaults.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => resetToNewStaff('admin')}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{isFr ? 'Créer un Admin' : 'Create Admin'}</span>
            </button>
            <button
              type="button"
              onClick={() => resetToNewStaff('superadmin')}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-lime-300" />
              <span>{isFr ? 'Créer un SuperAdmin' : 'Create SuperAdmin'}</span>
            </button>
            {missingPreRegisteredCount > 0 && (
              <button
                type="button"
                disabled={busyAction === 'seed_staff'}
                onClick={openSeedPreRegisteredModal}
                className="min-h-[38px] px-3.5 py-2 rounded-xl bg-lime-300 hover:bg-lime-400 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {busyAction === 'seed_staff' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5" />
                )}
                <span>
                  {isFr
                    ? `Insérer en base (${missingPreRegisteredCount})`
                    : `Insert DB (${missingPreRegisteredCount})`}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4-Column Operational Summary Strip */}
      <div className="bg-white border border-zinc-200 rounded-2xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200">
        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Agents Parking actifs' : 'Active Parking Agents'}</span>
            <UserCheck className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {activeAgentsCount}
            <span className="text-sm font-normal text-zinc-400">
              {' '}
              / {parkingAgents.length}
            </span>
          </div>
          <div className="text-xs text-zinc-500">
            {isFr ? 'Habilités sur le terrain' : 'Active field accounts'}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Parkings dotés d’agents' : 'Staffed Parking Sites'}</span>
            <Building2 className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
            {coveredCount}
            <span className="text-sm font-normal text-zinc-400">
              {' '}
              / {allGarages.length}
            </span>
            <span className="ml-2 text-xs font-semibold text-emerald-700">
              {coveragePct}%
            </span>
          </div>
          <div className="text-xs text-zinc-500">
            {allGarages.length * TOTAL_SPOTS_PER_GARAGE}{' '}
            {isFr ? 'places supervisées' : 'bays supervised'}
          </div>
        </div>

        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{isFr ? 'Parkings à pourvoir' : 'Uncovered Sites'}</span>
            <ShieldAlert className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`font-mono tabular-nums text-2xl font-bold ${
                uncoveredGarages.length > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {uncoveredGarages.length}
            </span>
            {uncoveredGarages.length > 0 && (
              <button
                type="button"
                onClick={handleAssignFirstUncovered}
                className="text-xs font-semibold text-zinc-900 hover:underline whitespace-nowrap"
              >
                {isFr ? 'Affecter un site →' : 'Assign site →'}
              </button>
            )}
          </div>
          <div className="text-xs text-zinc-500">
            {uncoveredGarages.length === 0
              ? isFr
                ? 'Couverture complète'
                : 'Full coverage'
              : uncoveredGarages[0]?.name}
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs text-zinc-500">
            {isFr ? 'Répartition par rotation' : 'Shift Distribution'}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
            {SHIFT_PRESETS.map((p) => (
              <div key={p.value} className="flex items-center justify-between">
                <span className="text-zinc-500">{p.shortLabel}</span>
                <span className="font-bold text-zinc-900">
                  {shiftCounts.get(p.value) ?? 0}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main 12-Column Operations Split (7 cols Left Workspace / 5 cols Right Insertion Studio) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT WORKSPACE (7 cols): Coverage Map + Full-Width Enterprise Roster Table */}
        <div className="xl:col-span-7 space-y-6">
          <AgentCoverageMap
            lang={lang}
            garages={allGarages}
            staffAccounts={staffAccounts}
            selectedGarageId={form.assignedGarageId || allGarages[0]?.id || ''}
            onlyUncovered={onlyUncovered}
            onToggleOnlyUncovered={() => setOnlyUncovered((prev) => !prev)}
            onSelectGarage={(garageId) =>
              setForm((prev) => ({
                ...prev,
                role: 'agent_parking',
                assignedGarageId: garageId,
              }))
            }
          />

          {/* Full-Width Agent & Admin Registry Table */}
          <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-zinc-950">
                  {isFr
                    ? 'Registre Backoffice (SuperAdmin, Admin & Agents)'
                    : 'Backoffice Registry (SuperAdmin, Admin & Agents)'}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5 font-mono tabular-nums">
                  {filteredRoster.length}{' '}
                  {isFr ? 'compte(s) affiché(s)' : 'account(s) listed'}
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: isFr ? 'Tous' : 'All' },
                    { id: 'active', label: isFr ? 'Actifs' : 'Active' },
                    { id: 'suspended', label: isFr ? 'Suspendus' : 'Suspended' },
                    ...(isSuperAdmin
                      ? [{ id: 'admins' as const, label: 'Admins / SuperAdmin' }]
                      : []),
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRosterFilter(tab.id)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      rosterFilter === tab.id
                        ? 'bg-white text-zinc-950 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredRoster.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <Users className="w-7 h-7 text-zinc-400 mx-auto" />
                <div className="font-display text-sm font-bold text-zinc-900">
                  {isFr
                    ? 'Aucun compte enregistré dans cette vue'
                    : 'No matching staff accounts'}
                </div>
                <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                  {isFr
                    ? 'Renseignez le formulaire à droite pour créer un compte Agent, Admin ou SuperAdmin.'
                    : 'Complete the registration panel on the right to insert a staff account.'}
                </p>
                <button
                  type="button"
                  onClick={() => resetToNewStaff('agent_parking')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 rounded-lg"
                >
                  {isFr ? 'Nouveau compte' : 'New account'}
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[680px]">
                  <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">
                        {isFr ? 'Collaborateur' : 'Operator'}
                      </th>
                      <th className="py-2.5 px-4 font-semibold">
                        {isFr ? 'Affectation' : 'Assignment'}
                      </th>
                      <th className="py-2.5 px-4 font-semibold">
                        {isFr ? 'Badge & Auth' : 'Badge & Auth'}
                      </th>
                      <th className="py-2.5 px-4 font-semibold">
                        {isFr ? 'Statut' : 'Status'}
                      </th>
                      <th className="py-2.5 px-4 font-semibold text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredRoster.map((s) => {
                      const isEditing = editingStaffId === s.id;
                      const isSelf = s.email.toLowerCase() === actorEmailLower;
                      const canEditThisRow = isSuperAdmin || s.role === 'agent_parking';
                      const garageName = s.assignedGarageId
                        ? allGarages.find((g) => g.id === s.assignedGarageId)?.name ||
                          s.assignedGarageId
                        : isFr
                          ? 'Tous les sites (Supervision)'
                          : 'All sites';

                      return (
                        <tr
                          key={s.id}
                          className={`transition-colors ${
                            isEditing ? 'bg-zinc-100/80' : 'hover:bg-zinc-50/80'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="font-semibold text-zinc-950 flex items-center gap-1.5 flex-wrap">
                              <span>{s.fullName}</span>
                              {s.role !== 'agent_parking' && (
                                <span
                                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                    s.role === 'superadmin'
                                      ? 'bg-zinc-950 text-lime-300'
                                      : 'bg-zinc-200 text-zinc-800'
                                  }`}
                                >
                                  {ROLE_LABELS[s.role][lang]}
                                </span>
                              )}
                              {isSelf && (
                                <span className="text-[10px] font-medium text-emerald-700">
                                  ({isFr ? 'Vous' : 'You'})
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 font-mono truncate max-w-[230px]">
                              {s.email}
                              {s.phone ? ` · ${s.phone}` : ''}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-zinc-700 max-w-[180px] truncate">
                            {garageName}
                          </td>

                          <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-zinc-600">
                            <div className="font-semibold text-zinc-900">
                              {s.badgeCode}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              {s.authUid
                                ? isFr
                                  ? 'UID lié (Email/Pass actif)'
                                  : 'UID bound'
                                : s.shiftLabel}
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <button
                              type="button"
                              disabled={
                                !canEditThisRow ||
                                isSelf ||
                                busyAction === `toggle_${s.id}`
                              }
                              onClick={() => void handleToggleStatus(s)}
                              className={`text-xs font-semibold hover:underline disabled:opacity-40 whitespace-nowrap ${
                                s.status === 'active'
                                  ? 'text-emerald-700'
                                  : 'text-red-600'
                              }`}
                            >
                              {s.status === 'active'
                                ? isFr
                                  ? 'Actif'
                                  : 'Active'
                                : isFr
                                  ? 'Suspendu'
                                  : 'Suspended'}
                            </button>
                          </td>

                          <td className="py-3 px-4 text-right">
                            {canEditThisRow ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => loadAgentForEdit(s)}
                                  className="px-2.5 py-1 rounded-md bg-zinc-100 hover:bg-zinc-200 text-zinc-800 inline-flex items-center gap-1 font-medium"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>{isFr ? 'Modifier' : 'Edit'}</span>
                                </button>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    disabled={busyAction === `del_${s.id}`}
                                    onClick={() => setPendingDeleteStaff(s)}
                                    aria-label={
                                      isFr
                                        ? `Révoquer ${s.fullName}`
                                        : `Revoke ${s.fullName}`
                                    }
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-zinc-400">
                                SuperAdmin
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT STICKY WORKSPACE (5 cols): Staff & Admin Insertion Studio */}
        <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-4">
          {batchProvisionedCredentials.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-950">
                  <KeyRound className="w-4 h-4 text-emerald-700" />
                  <span>
                    {isFr
                      ? `${batchProvisionedCredentials.length} accès pré-enregistré(s) activé(s)`
                      : `${batchProvisionedCredentials.length} pre-registered login(s) activated`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setBatchProvisionedCredentials([])}
                  className="p-1 rounded-md text-emerald-700 hover:bg-emerald-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="bg-white border border-emerald-200 rounded-xl p-3 font-mono text-[11px] text-zinc-900 space-y-1.5">
                {batchProvisionedCredentials.map((cred) => (
                  <div key={cred.email} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      {ROLE_LABELS[cred.role][lang]} · {cred.email}
                    </span>
                    <span className="text-zinc-600">{cred.password}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-emerald-800">
                  {isFr
                    ? 'Transmettez ces identifiants maintenant (non réaffichés).'
                    : 'Share these credentials now (shown once).'}
                </span>
                <button
                  type="button"
                  onClick={() => void copyBatchCredentials()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copiedBatchCred ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedBatchCred
                      ? isFr
                        ? 'Copié'
                        : 'Copied'
                      : isFr
                        ? 'Copier tout'
                        : 'Copy all'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {createdCredentials && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-950">
                  <KeyRound className="w-4 h-4 text-emerald-700" />
                  <span>
                    {isFr
                      ? `Identifiants ${ROLE_LABELS[createdCredentials.role][lang]} prêts`
                      : `${ROLE_LABELS[createdCredentials.role][lang]} credentials ready`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCreatedCredentials(null)}
                  className="p-1 rounded-md text-emerald-700 hover:bg-emerald-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="bg-white border border-emerald-200 rounded-xl p-3 font-mono text-[11px] text-zinc-900 space-y-1">
                <div>Email : {createdCredentials.email}</div>
                <div>Mot de passe : {createdCredentials.password}</div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-emerald-800">
                  {isFr
                    ? 'Transmettez ces identifiants maintenant (non réaffichés).'
                    : 'Share these credentials now (shown once).'}
                </span>
                <button
                  type="button"
                  onClick={() => void copyCredentials()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copiedCred ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedCred
                      ? isFr
                        ? 'Copié'
                        : 'Copied'
                      : isFr
                        ? 'Copier'
                        : 'Copy'}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-zinc-200 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  <span>
                    {isSuperAdmin
                      ? isFr
                        ? 'Habilitation SuperAdmin'
                        : 'SuperAdmin Clearance'
                      : isFr
                        ? 'Habilitation Admin'
                        : 'Admin Clearance'}
                  </span>
                </div>
                <h2 className="font-display text-lg font-bold text-zinc-950">
                  {editingStaffId
                    ? isFr
                      ? 'Modifier le compte Backoffice'
                      : 'Edit Staff Account'
                    : form.role === 'superadmin'
                      ? isFr
                        ? 'Créer un compte SuperAdmin'
                        : 'Create SuperAdmin Account'
                      : form.role === 'admin'
                        ? isFr
                          ? 'Créer un compte Administrateur'
                          : 'Create Admin Account'
                        : isFr
                          ? 'Insérer un nouvel agent parking'
                          : 'Register Parking Agent'}
                </h2>
              </div>

              {editingStaffId && (
                <button
                  type="button"
                  onClick={() => resetToNewStaff('agent_parking')}
                  className="px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isFr ? 'Nouveau' : 'Reset'}</span>
                </button>
              )}
            </div>

            {/* Target Parking Summary Strip (only for agent_parking) */}
            {form.role === 'agent_parking' && targetGarage && (
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-zinc-500">
                      {isFr ? 'Site cible sélectionné' : 'Target parking facility'}
                    </div>
                    <div className="text-xs font-bold text-zinc-950 truncate">
                      {targetGarage.name}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenGaragesTab}
                    className="text-[11px] font-semibold text-zinc-700 hover:text-zinc-950 whitespace-nowrap shrink-0"
                  >
                    {isFr ? 'Gérer les sites →' : 'Manage →'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-600 font-mono tabular-nums">
                  <span>{targetGarage.city}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatAriary(targetGarage.hourlyRate)}/h</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {agentCountsByGarage.get(targetGarage.id) ?? 0}{' '}
                    {isFr ? 'agent(s) actif(s)' : 'active agent(s)'}
                  </span>
                </div>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Rôle RBAC *' : 'RBAC Role *'}
                  </span>
                  <select
                    value={form.role}
                    disabled={!isSuperAdmin}
                    onChange={(e) =>
                      handleSelectRoleInForm(e.target.value as StaffRole)
                    }
                    className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 disabled:opacity-75 focus:outline-none focus:border-zinc-950 focus:bg-white font-semibold"
                  >
                    <option value="agent_parking">
                      {isFr ? 'Agent de Parking' : 'Parking Agent'}
                    </option>
                    {isSuperAdmin && (
                      <option value="admin">
                        {isFr ? 'Administrateur' : 'Admin'}
                      </option>
                    )}
                    {isSuperAdmin && <option value="superadmin">SuperAdmin</option>}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Statut d’accès' : 'Access Status'}
                  </span>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        status: e.target.value as StaffStatus,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                  >
                    <option value="active">
                      {isFr ? 'Actif immédiatement' : 'Active'}
                    </option>
                    <option value="suspended">
                      {isFr ? 'Suspendu' : 'Suspended'}
                    </option>
                  </select>
                </label>

                <label className="sm:col-span-2 block space-y-1.5">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Nom complet *' : 'Full name *'}
                  </span>
                  <input
                    ref={nameInputRef}
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={form.fullName}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, fullName: e.target.value }))
                    }
                    placeholder={
                      form.role === 'agent_parking'
                        ? 'ex : Rakotoarisoa Hery'
                        : 'ex : Andriamanalina Tiana'
                    }
                    className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white transition-colors"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1.5">
                  <span className="font-semibold text-zinc-700">
                    {isFr
                      ? 'Adresse e-mail de connexion *'
                      : 'Login email address *'}
                  </span>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingStaffId)}
                    value={form.email}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, email: e.target.value }))
                    }
                    placeholder={
                      form.role === 'agent_parking'
                        ? 'ex : agent.analakely@parkgrid.mg'
                        : 'ex : admin@parkgrid.mg'
                    }
                    className="w-full px-3.5 py-2.5 font-mono bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 disabled:opacity-60 focus:outline-none focus:border-zinc-950 focus:bg-white transition-colors"
                  />
                </label>

                {existingDuplicate && (
                  <div className="sm:col-span-2 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-900">
                    <span>
                      {isFr
                        ? `E-mail déjà attribué à ${existingDuplicate.fullName}.`
                        : `Email already assigned to ${existingDuplicate.fullName}.`}
                    </span>
                    <button
                      type="button"
                      onClick={() => loadAgentForEdit(existingDuplicate)}
                      className="font-bold underline whitespace-nowrap shrink-0"
                    >
                      {isFr ? 'Charger la fiche' : 'Load record'}
                    </button>
                  </div>
                )}

                {!editingStaffId && (
                  <div className="sm:col-span-2 space-y-1.5 bg-zinc-50 border border-zinc-200 rounded-xl p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-zinc-600" />
                        <span>
                          {isFr
                            ? 'Mot de passe de connexion (optionnel)'
                            : 'Initial login password (optional)'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setInitialPassword(generateStrongPassword(12));
                          setShowInitialPassword(true);
                        }}
                        className="text-[11px] font-semibold text-zinc-800 hover:text-zinc-950 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{isFr ? 'Générer fort' : 'Generate'}</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showInitialPassword ? 'text' : 'password'}
                        value={initialPassword}
                        onChange={(e) => setInitialPassword(e.target.value)}
                        placeholder={
                          isFr
                            ? 'Min. 6 caractères — active la connexion directe'
                            : 'Min. 6 chars — enables direct login'
                        }
                        autoComplete="new-password"
                        className="w-full pl-3.5 pr-10 py-2 font-mono bg-white border border-zinc-200 rounded-lg text-zinc-950 focus:outline-none focus:border-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={() => setShowInitialPassword((v) => !v)}
                        aria-label={
                          showInitialPassword
                            ? isFr
                              ? 'Masquer'
                              : 'Hide'
                            : isFr
                              ? 'Afficher'
                              : 'Show'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800"
                      >
                        {showInitialPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      {isFr
                        ? 'Renseignez un mot de passe pour activer la connexion simple par e-mail/mot de passe sans Google.'
                        : 'Set a password to enable immediate Email/Password login without Google.'}
                    </p>
                  </div>
                )}

                <label className="block space-y-1.5">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Téléphone' : 'Phone'}
                  </span>
                  <input
                    type="tel"
                    maxLength={24}
                    value={form.phone}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, phone: e.target.value }))
                    }
                    placeholder="034 12 345 67"
                    className="w-full px-3.5 py-2.5 font-mono bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Code badge *' : 'Badge code *'}
                  </span>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={24}
                    value={form.badgeCode}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        badgeCode: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="AGT-101"
                    className="w-full px-3.5 py-2.5 font-mono font-bold bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1.5">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Parking tenu / Périmètre *' : 'Assigned parking site *'}
                  </span>
                  <select
                    value={form.assignedGarageId}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, assignedGarageId: e.target.value }))
                    }
                    className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                  >
                    <option value="">
                      {isFr ? 'Tous les sites (Supervision)' : 'All sites (Supervision)'}
                    </option>
                    {allGarages.map((g) => {
                      const cnt = agentCountsByGarage.get(g.id) ?? 0;
                      return (
                        <option key={g.id} value={g.id}>
                          {g.name} ({cnt} {isFr ? 'agent' : 'agent'}
                          {cnt > 1 ? 's' : ''})
                        </option>
                      );
                    })}
                  </select>
                </label>

                <div className="sm:col-span-2 space-y-1.5">
                  <span className="font-semibold text-zinc-700 block">
                    {isFr ? 'Créneau horaire (Rotation)' : 'Shift Schedule'}
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-zinc-100 rounded-xl">
                    {SHIFT_PRESETS.map((preset) => {
                      const active = form.shiftLabel === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() =>
                            setForm((f) => ({ ...f, shiftLabel: preset.value }))
                          }
                          className={`py-2 px-2 rounded-lg text-center transition-colors ${
                            active
                              ? 'bg-white text-zinc-950 shadow-xs font-semibold'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          <div className="text-[11px]">
                            {isFr ? preset.labelFr : preset.labelEn}
                          </div>
                          <div className="font-mono tabular-nums text-[10px] text-zinc-500">
                            {preset.shortLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={busyAction === 'save_agent'}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 rounded-xl transition-colors"
              >
                {busyAction === 'save_agent' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : editingStaffId ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>
                  {editingStaffId
                    ? isFr
                      ? 'Enregistrer les modifications'
                      : 'Save changes'
                    : form.role === 'agent_parking'
                      ? isFr
                        ? 'Enregistrer et affecter au parking'
                        : 'Register & assign to parking'
                      : isFr
                        ? `Créer le compte ${ROLE_LABELS[form.role][lang]}`
                        : `Create ${ROLE_LABELS[form.role][lang]} account`}
                </span>
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Revoking Staff Access */}
      {pendingDeleteStaff && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-zinc-950">
                  {isFr ? 'Révoquer cette habilitation ?' : 'Revoke this access?'}
                </h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  {isFr
                    ? `${pendingDeleteStaff.fullName} (${pendingDeleteStaff.email}) perdra immédiatement son accès au Backoffice (${ROLE_LABELS[pendingDeleteStaff.role][lang]}). Cette action sera consignée dans le journal d’audit.`
                    : `${pendingDeleteStaff.fullName} will immediately lose Backoffice access.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteStaff(null)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800"
              >
                {isFr ? 'Annuler' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void confirmDeleteStaff()}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold text-white"
              >
                {isFr ? 'Confirmer la révocation' : 'Confirm revoke'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Granting SuperAdmin Privilege */}
      {pendingSuperAdminConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-zinc-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-zinc-950 text-lime-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-zinc-950">
                  {isFr
                    ? 'Accorder les privilèges SuperAdmin ?'
                    : 'Grant SuperAdmin privileges?'}
                </h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  {isFr
                    ? `${form.fullName} (${form.email}) disposera d’un contrôle total sur les administrateurs, la suppression de parkings et l’audit.`
                    : `${form.fullName} (${form.email}) will gain full SuperAdmin control.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingSuperAdminConfirm(false)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800"
              >
                {isFr ? 'Annuler' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingSuperAdminConfirm(false);
                  void executeStaffSave();
                }}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-xs font-semibold text-white"
              >
                {isFr ? 'Créer le SuperAdmin' : 'Create SuperAdmin'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Pre-Registered DB Accounts Password & Insertion Modal */}
      {seedModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void executeSeedPreRegistered(e)}
            className="bg-white border border-zinc-200 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-auto text-xs"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-zinc-500">
                  {isFr
                    ? 'Insertion Firestore + création des accès Email/Mot de passe'
                    : 'Firestore insertion + Email/Password provisioning'}
                </div>
                <h3 className="font-display text-base font-bold text-zinc-950">
                  {isFr
                    ? 'Insérer les comptes pré-enregistrés en base'
                    : 'Insert Pre-registered Accounts into DB'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSeedModalOpen(false)}
                className="p-2 rounded-lg hover:bg-zinc-100 text-zinc-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-600">
                {isFr
                  ? 'Laissez vide si le compte existe déjà dans Firebase Auth.'
                  : 'Leave empty if the login already exists in Firebase Auth.'}
              </span>
              <button
                type="button"
                onClick={() => setShowSeedPasswords((v) => !v)}
                className="text-[11px] font-semibold text-zinc-700 hover:text-zinc-950 underline whitespace-nowrap shrink-0"
              >
                {showSeedPasswords
                  ? isFr
                    ? 'Masquer'
                    : 'Hide'
                  : isFr
                    ? 'Afficher'
                    : 'Show'}
              </button>
            </div>

            <div className="space-y-3">
              {missingPreRegisteredPresets.map((preset) => {
                const emailLower = preset.email.toLowerCase();
                return (
                  <div
                    key={emailLower}
                    className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-950 truncate">
                          {preset.fullName}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-600 truncate">
                          {preset.email}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                        {ROLE_LABELS[preset.role][lang]} · {preset.badgeCode}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type={showSeedPasswords ? 'text' : 'password'}
                        value={seedPasswords[emailLower] ?? ''}
                        onChange={(e) =>
                          setSeedPasswords((prev) => ({
                            ...prev,
                            [emailLower]: e.target.value,
                          }))
                        }
                        placeholder={
                          isFr
                            ? 'Mot de passe de connexion (min. 6 car.)'
                            : 'Login password (min. 6 chars)'
                        }
                        autoComplete="new-password"
                        className="flex-1 px-3 py-2 font-mono bg-white border border-zinc-200 rounded-lg text-zinc-950 focus:outline-none focus:border-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setSeedPasswords((prev) => ({
                            ...prev,
                            [emailLower]: generateStrongPassword(12),
                          }))
                        }
                        className="px-2.5 py-2 rounded-lg bg-zinc-200/70 hover:bg-zinc-200 text-[11px] font-semibold text-zinc-800 whitespace-nowrap shrink-0"
                      >
                        {isFr ? 'Générer' : 'Generate'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
              <button
                type="button"
                onClick={() => setSeedModalOpen(false)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800 whitespace-nowrap"
              >
                {isFr ? 'Annuler' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={busyAction === 'seed_staff'}
                className="min-h-[38px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap"
              >
                {busyAction === 'seed_staff' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5" />
                )}
                <span>
                  {isFr ? 'Insérer et activer en base' : 'Insert & activate in DB'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
