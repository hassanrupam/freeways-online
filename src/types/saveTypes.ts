import { CoordinateGroup } from "./dataTypes";

export type SavedLevel = {
    level: number;
    /** Best score, or null while the level is not finished. */
    score: number | null;
    asphalt: boolean;
    flow: boolean;
    roads: CoordinateGroup[];
    /** Roads that earned the score. Null for scores from before they were checked. */
    run: CoordinateGroup[] | null;
    /** Scoring rules the score was earned under. */
    rules: number;
    /** How often the level was opened to traffic. */
    tries: number;
};

/** Everything kept about a player's game. */
export type GameSave = {
    levels: SavedLevel[];
    achievements: string[];
};

/** `owner` identifies whose save this is without revealing the key to it. */
export type ProgressResponse = { owner: string; save: GameSave };

export type LeaderboardEntry = { rank: number; name: string; points: number; levels: number; isYou: boolean };

export type LeaderboardResponse = {
    entries: LeaderboardEntry[];
    /** Your own row, also when it falls outside the listed ones. */
    you: LeaderboardEntry | null;
    /** Your name on the leaderboard, or null while you are not on it. */
    name: string | null;
    isSignedIn: boolean;
};

export type ProgressRequest = { owner: string; save: GameSave };
