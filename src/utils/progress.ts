import { LevelRecord } from "@/types/dataTypes";
import { countStars } from "./scoring";

type Records = Record<number, LevelRecord>;

/** A level opens once the one before it is finished, or if the sheet opens it early. */
export const isUnlocked = (level: number, records: Records, openFromStart: number[]): boolean =>
    level === 1 || Boolean(records[level - 1]) || Boolean(records[level]) || openFromStart.includes(level);

/** The map starts this many levels wide. */
const FIRST_MAP_SIZE = 3;

/**
 * How much of the map is shown, in levels per side. The next ring stays a
 * surprise until the last level of the one before it is finished.
 */
export const getShownSize = (records: Records, openFromStart: number[], fullSize: number): number => {
    const reached = Math.max(0, ...Object.keys(records).map(Number), ...openFromStart);
    let size = Math.min(FIRST_MAP_SIZE, fullSize);
    while (size < fullSize && (records[size * size] || reached > size * size)) size += 2;
    return size;
};

export const summarise = (records: Records, totalLevels: number) => {
    const played = Array.from({ length: totalLevels }, (_, i) => records[i + 1]);
    const unfinished = played.findIndex((record) => !record);
    return {
        points: played.reduce((sum, record) => sum + (record?.score ?? 0), 0),
        stars: played.reduce((sum, record) => sum + countStars(record), 0),
        finished: played.filter(Boolean).length,
        /** First level still to finish, or null once the freeway is complete. */
        nextLevel: unfinished < 0 ? null : unfinished + 1,
    };
};

export const formatNumber = (value: number) => value.toLocaleString("en-US");
