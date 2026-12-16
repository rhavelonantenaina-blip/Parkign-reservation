import { FirebaseError, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  getRedirectResult,
  linkWithCredential,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { AuthNotice, AuthUserSummary, Lang } from '../domain/types';
import { auth, googleProvider } from '../firebase/client';
import { ensureUserProfile } from '../repositories/userRepository';

function toUserSummary(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
    isAnonymous: user.isAnonymous,
    tenantId: user.tenantId,
  };
}

export function subscribeAuthState(
  onChange: (user: AuthUserSummary | null) => void,
): () => void {
  return onAuthStateChanged(auth, (firebaseUser) => {
    const summary = toUserSummary(firebaseUser);
    onChange(summary);
    if (summary) {
      void ensureUserProfile(summary);
    }
  });
}

export function validateBackofficePassword(
  password: string,
  lang: Lang,
): { valid: true } | { valid: false; error: string } {
  const isFr = lang === 'fr';
  if (password.length < 6) {
    return {
      valid: false,
      error: isFr
        ? 'Le mot de passe doit contenir au moins 6 caractères.'
        : 'Password must be at least 6 characters long.',
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      error: isFr
        ? 'Le mot de passe ne doit pas dépasser 128 caractères.'
        : 'Password must be at most 128 characters long.',
    };
  }
  return { valid: true };
}

export function mapFirebaseAuthError(err: unknown, lang: Lang): AuthNotice {
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  const code = err instanceof FirebaseError ? err.code : '';
  const isFr = lang === 'fr';

  if (code === 'auth/email-already-in-use') {
    return {
      tone: 'amber',
      showNewTabHint: false,
      message: isFr
        ? 'Cette adresse e-mail est déjà associée à un compte. Connectez-vous avec votre mot de passe ou réinitialisez-le.'
        : 'An account with this email already exists. Please sign in or reset your password.',
    };
  }

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return {
      tone: 'red',
      showNewTabHint: false,
      message: isFr
        ? 'Adresse e-mail ou mot de passe incorrect. Vérifiez vos identifiants et réessayez.'
        : 'Incorrect email or password. Please verify your credentials and try again.',
    };
  }

  if (code === 'auth/invalid-email') {
    return {
      tone: 'red',
      showNewTabHint: false,
      message: isFr
        ? 'Format d’adresse e-mail invalide.'
        : 'Invalid email address format.',
    };
  }

  if (code === 'auth/weak-password') {
    return {
      tone: 'red',
      showNewTabHint: false,
      message: isFr
        ? 'Le mot de passe est trop court : choisissez au moins 6 caractères.'
        : 'Password is too weak: please use at least 6 characters.',
    };
  }

  if (code === 'auth/too-many-requests') {
    return {
      tone: 'amber',
      showNewTabHint: false,
      message: isFr
        ? 'Trop de tentatives échouées. Veuillez patienter quelques minutes avant de réessayer.'
        : 'Too many failed attempts. Please wait a few minutes and try again.',
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      tone: 'red',
      showNewTabHint: false,
      message: isFr
        ? 'La méthode E-mail / Mot de passe doit être activée dans la console Firebase (Authentication → Sign-in method → Email/Password).'
        : 'Email/Password sign-in must be enabled in Firebase Console (Authentication → Sign-in method → Email/Password).',
    };
  }

  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return {
      tone: 'amber',
      showNewTabHint: inIframe,
      message: isFr
        ? 'La fenêtre de connexion Google a été fermée avant la fin de l’authentification. Réessayez en laissant la fenêtre ouverte jusqu’à la confirmation.'
        : 'The Google sign-in window was closed before completing authentication. Please try again and keep the window open until confirmed.',
    };
  }

  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return {
      tone: 'red',
      showNewTabHint: true,
      message: isFr
        ? inIframe
          ? 'Votre navigateur bloque la fenêtre Google dans cet aperçu intégré. Ouvrez l’application dans un nouvel onglet pour vous connecter avec Google, ou utilisez l’e-mail et le mot de passe.'
          : 'Le navigateur a bloqué la fenêtre de connexion Google. Autorisez les fenêtres surgissantes (pop-ups) ou ouvrez l’application dans un nouvel onglet.'
        : inIframe
          ? 'Your browser blocked the Google popup inside this embedded preview. Open the app in a new tab to sign in with Google, or use email and password.'
          : 'Your browser blocked the Google sign-in popup. Please allow popups for this site or open the app in a new tab.',
    };
  }

  if (code === 'auth/unauthorized-domain') {
    return {
      tone: 'red',
      showNewTabHint: false,
      message: isFr
        ? 'Ce domaine n’est pas encore autorisé dans Firebase Authentication. Ajoutez ce domaine dans la console Firebase.'
        : 'This domain is not authorized in Firebase Authentication yet. Add this domain in the Firebase console.',
    };
  }

  if (code === 'auth/network-request-failed') {
    return {
      tone: 'red',
      showNewTabHint: false,
      message: isFr
        ? 'Impossible de joindre le service d’authentification. Vérifiez votre connexion Internet puis réessayez.'
        : 'Unable to reach authentication servers. Check your internet connection and try again.',
    };
  }

  return {
    tone: 'red',
    showNewTabHint: inIframe && !code.startsWith('auth/'),
    message:
      err instanceof Error
        ? err.message
        : isFr
          ? 'Échec de l’authentification.'
          : 'Authentication failed.',
  };
}

export async function consumeGoogleRedirectResult(
  lang: Lang,
): Promise<{ user: AuthUserSummary | null; notice: AuthNotice | null }> {
  try {
    const result = await getRedirectResult(auth);
    if (!result?.user) {
      return { user: null, notice: null };
    }
    const summary = toUserSummary(result.user);
    if (summary) {
      await ensureUserProfile(summary);
    }
    return { user: summary, notice: null };
  } catch (err) {
    return { user: null, notice: mapFirebaseAuthError(err, lang) };
  }
}

export async function signInWithGoogleAccount(
  lang: Lang,
): Promise<{ ok: true } | { ok: false; notice: AuthNotice }> {
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  try {
    await signInWithPopup(auth, googleProvider);
    return { ok: true };
  } catch (err) {
    const code = err instanceof FirebaseError ? err.code : '';
    if (
      !inIframe &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment')
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return { ok: true };
      } catch (redirectErr) {
        return { ok: false, notice: mapFirebaseAuthError(redirectErr, lang) };
      }
    }
    return { ok: false, notice: mapFirebaseAuthError(err, lang) };
  }
}

export async function registerWithEmailAccount(params: {
  fullName: string;
  email: string;
  password: string;
  phoneNumber?: string;
  sendVerification?: boolean;
  lang: Lang;
}): Promise<
  { ok: true; user: AuthUserSummary } | { ok: false; notice: AuthNotice }
> {
  const { fullName, email, password, phoneNumber, sendVerification, lang } =
    params;
  const isFr = lang === 'fr';
  const cleanName = fullName.trim().slice(0, 80);
  const cleanEmail = email.trim().toLowerCase().slice(0, 120);
  const cleanPhone = phoneNumber?.trim().slice(0, 24) || '';

  if (cleanName.length < 2) {
    return {
      ok: false,
      notice: {
        tone: 'red',
        message: isFr
          ? 'Indiquez votre nom complet (minimum 2 caractères).'
          : 'Please enter your full name (at least 2 characters).',
      },
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      notice: {
        tone: 'red',
        message: isFr
          ? 'Veuillez saisir une adresse e-mail valide.'
          : 'Please enter a valid email address.',
      },
    };
  }

  if (password.length < 6) {
    return {
      ok: false,
      notice: {
        tone: 'red',
        message: isFr
          ? 'Le mot de passe doit contenir au moins 6 caractères.'
          : 'Password must be at least 6 characters long.',
      },
    };
  }

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      cleanEmail,
      password,
    );
    await updateProfile(credential.user, { displayName: cleanName });
    if (sendVerification) {
      await sendEmailVerification(credential.user).catch(() => {});
    }
    const summary: AuthUserSummary = {
      uid: credential.user.uid,
      email: credential.user.email,
      displayName: cleanName,
      emailVerified: credential.user.emailVerified,
      isAnonymous: credential.user.isAnonymous,
      tenantId: credential.user.tenantId,
    };
    await ensureUserProfile(summary, { phoneNumber: cleanPhone });
    return { ok: true, user: summary };
  } catch (err) {
    return { ok: false, notice: mapFirebaseAuthError(err, lang) };
  }
}

export function generateStrongBackofficePassword(length = 12): string {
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

export async function ensurePrimaryEmailPasswordSession(params: {
  fullName: string;
  email: string;
  password: string;
  lang: Lang;
}): Promise<AuthUserSummary> {
  const { fullName, email, password, lang } = params;
  const isFr = lang === 'fr';
  const cleanName = fullName.trim().slice(0, 80);
  const cleanEmail = email.trim().toLowerCase().slice(0, 120);

  const currentUser = auth.currentUser;
  if (
    currentUser &&
    !currentUser.isAnonymous &&
    currentUser.email?.trim().toLowerCase() === cleanEmail
  ) {
    const hasPasswordProvider = currentUser.providerData.some(
      (p) => p.providerId === 'password',
    );
    if (!hasPasswordProvider && password) {
      try {
        await linkWithCredential(
          currentUser,
          EmailAuthProvider.credential(cleanEmail, password),
        );
      } catch (linkErr) {
        if (
          linkErr instanceof FirebaseError &&
          linkErr.code === 'auth/operation-not-allowed'
        ) {
          throw new Error(mapFirebaseAuthError(linkErr, lang).message);
        }
        // Ignore provider-already-linked or credential-already-in-use and continue with verified session
      }
    }
    const summary = toUserSummary(auth.currentUser);
    if (summary) {
      await ensureUserProfile(summary);
      return summary;
    }
  }

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      cleanEmail,
      password,
    );
    if (cleanName) {
      await updateProfile(credential.user, { displayName: cleanName }).catch(
        () => {},
      );
    }
    const summary: AuthUserSummary = {
      uid: credential.user.uid,
      email: credential.user.email,
      displayName: cleanName || credential.user.displayName,
      emailVerified: credential.user.emailVerified,
      isAnonymous: credential.user.isAnonymous,
      tenantId: credential.user.tenantId,
    };
    await ensureUserProfile(summary);
    return summary;
  } catch (err) {
    if (err instanceof FirebaseError && err.code === 'auth/email-already-in-use') {
      try {
        const signed = await signInWithEmailAndPassword(
          auth,
          cleanEmail,
          password,
        );
        const summary = toUserSummary(signed.user);
        if (!summary) {
          throw new Error(
            isFr ? 'Session utilisateur introuvable.' : 'User session unavailable.',
          );
        }
        await ensureUserProfile(summary);
        return summary;
      } catch (signErr) {
        if (
          signErr instanceof FirebaseError &&
          (signErr.code === 'auth/invalid-credential' ||
            signErr.code === 'auth/wrong-password')
        ) {
          throw new Error(
            isFr
              ? `L’adresse ${cleanEmail} existe déjà dans Firebase Auth. Saisissez son mot de passe actuel, réinitialisez-le par e-mail, ou utilisez un autre e-mail.`
              : `Email ${cleanEmail} already exists in Firebase Auth. Enter its current password, reset it via email, or use another email.`,
          );
        }
        throw new Error(mapFirebaseAuthError(signErr, lang).message);
      }
    }
    throw new Error(mapFirebaseAuthError(err, lang).message);
  }
}

/**
 * Creates a Firebase Auth Email/Password login for a backoffice staff member
 * using an isolated secondary Firebase App instance so the active SuperAdmin/Admin
 * session in the browser is never interrupted.
 */
export async function provisionStaffAuthAccount(params: {
  email: string;
  password: string;
  fullName: string;
  lang: Lang;
}): Promise<
  | { ok: true; status: 'created'; uid: string }
  | { ok: true; status: 'already_exists' }
  | { ok: false; error: string }
> {
  const { email, password, fullName, lang } = params;
  const cleanEmail = email.trim().toLowerCase().slice(0, 120);
  const cleanName = fullName.trim().slice(0, 80);

  const policy = validateBackofficePassword(password, lang);
  if (!policy.valid) {
    return { ok: false, error: policy.error };
  }

  const secondaryApp =
    getApps().find((a) => a.name === 'backoffice-provisioner') ||
    initializeApp(firebaseConfig, 'backoffice-provisioner');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      cleanEmail,
      password,
    );
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    }
    const createdUid = cred.user.uid;
    await signOut(secondaryAuth).catch(() => {});
    return { ok: true, status: 'created', uid: createdUid };
  } catch (err) {
    if (err instanceof FirebaseError && err.code === 'auth/email-already-in-use') {
      try {
        const existingCred = await signInWithEmailAndPassword(
          secondaryAuth,
          cleanEmail,
          password,
        );
        const existingUid = existingCred.user.uid;
        await signOut(secondaryAuth).catch(() => {});
        return { ok: true, status: 'created', uid: existingUid };
      } catch {
        await signOut(secondaryAuth).catch(() => {});
        return { ok: true, status: 'already_exists' };
      }
    }
    await signOut(secondaryAuth).catch(() => {});
    const mapped = mapFirebaseAuthError(err, lang);
    return { ok: false, error: mapped.message };
  }
}

export async function signInWithEmailAccount(params: {
  email: string;
  password: string;
  lang: Lang;
}): Promise<
  { ok: true; user: AuthUserSummary } | { ok: false; notice: AuthNotice }
> {
  const { email, password, lang } = params;
  const isFr = lang === 'fr';
  const cleanEmail = email.trim().toLowerCase().slice(0, 120);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      notice: {
        tone: 'red',
        message: isFr
          ? 'Veuillez saisir une adresse e-mail valide.'
          : 'Please enter a valid email address.',
      },
    };
  }

  if (!password) {
    return {
      ok: false,
      notice: {
        tone: 'red',
        message: isFr
          ? 'Veuillez saisir votre mot de passe.'
          : 'Please enter your password.',
      },
    };
  }

  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      cleanEmail,
      password,
    );
    const summary = toUserSummary(credential.user);
    if (!summary) {
      return {
        ok: false,
        notice: {
          tone: 'red',
          message: isFr
            ? 'Session utilisateur introuvable.'
            : 'User session unavailable.',
        },
      };
    }
    await ensureUserProfile(summary);
    return { ok: true, user: summary };
  } catch (err) {
    return { ok: false, notice: mapFirebaseAuthError(err, lang) };
  }
}

export async function sendAccountPasswordReset(params: {
  email: string;
  lang: Lang;
}): Promise<{ ok: true } | { ok: false; notice: AuthNotice }> {
  const { email, lang } = params;
  const isFr = lang === 'fr';
  const cleanEmail = email.trim().toLowerCase().slice(0, 120);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      notice: {
        tone: 'red',
        message: isFr
          ? 'Saisissez votre adresse e-mail pour recevoir le lien de réinitialisation.'
          : 'Enter your email address to receive a password reset link.',
      },
    };
  }

  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return { ok: true };
  } catch (err) {
    return { ok: false, notice: mapFirebaseAuthError(err, lang) };
  }
}

export async function sendCurrentUserEmailVerification(
  lang: Lang,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const current = auth.currentUser;
  if (!current) {
    return {
      ok: false,
      message: lang === 'fr' ? 'Session non connectée.' : 'Not signed in.',
    };
  }
  try {
    await sendEmailVerification(current);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err, lang).message };
  }
}

export async function reloadCurrentAuthUser(): Promise<AuthUserSummary | null> {
  const current = auth.currentUser;
  if (!current) return null;
  await reload(current);
  return toUserSummary(auth.currentUser);
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}
