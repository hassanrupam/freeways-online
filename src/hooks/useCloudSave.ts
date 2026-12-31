import { useCallback, useEffect, useRef, useState } from "react";
import { RootState, store } from "@/store";
import { adoptSave } from "@/store/actions";
import { markSent, SentChanges } from "@/store/slices/syncSlice";
import { GameSave, ProgressRequest, ProgressResponse } from "@/types/saveTypes";
import { isEmptySave, keepExistingRoads } from "@/utils/mergeSaves";

const ENDPOINT = "/api/progress";
const SAVE_DELAY_MS = 700;
const RETRY_MS = 15000;
const TIMEOUT_MS = 10000;

/** `local` means online saves are not set up; `offline` means they cannot be reached right now. */
export type CloudStatus = "connecting" | "saved" | "saving" | "offline" | "local";

class HttpError extends Error {
  constructor(public status: number) {
    super(`Save request failed (${status})`);
  }
}

const request = async (method: "GET" | "POST" | "DELETE", body?: Partial<ProgressRequest>, keepalive = false) => {
  const response = await fetch(ENDPOINT, {
    method,
    keepalive,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new HttpError(response.status);
  return (response.status === 204 ? null : await response.json()) as ProgressResponse;
};

/** Builds a save from local state, for the given levels or for all of them. */
const collectSave = ({ progress, levelWiseRoad, tries }: RootState, levels?: number[], withAchievements = true): GameSave => {
  const numbers = levels ?? [...new Set([...Object.keys(progress.records), ...Object.keys(levelWiseRoad.roadsByLevel), ...Object.keys(tries.byLevel)].map(Number))];
  return {
    levels: numbers.map((level) => ({
      level,
      score: progress.records[level]?.score ?? null,
      asphalt: progress.records[level]?.asphalt ?? false,
      flow: progress.records[level]?.flow ?? false,
      roads: levelWiseRoad.roadsByLevel[level] ?? [],
      run: progress.records[level]?.run ?? null,
      rules: progress.records[level]?.rules ?? 0,
      tries: tries.byLevel[level] ?? 0,
    })),
    achievements: withAchievements ? progress.achievements : [],
  };
};

const getPending = ({ sync }: RootState): SentChanges | null =>
  sync.reset || sync.achievements !== null || Object.keys(sync.levels).length
    ? { levels: sync.levels, achievements: sync.achievements, reset: sync.reset }
    : null;

const collectPending = (state: RootState, pending: SentChanges) =>
  collectSave(state, Object.keys(pending.levels).map(Number), pending.achievements !== null);

const sendPending = async (owner: string, pending: SentChanges) => {
  if (pending.reset) await request("DELETE", { owner });
  const save = collectPending(store.getState(), pending);
  const latest = isEmptySave(save) ? null : await request("POST", { owner, save });
  store.dispatch(markSent(pending));
  return latest;
};

/** Brings local progress and the player's save in the database together. */
const reconcile = async () => {
  let { owner, save } = await request("GET");
  const state = store.getState();
  const localOwner = state.sync.owner;

  if (localOwner === owner) {
    const pending = getPending(state);
    if (pending) save = (await sendPending(owner, pending))?.save ?? (await request("GET")).save;
  } else if (localOwner === null || localOwner.startsWith("guest:")) {
    // Played before signing in, or before online saves existed: it joins this save.
    const local = collectSave(state);
    if (!isEmptySave(local)) ({ save } = await request("POST", { owner, save: keepExistingRoads(local, save) }));
  }
  // Otherwise the browser still holds another account's progress, which stays theirs.
  store.dispatch(adoptSave({ owner, save }));
};

/**
 * Keeps progress in the database. The game always plays from local state, so a
 * slow or missing connection never gets in the way; changes wait and are sent later.
 */
export const useCloudSave = (isBoardOpen: boolean) => {
  const [status, setStatus] = useState<CloudStatus>("connecting");
  const isConnected = useRef(false);
  const isDisabled = useRef(false);
  const connecting = useRef<Promise<void> | null>(null);
  const isSending = useRef(false);
  const boardOpen = useRef(isBoardOpen);
  boardOpen.current = isBoardOpen;

  const connect = useCallback(() => {
    connecting.current ??= reconcile()
      .then(() => {
        isConnected.current = true;
        setStatus("saved");
      })
      .catch((error) => {
        isDisabled.current = error instanceof HttpError && error.status === 501;
        setStatus(isDisabled.current ? "local" : "offline");
      })
      .finally(() => { connecting.current = null; });
    return connecting.current;
  }, []);

  const flush = useCallback(async () => {
    if (isDisabled.current || isSending.current || connecting.current) return;
    if (!isConnected.current) {
      // Connecting replaces local roads, which must not happen under an open board.
      if (!boardOpen.current) await connect();
      return;
    }
    const pending = getPending(store.getState());
    if (!pending) return;
    isSending.current = true;
    setStatus("saving");
    try {
      await sendPending(store.getState().sync.owner!, pending);
      setStatus("saved");
    } catch (error) {
      // Signed in or out in another tab: start again as whoever is playing now.
      if (error instanceof HttpError && error.status === 409) isConnected.current = false;
      setStatus("offline");
    } finally {
      isSending.current = false;
    }
  }, [connect]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let lastSync = store.getState().sync;
    const unsubscribe = store.subscribe(() => {
      const { sync } = store.getState();
      if (sync === lastSync) return;
      lastSync = sync;
      clearTimeout(timer);
      if (getPending(store.getState())) timer = setTimeout(flush, SAVE_DELAY_MS);
    });
    const retry = setInterval(() => {
      if (!isConnected.current || getPending(store.getState())) flush();
    }, RETRY_MS);
    const handleLeave = () => {
      const state = store.getState();
      const pending = getPending(state);
      // Left in the queue as well: sending the same save twice is harmless.
      if (isConnected.current && pending && !pending.reset) {
        request("POST", { owner: state.sync.owner!, save: collectPending(state, pending) }, true).catch(() => {});
      }
    };
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", handleLeave);
    return () => {
      unsubscribe();
      clearTimeout(timer);
      clearInterval(retry);
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", handleLeave);
      // Leaving the game screen inside the app: do not wait for the next visit.
      if (getPending(store.getState())) flush();
    };
  }, [flush]);

  return { status, connect };
};
