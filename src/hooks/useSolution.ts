import { useEffect, useState } from "react";
import { useAppSelector } from "@/store";
import { Level } from "@/types/dataTypes";
import { getSolution, hasMastered, Solution, TRIES_BEFORE_SOLUTION } from "@/utils/solutions";

const LOAD_DELAY_MS = 700;

export type SolutionAccess = {
    /** Only set once the player may see it. */
    solution: Solution | null;
    triesLeft: number;
    /** The player already has every star and the best score. */
    mastered: boolean;
};

/** Reveals the best solution after enough tries, unless the player no longer needs it. Null if there is none. */
export const useSolution = (level: Level): SolutionAccess | null => {
    const tries = useAppSelector((state) => state.tries.byLevel[level.number] ?? 0);
    const record = useAppSelector((state) => state.progress.records[level.number]);
    const [found, setFound] = useState<{ level: Level; solution: Solution | null } | null>(null);

    useEffect(() => {
        let isCurrent = true;
        // Ready before the first result, but not while the board is still sliding in.
        const timer = setTimeout(() => {
            getSolution(level)
                .then((solution) => isCurrent && setFound({ level, solution }))
                .catch(() => {});
        }, LOAD_DELAY_MS);
        return () => {
            isCurrent = false;
            clearTimeout(timer);
        };
        // Also after each try, in case the download failed before.
    }, [level, tries]);

    if (!tries || found?.level !== level || !found.solution) return null;
    const mastered = hasMastered(record, found.solution);
    const triesLeft = Math.max(0, TRIES_BEFORE_SOLUTION - tries);
    return { solution: mastered || triesLeft ? null : found.solution, triesLeft, mastered };
};
