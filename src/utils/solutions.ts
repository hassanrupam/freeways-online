import { CoordinateGroup, Level, LevelRecord, RunResult } from "@/types/dataTypes";
import { countStars, evaluateRoads, STARS_PER_LEVEL } from "./scoring";

/** Tries a level takes before its best solution can be seen. */
export const TRIES_BEFORE_SOLUTION = 5;

export type Solution = { roads: CoordinateGroup[]; result: RunResult };

const known = new WeakMap<Level, Promise<Solution | null>>();

const findSolution = async (level: Level): Promise<Solution | null> => {
    // Loaded on demand, so the answers are not part of the game's first download.
    const { default: solutions } = await import("@/constants/solutions.json");
    const lines = (solutions as Record<string, number[][]>)[level.number];
    if (!lines) return null;
    const roads = lines.map((line) => Array.from({ length: line.length / 2 }, (_, i) => ({ x: line[i * 2], y: line[i * 2 + 1] })));
    // Played for real: a level redesigned in the online sheet may not fit these roads any more.
    const result = evaluateRoads(level, roads);
    return result?.passed ? { roads, result } : null;
};

/** The best known roads for a level, or null if there are none that work. */
export const getSolution = (level: Level): Promise<Solution | null> => {
    const solution = known.get(level) ?? findSolution(level);
    known.set(level, solution);
    // A failed download can be tried again.
    solution.catch(() => known.delete(level));
    return solution;
};

/** All three stars and at least the score of the best known solution. */
export const hasMastered = (record: LevelRecord | undefined, solution: Solution): boolean =>
    countStars(record) === STARS_PER_LEVEL && record!.score >= solution.result.score;
