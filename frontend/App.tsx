import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CalendarCheck,
  ExternalLink,
  Globe,
  Home,
  LayoutGrid,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Navigation,
  QrCode,
  Shield,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AppTab,
  fetchUserPhoneNumber,
  Lang,
  ParkingGarage,
  ReservationRecord,
} from '@backend';
import { getCopy } from './i18n/translations';
import { useAuthSession } from './hooks/useAuthSession';
import { useBackofficeAuth } from './hooks/useBackofficeAuth';
import { useParkingData } from './hooks/useParkingData';
import { useDriverPrefs } from './hooks/useDriverPrefs';
import { useSmsReminderScheduler } from './hooks/useSmsReminderScheduler';
import { useAntananarivoWeather } from './hooks/useAntananarivoWeather';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GarageMapView } from './components/GarageMapView';
import { SpotGridView } from './components/SpotGridView';
import { PaymentModal } from './components/PaymentModal';
import { ReservationsView } from './components/ReservationsView';
import { AccessPassModal } from './components/AccessPassModal';
import { MobileDriverDrawer } from './components/MobileDriverDrawer';
import { BackofficePortal } from './components/BackofficePortal';
import { AuthModal, AuthModalMode } from './components/AuthModal';
import { LiveRouteNavigationModal } from './components/LiveRouteNavigationModal';
import { ClientSupportWidget } from './components/ClientSupportWidget';

function readBackofficeRouteFlag(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname === '/backoffice' ||
    window.location.hash.startsWith('#/backoffice') ||
    window.location.hash === '#backoffice'
  );
}

type PendingPostAuthAction =
  | null
  | { type: 'grid'; garage: ParkingGarage }
  | { type: 'spot'; garage: ParkingGarage; spotNumber: number }
  | { type: 'payment' };

function ParkGridApp() {
  const [lang, setLang] = useState<Lang>('fr');
  const [activeTab, setActiveTab] = useState<AppTab>('map');
  const [isBackofficeRoute, setIsBackofficeRoute] = useState<boolean>(() =>
    readBackofficeRouteFlag(),
  );
  const [showPayment, setShowPayment] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activePass, setActivePass] = useState<ReservationRecord | null>(null);
  const [activeNavigation, setActiveNavigation] =
    useState<ReservationRecord | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    mode: AuthModalMode;
    bookingContext: boolean;
  }>({
    open: false,
    mode: 'login',
    bookingContext: false,
  });
  const [pendingAfterAuth, setPendingAfterAuth] =
    useState<PendingPostAuthAction>(null);
  const [pendingSpotNumber, setPendingSpotNumber] = useState<number | null>(null);

  useEffect(() => {
    const onHashOrPop = () => setIsBackofficeRoute(readBackofficeRouteFlag());
    window.addEventListener('hashchange', onHashOrPop);
    window.addEventListener('popstate', onHashOrPop);
    return () => {
      window.removeEventListener('hashchange', onHashOrPop);
      window.removeEventListener('popstate', onHashOrPop);
    };
  }, []);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
    };
  }, []);

  const enterBackoffice = () => {
    if (typeof window !== 'undefined') {
      window.location.hash = '#/backoffice';
    }
    setIsBackofficeRoute(true);
  };

  const exitBackoffice = () => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname === '/backoffice') {
        window.history.pushState(null, '', '/');
      } else {
        window.location.hash = '';
      }
    }
    setIsBackofficeRoute(false);
  };

  const t = getCopy(lang);
  const {
    authReady,
    user,
    signingIn,
    authNotice,
    signIn,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshUser,
    signOut,
    dismissNotice,
  } = useAuthSession(lang);

  const {
    garages,
    allGarages,
    cloudGarages,
    selectedGarage,
    reservationDate,
    inspectWindow,
    cart,
    activeLocks,
    cloudReservations,
    guestReservations,
    reservationsLoading,
    reservationsError,
    locksError,
    cartSyncNotice,
    setInspectWindow,
    setCart,
    selectGarage,
    changeDate,
    refreshGuestReservations,
    dismissCartSyncNotice,
    retrySync,
    handlePaymentSuccess,
    applyReservationUpdate,
  } = useParkingData(authReady, user);

  const {
    backofficeInitialized,
    backofficeClaimedBy,
    staffLoading,
    staffRole,
    staffAccount,
    needsEmailVerification,
    staffError,
    staffAccounts,
    clientProfiles,
    clientProfilesLoading,
    clientProfilesError,
    allReservations: allBackofficeReservations,
    auditLogs,
    refreshIdentity,
  } = useBackofficeAuth(authReady, user, isBackofficeRoute);

  const {
    prefs,
    toggleFavorite,
    updateVehicle,
    updatePreferredChannel,
    updateSmsPreference,
  } = useDriverPrefs();

  const {
    weather,
    loading: weatherLoading,
    error: weatherError,
    refresh: refreshWeather,
  } = useAntananarivoWeather(selectedGarage.latitude, selectedGarage.longitude);

  useEffect(() => {
    if (!user?.uid || prefs.smsPhone) return;
    let active = true;
    void fetchUserPhoneNumber(user.uid).then((savedPhone) => {
      if (active && savedPhone) {
        updateSmsPreference(savedPhone, prefs.smsReminderDefault);
      }
    });
    return () => {
      active = false;
    };
  }, [user?.uid, prefs.smsPhone, prefs.smsReminderDefault, updateSmsPreference]);

  const allReservations = user ? cloudReservations : guestReservations;
  const activeReservationCount = allReservations.filter(
    (r) => r.status === 'active',
  ).length;
  const syncedActivePass = activePass
    ? allReservations.find((r) => r.id === activePass.id) ?? activePass
    : null;
  const syncedActiveNavigation = activeNavigation
    ? allReservations.find((r) => r.id === activeNavigation.id) ?? activeNavigation
    : null;

  const { dueAlerts, dismissAlert } = useSmsReminderScheduler({
    reservations: allReservations,
    lang,
    onGuestSync: refreshGuestReservations,
  });

  const openAuthModal = (
    mode: AuthModalMode,
    bookingContext = false,
  ) => {
    setAuthModal({
      open: true,
      mode,
      bookingContext,
    });
  };

  const closeAuthModal = () => {
    setAuthModal((prev) => ({ ...prev, open: false }));
    setPendingAfterAuth(null);
  };

  const handleAuthCompleted = (meta?: { phoneNumber?: string }) => {
    if (meta?.phoneNumber) {
      updateSmsPreference(meta.phoneNumber, prefs.smsReminderDefault);
    }
    const nextAction = pendingAfterAuth;
    setPendingAfterAuth(null);
    setAuthModal((prev) => ({ ...prev, open: false }));
    if (nextAction?.type === 'payment') {
      setShowPayment(true);
    } else if (nextAction?.type === 'spot') {
      selectGarage(nextAction.garage);
      setPendingSpotNumber(nextAction.spotNumber);
      setActiveTab('grid');
    } else if (nextAction?.type === 'grid') {
      selectGarage(nextAction.garage);
      setActiveTab('grid');
    }
  };

  const handleRequestReserveGrid = (garage: ParkingGarage) => {
    if (!user) {
      setPendingAfterAuth({ type: 'grid', garage });
      openAuthModal('login', true);
      return;
    }
    selectGarage(garage);
    setActiveTab('grid');
  };

  const handleRequestOpenPayment = () => {
    if (!user) {
      setPendingAfterAuth({ type: 'payment' });
      openAuthModal('login', true);
      return;
    }
    setShowPayment(true);
  };

  if (isBackofficeRoute) {
    return (
      <BackofficePortal
        lang={lang}
        authReady={authReady}
        user={user}
        signingIn={signingIn}
        authNotice={authNotice}
        backofficeInitialized={backofficeInitialized}
        backofficeClaimedBy={backofficeClaimedBy}
        staffLoading={staffLoading}
        staffRole={staffRole}
        staffAccount={staffAccount}
        needsEmailVerification={needsEmailVerification}
        staffError={staffError}
        allGarages={allGarages}
        cloudGarages={cloudGarages}
        staffAccounts={staffAccounts}
        clientProfiles={clientProfiles}
        clientProfilesLoading={clientProfilesLoading}
        clientProfilesError={clientProfilesError}
        allReservations={allBackofficeReservations}
        auditLogs={auditLogs}
        onSignInGoogle={signIn}
        onSignInEmail={signInWithEmail}
        onSendPasswordReset={sendPasswordReset}
        onRefreshVerification={async () => {
          await refreshUser();
          await refreshIdentity();
        }}
        onResendVerification={resendVerificationEmail}
        onBackofficeBootstrapped={async () => {
          await refreshUser();
          await refreshIdentity();
        }}
        onSignOut={signOut}
        onDismissNotice={dismissNotice}
        onExitBackoffice={exitBackoffice}
      />
    );
  }

  const latestActiveBooking =
    allReservations.find((r) => r.status === 'active') || allReservations[0] || null;

  const desktopRailItems: Array<{
    id: AppTab;
    label: string;
    icon: typeof Home;
  }> = [
    { id: 'map', label: t.navMap, icon: Home },
    { id: 'grid', label: t.navGrid, icon: LayoutGrid },
    { id: 'reservations', label: t.navReservations, icon: CalendarCheck },
  ];

  const handleMobileQrAction = () => {
    if (latestActiveBooking) {
      setActivePass(latestActiveBooking);
    } else {
      setActiveTab('reservations');
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f6f4] text-zinc-900">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <header className="bg-white/95 backdrop-blur-md border-b border-zinc-200/80 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={lang === 'fr' ? 'Ouvrir le menu' : 'Open menu'}
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('map')}
              className="flex items-center gap-2.5 text-lg font-display font-bold tracking-tight text-zinc-900 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <span className="w-8 h-8 rounded-xl bg-zinc-900 text-white font-mono text-sm font-bold flex items-center justify-center">
                P
              </span>
              <span>{t.brand}</span>
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-500">
            <button
              type="button"
              onClick={() => setActiveTab('map')}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors hover:text-zinc-900 ${
                activeTab === 'map'
                  ? 'text-zinc-900 font-semibold underline underline-offset-8 decoration-2 decoration-zinc-900'
                  : ''
              }`}
            >
              {t.navMap}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('grid')}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors hover:text-zinc-900 ${
                activeTab === 'grid'
                  ? 'text-zinc-900 font-semibold underline underline-offset-8 decoration-2 decoration-zinc-900'
                  : ''
              }`}
            >
              {t.navGrid}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reservations')}
              className={`whitespace-nowrap shrink-0 py-1.5 inline-flex items-center gap-1.5 transition-colors hover:text-zinc-900 ${
                activeTab === 'reservations'
                  ? 'text-zinc-900 font-semibold underline underline-offset-8 decoration-2 decoration-zinc-900'
                  : ''
              }`}
            >
              <span>{t.navReservations}</span>
              {activeReservationCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded bg-lime-300 text-zinc-950 leading-none">
                  {activeReservationCount}
                </span>
              )}
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-zinc-900 bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 rounded-full transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
              >
                <LogOut className="w-3.5 h-3.5 text-emerald-700" />
                <span className="max-w-[110px] sm:max-w-[160px] truncate">
                  {user.displayName || user.email}
                </span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => openAuthModal('login', false)}
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs font-semibold text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-full transition-colors whitespace-nowrap shrink-0 min-h-[38px] disabled:opacity-60"
                >
                  {signingIn ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" />
                  )}
                  <span>{t.signInGoogle}</span>
                </button>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => openAuthModal('signup', false)}
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap shrink-0 min-h-[38px] disabled:opacity-60"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t.signUpCta}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-7 flex items-start gap-5">
        {/* Desktop Floating Left Icon Rail (Globetrans Light Rail) */}
        <aside
          aria-label={lang === 'fr' ? 'Accès rapide' : 'Quick navigation'}
          className="hidden lg:flex flex-col items-center gap-2 bg-white rounded-2xl border border-zinc-200/80 p-2 shadow-xs sticky top-24 shrink-0"
        >
          {desktopRailItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => setActiveTab(item.id)}
                className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}

          {latestActiveBooking && (
            <>
              <button
                type="button"
                title={lang === 'fr' ? 'Ouvrir mon Pass QR' : 'Open QR Pass'}
                aria-label={lang === 'fr' ? 'Ouvrir mon Pass QR' : 'Open QR Pass'}
                onClick={() => setActivePass(latestActiveBooking)}
                className="w-11 h-11 rounded-xl flex items-center justify-center text-zinc-950 bg-lime-300 hover:bg-lime-400 transition-colors"
              >
                <QrCode className="w-4 h-4" />
              </button>
              <button
                type="button"
                title={
                  lang === 'fr'
                    ? 'Suivre mon itinéraire en direct'
                    : 'Live route navigation'
                }
                aria-label={
                  lang === 'fr'
                    ? 'Suivre mon itinéraire en direct'
                    : 'Live route navigation'
                }
                onClick={() => setActiveNavigation(latestActiveBooking)}
                className="w-11 h-11 rounded-xl flex items-center justify-center text-white bg-emerald-700 hover:bg-emerald-800 transition-colors"
              >
                <Navigation className="w-4 h-4" />
              </button>
            </>
          )}

          <div className="w-7 h-px bg-zinc-200 my-1" />

          <button
            type="button"
            title={lang === 'fr' ? 'Profil & véhicule' : 'Driver & vehicle'}
            aria-label={lang === 'fr' ? 'Profil & véhicule' : 'Driver & vehicle'}
            onClick={() => setDrawerOpen(true)}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
          >
            <User className="w-4 h-4" />
          </button>
        </aside>

        <main className="flex-1 min-w-0">
          {dueAlerts.length > 0 && (
            <div className="mb-6 space-y-2.5">
              {dueAlerts.map((alert) => (
                <div
                  key={alert.reservationId}
                  role="status"
                  className="bg-zinc-900 text-white border border-zinc-800 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md"
                >
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-xl bg-lime-300 text-zinc-950 flex items-center justify-center shrink-0">
                      <BellRing className="w-4 h-4" />
                    </span>
                    <div className="text-xs space-y-0.5">
                      <div className="font-bold text-lime-300">
                        {lang === 'fr'
                          ? `Alerte SMS T-${alert.minutesRemaining} min déclenchée · ${alert.confirmationCode}`
                          : `T-${alert.minutesRemaining} min SMS alert triggered · ${alert.confirmationCode}`}
                      </div>
                      <p className="text-zinc-300">
                        {lang === 'fr'
                          ? `Votre place à ${alert.garageName} expire à ${alert.endTimeLabel}. Rappel SMS envoyé vers ${alert.phoneNumber}.`
                          : `Your spot at ${alert.garageName} expires at ${alert.endTimeLabel}. SMS alert sent to ${alert.phoneNumber}.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('reservations');
                        dismissAlert(alert.reservationId);
                      }}
                      className="min-h-[36px] px-4 py-1.5 text-xs font-semibold bg-lime-300 text-zinc-950 hover:bg-lime-400 rounded-full transition-colors whitespace-nowrap"
                    >
                      {lang === 'fr' ? 'Prolonger maintenant' : 'Extend now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissAlert(alert.reservationId)}
                      aria-label={lang === 'fr' ? 'Fermer' : 'Dismiss'}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {authNotice && (
            <div
              role="alert"
              className={`mb-6 px-4 py-3.5 rounded-2xl text-xs font-medium border flex items-start justify-between gap-3 ${
                authNotice.tone === 'amber'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="flex items-start gap-2.5 leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <p>{authNotice.message}</p>
                  {authNotice.showNewTabHint && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-2 hover:opacity-80"
                    >
                      <span>
                        {lang === 'fr'
                          ? 'Ouvrir l’application dans un nouvel onglet'
                          : 'Open application in a new tab'}
                      </span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={dismissNotice}
                aria-label={lang === 'fr' ? 'Fermer l’alerte' : 'Dismiss alert'}
                className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'map' && (
            <GarageMapView
              lang={lang}
              garages={garages}
              selectedGarage={selectedGarage}
              reservationDate={reservationDate}
              inspectWindow={inspectWindow}
              activeLocks={activeLocks}
              cart={cart}
              reservations={allReservations}
              favoriteGarageIds={prefs.favoriteGarageIds}
              preferredChannel={prefs.preferredChannel}
              vehicleType={prefs.vehicleType}
              plateNumber={prefs.plateNumber}
              onUpdateVehicle={updateVehicle}
              onToggleFavorite={toggleFavorite}
              onSelectGarage={selectGarage}
              onChangeDate={changeDate}
              onChangeInspectWindow={setInspectWindow}
              onProceedToGrid={handleRequestReserveGrid}
              onOpenPayment={handleRequestOpenPayment}
              onOpenReservations={() => setActiveTab('reservations')}
              onOpenPass={(res) => setActivePass(res)}
              onStartNavigation={(res) => setActiveNavigation(res)}
              weather={weather}
              weatherLoading={weatherLoading}
              weatherError={weatherError}
              onRefreshWeather={refreshWeather}
            />
          )}

          {activeTab === 'grid' && (
            <SpotGridView
              lang={lang}
              user={user}
              garages={garages}
              garage={selectedGarage}
              onChangeGarage={selectGarage}
              reservationDate={reservationDate}
              onChangeDate={changeDate}
              inspectWindow={inspectWindow}
              onChangeInspectWindow={setInspectWindow}
              activeLocks={activeLocks}
              locksError={locksError}
              cartSyncNotice={cartSyncNotice}
              onDismissCartNotice={dismissCartSyncNotice}
              onRetrySync={retrySync}
              initialSpotToOpen={pendingSpotNumber}
              onConsumeInitialSpot={() => setPendingSpotNumber(null)}
              cart={cart}
              onUpdateCart={setCart}
              onProceedPayment={handleRequestOpenPayment}
              onOpenAuth={(mode, bookingCtx, spotNumber) => {
                if (spotNumber !== undefined) {
                  setPendingAfterAuth({
                    type: 'spot',
                    garage: selectedGarage,
                    spotNumber,
                  });
                }
                openAuthModal(mode, Boolean(bookingCtx));
              }}
              onBackToMap={() => setActiveTab('map')}
              weather={weather}
              weatherLoading={weatherLoading}
              onRefreshWeather={refreshWeather}
            />
          )}

          {activeTab === 'reservations' && (
            <ReservationsView
              lang={lang}
              garages={garages}
              user={user}
              cloudReservations={cloudReservations}
              guestReservations={guestReservations}
              reservationsLoading={reservationsLoading}
              reservationsError={reservationsError}
              onRetrySync={retrySync}
              onReservationUpdated={applyReservationUpdate}
              onOpenAuth={(mode) => openAuthModal(mode, false)}
              onOpenPass={(res) => setActivePass(res)}
              onStartNavigation={(res) => setActiveNavigation(res)}
              onGoToMap={() => setActiveTab('map')}
              onGuestSync={refreshGuestReservations}
              defaultSmsPhone={prefs.smsPhone}
            />
          )}
        </main>
      </div>

      <footer className="border-t border-zinc-200/80 bg-white pb-20 md:pb-0">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500">
          <span>
            ParkGrid · Antananarivo, Madagascar · Tarifs vérifiés en Ariary (MGA)
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={enterBackoffice}
              className="inline-flex items-center gap-1.5 text-zinc-500 hover:text-zinc-900 font-medium min-h-[36px]"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>{lang === 'fr' ? 'Backoffice Admin' : 'Admin Backoffice'}</span>
            </button>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'fr' ? 'en' : 'fr'))}
              className="inline-flex items-center gap-1.5 text-zinc-700 hover:text-zinc-900 font-medium min-h-[36px]"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'fr' ? 'Switch to English' : 'Passer en Français'}</span>
            </button>
          </div>
        </div>
      </footer>

      <nav
        aria-label="Navigation mobile"
        className="md:hidden fixed bottom-3 left-4 right-4 z-40 pb-safe"
      >
        <div className="bg-white/95 backdrop-blur-md text-zinc-500 rounded-2xl shadow-xl border border-zinc-200 grid grid-cols-4 items-center h-14 px-1">
          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors ${
              activeTab === 'map' ? 'text-zinc-900 font-semibold' : 'text-zinc-500 hover:text-zinc-900'
            }`}
          >
            <MapPin className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5 leading-none">
              {lang === 'fr' ? 'Explorer' : 'Explore'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('grid')}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors ${
              activeTab === 'grid' ? 'text-zinc-900 font-semibold' : 'text-zinc-500 hover:text-zinc-900'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5 leading-none">
              {lang === 'fr' ? 'Places' : 'Spots'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleMobileQrAction}
            aria-label={lang === 'fr' ? 'Ouvrir Pass QR' : 'Open QR Pass'}
            className="flex flex-col items-center justify-center min-h-[44px] mx-1 rounded-xl bg-zinc-900 text-white shadow-md"
          >
            <QrCode className="w-4 h-4" />
            <span className="text-[10px] font-bold mt-0.5 leading-none">
              Pass QR
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reservations')}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors ${
              activeTab === 'reservations'
                ? 'text-zinc-900 font-semibold'
                : 'text-zinc-500 hover:text-zinc-900'
            }`}
          >
            <CalendarCheck className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5 leading-none">
              {lang === 'fr' ? 'Réserv.' : 'Bookings'}
            </span>
          </button>
        </div>
      </nav>

      {showPayment && (
        <PaymentModal
          lang={lang}
          user={user}
          garage={selectedGarage}
          reservationDate={reservationDate}
          cart={cart}
          defaultChannel={prefs.preferredChannel}
          defaultSmsPhone={prefs.smsPhone}
          defaultSmsEnabled={prefs.smsReminderDefault}
          onChangeChannel={updatePreferredChannel}
          onSaveSmsPreference={updateSmsPreference}
          onOpenAuth={(mode) => {
            setShowPayment(false);
            setPendingAfterAuth({ type: 'payment' });
            openAuthModal(mode, true);
          }}
          onSuccess={handlePaymentSuccess}
          onOpenPass={(receipt) => setActivePass(receipt)}
          onStartNavigation={(receipt) => setActiveNavigation(receipt)}
          onViewReservations={() => setActiveTab('reservations')}
          onClose={() => setShowPayment(false)}
          weather={weather}
        />
      )}

      <AuthModal
        open={authModal.open}
        initialMode={authModal.mode}
        bookingRequiredContext={authModal.bookingContext}
        lang={lang}
        signingIn={signingIn}
        weather={weather}
        onClose={closeAuthModal}
        onSignInGoogle={signIn}
        onSignInEmail={signInWithEmail}
        onRegisterEmail={registerWithEmail}
        onSendPasswordReset={sendPasswordReset}
        onAuthenticated={handleAuthCompleted}
      />

      {syncedActivePass && (
        <AccessPassModal
          lang={lang}
          garages={garages}
          reservation={syncedActivePass}
          vehicleType={prefs.vehicleType}
          plateNumber={prefs.plateNumber}
          onStartNavigation={(res) => setActiveNavigation(res)}
          onClose={() => setActivePass(null)}
        />
      )}

      {syncedActiveNavigation && (
        <LiveRouteNavigationModal
          lang={lang}
          garages={garages}
          reservation={syncedActiveNavigation}
          onOpenPass={(res) => setActivePass(res)}
          onClose={() => setActiveNavigation(null)}
        />
      )}

      <MobileDriverDrawer
        open={drawerOpen}
        lang={lang}
        user={user}
        prefs={prefs}
        activeTab={activeTab}
        onClose={() => setDrawerOpen(false)}
        onSelectTab={setActiveTab}
        onToggleLang={() => setLang((prev) => (prev === 'fr' ? 'en' : 'fr'))}
        onOpenAuth={(mode) => openAuthModal(mode, false)}
        onSignOut={signOut}
        onUpdateVehicle={updateVehicle}
      />

      <ClientSupportWidget
        lang={lang}
        garages={garages}
        isAuthenticated={Boolean(user)}
        onNavigateTab={setActiveTab}
        onOpenAuth={(mode) => openAuthModal(mode, false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ParkGridApp />
    </ErrorBoundary>
  );
}
