import { LevelRecord, RunResult } from "@/types/dataTypes";
import { countStars, STARS_PER_LEVEL } from "@/utils/scoring";

type Context = { result: RunResult; records: Record<number, LevelRecord>; totalLevels: number };

export type Achievement = {
    id: string;
    name: string;
    description: string;
    isEarned: (context: Context) => boolean;
};

const openedLevels = ({ records, totalLevels }: Context) =>
    Object.keys(records).filter((level) => Number(level) <= totalLevels).length;

export const ACHIEVEMENTS: Achievement[] = [
    { id: "ribbon", name: "Ribbon cutting", description: "Open your first level to traffic", isEarned: () => true },
    { id: "one-stroke", name: "One stroke", description: "Finish a level with a single road", isEarned: ({ result }) => result.roads === 1 },
    { id: "three-stars", name: "By the book", description: "Earn all three stars in three levels", isEarned: ({ records }) => Object.values(records).filter((record) => countStars(record) === STARS_PER_LEVEL).length >= 3 },
    { id: "thrifty", name: "Thrifty", description: "Link four or more terminals with 40% of the asphalt left", isEarned: ({ result }) => result.terminals >= 4 && result.used <= result.budget * 0.6 },
    { id: "green-wave", name: "Green wave", description: "Reach 90% flow with four or more terminals", isEarned: ({ result }) => result.terminals >= 4 && result.flow >= 90 },
    { id: "rush-hour", name: "Rush hour", description: "Get 65 cars home with four or more terminals", isEarned: ({ result }) => result.terminals >= 4 && result.delivered >= 65 },
    { id: "halfway", name: "Halfway there", description: "Open half of the levels", isEarned: (context) => openedLevels(context) >= context.totalLevels / 2 },
    { id: "freeway", name: "Freeway complete", description: "Open every level on the map", isEarned: (context) => openedLevels(context) >= context.totalLevels },
    { id: "perfect", name: "Master planner", description: "Earn every star on the map", isEarned: ({ records, totalLevels }) => Array.from({ length: totalLevels }, (_, i) => records[i + 1]).every((record) => countStars(record) === STARS_PER_LEVEL) },
];
