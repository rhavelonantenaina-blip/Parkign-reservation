import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { AuthNotice, Lang, WeatherTelemetry } from '@backend';
import { WeatherBackdropLayer, WeatherSceneIcon } from './WeatherBackdrop';

export type AuthModalMode = 'login' | 'signup';

interface AuthModalProps {
  open: boolean;
  initialMode: AuthModalMode;
  bookingRequiredContext?: boolean;
  lang: Lang;
  signingIn: boolean;
  weather?: WeatherTelemetry | null;
  onClose: () => void;
  onSignInGoogle: () => Promise<AuthNotice | null>;
  onSignInEmail: (params: {
    email: string;
    password: string;
  }) => Promise<{ ok: true } | { ok: false; notice: AuthNotice }>;
  onRegisterEmail: (params: {
    fullName: string;
    email: string;
    password: string;
    phoneNumber?: string;
  }) => Promise<{ ok: true } | { ok: false; notice: AuthNotice }>;
  onSendPasswordReset: (
    email: string,
  ) => Promise<{ ok: true } | { ok: false; notice: AuthNotice }>;
  onAuthenticated?: (meta?: { phoneNumber?: string }) => void;
}

export function AuthModal({
  open,
  initialMode,
  bookingRequiredContext = false,
  lang,
  signingIn,
  weather = null,
  onClose,
  onSignInGoogle,
  onSignInEmail,
  onRegisterEmail,
  onSendPasswordReset,
  onAuthenticated,
}: AuthModalProps) {
  const isFr = lang === 'fr';
  const [view, setView] = useState<'login' | 'signup' | 'reset'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<AuthNotice | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setView(initialMode);
      setLocalError(null);
      setResetSent(false);
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const isBusy = submitting || signingIn;

  const handleSwitchView = (next: 'login' | 'signup' | 'reset') => {
    setView(next);
    setLocalError(null);
    setResetSent(false);
  };

  const handleGoogleClick = async () => {
    setLocalError(null);
    const notice = await onSignInGoogle();
    if (notice) {
      setLocalError({
        ...notice,
        showNewTabHint:
          notice.showNewTabHint ||
          (typeof window !== 'undefined' && window.self !== window.top),
      });
      return;
    }
    onAuthenticated?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (view === 'reset') {
      setSubmitting(true);
      try {
        const res = await onSendPasswordReset(email);
        if (res.ok === false) {
          setLocalError(res.notice);
        } else {
          setResetSent(true);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (view === 'signup') {
      if (password !== confirmPassword) {
        setLocalError({
          tone: 'red',
          message: isFr
            ? 'Les deux mots de passe ne correspondent pas.'
            : 'Passwords do not match.',
        });
        return;
      }

      setSubmitting(true);
      try {
        const res = await onRegisterEmail({
          fullName,
          email,
          password,
          phoneNumber,
        });
        if (res.ok === false) {
          setLocalError(res.notice);
          return;
        }
        onAuthenticated?.({ phoneNumber: phoneNumber.trim() || undefined });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await onSignInEmail({ email, password });
      if (res.ok === false) {
        setLocalError(res.notice);
        return;
      }
      onAuthenticated?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex flex-col sm:flex-row items-center justify-end sm:justify-center sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <WeatherBackdropLayer
        weather={weather}
        variant="modal"
        lang={lang}
        cityLabel="Antananarivo"
        showSkyBadge
      />

      {weather && (
        <div className="relative z-10 md:hidden w-full max-w-md px-5 pt-4 pb-2 flex items-center justify-between text-white/90 text-xs">
          <div className="flex items-center gap-2">
            <WeatherSceneIcon weather={weather} tone="light" className="w-4 h-4" />
            <span className="font-mono tabular-nums font-bold">
              {weather.temperatureC}°C
            </span>
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
            <span>{isFr ? weather.conditionFr : weather.conditionEn}</span>
          </div>
          <span className="font-mono text-[11px] text-white/70">
            Antananarivo
          </span>
        </div>
      )}

      <div className="relative z-10 bg-white/95 backdrop-blur-xl border border-white/60 rounded-t-3xl sm:rounded-[28px] max-w-md w-full p-6 sm:p-8 shadow-[0_24px_80px_-16px_rgba(9,9,11,0.5)] space-y-5 max-h-[92vh] overflow-y-auto text-zinc-900">
        <div className="w-10 h-1.5 bg-zinc-300 rounded-full mx-auto sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-zinc-900 text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                P
              </span>
              <h2
                id="auth-modal-title"
                className="font-display text-xl font-bold text-zinc-900 tracking-tight"
              >
                {view === 'signup'
                  ? isFr
                    ? 'Créer un compte'
                    : 'Create an account'
                  : view === 'reset'
                    ? isFr
                      ? 'Mot de passe oublié'
                      : 'Reset password'
                    : isFr
                      ? 'Connexion'
                      : 'Sign in'}
              </h2>
            </div>
            <p className="text-xs text-zinc-500">
              {view === 'signup'
                ? isFr
                  ? 'Créez votre profil conducteur ParkGrid pour réserver et recevoir vos Pass QR.'
                  : 'Create your ParkGrid driver account to book bays and receive QR passes.'
                : view === 'reset'
                  ? isFr
                    ? 'Recevez un lien par e-mail pour définir un nouveau mot de passe.'
                    : 'Receive an email link to set a new password.'
                  : isFr
                    ? 'Accédez à vos places, Pass QR et alertes SMS automatiques.'
                    : 'Access your bookings, QR passes, and automatic SMS alerts.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isFr ? 'Fermer' : 'Close'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-xl shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {bookingRequiredContext && (
          <div className="bg-[#f6f6f4] border border-zinc-200 rounded-2xl p-3.5 flex items-start gap-2.5 text-xs text-zinc-800">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {isFr
                ? 'Compte obligatoire avant toute réservation : connectez-vous ou créez votre compte pour valider votre place et continuer vers le paiement.'
                : 'Account required before booking: sign in or create an account to lock your spot and continue to checkout.'}
            </p>
          </div>
        )}

        {view !== 'reset' && (
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-2xl">
            <button
              type="button"
              onClick={() => handleSwitchView('login')}
              className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap ${
                view === 'login'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {isFr ? 'Se connecter' : 'Login'}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchView('signup')}
              className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap ${
                view === 'signup'
                  ? 'bg-zinc-900 text-white shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {isFr ? 'Créer un compte' : 'Sign up'}
            </button>
          </div>
        )}

        {localError && (
          <div
            role="alert"
            className={`px-3.5 py-3 rounded-2xl text-xs font-medium border flex items-start gap-2.5 ${
              localError.tone === 'amber'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <p className="leading-relaxed">{localError.message}</p>
              {localError.showNewTabHint && typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-[11px] font-semibold transition-colors"
                >
                  <span>
                    {isFr
                      ? 'Ouvrir dans un nouvel onglet'
                      : 'Open in a new tab'}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )}

        {resetSent && view === 'reset' && (
          <div
            role="status"
            className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-3.5 py-3 rounded-2xl text-xs font-medium flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>
              {isFr
                ? `Un e-mail de réinitialisation vient d’être envoyé à ${email}. Vérifiez votre boîte de réception.`
                : `A password reset link has been sent to ${email}. Check your inbox.`}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {view === 'signup' && (
            <>
              <label className="block space-y-1 text-xs font-medium text-zinc-700">
                <span>{isFr ? 'Nom complet' : 'Full name'}</span>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rakoto Jean"
                    className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:bg-white"
                  />
                </div>
              </label>

              <label className="block space-y-1 text-xs font-medium text-zinc-700">
                <span>
                  {isFr
                    ? 'Téléphone mobile (rappels SMS T-15 min)'
                    : 'Mobile phone (for T-15 min SMS alerts)'}
                </span>
                <div className="relative">
                  <Phone className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                  <input
                    type="tel"
                    inputMode="tel"
                    maxLength={24}
                    autoComplete="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="034 12 345 67"
                    className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] font-mono text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:bg-white"
                  />
                </div>
              </label>
            </>
          )}

          <label className="block space-y-1 text-xs font-medium text-zinc-700">
            <span>{isFr ? 'Adresse e-mail' : 'Email address'}</span>
            <div className="relative">
              <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
              <input
                type="email"
                required
                maxLength={120}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="rakoto@ankatso.mg"
                className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:bg-white"
              />
            </div>
          </label>

          {view !== 'reset' && (
            <label className="block space-y-1 text-xs font-medium text-zinc-700">
              <div className="flex items-center justify-between">
                <span>{isFr ? 'Mot de passe' : 'Password'}</span>
                {view === 'login' && (
                  <button
                    type="button"
                    onClick={() => handleSwitchView('reset')}
                    className="text-[11px] font-semibold text-zinc-600 hover:text-zinc-900 hover:underline"
                  >
                    {isFr ? 'Mot de passe oublié ?' : 'Forgot password?'}
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={view === 'signup' ? 6 : 1}
                  maxLength={128}
                  autoComplete={
                    view === 'signup' ? 'new-password' : 'current-password'
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-11 py-2.5 min-h-[44px] text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? isFr
                        ? 'Masquer le mot de passe'
                        : 'Hide password'
                      : isFr
                        ? 'Afficher le mot de passe'
                        : 'Show password'
                  }
                  className="absolute right-2 top-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center text-zinc-500 hover:text-zinc-900 rounded-lg"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {view === 'signup' && (
                <span className="block text-[11px] text-zinc-500">
                  {isFr ? 'Minimum 6 caractères' : 'At least 6 characters'}
                </span>
              )}
            </label>
          )}

          {view === 'signup' && (
            <label className="block space-y-1 text-xs font-medium text-zinc-700">
              <span>
                {isFr ? 'Confirmer le mot de passe' : 'Confirm password'}
              </span>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] text-sm border border-zinc-200 rounded-xl bg-[#f6f6f4] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:bg-white"
                />
              </div>
            </label>
          )}

          <button
            type="submit"
            disabled={isBusy}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] disabled:opacity-60 rounded-full transition-all"
          >
            {isBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : view === 'signup' ? (
              <UserPlus className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>
              {view === 'signup'
                ? bookingRequiredContext
                  ? isFr
                    ? 'Créer mon compte et continuer'
                    : 'Create account & continue'
                  : isFr
                    ? 'Créer mon compte'
                    : 'Create account'
                : view === 'reset'
                  ? isFr
                    ? 'Envoyer le lien'
                    : 'Send reset link'
                  : bookingRequiredContext
                    ? isFr
                      ? 'Se connecter et continuer'
                      : 'Sign in & continue'
                    : isFr
                      ? 'Se connecter'
                      : 'Sign in'}
            </span>
          </button>

          {view === 'reset' && (
            <button
              type="button"
              onClick={() => handleSwitchView('login')}
              className="w-full min-h-[40px] text-xs font-semibold text-zinc-600 hover:text-zinc-900"
            >
              {isFr ? 'Retour à la connexion' : 'Back to login'}
            </button>
          )}
        </form>

        {view !== 'reset' && (
          <>
            <div className="relative flex items-center py-0.5">
              <div className="flex-1 border-t border-zinc-200" />
              <span className="px-3 text-[11px] font-medium text-zinc-400">
                {isFr ? 'ou' : 'or'}
              </span>
              <div className="flex-1 border-t border-zinc-200" />
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleGoogleClick()}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-300 rounded-full transition-colors disabled:opacity-60"
            >
              <svg
                className="w-4 h-4 shrink-0"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.23 1.18-3.25 0-6.01-2.2-7-5.16H1.01v3.14C3.03 21.17 7.19 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5 14.01c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.15H1.01C.37 7.42 0 8.85 0 11.65s.37 4.23 1.01 5.5l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.79 0 3.4.62 4.67 1.83l3.5-3.5C18.07 1.19 15.29 0 12 0 7.19 0 3.03 2.83 1.01 6.85l3.99 3.14c.99-2.96 3.75-5.24 7-5.24Z"
                />
              </svg>
              <span>
                {isFr ? 'Continuer avec Google' : 'Continue with Google'}
              </span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
