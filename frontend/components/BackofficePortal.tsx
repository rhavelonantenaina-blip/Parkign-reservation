import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MailCheck,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AuditLogEntry,
  AuthNotice,
  AuthUserSummary,
  bootstrapBackofficeAccounts,
  BOOTSTRAPPED_SUPERADMIN_EMAILS,
  buildStaffEmailKey,
  ClientUserProfile,
  deleteCloudGarage,
  formatAriary,
  GarageCategory,
  GarageStatus,
  generateStrongBackofficePassword,
  Lang,
  ParkingGarage,
  PRE_REGISTERED_BACKOFFICE_ACCOUNTS,
  recordBackofficeAudit,
  ReservationRecord,
  SaveGarageInput,
  saveGarageRecord,
  seedBaselineGaragesToCloud,
  seedPreRegisteredStaffAccounts,
  slotToLabel,
  StaffAccount,
  StaffRole,
  updateBackofficeReservationStatus,
} from '@backend';
import { AgentInsertionDashboard } from './AgentInsertionDashboard';
import { AgentParkingDashboard } from './AgentParkingDashboard';
import { BackofficeOverview } from './BackofficeOverview';
import { BackofficeGeminiWidget } from './BackofficeGeminiWidget';
import { ClientAccountsView } from './ClientAccountsView';

type BackofficeTab =
  | 'overview'
  | 'agent_desk'
  | 'agents'
  | 'clients'
  | 'garages'
  | 'reservations'
  | 'security';

interface BackofficePortalProps {
  lang: Lang;
  authReady: boolean;
  user: AuthUserSummary | null;
  signingIn: boolean;
  authNotice: AuthNotice | null;
  backofficeInitialized: boolean | null;
  backofficeClaimedBy?: string | null;
  staffLoading: boolean;
  staffRole: StaffRole | null;
  staffAccount: StaffAccount | null;
  needsEmailVerification: boolean;
  staffError: string | null;
  allGarages: ParkingGarage[];
  cloudGarages: ParkingGarage[];
  staffAccounts: StaffAccount[];
  clientProfiles: ClientUserProfile[];
  clientProfilesLoading: boolean;
  clientProfilesError: string | null;
  allReservations: ReservationRecord[];
  auditLogs: AuditLogEntry[];
  onSignInGoogle: () => Promise<AuthNotice | null>;
  onSignInEmail: (params: {
    email: string;
    password: string;
  }) => Promise<{ ok: true } | { ok: false; notice: AuthNotice }>;
  onSendPasswordReset: (
    email: string,
  ) => Promise<{ ok: true } | { ok: false; notice: AuthNotice }>;
  onRefreshVerification: () => Promise<void>;
  onResendVerification: () => Promise<{ ok: true } | { ok: false; message: string }>;
  onBackofficeBootstrapped: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onDismissNotice: () => void;
  onExitBackoffice: () => void;
}

const IDLE_TIMEOUT_MS = 15 * 60_000;
const IDLE_WARNING_MS = 14 * 60_000;

function sanitizeCsvCell(value: string): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function formatAuditTimestamp(createdAt: unknown): string {
  if (!createdAt || typeof createdAt !== 'object') return 'À l’instant';
  const maybeTs = createdAt as { toDate?: () => Date; seconds?: number };
  const date =
    typeof maybeTs.toDate === 'function'
      ? maybeTs.toDate()
      : typeof maybeTs.seconds === 'number'
        ? new Date(maybeTs.seconds * 1000)
        : null;
  if (!date || Number.isNaN(date.getTime())) return 'À l’instant';
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getBackofficeNewTabUrl(): string {
  if (typeof window === 'undefined') return '#/backoffice';
  try {
    const url = new URL(window.location.href);
    if (!url.pathname.endsWith('/backoffice') && !url.hash.includes('backoffice')) {
      url.hash = '#/backoffice';
    }
    return url.toString();
  } catch {
    return window.location.href;
  }
}

const DISTRICT_COORDS: Array<{
  label: string;
  city: string;
  lat: number;
  lng: number;
}> = [
  { label: 'Analakely', city: 'Antananarivo 101', lat: -18.9082, lng: 47.5236 },
  { label: 'Behoririka', city: 'Antananarivo 101', lat: -18.9008, lng: 47.5262 },
  { label: 'Ivandry', city: 'Antananarivo 101', lat: -18.8756, lng: 47.5239 },
  { label: 'Andraharo', city: 'Antananarivo 101', lat: -18.8819, lng: 47.5089 },
  { label: 'Ampefiloha', city: 'Antananarivo 101', lat: -18.9125, lng: 47.5152 },
  { label: 'Ivato Aéroport', city: 'Ivato 105', lat: -18.7969, lng: 47.4788 },
];

const EMPTY_GARAGE_FORM: SaveGarageInput = {
  name: '',
  city: 'Antananarivo 101',
  address: '',
  category: 'garage',
  latitude: -18.9008,
  longitude: 47.5262,
  hourlyRate: 3000,
  evChargers: true,
  covered: true,
  hours: '06:00 – 22:00',
  descriptionFr: '',
  descriptionEn: '',
  status: 'active',
};

const ROLE_LABELS: Record<StaffRole, { fr: string; en: string }> = {
  superadmin: { fr: 'SuperAdmin', en: 'SuperAdmin' },
  admin: { fr: 'Administrateur', en: 'Admin' },
  agent_parking: { fr: 'Agent Parking', en: 'Parking Agent' },
};

export function BackofficePortal({
  lang,
  authReady,
  user,
  signingIn,
  authNotice,
  backofficeInitialized,
  backofficeClaimedBy = null,
  staffLoading,
  staffRole,
  staffAccount,
  needsEmailVerification,
  staffError,
  allGarages,
  cloudGarages,
  staffAccounts,
  clientProfiles,
  clientProfilesLoading,
  clientProfilesError,
  allReservations,
  auditLogs,
  onSignInGoogle,
  onSignInEmail,
  onSendPasswordReset,
  onRefreshVerification,
  onResendVerification,
  onBackofficeBootstrapped,
  onSignOut,
  onDismissNotice,
  onExitBackoffice,
}: BackofficePortalProps) {
  const isFr = lang === 'fr';
  const isSuperAdmin = staffRole === 'superadmin';
  const canManage = staffRole === 'superadmin' || staffRole === 'admin';

  const [activeTab, setActiveTab] = useState<BackofficeTab>('agents');
  const didApplyLandingTabRef = useRef(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [preselectedGarageId, setPreselectedGarageId] = useState<string | null>(null);
  const [garageStatusFilter, setGarageStatusFilter] = useState<'all' | GarageStatus>('all');
  const [garageCategoryFilter, setGarageCategoryFilter] = useState<'all' | GarageCategory>('all');
  const [resStatusFilter, setResStatusFilter] = useState<
    'all' | 'active' | 'completed' | 'cancelled'
  >('all');
  const [resGarageFilter, setResGarageFilter] = useState<string>('all');

  const [garageModalOpen, setGarageModalOpen] = useState(false);
  const [editingGarageId, setEditingGarageId] = useState<string | null>(null);
  const [garageForm, setGarageForm] = useState<SaveGarageInput>(EMPTY_GARAGE_FORM);
  const [pendingDeleteGarage, setPendingDeleteGarage] = useState<ParkingGarage | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Backoffice Simple Email/Password Auth + First-Run Setup State
  const [authViewMode, setAuthViewMode] = useState<'login' | 'bootstrap'>('login');
  const didAutoSelectBootstrapRef = useRef(false);
  const loginPasswordRef = useRef<HTMLInputElement | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);

  const [superName, setSuperName] = useState('Direction SuperAdmin ParkGrid');
  const [superEmail, setSuperEmail] = useState('');
  const [superPassword, setSuperPassword] = useState('');
  const [includeOtherPreRegistered, setIncludeOtherPreRegistered] = useState(true);
  const [bootstrapSubmitting, setBootstrapSubmitting] = useState(false);

  const [localAuthFeedback, setLocalAuthFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
    showNewTabHint?: boolean;
  } | null>(null);
  const [showInsertCtaFromLoginError, setShowInsertCtaFromLoginError] = useState(false);
  const [failedLoginCount, setFailedLoginCount] = useState(0);
  const [lockoutUntilMs, setLockoutUntilMs] = useState<number>(0);
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState(0);

  // Inactivity timeout state
  const lastActivityRef = useRef<number>(Date.now());
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (backofficeInitialized === true) {
      setAuthViewMode('login');
      didAutoSelectBootstrapRef.current = false;
    } else if (backofficeInitialized === false && !didAutoSelectBootstrapRef.current) {
      didAutoSelectBootstrapRef.current = true;
      setAuthViewMode('bootstrap');
    }
  }, [backofficeInitialized]);

  useEffect(() => {
    const emailLower = user?.email?.trim().toLowerCase();
    if (!emailLower || staffRole) return;
    const matchedPreset = PRE_REGISTERED_BACKOFFICE_ACCOUNTS.find(
      (p) => p.email.toLowerCase() === emailLower,
    );
    setSuperEmail((prev) => prev || emailLower);
    setLoginEmail((prev) => prev || emailLower);
    if (matchedPreset?.role === 'superadmin') {
      setSuperName(matchedPreset.fullName);
    } else if (user?.displayName) {
      setSuperName(user.displayName);
    }
  }, [user?.email, user?.displayName, staffRole]);

  useEffect(() => {
    if (!staffRole) {
      didApplyLandingTabRef.current = false;
      return;
    }
    if (!didApplyLandingTabRef.current) {
      didApplyLandingTabRef.current = true;
      if (staffRole === 'superadmin') {
        setActiveTab('overview');
      } else if (staffRole === 'agent_parking') {
        setActiveTab('agent_desk');
      }
      return;
    }
    if (
      staffRole === 'agent_parking' &&
      activeTab !== 'agent_desk' &&
      activeTab !== 'reservations'
    ) {
      setActiveTab('agent_desk');
    } else if (staffRole !== 'superadmin' && activeTab === 'clients') {
      setActiveTab('overview');
    }
  }, [staffRole, activeTab]);

  useEffect(() => {
    if (staffRole === 'agent_parking' && staffAccount?.assignedGarageId) {
      setResGarageFilter(staffAccount.assignedGarageId);
    }
  }, [staffRole, staffAccount?.assignedGarageId]);

  useEffect(() => {
    if (lockoutUntilMs <= Date.now()) {
      setLockoutSecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.ceil((lockoutUntilMs - Date.now()) / 1000);
      if (rem <= 0) {
        setLockoutSecondsLeft(0);
        setLockoutUntilMs(0);
        setFailedLoginCount(0);
      } else {
        setLockoutSecondsLeft(rem);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lockoutUntilMs]);

  useEffect(() => {
    if (!user || !staffRole) {
      setIdleSecondsLeft(null);
      return;
    }
    lastActivityRef.current = Date.now();
    const markActive = () => {
      lastActivityRef.current = Date.now();
      setIdleSecondsLeft((prev) => (prev !== null ? null : prev));
    };
    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'mousedown',
      'touchstart',
      'scroll',
    ];
    for (const ev of events) {
      window.addEventListener(ev, markActive, { passive: true });
    }

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= IDLE_TIMEOUT_MS) {
        window.clearInterval(timer);
        void recordBackofficeAudit({
          actor: user,
          actorRole: staffRole,
          action: 'session_idle_timeout',
          targetType: 'session',
          targetId: user.uid,
          details: 'Session Backoffice verrouillée automatiquement après 15 min d’inactivité.',
        });
        void onSignOut();
      } else if (elapsed >= IDLE_WARNING_MS) {
        setIdleSecondsLeft(Math.max(1, Math.ceil((IDLE_TIMEOUT_MS - elapsed) / 1000)));
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      for (const ev of events) {
        window.removeEventListener(ev, markActive);
      }
    };
  }, [user, staffRole, onSignOut]);

  const cloudGarageIds = useMemo(
    () => cloudGarages.map((g) => g.id),
    [cloudGarages],
  );
  const unseededBaselineCount = useMemo(
    () =>
      allGarages.filter(
        (g) => !g.createdByUid && !cloudGarageIds.includes(g.id),
      ).length,
    [allGarages, cloudGarageIds],
  );

  const agentCountsByGarage = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of staffAccounts) {
      if (s.status !== 'active' || s.role !== 'agent_parking' || !s.assignedGarageId) {
        continue;
      }
      map.set(s.assignedGarageId, (map.get(s.assignedGarageId) ?? 0) + 1);
    }
    return map;
  }, [staffAccounts]);

  const coveredCount = useMemo(
    () => allGarages.filter((g) => (agentCountsByGarage.get(g.id) ?? 0) > 0).length,
    [allGarages, agentCountsByGarage],
  );
  const coveragePct =
    allGarages.length > 0 ? Math.round((coveredCount / allGarages.length) * 100) : 0;

  const pureClientCount = useMemo(() => {
    const staffEmailSet = new Set<string>([
      ...BOOTSTRAPPED_SUPERADMIN_EMAILS.map((e) => e.toLowerCase()),
      ...staffAccounts.map((s) => s.email.toLowerCase()),
    ]);
    return clientProfiles.filter(
      (c) => !c.email || !staffEmailSet.has(c.email.toLowerCase()),
    ).length;
  }, [clientProfiles, staffAccounts]);

  const filteredGarages = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return allGarages.filter((g) => {
      if (
        garageStatusFilter !== 'all' &&
        (g.status ?? 'active') !== garageStatusFilter
      ) {
        return false;
      }
      if (garageCategoryFilter !== 'all' && g.category !== garageCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.address.toLowerCase().includes(q) ||
        g.city.toLowerCase().includes(q)
      );
    });
  }, [allGarages, globalSearch, garageStatusFilter, garageCategoryFilter]);

  const assignedAgentGarageId =
    staffRole === 'agent_parking' ? staffAccount?.assignedGarageId || '' : '';

  const assignedGarage = useMemo(() => {
    if (!staffAccount?.assignedGarageId) return null;
    return allGarages.find((g) => g.id === staffAccount.assignedGarageId) || null;
  }, [allGarages, staffAccount?.assignedGarageId]);

  const filteredReservations = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return allReservations.filter((r) => {
      if (assignedAgentGarageId && r.garageId !== assignedAgentGarageId) return false;
      if (resStatusFilter !== 'all' && r.status !== resStatusFilter) return false;
      if (resGarageFilter !== 'all' && r.garageId !== resGarageFilter) return false;
      if (!q) return true;
      return (
        r.confirmationCode.toLowerCase().includes(q) ||
        r.garageName.toLowerCase().includes(q) ||
        r.paymentSummary.cardholderName.toLowerCase().includes(q) ||
        r.paymentSummary.receiptEmail.toLowerCase().includes(q)
      );
    });
  }, [
    allReservations,
    assignedAgentGarageId,
    globalSearch,
    resStatusFilter,
    resGarageFilter,
  ]);

  const garageMetrics = useMemo(() => {
    const active = allGarages.filter((g) => (g.status ?? 'active') === 'active').length;
    const maintenance = allGarages.length - active;
    const avgRate =
      allGarages.length > 0
        ? Math.round(
            allGarages.reduce((acc, g) => acc + g.hourlyRate, 0) / allGarages.length,
          )
        : 0;
    return { total: allGarages.length, active, maintenance, avgRate };
  }, [allGarages]);

  const reservationMetrics = useMemo(() => {
    const active = filteredReservations.filter((r) => r.status === 'active').length;
    const completed = filteredReservations.filter((r) => r.status === 'completed').length;
    const cancelled = filteredReservations.filter((r) => r.status === 'cancelled').length;
    const revenue = filteredReservations
      .filter((r) => r.status !== 'cancelled')
      .reduce((sum, r) => sum + r.totalAmount, 0);
    return { active, completed, cancelled, revenue };
  }, [filteredReservations]);

  const handleAssignAgentToGarage = (garageId: string) => {
    setPreselectedGarageId(garageId);
    setActiveTab('agents');
  };

  const openCreateGarage = () => {
    setEditingGarageId(null);
    setGarageForm(EMPTY_GARAGE_FORM);
    setFeedback(null);
    setGarageModalOpen(true);
  };

  const openEditGarage = (g: ParkingGarage) => {
    setEditingGarageId(g.id);
    setGarageForm({
      id: g.id,
      name: g.name,
      city: g.city,
      address: g.address,
      category: g.category,
      latitude: g.latitude,
      longitude: g.longitude,
      hourlyRate: g.hourlyRate,
      evChargers: g.evChargers,
      covered: g.covered,
      hours: g.hours,
      descriptionFr: g.descriptionFr,
      descriptionEn: g.descriptionEn,
      status: g.status ?? 'active',
    });
    setFeedback(null);
    setGarageModalOpen(true);
  };

  const handleSubmitGarage = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !staffRole) return;
    setBusyAction('save_garage');
    setFeedback(null);
    try {
      const isCloudDoc = Boolean(
        editingGarageId && cloudGarageIds.includes(editingGarageId),
      );
      const saved = await saveGarageRecord({
        actor: user,
        input: editingGarageId ? { ...garageForm, id: editingGarageId } : garageForm,
        isExistingCloudDoc: isCloudDoc,
      });
      await recordBackofficeAudit({
        actor: user,
        actorRole: staffRole,
        action: editingGarageId ? 'garage_updated' : 'garage_created',
        targetType: 'garage',
        targetId: saved.id,
        details: `${saved.name} · ${formatAriary(saved.hourlyRate)}/h (${saved.status ?? 'active'})`,
      });
      setGarageModalOpen(false);
      setFeedback({
        tone: 'success',
        text: isFr
          ? `Parking « ${saved.name} » publié et disponible pour l’affectation d’agents.`
          : `Garage "${saved.name}" saved and available for agent assignment.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleGarageStatus = async (g: ParkingGarage) => {
    if (!user || !staffRole) return;
    const nextStatus: GarageStatus =
      (g.status ?? 'active') === 'active' ? 'maintenance' : 'active';
    setBusyAction(`toggle_garage_${g.id}`);
    setFeedback(null);
    try {
      await saveGarageRecord({
        actor: user,
        input: {
          id: g.id,
          name: g.name,
          city: g.city,
          address: g.address,
          category: g.category,
          latitude: g.latitude,
          longitude: g.longitude,
          hourlyRate: g.hourlyRate,
          evChargers: g.evChargers,
          covered: g.covered,
          hours: g.hours,
          descriptionFr: g.descriptionFr,
          descriptionEn: g.descriptionEn,
          status: nextStatus,
        },
        isExistingCloudDoc: cloudGarageIds.includes(g.id),
      });
      await recordBackofficeAudit({
        actor: user,
        actorRole: staffRole,
        action: 'garage_status_toggled',
        targetType: 'garage',
        targetId: g.id,
        details: `${g.name} passé en statut « ${nextStatus} »`,
      });
      setFeedback({
        tone: 'success',
        text:
          nextStatus === 'active'
            ? `${g.name} est maintenant visible sur la carte client.`
            : `${g.name} passé en maintenance (masqué côté client).`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Impossible de modifier le statut.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteGarageRequest = (g: ParkingGarage) => {
    if (!isSuperAdmin) return;
    if (!cloudGarageIds.includes(g.id)) {
      setFeedback({
        tone: 'error',
        text: isFr
          ? 'Ce site de base est défini localement ; passez-le en maintenance pour le masquer aux clients.'
          : 'Baseline catalog sites cannot be deleted until synced; set to maintenance to hide.',
      });
      return;
    }
    setPendingDeleteGarage(g);
  };

  const confirmDeleteGarage = async () => {
    const g = pendingDeleteGarage;
    if (!g || !isSuperAdmin || !user || !staffRole) return;
    setPendingDeleteGarage(null);
    setBusyAction(`del_garage_${g.id}`);
    setFeedback(null);
    try {
      await deleteCloudGarage(g.id);
      await recordBackofficeAudit({
        actor: user,
        actorRole: staffRole,
        action: 'garage_deleted',
        targetType: 'garage',
        targetId: g.id,
        details: `Parking supprimé de Firestore : ${g.name}`,
      });
      setFeedback({
        tone: 'success',
        text: `Parking « ${g.name} » supprimé de la base cloud.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Suppression refusée.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSeedBaselineGarages = async () => {
    if (!user || !staffRole) return;
    setBusyAction('seed_garages');
    setFeedback(null);
    try {
      const count = await seedBaselineGaragesToCloud(user, cloudGarageIds);
      if (count > 0) {
        await recordBackofficeAudit({
          actor: user,
          actorRole: staffRole,
          action: 'garages_synced',
          targetType: 'garage',
          targetId: 'baseline_catalog',
          details: `${count} site(s) de base synchronisé(s) vers Firestore.`,
        });
      }
      setFeedback({
        tone: 'success',
        text:
          count > 0
            ? `${count} site(s) de base synchronisé(s) vers Firestore.`
            : 'Tous les sites de base sont déjà synchronisés.',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur de synchronisation.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReservationStatus = async (
    r: ReservationRecord,
    nextStatus: 'completed' | 'cancelled',
  ) => {
    setBusyAction(`res_${r.id}`);
    setFeedback(null);
    try {
      await updateBackofficeReservationStatus(
        r,
        nextStatus,
        user && staffRole
          ? {
              uid: user.uid,
              email: user.email || '',
              name:
                staffAccount?.fullName ||
                user.displayName ||
                user.email ||
                'Opérateur',
              role: staffRole,
            }
          : undefined,
      );
      if (user && staffRole) {
        await recordBackofficeAudit({
          actor: user,
          actorRole: staffRole,
          action:
            nextStatus === 'completed'
              ? 'reservation_completed'
              : 'reservation_cancelled',
          targetType: 'reservation',
          targetId: r.confirmationCode,
          details: `${r.confirmationCode} (${r.garageName}) -> ${nextStatus}`,
        });
      }
      setFeedback({
        tone: 'success',
        text:
          nextStatus === 'completed'
            ? `Réservation ${r.confirmationCode} clôturée (place libérée).`
            : `Réservation ${r.confirmationCode} annulée par le backoffice.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Impossible de mettre à jour.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportReservationsCsv = () => {
    const header = [
      'Code',
      'Client',
      'Email',
      'Parking',
      'Date',
      'Places',
      'Montant_MGA',
      'Statut',
      'SMS_T15',
    ];
    const rows = filteredReservations.map((r) => [
      r.confirmationCode,
      r.paymentSummary.cardholderName,
      r.paymentSummary.receiptEmail,
      r.garageName,
      r.reservationDate,
      r.spots.map((s) => `#${s.spotNumber}`).join(' '),
      String(r.totalAmount),
      r.status,
      r.smsReminder?.enabled ? `${r.smsReminder.status}:${r.smsReminder.phoneNumber}` : 'off',
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parkgrid-reservations-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    if (user && staffRole) {
      void recordBackofficeAudit({
        actor: user,
        actorRole: staffRole,
        action: 'reservations_csv_export',
        targetType: 'reservation',
        targetId: 'csv_export',
        details: `Export CSV sécurisé (${filteredReservations.length} ligne(s)).`,
      });
    }
  };

  const handleManualLockSession = async () => {
    if (user && staffRole) {
      await recordBackofficeAudit({
        actor: user,
        actorRole: staffRole,
        action: 'session_locked',
        targetType: 'session',
        targetId: user.uid,
        details: 'Verrouillage manuel de session Backoffice.',
      });
    }
    await onSignOut();
  };

  const openInsertModeWithPreset = (
    preset?: (typeof PRE_REGISTERED_BACKOFFICE_ACCOUNTS)[number],
  ) => {
    setAuthViewMode('bootstrap');
    setLocalAuthFeedback(null);
    setShowInsertCtaFromLoginError(false);

    const targetEmail = (preset?.email || loginEmail).trim().toLowerCase();
    const targetPass = loginPassword;
    if (!targetEmail) return;

    const matchingPreset = PRE_REGISTERED_BACKOFFICE_ACCOUNTS.find(
      (p) => p.email.toLowerCase() === targetEmail,
    );
    if (matchingPreset?.role === 'superadmin') {
      setSuperEmail(matchingPreset.email);
      setSuperName(matchingPreset.fullName);
    } else if (preset?.role === 'superadmin' || targetEmail !== 'admin.tana@parkgrid.mg') {
      setSuperEmail(targetEmail);
      if (preset?.fullName) setSuperName(preset.fullName);
    }
    if (targetPass) {
      setSuperPassword(targetPass);
    }
    setIncludeOtherPreRegistered(true);
  };

  const handleBackofficeGoogleLogin = async () => {
    setLocalAuthFeedback(null);
    setShowInsertCtaFromLoginError(false);
    const notice = await onSignInGoogle();
    if (notice) {
      setLocalAuthFeedback({
        tone: notice.tone === 'amber' ? 'error' : 'error',
        text: notice.message,
        showNewTabHint:
          notice.showNewTabHint ||
          (typeof window !== 'undefined' && window.self !== window.top),
      });
    }
  };

  const handleBackofficeEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (lockoutSecondsLeft > 0) return;
    setLocalAuthFeedback(null);
    setShowInsertCtaFromLoginError(false);
    const res = await onSignInEmail({
      email: loginEmail,
      password: loginPassword,
    });
    if (res.ok === false) {
      const nextFails = failedLoginCount + 1;
      setFailedLoginCount(nextFails);
      if (nextFails >= 5) {
        setLockoutUntilMs(Date.now() + 60_000);
        setLocalAuthFeedback({
          tone: 'error',
          text: isFr
            ? 'Sécurité Backoffice : 5 échecs consécutifs. Connexion bloquée pendant 60 secondes.'
            : 'Backoffice Security: 5 failed attempts. Locked for 60 seconds.',
        });
        return;
      }
      if (backofficeInitialized === false) {
        setShowInsertCtaFromLoginError(true);
      }
      setLocalAuthFeedback({ tone: 'error', text: res.notice.message });
    } else {
      setFailedLoginCount(0);
      setLockoutUntilMs(0);
    }
  };

  const runBootstrapWithAccount = async (params: {
    email: string;
    fullName: string;
    password: string;
  }) => {
    setLocalAuthFeedback(null);
    setShowInsertCtaFromLoginError(false);
    setBootstrapSubmitting(true);

    const cleanSuperEmail = params.email.trim().toLowerCase();
    const remainingPresets = includeOtherPreRegistered
      ? PRE_REGISTERED_BACKOFFICE_ACCOUNTS.filter(
          (p) => p.email.toLowerCase() !== cleanSuperEmail,
        )
      : [];

    try {
      const result = await bootstrapBackofficeAccounts({
        lang,
        superAdmin: {
          fullName: params.fullName,
          email: params.email,
          password: params.password,
        },
        additionalStaff: remainingPresets.map((p) => ({
          fullName: p.fullName,
          email: p.email,
          password: generateStrongBackofficePassword(),
          role: p.role === 'superadmin' ? 'superadmin' : 'admin',
          badgeCode: p.badgeCode,
        })),
      });

      if (result.provisionedCredentials.length > 0) {
        const credsSummary = result.provisionedCredentials
          .map((c) => `${c.email} (${c.password})`)
          .join(' · ');
        setFeedback({
          tone: 'success',
          text: isFr
            ? `Backoffice ouvert. Comptes enregistrés en base : ${credsSummary}`
            : `Backoffice unlocked. Registered logins: ${credsSummary}`,
        });
      }
      await onBackofficeBootstrapped();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isFr
            ? 'Impossible d’enregistrer le compte en base.'
            : 'Failed to register Backoffice account.';
      setLocalAuthFeedback({
        tone: 'error',
        text: msg,
      });
      if (
        msg.includes('déjà été créés') ||
        msg.includes('already exist') ||
        msg.includes('existe déjà en base')
      ) {
        await onBackofficeBootstrapped().catch(() => {});
      }
    } finally {
      setBootstrapSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runBootstrapWithAccount({
      email: superEmail,
      fullName: superName,
      password: superPassword,
    });
  };

  const handleBackofficePasswordReset = async (targetEmail = loginEmail) => {
    setLocalAuthFeedback(null);
    setShowInsertCtaFromLoginError(false);
    const res = await onSendPasswordReset(targetEmail);
    if (res.ok === false) {
      setLocalAuthFeedback({ tone: 'error', text: res.notice.message });
    } else {
      setLocalAuthFeedback({
        tone: 'success',
        text: isFr
          ? `Lien envoyé à ${targetEmail.trim().toLowerCase()} pour définir ou réinitialiser le mot de passe.`
          : `Link sent to ${targetEmail.trim().toLowerCase()} to set or reset the password.`,
      });
    }
  };

  const handleSyncPreRegisteredFromSecurity = async () => {
    if (!user || !staffRole || !isSuperAdmin) return;
    setBusyAction('seed_staff_sec');
    try {
      const { insertedCount } = await seedPreRegisteredStaffAccounts(
        user,
        staffAccounts.map((s) => s.id),
      );
      if (insertedCount > 0) {
        await recordBackofficeAudit({
          actor: user,
          actorRole: staffRole,
          action: 'staff_preseeded',
          targetType: 'staff',
          targetId: 'pre_registered_batch',
          details: `${insertedCount} compte(s) pré-enregistré(s) synchronisé(s) depuis l’onglet Sécurité.`,
        });
      }
      setFeedback({
        tone: 'success',
        text:
          insertedCount > 0
            ? isFr
              ? `${insertedCount} compte(s) pré-enregistré(s) inséré(s) dans la base de données.`
              : `${insertedCount} pre-registered account(s) synced.`
            : isFr
              ? 'Tous les comptes pré-enregistrés sont déjà synchronisés.'
              : 'All pre-registered accounts are already synced.',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur de synchronisation.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // --- Security Gate Screens (Isolated from Client UI) ---
  if (
    !bootstrapSubmitting &&
    (!authReady || (user && staffLoading) || (!staffRole && backofficeInitialized === null))
  ) {
    return (
      <div className="min-h-screen bg-[#f4f5f7] text-zinc-900 flex flex-col items-center justify-center p-6">
        <div className="bg-white border border-zinc-200 rounded-2xl p-8 max-w-md w-full text-center space-y-4">
          <Loader2 className="w-7 h-7 animate-spin text-zinc-950 mx-auto" />
          <div className="font-display text-lg font-bold">
            {isFr
              ? 'Vérification des habilitations Backoffice…'
              : 'Verifying Backoffice permissions…'}
          </div>
          <p className="text-xs text-zinc-500">
            {isFr
              ? 'Contrôle d’accès RBAC isolé du portail conducteur.'
              : 'Isolated RBAC gate separate from driver storefront.'}
          </p>
        </div>
      </div>
    );
  }

  if (!bootstrapSubmitting && user && !staffRole && needsEmailVerification) {
    const canInstantGoogleAccess = Boolean(
      user.email && BOOTSTRAPPED_SUPERADMIN_EMAILS.includes(user.email.trim().toLowerCase()),
    );
    return (
      <div className="min-h-screen bg-[#f4f5f7] text-zinc-900 flex items-center justify-center p-6">
        <div className="bg-white border border-zinc-200 rounded-2xl p-7 sm:p-8 max-w-md w-full space-y-5 shadow-xs">
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center border border-amber-200">
            <MailCheck className="w-5 h-5" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-zinc-950">
              {isFr
                ? 'Vérification e-mail requise pour le Backoffice'
                : 'Email verification required'}
            </h1>
            <p className="text-xs text-zinc-600 leading-relaxed">
              {isFr
                ? `Votre adresse (${user.email}) n’est pas encore vérifiée. Confirmez le lien reçu par e-mail ou utilisez Google pour un accès immédiat.`
                : `Your email (${user.email}) is not verified yet. Confirm the verification link or sign in with Google for immediate access.`}
            </p>
          </div>
          {(localAuthFeedback || authNotice) && (
            <div
              className={`rounded-xl p-3 text-xs border space-y-2 ${
                localAuthFeedback?.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <p>{localAuthFeedback?.text || authNotice?.message}</p>
              {(localAuthFeedback?.showNewTabHint || authNotice?.showNewTabHint) &&
                typeof window !== 'undefined' && (
                  <a
                    href={getBackofficeNewTabUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 text-[11px] font-semibold transition-colors"
                  >
                    <span>
                      {isFr
                        ? 'Ouvrir le Backoffice dans un nouvel onglet'
                        : 'Open Backoffice in a new tab'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
            </div>
          )}
          <div className="space-y-2">
            {canInstantGoogleAccess && (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleBackofficeGoogleLogin()}
                className="w-full min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4 text-lime-300" />
                <span>
                  {isFr
                    ? 'Accès immédiat avec Google (SuperAdmin)'
                    : 'Instant Google Sign-In (SuperAdmin)'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void onRefreshVerification()}
              className={`w-full min-h-[42px] px-4 py-2 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                canInstantGoogleAccess
                  ? 'text-zinc-900 bg-zinc-100 hover:bg-zinc-200'
                  : 'text-white bg-zinc-950 hover:bg-zinc-800'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>
                {isFr
                  ? 'J’ai vérifié mon e-mail — Actualiser'
                  : 'I verified my email — Refresh'}
              </span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await onResendVerification();
                setLocalAuthFeedback({
                  tone: res.ok ? 'success' : 'error',
                  text: res.ok
                    ? isFr
                      ? 'E-mail de vérification renvoyé.'
                      : 'Verification email resent.'
                    : res.message,
                });
              }}
              className="w-full min-h-[40px] px-4 py-2 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-xl whitespace-nowrap"
            >
              {isFr ? 'Renvoyer le lien de vérification' : 'Resend verification email'}
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full min-h-[38px] px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-900 whitespace-nowrap"
            >
              {isFr ? 'Changer de compte' : 'Switch account'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user || !staffRole) {
    const showBootstrapTab = backofficeInitialized === false;
    const isBootstrapActive = showBootstrapTab && authViewMode === 'bootstrap';
    const activeFeedbackText = localAuthFeedback?.text || authNotice?.message || staffError;
    const showNewTabHint = Boolean(
      localAuthFeedback?.showNewTabHint || authNotice?.showNewTabHint,
    );

    return (
      <div className="min-h-screen bg-[#f4f5f7] text-zinc-900 flex flex-col justify-between p-6">
        <div className="max-w-5xl w-full mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 font-display font-bold text-zinc-950">
            <span className="w-8 h-8 rounded-lg bg-zinc-950 text-white font-mono text-sm flex items-center justify-center">
              P
            </span>
            <span>ParkGrid Backoffice</span>
          </div>
          <button
            type="button"
            onClick={onExitBackoffice}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-950 px-3.5 py-2 rounded-lg bg-white border border-zinc-200 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isFr ? 'Retour au portail client' : 'Back to client portal'}</span>
          </button>
        </div>

        <div className="max-w-md w-full mx-auto bg-white border border-zinc-200 rounded-2xl p-6 sm:p-7 space-y-5 shadow-xs my-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>

            {showBootstrapTab && (
              <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAuthViewMode('login');
                    setLocalAuthFeedback(null);
                    setShowInsertCtaFromLoginError(false);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    authViewMode === 'login'
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  {isFr ? 'Vérifier un compte' : 'Verify Account'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthViewMode('bootstrap');
                    setLocalAuthFeedback(null);
                    setShowInsertCtaFromLoginError(false);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    authViewMode === 'bootstrap'
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  {isFr ? 'Insérer en base' : 'Insert in DB'}
                </button>
              </div>
            )}
          </div>

          {user && !staffRole && (
            <div className="rounded-xl p-3.5 text-xs bg-zinc-50 border border-zinc-200 text-zinc-700 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-zinc-900">
                    {isFr ? 'Session active : ' : 'Active session: '}
                  </span>
                  <span className="font-mono">{user.email}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="shrink-0 text-[11px] font-semibold text-zinc-700 hover:text-zinc-950 underline whitespace-nowrap"
                >
                  {isFr ? 'Déconnecter' : 'Sign out'}
                </button>
              </div>
              {backofficeInitialized === false && user.email && !user.isAnonymous ? (
                <button
                  type="button"
                  disabled={bootstrapSubmitting}
                  onClick={() =>
                    void runBootstrapWithAccount({
                      email: user.email || '',
                      fullName: user.displayName || superName,
                      password: '',
                    })
                  }
                  className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-[11px] font-semibold disabled:opacity-60 transition-colors"
                >
                  {bootstrapSubmitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Database className="w-3.5 h-3.5 text-lime-300" />
                  )}
                  <span>
                    {isFr
                      ? `Enregistrer ${user.email} en base et ouvrir →`
                      : `Save ${user.email} to DB & Open →`}
                  </span>
                </button>
              ) : (
                <div className="text-[11px] text-amber-800 leading-relaxed">
                  {isFr
                    ? 'Ce compte ne correspond à aucun accès actif dans la base de données du Backoffice. Saisissez un autre compte ci-dessous.'
                    : 'This account does not match an active Backoffice record in the database. Enter another account below.'}
                  {backofficeClaimedBy && (
                    <span className="block text-zinc-500 mt-0.5">
                      {isFr ? 'SuperAdmin principal : ' : 'Primary SuperAdmin: '}
                      <span className="font-mono text-zinc-800">{backofficeClaimedBy}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-zinc-950">
              {isBootstrapActive
                ? isFr
                  ? 'Insérer votre compte Backoffice'
                  : 'Register Backoffice Account'
                : isFr
                  ? 'Accès manuel Backoffice'
                  : 'Manual Backoffice Access'}
            </h1>
            <p className="text-xs text-zinc-600 leading-relaxed">
              {isBootstrapActive
                ? isFr
                  ? 'Saisissez manuellement le compte fondateur : il est enregistré en base et ouvre le Backoffice immédiatement.'
                  : 'Enter your founding account manually: it is saved in the database and opens the Backoffice right away.'
                : isFr
                  ? 'Saisissez manuellement votre e-mail et mot de passe : s’ils correspondent à un compte actif en base, le Backoffice s’ouvre directement.'
                  : 'Enter your email and password manually: if it matches an active database account, the Backoffice opens directly.'}
            </p>
          </div>

          {activeFeedbackText && (
            <div
              className={`rounded-xl p-3.5 text-xs space-y-2.5 border ${
                localAuthFeedback?.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="leading-relaxed">{activeFeedbackText}</span>
                <button
                  type="button"
                  onClick={() => {
                    setLocalAuthFeedback(null);
                    setShowInsertCtaFromLoginError(false);
                    onDismissNotice();
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {showNewTabHint && typeof window !== 'undefined' && (
                <div>
                  <a
                    href={getBackofficeNewTabUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 text-[11px] font-semibold transition-colors"
                  >
                    <span>
                      {isFr
                        ? 'Ouvrir le Backoffice dans un nouvel onglet'
                        : 'Open Backoffice in a new tab'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {isBootstrapActive &&
                (activeFeedbackText.includes('existe déjà dans Firebase Auth') ||
                  activeFeedbackText.includes('already exists in Firebase Auth')) && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => void handleBackofficePasswordReset(superEmail)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-zinc-950 hover:bg-zinc-50 text-[11px] font-semibold whitespace-nowrap"
                    >
                      {isFr
                        ? 'Définir le mot de passe par e-mail'
                        : 'Set password via email'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSuperEmail('direction@parkgrid.mg');
                        setSuperName('Direction SuperAdmin ParkGrid');
                        setLocalAuthFeedback(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 text-[11px] font-semibold whitespace-nowrap"
                    >
                      {isFr
                        ? 'Utiliser direction@parkgrid.mg →'
                        : 'Use direction@parkgrid.mg →'}
                    </button>
                  </div>
                )}

              {showInsertCtaFromLoginError && backofficeInitialized === false && (
                <button
                  type="button"
                  onClick={() => openInsertModeWithPreset()}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-950 underline hover:text-zinc-700 whitespace-nowrap"
                >
                  {isFr
                    ? 'Insérer ce compte en base et ouvrir →'
                    : 'Insert this account in DB & open →'}
                </button>
              )}
            </div>
          )}

          {isBootstrapActive ? (
            <form onSubmit={(e) => void handleBootstrapSubmit(e)} className="space-y-3.5 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Nom complet' : 'Full name'}
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={superName}
                  onChange={(e) => setSuperName(e.target.value)}
                  placeholder="Direction ParkGrid"
                  className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Adresse e-mail du compte *' : 'Account email *'}
                </span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={superEmail}
                  onChange={(e) => setSuperEmail(e.target.value)}
                  placeholder="direction@parkgrid.mg"
                  className="w-full px-3.5 py-2.5 font-mono bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Mot de passe (min. 6 car.) *' : 'Password (min. 6 chars) *'}
                  </span>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleBackofficePasswordReset(superEmail)}
                      className="text-[11px] font-medium text-zinc-500 hover:text-zinc-950 underline whitespace-nowrap"
                    >
                      {isFr ? 'Définir par e-mail' : 'Email link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSuperPassword(generateStrongBackofficePassword());
                        setShowAuthPassword(true);
                      }}
                      className="text-[11px] font-semibold text-zinc-700 hover:text-zinc-950 underline whitespace-nowrap"
                    >
                      {isFr ? 'Générer' : 'Generate'}
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <input
                    type={showAuthPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={superPassword}
                    onChange={(e) => setSuperPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-3.5 pr-10 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAuthPassword((v) => !v)}
                    aria-label={isFr ? 'Afficher/masquer' : 'Toggle password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800"
                  >
                    {showAuthPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer text-[11px] text-zinc-600">
                <input
                  type="checkbox"
                  checked={includeOtherPreRegistered}
                  onChange={(e) => setIncludeOtherPreRegistered(e.target.checked)}
                  className="accent-zinc-950 mt-0.5 shrink-0"
                />
                <span>
                  {isFr
                    ? 'Insérer aussi automatiquement les comptes SuperAdmin / Admin par défaut en base'
                    : 'Also insert default SuperAdmin / Admin accounts into database'}
                </span>
              </label>

              <button
                type="submit"
                disabled={bootstrapSubmitting || signingIn}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap"
              >
                {bootstrapSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>
                  {isFr
                    ? 'Insérer en base et ouvrir le Backoffice'
                    : 'Insert in DB & Open Backoffice'}
                </span>
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              {backofficeInitialized === false && (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <span className="text-zinc-700">
                    {isFr
                      ? 'Base non initialisée ?'
                      : 'Database not initialized?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openInsertModeWithPreset()}
                    className="text-[11px] font-bold text-zinc-950 underline hover:text-zinc-700 whitespace-nowrap shrink-0"
                  >
                    {isFr ? 'Insérer un compte →' : 'Insert account →'}
                  </button>
                </div>
              )}

              <form onSubmit={(e) => void handleBackofficeEmailLogin(e)} className="space-y-3.5 text-xs">
                <label className="block space-y-1">
                  <span className="font-semibold text-zinc-700">
                    {isFr ? 'Adresse e-mail Backoffice *' : 'Backoffice Email *'}
                  </span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="direction@parkgrid.mg"
                    className="w-full px-3.5 py-2.5 font-mono bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                  />
                </label>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-700">
                      {isFr ? 'Mot de passe *' : 'Password *'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleBackofficePasswordReset()}
                      className="text-[11px] font-semibold text-zinc-600 hover:text-zinc-950 hover:underline whitespace-nowrap"
                    >
                      {isFr ? 'Mot de passe oublié ?' : 'Forgot password?'}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      ref={loginPasswordRef}
                      type={showAuthPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-3.5 pr-10 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPassword((v) => !v)}
                      aria-label={isFr ? 'Afficher/masquer' : 'Toggle password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800"
                    >
                      {showAuthPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn || lockoutSecondsLeft > 0}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap"
                >
                  {signingIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>
                    {lockoutSecondsLeft > 0
                      ? isFr
                        ? `Bloqué (${lockoutSecondsLeft}s)`
                        : `Locked (${lockoutSecondsLeft}s)`
                      : isFr
                        ? 'Vérifier en base et ouvrir'
                        : 'Verify in DB & Open'}
                  </span>
                </button>
              </form>
            </div>
          )}

          <div className="pt-2 border-t border-zinc-100 text-[11px] text-zinc-500">
            {isFr
              ? 'Vérification directe dans la base Firestore (SuperAdmin, Admin ou Agent Parking).'
              : 'Direct verification against Firestore staff registry (SuperAdmin, Admin, or Parking Agent).'}
          </div>
        </div>

        <div className="text-center text-[11px] text-zinc-400">
          ParkGrid Operations · Firestore RBAC
        </div>
      </div>
    );
  }

  const navGroups: Array<{
    groupLabel: string;
    items: Array<{
      id: BackofficeTab;
      label: string;
      icon: typeof Users;
      count?: number;
      hidden?: boolean;
    }>;
  }> = [
    {
      groupLabel: isFr ? 'Supervision' : 'Operations',
      items: [
        {
          id: 'overview',
          label: isFr ? 'Vue d’ensemble' : 'Overview',
          icon: LayoutDashboard,
          hidden: !canManage,
        },
        {
          id: 'agent_desk',
          label:
            staffRole === 'agent_parking'
              ? isFr
                ? 'Disponibilité parking'
                : 'Site Availability'
              : isFr
                ? 'Disponibilité terrain'
                : 'Live Bays',
          icon: LayoutGrid,
        },
        {
          id: 'reservations',
          label: isFr ? 'Réservations' : 'Bookings',
          icon: CalendarCheck,
          count: filteredReservations.filter((r) => r.status === 'active').length,
        },
      ],
    },
    {
      groupLabel: isFr ? 'Équipe & Sites' : 'Team & Sites',
      items: [
        {
          id: 'agents',
          label: isFr ? 'Admins & Agents' : 'Admins & Agents',
          icon: Users,
          count: staffAccounts.length,
          hidden: !canManage,
        },
        {
          id: 'clients',
          label: isFr ? 'Comptes clients' : 'Client Accounts',
          icon: UserCheck,
          count: pureClientCount,
          hidden: !isSuperAdmin,
        },
        {
          id: 'garages',
          label: isFr ? 'Parkings & Tarifs' : 'Garages & Rates',
          icon: Building2,
          count: allGarages.length,
          hidden: !canManage,
        },
        {
          id: 'security',
          label: isFr ? 'Sécurité & Audit' : 'Security & Audit',
          icon: ShieldCheck,
          count: auditLogs.length,
          hidden: !canManage,
        },
      ],
    },
  ];

  const sectionTitleMap: Record<BackofficeTab, string> = {
    overview: isFr ? 'Vue d’ensemble des opérations' : 'Operations Overview',
    agent_desk:
      staffRole === 'agent_parking'
        ? isFr
          ? 'Tableau de bord Agent — Disponibilité parking'
          : 'Agent Desk — Parking Availability'
        : isFr
          ? 'Disponibilité des places en temps réel'
          : 'Live Bay Availability',
    agents: isFr
      ? 'Comptes SuperAdmin, Admin & Agents'
      : 'SuperAdmin, Admin & Agent Accounts',
    clients: isFr ? 'Liste des comptes clients' : 'Client Accounts Directory',
    garages: isFr ? 'Catalogue des Parkings & Tarifs' : 'Garages & Pricing Catalog',
    reservations: isFr ? 'Journal des Réservations' : 'Reservations Ledger',
    security: isFr ? 'Sécurité & Journal d’audit Backoffice' : 'Backoffice Security & Audit',
  };

  return (
    <div className="min-h-screen bg-[#f4f5f7] text-zinc-900 flex">
      {/* Structured Enterprise Workspace Sidebar (256px) */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-zinc-200 flex-col justify-between sticky top-0 h-screen">
        <div className="p-5 space-y-6 overflow-y-auto">
          {/* Brand Header */}
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-zinc-950 text-white font-mono text-sm font-bold flex items-center justify-center shrink-0">
              P
            </span>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-zinc-950 truncate">
                ParkGrid Console
              </div>
              <div className="text-[11px] text-zinc-500 truncate">
                {ROLE_LABELS[staffRole][lang]}
              </div>
            </div>
          </div>

          {/* Grouped Navigation */}
          <nav aria-label="Backoffice navigation" className="space-y-5">
            {navGroups.map((group) => {
              const visibleItems = group.items.filter((i) => !i.hidden);
              if (visibleItems.length === 0) return null;
              return (
                <div key={group.groupLabel} className="space-y-1.5">
                  <div className="px-2.5 text-[11px] font-semibold text-zinc-400">
                    {group.groupLabel}
                  </div>
                  <div className="space-y-1">
                    {visibleItems.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveTab(item.id)}
                          className={`w-full min-h-[38px] px-3 rounded-lg flex items-center justify-between gap-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-zinc-950 text-white'
                              : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {typeof item.count === 'number' && (
                            <span
                              className={`font-mono tabular-nums text-[11px] ${
                                active ? 'text-zinc-300' : 'text-zinc-400'
                              }`}
                            >
                              {item.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          {/* Site Summary Block */}
          {canManage ? (
            <div className="border-t border-zinc-200 pt-5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-500 font-medium">
                  {isFr ? 'Couverture sites' : 'Site coverage'}
                </span>
                <span className="font-mono tabular-nums font-bold text-zinc-900">
                  {coveredCount}/{allGarages.length}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-200 overflow-hidden">
                <div
                  className="h-full bg-zinc-950 rounded-full transition-all duration-300"
                  style={{ width: `${coveragePct}%` }}
                />
              </div>
              <p className="text-[11px] text-zinc-500">
                {coveragePct}% {isFr ? 'des parkings dotés d’agents' : 'of sites staffed'}
              </p>
            </div>
          ) : (
            <div className="border-t border-zinc-200 pt-5 space-y-1.5 text-xs">
              <div className="text-[11px] font-semibold text-zinc-400">
                {isFr ? 'Poste affecté' : 'Assigned Site'}
              </div>
              <div className="font-semibold text-zinc-950 truncate">
                {assignedGarage
                  ? assignedGarage.name
                  : isFr
                    ? 'Agent polyvalent (tous sites)'
                    : 'All facilities'}
              </div>
              {staffAccount && (
                <div className="font-mono text-[11px] text-zinc-500">
                  {staffAccount.badgeCode} · {staffAccount.shiftLabel}
                </div>
              )}
              {assignedGarage && (
                <div
                  className={`text-[11px] font-semibold ${
                    (assignedGarage.status ?? 'active') === 'active'
                      ? 'text-emerald-700'
                      : 'text-red-600'
                  }`}
                >
                  {(assignedGarage.status ?? 'active') === 'active'
                    ? isFr
                      ? 'Statut : Disponible'
                      : 'Status: Open'
                    : isFr
                      ? 'Statut : Indisponible'
                      : 'Status: Closed'}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Operator Identity & Actions */}
        <div className="p-4 border-t border-zinc-200 space-y-2 bg-zinc-50/70">
          <div className="px-2 py-1 text-[11px]">
            <div className="font-semibold text-zinc-900 truncate">
              {staffAccount?.fullName || user.displayName || 'Opérateur'}
            </div>
            <div className="font-mono text-zinc-500 truncate">{user.email}</div>
          </div>

          <button
            type="button"
            onClick={onExitBackoffice}
            className="w-full min-h-[36px] px-3 rounded-lg flex items-center gap-2 text-xs font-semibold text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-100 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>{isFr ? 'Voir portail client' : 'Client portal'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleManualLockSession()}
            className="w-full min-h-[36px] px-3 rounded-lg flex items-center gap-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition-colors whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>{isFr ? 'Verrouiller session' : 'Lock session'}</span>
          </button>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="w-full min-h-[36px] px-3 rounded-lg flex items-center gap-2 text-xs font-medium text-zinc-500 hover:text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>{isFr ? 'Déconnexion' : 'Sign out'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Enterprise Top Breadcrumb Header (Contract: Breadcrumb left / Search + Primary Action right) */}
        <header className="bg-white border-b border-zinc-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <span className="font-medium text-zinc-500 hidden sm:inline whitespace-nowrap">
              Backoffice
            </span>
            <span className="text-zinc-300 hidden sm:inline">/</span>
            <span className="font-display font-bold text-sm text-zinc-950 truncate">
              {sectionTitleMap[activeTab]}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative hidden md:block w-60">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder={
                  isFr ? 'Rechercher agent, parking, PRK…' : 'Search agent, garage, PRK…'
                }
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white"
              />
            </div>

            {canManage && activeTab !== 'agents' && (
              <button
                type="button"
                onClick={() => setActiveTab('agents')}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{isFr ? 'Nouvel agent' : 'New agent'}</span>
              </button>
            )}

            {canManage && (
              <button
                type="button"
                onClick={openCreateGarage}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isFr ? 'Nouveau parking' : 'New garage'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onExitBackoffice}
              className="lg:hidden min-h-[36px] px-3 py-1.5 text-xs font-semibold text-zinc-700 bg-zinc-100 rounded-lg whitespace-nowrap"
            >
              Client
            </button>
          </div>
        </header>

        {/* Mobile Navigation Strip + Mobile Search */}
        <div className="lg:hidden bg-white border-b border-zinc-200 px-4 py-2.5 space-y-2">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {navGroups
              .flatMap((g) => g.items)
              .filter((item) => !item.hidden)
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-zinc-950 text-white'
                        : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
          </div>
          <div className="relative md:hidden">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder={
                isFr ? 'Rechercher agent, parking, PRK…' : 'Search agent, garage, PRK…'
              }
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg"
            />
          </div>
        </div>

        {/* Main Workspace Container */}
        <main className="p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
          {idleSecondsLeft !== null && (
            <div
              role="alert"
              className="rounded-xl px-4 py-3 text-xs font-medium bg-amber-50 border border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  {isFr
                    ? `Inactivité détectée : verrouillage automatique de votre session Backoffice dans ${idleSecondsLeft}s.`
                    : `Inactivity detected: Backoffice session locks in ${idleSecondsLeft}s.`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  lastActivityRef.current = Date.now();
                  setIdleSecondsLeft(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-950 text-white text-xs font-semibold whitespace-nowrap"
              >
                {isFr ? 'Rester connecté' : 'Stay signed in'}
              </button>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-xs font-medium border flex items-center justify-between gap-3 ${
                feedback.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="p-1 rounded-md hover:bg-black/5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && canManage && (
            <BackofficeOverview
              lang={lang}
              isSuperAdmin={isSuperAdmin}
              allGarages={allGarages}
              staffAccounts={staffAccounts}
              allReservations={allReservations}
              canManage={canManage}
              onNavigateTab={setActiveTab}
              onAssignAgentToGarage={handleAssignAgentToGarage}
            />
          )}

          {/* AGENT PARKING AVAILABILITY DESK */}
          {activeTab === 'agent_desk' && (
            <AgentParkingDashboard
              lang={lang}
              actor={user}
              staffRole={staffRole}
              staffAccount={staffAccount}
              allGarages={allGarages}
              cloudGarageIds={cloudGarageIds}
              allReservations={allReservations}
              globalSearch={globalSearch}
              onFeedback={setFeedback}
            />
          )}

          {/* AGENTS & ADMINS TAB */}
          {activeTab === 'agents' && canManage && (
            <AgentInsertionDashboard
              lang={lang}
              actor={user}
              actorRole={staffRole}
              isSuperAdmin={isSuperAdmin}
              allGarages={allGarages}
              staffAccounts={staffAccounts}
              globalSearch={globalSearch}
              preselectedGarageId={preselectedGarageId}
              onFeedback={setFeedback}
              onOpenGaragesTab={() => setActiveTab('garages')}
            />
          )}

          {/* SUPERADMIN CLIENT ACCOUNTS DIRECTORY */}
          {activeTab === 'clients' && isSuperAdmin && (
            <ClientAccountsView
              lang={lang}
              actor={user}
              staffRole={staffRole}
              clientProfiles={clientProfiles}
              loading={clientProfilesLoading}
              error={clientProfilesError}
              staffAccounts={staffAccounts}
              allReservations={allReservations}
              globalSearch={globalSearch}
            />
          )}

          {/* GARAGES MANAGEMENT TAB */}
          {activeTab === 'garages' && canManage && (
            <div className="space-y-6">
              {/* 4-Metric Garage KPI Strip */}
              <div className="bg-white border border-zinc-200 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200">
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Total des parkings' : 'Total Facilities'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
                    {garageMetrics.total}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Publiés côté client' : 'Live on Client Map'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700">
                    {garageMetrics.active}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">Maintenance</div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-amber-700">
                    {garageMetrics.maintenance}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Tarif horaire moyen' : 'Average Hourly Rate'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
                    {formatAriary(garageMetrics.avgRate)}
                  </div>
                </div>
              </div>

              {/* Filter & Actions Toolbar */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
                    {(
                      [
                        { id: 'all', label: isFr ? 'Tous' : 'All' },
                        { id: 'active', label: isFr ? 'Actifs' : 'Active' },
                        { id: 'maintenance', label: 'Maintenance' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGarageStatusFilter(opt.id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          garageStatusFilter === opt.id
                            ? 'bg-white text-zinc-950 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={garageCategoryFilter}
                    onChange={(e) =>
                      setGarageCategoryFilter(e.target.value as 'all' | GarageCategory)
                    }
                    aria-label={isFr ? 'Filtrer par catégorie' : 'Filter by category'}
                    className="px-3 py-1.5 text-xs font-medium bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-800"
                  >
                    <option value="all">
                      {isFr ? 'Toutes catégories' : 'All categories'}
                    </option>
                    <option value="garage">Garage</option>
                    <option value="campus">Campus</option>
                    <option value="hotel">Hôtel</option>
                    <option value="valet">Voiturier</option>
                    <option value="airport">Aéroport</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  {unseededBaselineCount > 0 && (
                    <button
                      type="button"
                      disabled={busyAction === 'seed_garages'}
                      onClick={() => void handleSeedBaselineGarages()}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg whitespace-nowrap"
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>
                        {isFr
                          ? `Synchroniser ${unseededBaselineCount} site(s)`
                          : `Sync ${unseededBaselineCount} site(s)`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={openCreateGarage}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 rounded-lg whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isFr ? 'Créer un parking' : 'Create garage'}</span>
                  </button>
                </div>
              </div>

              {/* Garages Data Table */}
              <div className="bg-white border border-zinc-200 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[820px]">
                  <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Parking</th>
                      <th className="py-3 px-4 font-semibold">
                        {isFr ? 'Catégorie' : 'Category'}
                      </th>
                      <th className="py-3 px-4 font-semibold text-right">
                        {isFr ? 'Tarif / h' : 'Hourly Rate'}
                      </th>
                      <th className="py-3 px-4 font-semibold">
                        {isFr ? 'Agents affectés' : 'Assigned Agents'}
                      </th>
                      <th className="py-3 px-4 font-semibold">
                        {isFr ? 'Statut client' : 'Client Status'}
                      </th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredGarages.map((g) => {
                      const isActive = (g.status ?? 'active') === 'active';
                      const isCloud = cloudGarageIds.includes(g.id);
                      const agentCount = agentCountsByGarage.get(g.id) ?? 0;
                      return (
                        <tr key={g.id} className="hover:bg-zinc-50/80">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-zinc-950">{g.name}</div>
                            <div className="text-[11px] text-zinc-500">
                              {g.address} · {g.hours}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-zinc-600">
                            {g.category}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-zinc-950">
                            {formatAriary(g.hourlyRate)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono tabular-nums font-semibold ${
                                  agentCount > 0 ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {agentCount}{' '}
                                {isFr ? 'agent' : 'agent'}
                                {agentCount > 1 ? 's' : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleAssignAgentToGarage(g.id)}
                                className="text-[11px] font-semibold text-zinc-700 hover:text-zinc-950 underline"
                              >
                                {isFr ? '+ Affecter' : '+ Assign'}
                              </button>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              disabled={busyAction === `toggle_garage_${g.id}`}
                              onClick={() => void handleToggleGarageStatus(g)}
                              className={`font-semibold text-xs hover:underline ${
                                isActive ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {isActive
                                ? isFr
                                  ? 'Publié client'
                                  : 'Live'
                                : 'Maintenance'}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditGarage(g)}
                                aria-label={`Modifier ${g.name}`}
                                className="px-2.5 py-1 rounded-md bg-zinc-100 hover:bg-zinc-200 text-zinc-800 inline-flex items-center gap-1 font-medium"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{isFr ? 'Modifier' : 'Edit'}</span>
                              </button>
                              {isSuperAdmin && isCloud && (
                                <button
                                  type="button"
                                  disabled={busyAction === `del_garage_${g.id}`}
                                  onClick={() => handleDeleteGarageRequest(g)}
                                  aria-label={`Supprimer ${g.name}`}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* RESERVATIONS & BAYS TAB */}
          {activeTab === 'reservations' && (
            <div className="space-y-6">
              {/* 4-Metric Reservations Summary Strip */}
              <div className="bg-white border border-zinc-200 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200">
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Volume filtré (MGA)' : 'Filtered Volume'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
                    {formatAriary(reservationMetrics.revenue)}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'En cours (Actives)' : 'Active'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700">
                    {reservationMetrics.active}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Clôturées' : 'Completed'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-zinc-900">
                    {reservationMetrics.completed}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Annulées' : 'Cancelled'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-red-600">
                    {reservationMetrics.cancelled}
                  </div>
                </div>
              </div>

              {/* Filter & CSV Toolbar */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
                    {(
                      [
                        { id: 'all', label: isFr ? 'Toutes' : 'All' },
                        { id: 'active', label: isFr ? 'Actives' : 'Active' },
                        { id: 'completed', label: isFr ? 'Terminées' : 'Completed' },
                        { id: 'cancelled', label: isFr ? 'Annulées' : 'Cancelled' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setResStatusFilter(opt.id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          resStatusFilter === opt.id
                            ? 'bg-white text-zinc-950 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {!assignedAgentGarageId && (
                    <select
                      value={resGarageFilter}
                      onChange={(e) => setResGarageFilter(e.target.value)}
                      aria-label={isFr ? 'Filtrer par parking' : 'Filter by garage'}
                      className="px-3 py-1.5 text-xs font-medium bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-800 max-w-[220px]"
                    >
                      <option value="all">
                        {isFr ? 'Tous les parkings' : 'All parking sites'}
                      </option>
                      {allGarages.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <button
                  type="button"
                  disabled={filteredReservations.length === 0}
                  onClick={handleExportReservationsCsv}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 disabled:opacity-50 rounded-lg whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isFr ? 'Télécharger CSV' : 'Download CSV'}</span>
                </button>
              </div>

              {filteredReservations.length === 0 ? (
                <div className="bg-white border border-zinc-200 rounded-2xl p-10 text-center space-y-2">
                  <CalendarCheck className="w-8 h-8 text-zinc-400 mx-auto" />
                  <div className="font-display text-base font-bold text-zinc-950">
                    {isFr
                      ? 'Aucune réservation ne correspond aux filtres'
                      : 'No reservations match your filters'}
                  </div>
                  <p className="text-xs text-zinc-500">
                    {isFr
                      ? 'Les réservations clients connectés apparaissent ici en temps réel.'
                      : 'Authenticated client bookings appear here in real time.'}
                  </p>
                </div>
              ) : (
                <div className="bg-white border border-zinc-200 rounded-2xl overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[820px]">
                    <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Code PRK</th>
                        <th className="py-3 px-4 font-semibold">Client</th>
                        <th className="py-3 px-4 font-semibold">Parking</th>
                        <th className="py-3 px-4 font-semibold">
                          {isFr ? 'Date & Places' : 'Date & Bays'}
                        </th>
                        <th className="py-3 px-4 font-semibold text-right">Montant</th>
                        <th className="py-3 px-4 font-semibold">Statut</th>
                        <th className="py-3 px-4 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {filteredReservations.map((r) => {
                        const firstSlot = r.spots[0]?.startSlot ?? 0;
                        const lastSlot = r.spots[0]?.endSlot ?? 1;
                        return (
                          <tr key={r.id} className="hover:bg-zinc-50/80">
                            <td className="py-3 px-4">
                              <div className="font-mono font-bold text-zinc-950">
                                {r.confirmationCode}
                              </div>
                              {r.smsReminder?.enabled && (
                                <div className="text-[11px] font-mono text-emerald-700 mt-0.5">
                                  {r.smsReminder.status === 'sent'
                                    ? `SMS T-15 envoyé · ${r.smsReminder.phoneNumber}`
                                    : `SMS T-15 · ${r.smsReminder.phoneNumber}`}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-zinc-900">
                                {r.paymentSummary.cardholderName}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                {r.paymentSummary.receiptEmail}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-zinc-700 max-w-[180px] truncate">
                              {r.garageName}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-zinc-600">
                              <div>
                                {r.reservationDate} · {slotToLabel(firstSlot, isFr)}–
                                {slotToLabel(lastSlot, isFr)}
                              </div>
                              <div className="text-zinc-900 font-semibold">
                                {r.spots
                                  .map((s) => `#${String(s.spotNumber).padStart(2, '0')}`)
                                  .join(', ')}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-zinc-950">
                              {formatAriary(r.totalAmount)}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-semibold ${
                                  r.status === 'active'
                                    ? 'text-emerald-700'
                                    : r.status === 'completed'
                                      ? 'text-zinc-600'
                                      : 'text-red-600'
                                }`}
                              >
                                {r.status === 'active'
                                  ? isFr
                                    ? 'Active'
                                    : 'Active'
                                  : r.status === 'completed'
                                    ? isFr
                                      ? 'Clôturée'
                                      : 'Completed'
                                    : isFr
                                      ? 'Annulée'
                                      : 'Cancelled'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              {r.status === 'active' ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyAction === `res_${r.id}`}
                                    onClick={() =>
                                      void handleReservationStatus(r, 'completed')
                                    }
                                    className="px-2.5 py-1 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white font-semibold inline-flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>{isFr ? 'Clôturer' : 'Complete'}</span>
                                  </button>
                                  {canManage && (
                                    <button
                                      type="button"
                                      disabled={busyAction === `res_${r.id}`}
                                      onClick={() =>
                                        void handleReservationStatus(r, 'cancelled')
                                      }
                                      className="px-2.5 py-1 rounded-md bg-red-50 hover:bg-red-100 text-red-700 font-semibold"
                                    >
                                      {isFr ? 'Libérer' : 'Release'}
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-zinc-400">—</span>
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
          )}

          {/* SECURITY & AUDIT TAB */}
          {activeTab === 'security' && canManage && (
            <div className="space-y-6">
              <div className="bg-white border border-zinc-200 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200">
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Contrôle RBAC Firestore' : 'Firestore RBAC'}
                  </div>
                  <div className="text-sm font-bold text-emerald-700">
                    {isFr ? 'UID lié + Email vérifié' : 'UID bound + Verified'}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {isFr
                      ? 'Anti-auto-rétrogradation actif'
                      : 'Self-lockout guard active'}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Verrouillage d’inactivité' : 'Session Timeout'}
                  </div>
                  <div className="font-mono text-sm font-bold text-zinc-950">
                    15 min
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {isFr ? 'Alerte T-60s + verrou manuel' : 'T-60s warning + lock'}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Journal d’audit immuable' : 'Immutable Audit Log'}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-zinc-950">
                    {auditLogs.length}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {isFr ? 'Écriture seule (append-only)' : 'Append-only records'}
                  </div>
                </div>
                <div className="p-5 space-y-1">
                  <div className="text-xs text-zinc-500">
                    {isFr ? 'Protections réseau & export' : 'Network & Export'}
                  </div>
                  <div className="text-sm font-bold text-zinc-950">
                    {isFr ? 'SSRF + CSV + Rate-limit' : 'SSRF + CSV + Rate-limit'}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {isFr ? 'Actifs sur serveur & client' : 'Enforced end-to-end'}
                  </div>
                </div>
              </div>

              {/* Pre-registered Accounts Status */}
              <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-sm font-bold text-zinc-950">
                      {isFr
                        ? 'Comptes Backoffice pré-enregistrés en base'
                        : 'Pre-registered Database Backoffice Accounts'}
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {isFr
                        ? 'Seuls ces comptes ou ceux créés par un SuperAdmin sont autorisés à ouvrir la console.'
                        : 'Only these accounts or those created by a SuperAdmin may access the console.'}
                    </p>
                  </div>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={busyAction === 'seed_staff_sec'}
                      onClick={() => void handleSyncPreRegisteredFromSecurity()}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>
                        {isFr ? 'Synchroniser en base' : 'Sync to Firestore'}
                      </span>
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[600px]">
                    <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Email</th>
                        <th className="py-2.5 px-4 font-semibold">
                          {isFr ? 'Nom' : 'Name'}
                        </th>
                        <th className="py-2.5 px-4 font-semibold">Rôle</th>
                        <th className="py-2.5 px-4 font-semibold">Badge</th>
                        <th className="py-2.5 px-4 font-semibold">
                          {isFr ? 'État en base' : 'DB Status'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {PRE_REGISTERED_BACKOFFICE_ACCOUNTS.map((preset) => {
                        const existingDoc = staffAccounts.find(
                          (s) => s.id === buildStaffEmailKey(preset.email),
                        );
                        return (
                          <tr key={preset.email}>
                            <td className="py-2.5 px-4 font-mono text-zinc-900">
                              {preset.email}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-zinc-800">
                              {preset.fullName}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-zinc-100 text-zinc-800">
                                {ROLE_LABELS[preset.role][lang]}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-mono text-zinc-600">
                              {preset.badgeCode}
                            </td>
                            <td className="py-2.5 px-4">
                              {existingDoc ? (
                                <span className="font-semibold text-emerald-700">
                                  {existingDoc.authUid
                                    ? isFr
                                      ? 'Synchronisé · UID lié'
                                      : 'Synced · UID bound'
                                    : isFr
                                      ? 'Synchronisé en base'
                                      : 'Synced in DB'}
                                </span>
                              ) : (
                                <span className="font-medium text-amber-700">
                                  {isFr ? 'En attente de sync' : 'Pending sync'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Immutable Audit Log Table */}
              <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-sm font-bold text-zinc-950">
                      {isFr
                        ? 'Journal d’audit de sécurité (Immuable)'
                        : 'Security Audit Log (Immutable)'}
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {isFr
                        ? 'Historique horodaté des créations de comptes, révocations, changements de parkings et clôtures.'
                        : 'Timestamped log of staff changes, garage updates, and session events.'}
                    </p>
                  </div>
                </div>

                {auditLogs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    {isFr
                      ? 'Aucun événement enregistré pour le moment.'
                      : 'No audit events recorded yet.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[720px]">
                      <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Date</th>
                          <th className="py-2.5 px-4 font-semibold">
                            {isFr ? 'Opérateur' : 'Actor'}
                          </th>
                          <th className="py-2.5 px-4 font-semibold">Action</th>
                          <th className="py-2.5 px-4 font-semibold">
                            {isFr ? 'Détails' : 'Details'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-zinc-50/70">
                            <td className="py-2.5 px-4 font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                              {formatAuditTimestamp(log.createdAt)}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-mono text-[11px] text-zinc-900">
                                {log.actorEmail}
                              </div>
                              <div className="text-[10px] text-zinc-500">
                                {ROLE_LABELS[log.actorRole]?.[lang] || log.actorRole}
                              </div>
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-zinc-100 text-zinc-800">
                                {log.action}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-zinc-700">
                              {log.details}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* DELETE GARAGE CONFIRMATION MODAL */}
      {pendingDeleteGarage && (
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
                  {isFr ? 'Supprimer ce parking ?' : 'Delete this garage?'}
                </h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  {isFr
                    ? `Le parking « ${pendingDeleteGarage.name} » sera supprimé de Firestore et cette action sera consignée dans le journal d’audit.`
                    : `Garage "${pendingDeleteGarage.name}" will be deleted from Firestore.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteGarage(null)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800"
              >
                {isFr ? 'Annuler' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void confirmDeleteGarage()}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold text-white"
              >
                {isFr ? 'Confirmer la suppression' : 'Confirm delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT GARAGE MODAL */}
      {garageModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitGarage(e)}
            className="bg-white border border-zinc-200 rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl my-auto"
          >
            <div className="flex items-center justify-between gap-3 border-b border-zinc-100 pb-3">
              <div>
                <div className="text-[11px] font-medium text-zinc-500">
                  {isFr
                    ? 'Catalogue synchronisé côté client & agents'
                    : 'Synced to client map & agent assignment'}
                </div>
                <h2 className="font-display text-lg font-bold text-zinc-950">
                  {editingGarageId
                    ? isFr
                      ? 'Modifier le parking'
                      : 'Edit garage'
                    : isFr
                      ? 'Créer un nouveau parking'
                      : 'Create new garage'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGarageModalOpen(false)}
                className="p-2 rounded-lg hover:bg-zinc-100 text-zinc-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="sm:col-span-2 block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Nom du parking *' : 'Garage name *'}
                </span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={garageForm.name}
                  onChange={(e) =>
                    setGarageForm((f) => ({ ...f, name: e.target.value }))
                  }
                  placeholder="ex : Parking Behoririka — Centre Commercial"
                  className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Ville / Code postal *' : 'City / Zone *'}
                </span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={garageForm.city}
                  onChange={(e) =>
                    setGarageForm((f) => ({ ...f, city: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Catégorie' : 'Category'}
                </span>
                <select
                  value={garageForm.category}
                  onChange={(e) =>
                    setGarageForm((f) => ({
                      ...f,
                      category: e.target.value as GarageCategory,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                >
                  <option value="garage">Garage centre-ville</option>
                  <option value="campus">Campus</option>
                  <option value="hotel">Hôtel & Congrès</option>
                  <option value="valet">Voiturier</option>
                  <option value="airport">Aéroport</option>
                </select>
              </label>

              <label className="sm:col-span-2 block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Adresse complète *' : 'Street address *'}
                </span>
                <input
                  type="text"
                  required
                  minLength={4}
                  maxLength={160}
                  value={garageForm.address}
                  onChange={(e) =>
                    setGarageForm((f) => ({ ...f, address: e.target.value }))
                  }
                  placeholder="ex : Avenue Rainibetsimisaraka, Behoririka, Antananarivo"
                  className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Tarif horaire (Ariary MGA) *' : 'Hourly rate (MGA) *'}
                </span>
                <input
                  type="number"
                  required
                  min={500}
                  max={50000}
                  step={500}
                  value={garageForm.hourlyRate}
                  onChange={(e) =>
                    setGarageForm((f) => ({
                      ...f,
                      hourlyRate: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3.5 py-2.5 font-mono font-bold bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Horaires d’ouverture' : 'Hours'}
                </span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={40}
                  value={garageForm.hours}
                  onChange={(e) =>
                    setGarageForm((f) => ({ ...f, hours: e.target.value }))
                  }
                  placeholder="06:00 – 22:00 ou 24/7"
                  className="w-full px-3.5 py-2.5 font-mono bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <div className="sm:col-span-2 space-y-1.5">
                <span className="font-semibold text-zinc-700 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>
                    {isFr
                      ? 'Position carte Antananarivo (raccourcis GPS)'
                      : 'Antananarivo map coordinates'}
                  </span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {DISTRICT_COORDS.map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() =>
                        setGarageForm((f) => ({
                          ...f,
                          city: d.city,
                          latitude: d.lat,
                          longitude: d.lng,
                        }))
                      }
                      className="px-2.5 py-1 text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200 rounded-md text-zinc-800"
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <input
                    type="number"
                    step="0.0001"
                    value={garageForm.latitude}
                    onChange={(e) =>
                      setGarageForm((f) => ({
                        ...f,
                        latitude: Number(e.target.value),
                      }))
                    }
                    aria-label="Latitude"
                    className="px-3 py-2 font-mono bg-zinc-50 border border-zinc-200 rounded-xl"
                  />
                  <input
                    type="number"
                    step="0.0001"
                    value={garageForm.longitude}
                    onChange={(e) =>
                      setGarageForm((f) => ({
                        ...f,
                        longitude: Number(e.target.value),
                      }))
                    }
                    aria-label="Longitude"
                    className="px-3 py-2 font-mono bg-zinc-50 border border-zinc-200 rounded-xl"
                  />
                </div>
              </div>

              <label className="sm:col-span-2 block space-y-1">
                <span className="font-semibold text-zinc-700">
                  {isFr ? 'Description client *' : 'Client description *'}
                </span>
                <textarea
                  rows={2}
                  required
                  minLength={4}
                  maxLength={300}
                  value={garageForm.descriptionFr}
                  onChange={(e) =>
                    setGarageForm((f) => ({
                      ...f,
                      descriptionFr: e.target.value,
                      descriptionEn: f.descriptionEn || e.target.value,
                    }))
                  }
                  placeholder="Parking gardé avec caméras, accès rapide et 30 places numérotées."
                  className="w-full px-3.5 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white"
                />
              </label>

              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={garageForm.covered}
                      onChange={(e) =>
                        setGarageForm((f) => ({ ...f, covered: e.target.checked }))
                      }
                      className="accent-zinc-950"
                    />
                    <span>{isFr ? 'Parking couvert' : 'Covered'}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={garageForm.evChargers}
                      onChange={(e) =>
                        setGarageForm((f) => ({
                          ...f,
                          evChargers: e.target.checked,
                        }))
                      }
                      className="accent-zinc-950"
                    />
                    <span>{isFr ? 'Bornes VE' : 'EV Chargers'}</span>
                  </label>
                </div>

                <select
                  value={garageForm.status}
                  onChange={(e) =>
                    setGarageForm((f) => ({
                      ...f,
                      status: e.target.value as GarageStatus,
                    }))
                  }
                  className="px-3 py-1.5 rounded-lg bg-zinc-100 font-semibold text-zinc-900 text-xs"
                >
                  <option value="active">
                    {isFr ? 'Publié côté client' : 'Published'}
                  </option>
                  <option value="maintenance">Maintenance</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-zinc-100">
              <button
                type="button"
                onClick={() => setGarageModalOpen(false)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-xl"
              >
                {isFr ? 'Annuler' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={busyAction === 'save_garage'}
                className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 rounded-xl"
              >
                {busyAction === 'save_garage' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>
                  {editingGarageId
                    ? isFr
                      ? 'Enregistrer'
                      : 'Save changes'
                    : isFr
                      ? 'Publier le parking'
                      : 'Publish garage'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
      <BackofficeGeminiWidget
        lang={lang}
        metrics={{
          totalGarages: garageMetrics.total,
          activeGarages: garageMetrics.active,
          maintenanceGarages: garageMetrics.maintenance,
          avgHourlyRateMga: garageMetrics.avgRate,
          staffCount: staffAccounts.length,
          coveredGaragesCount: coveredCount,
          activeReservations: allReservations.filter((r) => r.status === 'active').length,
          completedReservations: allReservations.filter((r) => r.status === 'completed').length,
          cancelledReservations: allReservations.filter((r) => r.status === 'cancelled').length,
          totalRevenueMga: allReservations
            .filter((r) => r.status !== 'cancelled')
            .reduce((sum, r) => sum + r.totalAmount, 0),
          auditEventsCount: auditLogs.length,
          staffRole,
        }}
      />
    </div>
  );
}
