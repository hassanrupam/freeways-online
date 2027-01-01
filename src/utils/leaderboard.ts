import { BOT_PLAYERS } from "@/constants/botPlayers";
import { LeaderboardEntry } from "@/types/saveTypes";

/** The database lists this many players at most. */
const LISTED_PLAYERS = 50;

type Board = { entries: LeaderboardEntry[]; you: LeaderboardEntry | null };

const countAbove = (players: { points: number }[], points: number) => players.filter((player) => player.points > points).length;

/** Mixes the bots in with the real players and moves everyone's rank along. On equal points the real player comes first. */
export const addBots = <T extends Board>(board: T, bots = BOT_PLAYERS): T => {
    const { entries, you } = board;
    // Below a full list there may be more real players than we know of, so bots there cannot be ranked.
    const lowest = entries.length >= LISTED_PLAYERS ? entries[entries.length - 1].points : -Infinity;
    const moveDown = (entry: LeaderboardEntry) => ({ ...entry, rank: entry.rank + countAbove(bots, entry.points) });
    const listedBots = bots.filter(({ points }) => points > lowest).map((bot) => ({
        ...bot,
        rank: 1 + countAbove(bots, bot.points) + entries.filter(({ points }) => points >= bot.points).length,
        isYou: false,
    }));
    return {
        ...board,
        entries: [...entries.map(moveDown), ...listedBots].sort((a, b) => a.rank - b.rank),
        you: you && moveDown(you),
    };
};
