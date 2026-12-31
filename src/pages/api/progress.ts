// pages/api/progress.ts
import type { NextApiRequest, NextApiResponse } from "next";
import { CoordinateGroup } from "@/types/dataTypes";
import { GameSave, SavedLevel } from "@/types/saveTypes";
import { isEmptySave, keepExistingRoads } from "@/utils/mergeSaves";
import { checkScores } from "@/utils/server/scoreCheck";
import { deleteSave, getName, identifyPlayer, isSaveStoreConfigured, loadSave, setGuestCookie, writeSave } from "@/utils/server/gameSaves";

export const config = { api: { bodyParser: { sizeLimit: "2mb" } } };

const MAX_LEVEL = 81;
const MAX_SCORE = 1_000_000;
const MAX_TRIES = 1_000_000;

/** Far more than the asphalt of any level allows. */
const MAX_POINTS = 6000;

const isPoint = (point: any) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

const parseRoads = (roads: any): CoordinateGroup[] | null => {
  if (!Array.isArray(roads) || !roads.every((road) => Array.isArray(road) && road.every(isPoint))) return null;
  if (roads.reduce((sum, road) => sum + road.length, 0) > MAX_POINTS) return null;
  return roads.map((road: any[]) => road.map(({ x, y }) => ({ x, y })));
};

const parseLevel = (item: any): SavedLevel | null => {
  const roads = parseRoads(item?.roads);
  const isValid =
    Number.isInteger(item?.level) && item.level >= 1 && item.level <= MAX_LEVEL &&
    (item.score === null || (Number.isInteger(item.score) && item.score >= 0 && item.score <= MAX_SCORE));
  const run = item?.run ? parseRoads(item.run) : null;
  if (!isValid || !roads || (item.run && !run)) return null;
  return {
    level: item.level,
    score: item.score,
    asphalt: item.asphalt === true,
    flow: item.flow === true,
    roads,
    run,
    rules: 0,
    // Pages opened before tries were saved do not send any.
    tries: Number.isInteger(item.tries) && item.tries > 0 ? Math.min(item.tries, MAX_TRIES) : 0,
  };
};

/** Null when anything is malformed: a partly saved game would look like lost progress. */
const parseSave = (save: any): GameSave | null => {
  if (!Array.isArray(save?.levels) || !Array.isArray(save?.achievements)) return null;
  const levels = save.levels.map(parseLevel);
  const numbers = new Set(levels.map((level: SavedLevel | null) => level?.level));
  if (levels.includes(null) || numbers.size !== levels.length) return null;
  if (!save.achievements.every((id: unknown) => typeof id === "string" && /^[a-z0-9-]{1,40}$/.test(id))) return null;
  return { levels, achievements: save.achievements };
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (!isSaveStoreConfigured()) return res.status(501).json({ error: "Online saves are not set up" });

  try {
    const player = await identifyPlayer(req, res);

    if (req.method === "GET") {
      let save = await loadSave(player.key);
      if (player.guestKey) {
        // Signing in brings along whatever was played as a guest in this browser.
        const guestSave = await loadSave(player.guestKey);
        if (!isEmptySave(guestSave)) save = await writeSave(player, keepExistingRoads(guestSave, save), await getName(player.guestKey) ?? undefined);
        await deleteSave(player.guestKey);
        setGuestCookie(res, null);
      }
      return res.status(200).json({ owner: player.owner, save });
    }

    // The player may have signed in or out in another tab since the page loaded.
    if (req.body?.owner !== player.owner) return res.status(409).json({ error: "This save belongs to another player" });

    if (req.method === "POST") {
      const save = parseSave(req.body.save);
      if (!save) return res.status(400).json({ error: "The save is not valid" });
      return res.status(200).json({ owner: player.owner, save: await writeSave(player, { ...save, levels: await checkScores(save.levels) }) });
    }
    if (req.method === "DELETE") {
      await deleteSave(player.key);
      return res.status(204).end();
    }
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error: any) {
    // The request carries the player's key, so log the reason and nothing else.
    console.error("Game save failed:", error.response?.data?.message ?? error.message);
    return res.status(502).json({ error: "The save could not be reached" });
  }
}
