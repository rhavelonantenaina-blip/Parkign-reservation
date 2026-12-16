import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AuthNotice,
  AuthUserSummary,
  consumeGoogleRedirectResult,
  Lang,
  registerWithEmailAccount,
  reloadCurrentAuthUser,
  sendAccountPasswordReset,
  sendCurrentUserEmailVerification,
  signInWithEmailAccount,
  signInWithGoogleAccount,
  signOutAccount,
  subscribeAuthState,
} from '@backend';

export function useAuthSession(lang: Lang) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<AuthNotice | null>(null);
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;

  useEffect(() => {
    void consumeGoogleRedirectResult(langRef.current).then((res) => {
      if (res.user) {
        setUser(res.user);
        setAuthNotice(null);
      } else if (res.notice) {
        setAuthNotice(res.notice);
      }
    });
    return subscribeAuthState((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setAuthNotice(null);
      }
    });
  }, []);

  const signIn = useCallback(async (): Promise<AuthNotice | null> => {
    if (signingIn) return null;
    setAuthNotice(null);
    setSigningIn(true);
    try {
      const result = await signInWithGoogleAccount(lang);
      if (result.ok === false) {
        setAuthNotice(result.notice);
        return result.notice;
      }
      return null;
    } finally {
      setSigningIn(false);
    }
  }, [lang, signingIn]);

  const signInWithEmail = useCallback(
    async (params: {
      email: string;
      password: string;
    }): Promise<{ ok: true } | { ok: false; notice: AuthNotice }> => {
      setAuthNotice(null);
      setSigningIn(true);
      try {
        const result = await signInWithEmailAccount({
          email: params.email,
          password: params.password,
          lang,
        });
        if (result.ok === false) {
          return result;
        }
        setUser(result.user);
        return { ok: true };
      } finally {
        setSigningIn(false);
      }
    },
    [lang],
  );

  const registerWithEmail = useCallback(
    async (params: {
      fullName: string;
      email: string;
      password: string;
      phoneNumber?: string;
      sendVerification?: boolean;
    }): Promise<{ ok: true } | { ok: false; notice: AuthNotice }> => {
      setAuthNotice(null);
      setSigningIn(true);
      try {
        const result = await registerWithEmailAccount({
          fullName: params.fullName,
          email: params.email,
          password: params.password,
          phoneNumber: params.phoneNumber,
          sendVerification: params.sendVerification,
          lang,
        });
        if (result.ok === false) {
          return result;
        }
        setUser(result.user);
        return { ok: true };
      } finally {
        setSigningIn(false);
      }
    },
    [lang],
  );

  const sendPasswordReset = useCallback(
    async (
      email: string,
    ): Promise<{ ok: true } | { ok: false; notice: AuthNotice }> => {
      return sendAccountPasswordReset({ email, lang });
    },
    [lang],
  );

  const resendVerificationEmail = useCallback(async () => {
    return sendCurrentUserEmailVerification(lang);
  }, [lang]);

  const refreshUser = useCallback(async (): Promise<AuthUserSummary | null> => {
    const updated = await reloadCurrentAuthUser();
    setUser(updated);
    return updated;
  }, []);

  const signOut = useCallback(async () => {
    await signOutAccount();
  }, []);

  const dismissNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  return {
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
  };
}
