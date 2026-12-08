import { useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert } from "react-native";
import { showAlert } from "@/lib/alert";

import { countdownText, daysUntilNext, isTodayForTimezone, parseDateOnly, yearsSince } from "@/lib/couple-dates";
import { decryptText, encryptText, HamiCryptoError, isUnlocked } from "@/lib/hami-crypto";
import { useAccount } from "@/lib/account-context";
import { useRefreshOnFocus } from "@/hooks/use-refresh-on-focus";
import { trpc } from "@/lib/trpc";

export type DateCountdown = { label: string; days: number; text: string; isToday: boolean; years: number | null };

function viewerLabel(timezone: string | null | undefined, at: Date): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

function tryDecrypt(cipher: string | null | undefined, connId: string | null, peerKey: string | null): string | null {
  if (!cipher) return null;
  try {
    const text = decryptText(connId, peerKey, "dates", cipher);
    return parseDateOnly(text) ? text : null;
  } catch (error) {
    if (error instanceof HamiCryptoError) return null;
    throw error;
  }
}

/**
 * Device-side couple dates: birthdays and anniversary are decrypted on the
 * phone and all reminders computed locally — the server only ever sees
 * ciphertext. Each partner evaluates "today" in their own timezone.
 */
export function useCoupleDates() {
  const { e2eeStatus, updateProfile } = useAccount();
  const cryptoReady = e2eeStatus === "ready" && isUnlocked();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const connection = connectionsQuery.data?.[0] ?? null;
  const peerKey = connection?.peer?.identityPublicKey ?? null;
  const peerName = connection?.peer?.displayName || "Your person";
  const profileQuery = trpc.profile.me.useQuery(undefined, { refetchOnWindowFocus: false });
  const relationshipQuery = trpc.relationships.get.useQuery(
    { connectionId: connection?.id ?? "" },
    { enabled: Boolean(connection), refetchOnWindowFocus: false },
  );
  const conversationsQuery = trpc.conversations.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const ensurePrivate = trpc.conversations.ensurePrivate.useMutation();
  const sendMutation = trpc.chat.send.useMutation();
  useRefreshOnFocus(() => {
    void connectionsQuery.refetch();
    void profileQuery.refetch();
    void relationshipQuery.refetch();
    void conversationsQuery.refetch();
  });
  const backfilled = useRef(false);
  const [wishes, setWishes] = useState<Record<string, boolean>>({});

  const me = profileQuery.data ?? null;
  const viewerTimezone = (me as { timezone?: string | null } | null)?.timezone ?? null;

  const dates = useMemo(() => {
    if (!cryptoReady) return { ownDob: null as string | null, peerDob: null as string | null, anniversary: null as string | null };
    const ownDob = tryDecrypt((me as { dobPersonal?: string | null } | null)?.dobPersonal ?? null, null, null);
    const peerDob = connection ? tryDecrypt(connection.peer?.dateOfBirth ?? null, connection.id, peerKey) : null;
    const anniversary = connection
      ? tryDecrypt((relationshipQuery.data as { anniversaryCipher?: string | null } | null)?.anniversaryCipher ?? null, connection.id, peerKey)
      : null;
    return { ownDob, peerDob, anniversary };
  }, [cryptoReady, me, connection, peerKey, relationshipQuery.data]);

  // Backfill: a birthday saved while solo gains its connection envelope once
  // a partner connects, so both sides stay in sync without user action.
  useEffect(() => {
    if (!connection || !peerKey || !cryptoReady || backfilled.current) return;
    const personal = (me as { dobPersonal?: string | null } | null)?.dobPersonal ?? null;
    const shared = (me as { dobConnection?: string | null } | null)?.dobConnection ?? null;
    if (!personal || shared || !dates.ownDob) return;
    backfilled.current = true;
    void updateProfile({ dateOfBirthConnection: encryptText(connection.id, peerKey, "dates", dates.ownDob) }).catch(() => {
      backfilled.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, peerKey, cryptoReady, dates.ownDob]);

  const now = useMemo(() => new Date(), []);
  const todayLabel = viewerLabel(viewerTimezone, now);

  const partnerBirthday = useMemo<DateCountdown | null>(() => {
    if (!dates.peerDob) return null;
    const parsed = parseDateOnly(dates.peerDob);
    if (!parsed) return null;
    const days = daysUntilNext(parsed.month, parsed.day, viewerTimezone, now);
    return { label: dates.peerDob, days, text: countdownText(days), isToday: days === 0, years: null };
  }, [dates.peerDob, viewerTimezone, now]);

  const anniversary = useMemo<DateCountdown | null>(() => {
    if (!dates.anniversary) return null;
    const parsed = parseDateOnly(dates.anniversary);
    if (!parsed) return null;
    const days = daysUntilNext(parsed.month, parsed.day, viewerTimezone, now);
    return { label: dates.anniversary, days, text: countdownText(days), isToday: days === 0, years: yearsSince(dates.anniversary, viewerTimezone, now) };
  }, [dates.anniversary, viewerTimezone, now]);

  const ownBirthdayToday = useMemo(() => {
    if (!dates.ownDob) return false;
    const parsed = parseDateOnly(dates.ownDob);
    return parsed ? isTodayForTimezone(parsed.month, parsed.day, viewerTimezone, now) : false;
  }, [dates.ownDob, viewerTimezone, now]);

  useEffect(() => {
    if (!connection) return;
    void (async () => {
      const next: Record<string, boolean> = {};
      for (const kind of ["birthday", "anniversary"]) {
        const flag = await AsyncStorage.getItem(`hami-wish:${connection.id}:${todayLabel}:${kind}`).catch(() => null);
        next[kind] = flag === "1";
      }
      setWishes(next);
    })();
  }, [connection, todayLabel]);

  const sendWish = async (kind: "birthday" | "anniversary", text: string): Promise<boolean> => {
    if (!connection || !cryptoReady) return false;
    try {
      const existing = (conversationsQuery.data ?? []).find((conversation) => conversation.connectionId === connection.id);
      const conversationId = existing?.id ?? (await ensurePrivate.mutateAsync({ connectionId: connection.id })).conversationId;
      await sendMutation.mutateAsync({ conversationId, body: encryptText(connection.id, peerKey, "chat", text), kind: "event" });
      await AsyncStorage.setItem(`hami-wish:${connection.id}:${todayLabel}:${kind}`, "1").catch(() => undefined);
      setWishes((current) => ({ ...current, [kind]: true }));
      return true;
    } catch {
      showAlert("Wish not sent", "Please check your connection and try again.");
      return false;
    }
  };

  return {
    connected: Boolean(connection),
    peerName,
    partnerBirthday,
    anniversary,
    ownBirthdayToday,
    wishedBirthday: wishes.birthday === true,
    wishedAnniversary: wishes.anniversary === true,
    sendWish,
    loading: connectionsQuery.isLoading || profileQuery.isLoading || relationshipQuery.isLoading,
  };
}