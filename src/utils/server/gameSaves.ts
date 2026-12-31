import { createHash, createHmac, randomBytes } from "crypto";
import axios from "axios";
import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { GameSave, LeaderboardEntry } from "@/types/saveTypes";
import { RULES_VERSION } from "@/utils/scoring";
import { authOptions } from "./authOptions";

const GUEST_COOKIE = "freeways-guest";
const GUEST_COOKIE_DAYS = 400;
const KEY_PATTERN = /^[0-9a-f]{64}$/;
const TIMEOUT_MS = 6000;

/** Whoever holds the key can read and change the save, so it never leaves the server. */
type Player = {
  key: string;
  owner: string;
  guestKey: string | null;
  isSignedIn: boolean;
  /** First name from Google, used on the leaderboard until the player picks another. */
  firstName: string | null;
};

export const NAME_LENGTH = 20;

export const isSaveStoreConfigured = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.FREEWAYS_SERVER_KEY);

const callDatabase = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  const { data } = await axios.post(`${process.env.SUPABASE_URL}/rest/v1/rpc/${name}`, args, {
    headers: { apikey: process.env.SUPABASE_ANON_KEY! },
    timeout: TIMEOUT_MS,
  });
  return data;
};

export const loadSave = (key: string) => callDatabase<GameSave>("freeways_load", { p_key: key });

/** Only the server can write: the database checks its key, so scores cannot be posted around the checks here. */
export const writeSave = ({ key, firstName }: Player, save: GameSave, name = firstName) =>
  callDatabase<GameSave>("freeways_save", {
    p_server: process.env.FREEWAYS_SERVER_KEY, p_key: key, p_levels: save.levels, p_achievements: save.achievements, p_name: name,
  });

export const loadLeaderboard = (key: string | null) =>
  callDatabase<{ entries: LeaderboardEntry[]; you: LeaderboardEntry | null; name: string | null }>("freeways_leaderboard", { p_key: key, p_rules: RULES_VERSION });

export const getName = async (key: string) => (await loadLeaderboard(key)).name;

/** Null takes the player off the leaderboard. */
export const setName = (key: string, name: string | null) =>
  callDatabase<void>("freeways_set_name", { p_server: process.env.FREEWAYS_SERVER_KEY, p_key: key, p_name: name });

export const deleteSave = (key: string) => callDatabase<void>("freeways_reset", { p_key: key });

const describe = (kind: "user" | "guest", key: string) =>
  `${kind}:${createHash("sha256").update(`owner:${key}`).digest("hex").slice(0, 16)}`;

export const setGuestCookie = (res: NextApiResponse, key: string | null) => {
  const secure = process.env.NODE_ENV === "production" && process.env.NEXTAUTH_URL?.startsWith("https") ? "; Secure" : "";
  const maxAge = key ? GUEST_COOKIE_DAYS * 24 * 60 * 60 : 0;
  res.setHeader("Set-Cookie", `${GUEST_COOKIE}=${key ?? ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
};

const getFirstName = (name?: string | null) => name?.trim().split(/\s+/)[0]?.slice(0, NAME_LENGTH) || null;

/** Signed-in players keep one save everywhere; guests keep one per browser. */
export const identifyPlayer = async (req: NextApiRequest, res: NextApiResponse): Promise<Player> => {
  const cookie = req.cookies[GUEST_COOKIE];
  const guestKey = cookie && KEY_PATTERN.test(cookie) ? cookie : null;

  const session = await getServerSession(req, res, authOptions);
  if (session?.user?.id) {
    const secret = process.env.NEXTAUTH_SECRET;
    if (!secret) throw new Error("NEXTAUTH_SECRET is needed to save games of signed-in players");
    const key = createHmac("sha256", secret).update(`freeways-save:${session.user.id}`).digest("hex");
    return { key, owner: describe("user", key), guestKey, isSignedIn: true, firstName: getFirstName(session.user.name) };
  }

  const key = guestKey ?? randomBytes(32).toString("hex");
  if (!guestKey) setGuestCookie(res, key);
  return { key, owner: describe("guest", key), guestKey: null, isSignedIn: false, firstName: null };
};
