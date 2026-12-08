import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as AuthStore from "@/lib/_core/auth";
import {
  lock as lockKeys,
  getIdentityPublicKeyB64Url,
  provisionIdentity,
  unlockWithEntropy,
  unlockWithPhrase,
} from "@/lib/hami-crypto";
import { trpc } from "@/lib/trpc";

export type AccountProfile = {
  displayName: string;
  email: string;
  phone: string;
  username: string;
  authMethod: "email" | "phone" | "google" | "facebook" | "apple";
  passwordSet: boolean;
  bio?: string;
  avatarUrl?: string;
};

export type E2eeStatus = "unknown" | "needs-setup" | "locked" | "skipped" | "ready";

type HamiProfileRow = {
  username: string;
  displayName: string;
  connectionMode: "Partner" | "Family" | "Friends" | "Private group";
  bio: string | null;
  avatarUrl: string | null;
  avatarStorageKey: string | null;
  avatarDekPersonal: string | null;
  city: string | null;
  timezone: string | null;
};

type AccountContextValue = {
  profile: AccountProfile | null;
  userId: string | null;
  hamiProfile: HamiProfileRow | null;
  emailVerified: boolean;
  e2eeStatus: E2eeStatus;
  recoveryPhrase: string | null;
  isReady: boolean;
  isSignedIn: boolean;
  register: (email: string, password: string, name?: string) => Promise<{ ok: boolean; error?: string }>;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  updateProfile: (updates: Partial<AccountProfile> & { city?: string; timezone?: string; connectionMode?: HamiProfileRow["connectionMode"]; dateOfBirthPersonal?: string | null; dateOfBirthConnection?: string | null }) => Promise<void>;
  verifyEmail: (code: string) => Promise<{ ok: boolean; error?: string }>;
  resendVerification: () => Promise<{ ok: boolean; error?: string; sent?: boolean }>;
  requestPasswordReset: (email: string) => Promise<void>;
  confirmPasswordReset: (email: string, code: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  setupKeys: () => Promise<string>;
  restoreKeys: (phrase: string) => Promise<{ ok: boolean; error?: string }>;
  skipUnlock: () => void;
  deleteAccount: (password: string) => Promise<{ ok: boolean; error?: string }>;
  exportData: () => Promise<unknown>;
};

const AccountContext = createContext<AccountContextValue | null>(null);

function errorMessage(error: unknown, fallback: string): string {
  const message = (error as { message?: string })?.message;
  return typeof message === "string" && message.length > 0 ? message : fallback;
}

function toAccountProfile(user: AuthStore.SafeUser, hami: HamiProfileRow | null): AccountProfile {
  return {
    displayName: hami?.displayName ?? user.name ?? (user.email?.split("@")[0] ?? "You"),
    email: user.email ?? "",
    phone: "",
    username: hami?.username ?? "",
    authMethod: "email",
    passwordSet: true,
    bio: hami?.bio ?? undefined,
    avatarUrl: hami?.avatarUrl ?? undefined,
  };
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const [user, setUser] = useState<AuthStore.SafeUser | null>(null);
  const [hamiProfile, setHamiProfile] = useState<HamiProfileRow | null>(null);
  const [e2eeStatus, setE2eeStatus] = useState<E2eeStatus>("unknown");
  const [recoveryPhrase, setRecoveryPhrase] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const booted = useRef(false);

  const hardSignOut = useCallback(async () => {
    try {
      await utils.client.auth.logout.mutate({});
    } catch {
      // Logout is best-effort; local state is always cleared.
    }
    await AuthStore.clearSessionTokens();
    lockKeys();
    setUser(null);
    setHamiProfile(null);
    setE2eeStatus("unknown");
    setRecoveryPhrase(null);
  }, [utils]);

  useEffect(() => {
    AuthStore.setSessionExpiredHandler(() => void hardSignOut());
    return () => AuthStore.setSessionExpiredHandler(null);
  }, [hardSignOut]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void (async () => {
      try {
        const hasRefresh = await AuthStore.getRefreshToken();
        if (!hasRefresh) {
          setIsReady(true);
          return;
        }
        const refreshed = await AuthStore.refreshSession();
        if (!refreshed) {
          await AuthStore.clearSessionTokens();
          setIsReady(true);
          return;
        }
        const me = await utils.client.auth.me.query();
        if (!me) {
          await AuthStore.clearSessionTokens();
          setIsReady(true);
          return;
        }
        setUser(me);
        try {
          const profile = await utils.client.profile.me.query();
          setHamiProfile((profile as HamiProfileRow | undefined) ?? null);
        } catch {
          setHamiProfile(null);
        }
        const entropy = await AuthStore.getStoredEntropy();
        if (entropy) {
          try {
            unlockWithEntropy(entropy);
            await utils.client.keys.publish.mutate({ publicKey: getIdentityPublicKeyB64Url() });
            setE2eeStatus("ready");
          } catch {
            setE2eeStatus("locked");
          }
        } else {
          try {
            const existing = await utils.client.keys.get.query({ userId: me.id });
            setE2eeStatus(existing ? "locked" : "needs-setup");
          } catch {
            setE2eeStatus("needs-setup");
          }
        }
      } finally {
        setIsReady(true);
      }
    })();
  }, [utils]);

  const syncE2eeAfterAuth = useCallback(
    async (signedIn: AuthStore.SafeUser) => {
      const entropy = await AuthStore.getStoredEntropy();
      if (entropy) {
        try {
          unlockWithEntropy(entropy);
          await utils.client.keys.publish.mutate({ publicKey: getIdentityPublicKeyB64Url() });
          setE2eeStatus("ready");
          return;
        } catch {
          setE2eeStatus("locked");
          return;
        }
      }
      try {
        const existing = await utils.client.keys.get.query({ userId: signedIn.id });
        setE2eeStatus(existing ? "locked" : "needs-setup");
      } catch {
        setE2eeStatus("needs-setup");
      }
    },
    [utils],
  );

  const value = useMemo<AccountContextValue>(() => {
    const profile = user ? toAccountProfile(user, hamiProfile) : null;
    return {
      profile,
      userId: user?.id ?? null,
      hamiProfile,
      emailVerified: user?.emailVerified ?? false,
      e2eeStatus,
      recoveryPhrase,
      isReady,
      isSignedIn: Boolean(user),
      register: async (email, password, name) => {
        try {
          const result = await utils.client.auth.register.mutate({ email, password, name });
          await AuthStore.setSession({ accessToken: result.accessToken, refreshToken: result.refreshToken });
          setUser(result.user);
          setHamiProfile(null);
          setE2eeStatus("needs-setup");
          return { ok: true };
        } catch (error) {
          return { ok: false, error: errorMessage(error, "Registration failed") };
        }
      },
      signIn: async (email, password) => {
        try {
          const result = await utils.client.auth.login.mutate({ email, password });
          await AuthStore.setSession({ accessToken: result.accessToken, refreshToken: result.refreshToken });
          setUser(result.user);
          try {
            const hami = await utils.client.profile.me.query();
            setHamiProfile((hami as HamiProfileRow | undefined) ?? null);
          } catch {
            setHamiProfile(null);
          }
          await syncE2eeAfterAuth(result.user);
          return { ok: true };
        } catch (error) {
          return { ok: false, error: errorMessage(error, "Sign in failed") };
        }
      },
      signOut: hardSignOut,
      updateProfile: async (updates) => {
        const current = await utils.client.profile.me.query();
        const saved = await utils.client.profile.save.mutate({
          username: updates.username ?? current?.username ?? `user${Date.now().toString(36)}`,
          displayName: updates.displayName ?? current?.displayName ?? user?.name ?? "You",
          connectionMode: updates.connectionMode ?? current?.connectionMode ?? "Partner",
          avatarUrl: updates.avatarUrl || current?.avatarUrl || null,
          bio: updates.bio ?? current?.bio ?? null,
          city: updates.city ?? (current as { city?: string | null } | null)?.city ?? null,
          timezone: updates.timezone ?? (current as { timezone?: string | null } | null)?.timezone ?? null,
          dateOfBirthPersonal: updates.dateOfBirthPersonal !== undefined ? updates.dateOfBirthPersonal : ((current as { dobPersonal?: string | null } | null)?.dobPersonal ?? null),
          dateOfBirthConnection: updates.dateOfBirthConnection !== undefined ? updates.dateOfBirthConnection : ((current as { dobConnection?: string | null } | null)?.dobConnection ?? null),
        });
        setHamiProfile(saved as HamiProfileRow);
      },
      verifyEmail: async (code) => {
        try {
          await utils.client.auth.verifyEmail.mutate({ code });
          setUser((current) => (current ? { ...current, emailVerified: true } : current));
          return { ok: true };
        } catch (error) {
          return { ok: false, error: errorMessage(error, "Verification failed") };
        }
      },
      resendVerification: async () => {
        try {
          const result = await utils.client.auth.requestVerification.mutate();
          if (result.alreadyVerified) setUser((current) => (current ? { ...current, emailVerified: true } : current));
          return { ok: true, sent: result.sent };
        } catch (error) {
          return { ok: false, error: errorMessage(error, "Could not resend the code") };
        }
      },
      requestPasswordReset: async (email) => {
        await utils.client.auth.requestPasswordReset.mutate({ email });
      },
      confirmPasswordReset: async (email, code, newPassword) => {
        try {
          await utils.client.auth.confirmPasswordReset.mutate({ email, code, newPassword });
          return { ok: true };
        } catch (error) {
          return { ok: false, error: errorMessage(error, "Reset failed") };
        }
      },
      changePassword: async (currentPassword, newPassword) => {
        try {
          const result = await utils.client.auth.changePassword.mutate({ currentPassword, newPassword });
          await AuthStore.setSession({ accessToken: result.accessToken, refreshToken: result.refreshToken });
          return { ok: true };
        } catch (error) {
          return { ok: false, error: errorMessage(error, "Could not change the password") };
        }
      },
      setupKeys: async () => {
        const { phrase, entropyHex } = provisionIdentity();
        await AuthStore.setStoredEntropy(entropyHex);
        await utils.client.keys.publish.mutate({ publicKey: getIdentityPublicKeyB64Url() });
        setRecoveryPhrase(phrase);
        setE2eeStatus("ready");
        return phrase;
      },
      restoreKeys: async (phrase) => {
        try {
          const { entropyHex } = unlockWithPhrase(phrase);
          await AuthStore.setStoredEntropy(entropyHex);
          await utils.client.keys.publish.mutate({ publicKey: getIdentityPublicKeyB64Url() });
          setE2eeStatus("ready");
          return { ok: true };
        } catch {
          return { ok: false, error: "That recovery phrase is not valid." };
        }
      },
      // "skipped" lets the router past the restore-keys gate (index only
      // redirects "needs-setup"/"locked"); every cryptoReady check already
      // treats non-"ready" as locked, so encrypted content stays gated.
      skipUnlock: () => setE2eeStatus("skipped"),
      deleteAccount: async (password) => {
        try {
          await utils.client.account.deleteAccount.mutate({ password });
          await AuthStore.clearAllSecureItems();
          lockKeys();
          setUser(null);
          setHamiProfile(null);
          setE2eeStatus("unknown");
          setRecoveryPhrase(null);
          return { ok: true };
        } catch (error) {
          return { ok: false, error: errorMessage(error, "Could not delete the account") };
        }
      },
      exportData: async () => utils.client.account.exportData.query(),
    };
  }, [user, hamiProfile, e2eeStatus, recoveryPhrase, isReady, utils, hardSignOut, syncE2eeAfterAuth]);

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount() {
  const value = useContext(AccountContext);
  if (!value) throw new Error("useAccount must be used within AccountProvider");
  return value;
}
