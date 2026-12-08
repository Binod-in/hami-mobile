import { useMemo } from "react";
import { Alert } from "react-native";
import { showAlert } from "@/lib/alert";

import { decryptText, encryptText, HamiCryptoError, isUnlocked } from "@/lib/hami-crypto";
import { useAccount } from "@/lib/account-context";
import { useRefreshOnFocus } from "@/hooks/use-refresh-on-focus";
import { trpc } from "@/lib/trpc";

export type RitualQuestion = {
  connected: boolean;
  category: string;
  textEn: string;
  textNe: string;
  myAnswer: string | null;
  partnerAnswered: boolean;
  partnerAnswer: string | null;
  revealed: boolean;
  locked: boolean;
};

export type RitualStreak = { connected: boolean; count: number; frozen: boolean; todayComplete: boolean };

export type RitualVisit = {
  connected: boolean;
  date: string | null;
  place: string | null;
  locked: boolean;
  me: { city: string | null; timezone: string | null };
  peer: { displayName: string; city: string | null; timezone: string | null } | null;
};

/**
 * Daily-ritual data: today's blind question, the fair streak, and the shared
 * next-visit countdown. Answers and visit places are end-to-end encrypted
 * with the connection key, exactly like chat.
 */
export function useRitual() {
  const { e2eeStatus } = useAccount();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const connection = connectionsQuery.data?.[0] ?? null;
  const peerKey = connection?.peer?.identityPublicKey ?? null;
  const peerName = connection?.peer?.displayName || "Your person";
  const cryptoReady = e2eeStatus === "ready" && isUnlocked();

  const todayQuery = trpc.ritual.today.useQuery(undefined, { refetchOnWindowFocus: false });
  const streakQuery = trpc.ritual.streak.useQuery(undefined, { refetchOnWindowFocus: false });
  const visitQuery = trpc.ritual.visitGet.useQuery(undefined, { refetchOnWindowFocus: false });
  const historyQuery = trpc.ritual.history.useQuery({ limit: 5 }, { refetchOnWindowFocus: false });
  const utils = trpc.useUtils();

  const invalidateRitual = () => {
    void utils.ritual.today.invalidate();
    void utils.ritual.streak.invalidate();
    void utils.ritual.visitGet.invalidate();
    void utils.ritual.history.invalidate();
  };

  const answerMutation = trpc.ritual.answer.useMutation({ onSuccess: invalidateRitual });
  const visitMutation = trpc.ritual.visitSet.useMutation({ onSuccess: invalidateRitual });
  useRefreshOnFocus(invalidateRitual);

  const decryptAnswer = (cipher: string | null): { text: string | null; locked: boolean } => {
    if (!cipher) return { text: null, locked: false };
    if (!cryptoReady || !connection) return { text: null, locked: true };
    try {
      return { text: decryptText(connection.id, peerKey, "question", cipher), locked: false };
    } catch (error) {
      if (error instanceof HamiCryptoError) return { text: "Couldn't decrypt this answer.", locked: true };
      throw error;
    }
  };

  const question = useMemo<RitualQuestion>(() => {
    const data = todayQuery.data;
    if (!data || !data.connected) {
      return { connected: false, category: "", textEn: "", textNe: "", myAnswer: null, partnerAnswered: false, partnerAnswer: null, revealed: false, locked: false };
    }
    const mine = decryptAnswer(data.myAnswer);
    const partner = decryptAnswer(data.partnerAnswer);
    return {
      connected: true,
      category: data.question.category,
      textEn: data.question.textEn,
      textNe: data.question.textNe,
      myAnswer: mine.text,
      partnerAnswered: data.partnerAnswered,
      partnerAnswer: partner.text,
      revealed: data.revealed,
      locked: mine.locked || partner.locked,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayQuery.data, cryptoReady, connection?.id, peerKey]);

  const streak = useMemo<RitualStreak>(() => {
    const data = streakQuery.data;
    if (!data || !data.connected) return { connected: false, count: 0, frozen: false, todayComplete: false };
    return { connected: true, count: data.count, frozen: data.frozen, todayComplete: data.todayComplete };
  }, [streakQuery.data]);

  const visit = useMemo<RitualVisit>(() => {
    const data = visitQuery.data;
    const emptyMe = { city: null as string | null, timezone: null as string | null };
    if (!data || !data.connected) return { connected: false, date: null, place: null, locked: false, me: emptyMe, peer: null };
    let place: string | null = null;
    let locked = false;
    if (data.visit?.place) {
      if (!cryptoReady || !connection) {
        locked = true;
      } else {
        try {
          place = decryptText(connection.id, peerKey, "visit", data.visit.place);
        } catch (error) {
          if (error instanceof HamiCryptoError) {
            place = "Couldn't decrypt this place.";
            locked = true;
          } else throw error;
        }
      }
    }
    return { connected: true, date: data.visit?.date ?? null, place, locked, me: data.me, peer: data.peer };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitQuery.data, cryptoReady, connection?.id, peerKey]);

  const history = useMemo(
    () =>
      (historyQuery.data && historyQuery.data.connected ? historyQuery.data.items : []).map((item) => {
        const mine = decryptAnswer(item.myAnswer);
        const partner = decryptAnswer(item.partnerAnswer);
        return {
          dayStart: item.dayStart,
          category: item.question.category,
          textEn: item.question.textEn,
          textNe: item.question.textNe,
          myAnswer: mine.text,
          partnerAnswered: item.partnerAnswered,
          partnerAnswer: partner.text,
          revealed: item.revealed,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [historyQuery.data, cryptoReady, connection?.id, peerKey],
  );

  const canAnswer = Boolean(connection) && Boolean(peerKey) && cryptoReady;

  const submitAnswer = async (text: string): Promise<boolean> => {
    if (!connection || !peerKey || !cryptoReady) {
      showAlert("Not ready yet", "Unlock your keys and wait for your partner's encryption setup before answering.");
      return false;
    }
    try {
      await answerMutation.mutateAsync({ answer: encryptText(connection.id, peerKey, "question", text) });
      return true;
    } catch {
      showAlert("Answer not saved", "Please check your connection and try again.");
      return false;
    }
  };

  const saveVisit = async (date: string, placeText: string): Promise<boolean> => {
    if (!connection || !peerKey || !cryptoReady) {
      showAlert("Not ready yet", "Unlock your keys and wait for your partner's encryption setup first.");
      return false;
    }
    try {
      await visitMutation.mutateAsync({
        date,
        place: placeText ? encryptText(connection.id, peerKey, "visit", placeText) : null,
      });
      return true;
    } catch {
      showAlert("Visit not saved", "Use a valid date (YYYY-MM-DD), today or later.");
      return false;
    }
  };

  return {
    connection,
    peerName,
    cryptoReady,
    loading: todayQuery.isLoading || streakQuery.isLoading || visitQuery.isLoading,
    question,
    streak,
    visit,
    history,
    historyLoading: historyQuery.isLoading,
    canAnswer,
    submitAnswer,
    saveVisit,
  };
}