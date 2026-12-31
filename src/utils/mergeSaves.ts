import { GameSave } from "@/types/saveTypes";

/**
 * Prepares unclaimed progress for adding to an existing save. The database keeps
 * the best scores by itself; roads have no "best", so the existing ones win.
 */
export const keepExistingRoads = (incoming: GameSave, existing: GameSave): GameSave => ({
    ...incoming,
    levels: incoming.levels.map((level) => {
        const roads = existing.levels.find((other) => other.level === level.level)?.roads;
        return roads?.length ? { ...level, roads } : level;
    }),
});

export const isEmptySave = ({ levels, achievements }: GameSave) => !levels.length && !achievements.length;
