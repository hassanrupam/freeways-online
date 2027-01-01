// pages/api/leaderboard.ts
import type { NextApiRequest, NextApiResponse } from "next";
import { LeaderboardResponse } from "@/types/saveTypes";
import { addBots } from "@/utils/leaderboard";
import { identifyPlayer, isSaveStoreConfigured, loadLeaderboard, NAME_LENGTH, setName } from "@/utils/server/gameSaves";

/** Letters and digits of any language, with a little punctuation. Undefined when not allowed. */
const parseName = (value: unknown): string | null | undefined => {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const name = value.normalize("NFC").trim().replace(/\s+/g, " ");
  return name.length >= 2 && [...name].length <= NAME_LENGTH && /^[\p{L}\p{M}\p{N} ._'-]+$/u.test(name) ? name : undefined;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (!isSaveStoreConfigured()) return res.status(501).json({ error: "The leaderboard is not set up" });
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const player = await identifyPlayer(req, res);
    if (req.method === "POST") {
      const name = parseName(req.body?.name);
      if (name === undefined) return res.status(400).json({ error: `Use 2 to ${NAME_LENGTH} letters or numbers` });
      await setName(player.key, name);
    }
    const board: LeaderboardResponse = { ...addBots(await loadLeaderboard(player.key)), isSignedIn: player.isSignedIn };
    return res.status(200).json(board);
  } catch (error: any) {
    console.error("Leaderboard failed:", error.response?.data?.message ?? error.message);
    return res.status(502).json({ error: "The leaderboard could not be reached" });
  }
}
