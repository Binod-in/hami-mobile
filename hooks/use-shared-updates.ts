import { useMemo } from "react";
import { Alert } from "react-native";
import { showAlert } from "@/lib/alert";

import { moodOptions, type Mood } from "@/lib/hami-context";
import { decryptText, encryptText, HamiCryptoError, isUnlocked } from "@/lib/hami-crypto";
import { useAccount } from "@/lib/account-context";
import { useRefreshOnFocus } from "@/hooks/use-refresh-on-focus";
import { trpc } from "@/lib/trpc";

export type SharedUpdate = {
  id: string;
  time: string;
  title: string;
  detail: string;
  mood: Mood;
  mine: boolean;
  shared: boolean;
  locked: boolean;
  occurredAt: Date;
};

export function moodForLabel(label: string): Mood {
  return moodOptions.find((mood) => mood.label === label) ?? { ...moodOptions[1], label };
}

/**
 * Server-backed daily updates (Today + Home composer). Content is end-to-end
 * encrypted exactly like chat: shared with the connection when one exists,
 * otherwise personal to this device owner.
 */
export function useSharedUpdates() {
  const { userId, e2eeStatus } = useAccount();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const connection = connectionsQuery.data?.[0] ?? null;
  const peerKey = connection?.peer?.identityPublicKey ?? null;
  const peerName = connection?.peer?.displayName || "Your person";
  const cryptoReady = e2eeStatus === "ready" && isUnlocked();
  const listQuery = trpc.updates.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const utils = trpc.useUtils();
  const createMutation = trpc.updates.create.useMutation({
    onSuccess: () => {
      void utils.updates.list.invalidate();
      void utils.ritual.streak.invalidate();
    },
  });
  useRefreshOnFocus(() => {
    void listQuery.refetch();
    void connectionsQuery.refetch();
  });

  const updates = useMemo<SharedUpdate[]>(() => {
    const items = listQuery.data?.items ?? [];
    return items.map((row) => {
      const occurredAt = new Date(row.occurredAt);
      const base = {
        id: String(row.id),
        time: occurredAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        mine: row.authorId === userId,
        shared: Boolean(row.connectionId),
        occurredAt,
      };
      if (!cryptoReady) {
        return { ...base, title: "Locked update", detail: "Restore your keys to read this.", mood: moodOptions[1], locked: true };
      }
      try {
        const scopeConn = row.connectionId ?? null;
        const scopePeer = row.connectionId ? peerKey : null;
        const title = decryptText(scopeConn, scopePeer, "update", row.title);
        const detail = row.body ? decryptText(scopeConn, scopePeer, "update", row.body) : "";
        const moodLabel = row.moodLabel ? decryptText(scopeConn, scopePeer, "update", row.moodLabel) : moodOptions[1].label;
        return { ...base, title, detail, mood: moodForLabel(moodLabel), locked: false };
      } catch (error) {
        if (error instanceof HamiCryptoError) {
          return { ...base, title: "Couldn't decrypt this update.", detail: "", mood: moodOptions[1], locked: true };
        }
        throw error;
      }
    });
  }, [listQuery.data, cryptoReady, userId, peerKey]);

  const canShare = Boolean(connection) && Boolean(peerKey);

  const createUpdate = async (title: string, detail: string, mood: Mood): Promise<void> => {
    if (!cryptoReady) {
      showAlert("Keys locked", "Unlock with your recovery phrase before sharing a moment.");
      throw new Error("e2ee locked");
    }
    const scopeConn = canShare && connection ? connection.id : null;
    const scopePeer = canShare ? peerKey : null;
    try {
      await createMutation.mutateAsync({
        title: encryptText(scopeConn, scopePeer, "update", title),
        body: detail ? encryptText(scopeConn, scopePeer, "update", detail) : null,
        moodLabel: encryptText(scopeConn, scopePeer, "update", mood.label),
        connectionId: scopeConn,
      });
    } catch {
      showAlert("Moment not saved", "Please check your connection and try again.");
      throw new Error("update save failed");
    }
  };

  return {
    updates,
    loading: listQuery.isLoading,
    cryptoReady,
    peerName,
    shared: canShare,
    createUpdate,
  };
}