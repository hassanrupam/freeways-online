import { DEFAULT_MATRIX_SIZE } from "@/constants/levels";
import { GAME_PREFERENCE } from "@/constants/settings";
import { LevelWiseCollisionBoxData, Obstacle, ObstacleKind } from "@/types/dataTypes";
import { CollisionBox, HorizontalLocation, VerticalLocation } from "./classes/CollisionBox";

const MAX_MATRIX_SIZE = 9;

/** The spiral needs a centre cell, so sizes are odd; even ones round up. */
export const parseMatrixSize = (value: unknown): number => {
    const size = Math.floor(Number(value));
    if (!Number.isFinite(size) || size < 1) return DEFAULT_MATRIX_SIZE;
    return Math.min(MAX_MATRIX_SIZE, size % 2 === 0 ? size + 1 : size);
};

/** A single completed level arrives from the sheet as a number, not a string. */
export const parseCompletedLevels = (value: unknown): number[] =>
    String(value ?? "").split(",").map(Number).filter((level) => Number.isInteger(level) && level > 0);

/** Splits the sheet's list format, [{a, b}, {c, d}], into rows of plain strings. */
const parseTuples = (list: unknown): string[][] => {
    const inner = String(list ?? "").trim().replace(/^\[|\]$/g, "").trim();
    if (!inner) return [];
    return inner.split(/}\s*,\s*{/).map((chunk) => chunk
        .replace(/^{|}$/g, "")
        .split(",")
        .map((part) => part.trim().replace(/^['"]|['"]$/g, "")));
};

const OBSTACLE_KINDS: ObstacleKind[] = ["lake", "park", "block"];

/** Optional sheet column: [{580, 340, 280, 260, 'lake'}] */
const parseObstacles = (obstacles: unknown): Obstacle[] =>
    parseTuples(obstacles)
        .map(([x, y, width, height, kind]) => ({
            x: Number(x),
            y: Number(y),
            width: Number(width),
            height: Number(height),
            kind: OBSTACLE_KINDS.find((known) => known === kind) ?? "block",
        }))
        .filter(({ x, y, width, height }) => Number.isFinite(x) && Number.isFinite(y) && width > 0 && height > 0);

/** Parses the sheet format: [{'left', 300, 60, '#38bdf8'}, {'right', 'top', 60, '#f472b6'}] */
function parseCollisionBoxes(boxes: unknown): CollisionBox[] {
    return parseTuples(boxes).map(([x, y, size, color]) => {
        const locationX = (["left", "right", "center"].includes(x) ? x : Number(x) || 0) as HorizontalLocation;
        const locationY = (["top", "bottom", "center"].includes(y) ? y : Number(y) || 0) as VerticalLocation;
        return new CollisionBox(
            locationX,
            locationY,
            Number(size) || GAME_PREFERENCE.COLLISION_BOX.SIZE,
            color || GAME_PREFERENCE.COLLISION_BOX.COLOR,
        );
    });
}

/** Optional sheet column: [{0, 1, 4}, {1, 0, 4}] as from, to, weight. */
const parseTrips = (trips: unknown) => {
    const list = parseTuples(trips).map(([from, to, weight]) => [Number(from), Number(to), Number(weight ?? 1)] as [number, number, number]);
    return list.length && list.every((trip) => trip.every(Number.isFinite)) ? list : undefined;
};

const parsePositive = (value: unknown) => Number(value) > 0 ? Number(value) : undefined;

const parseText = (value: unknown) => value ? String(value) : undefined;

export const parseLevelDesigns = (rows: any[]): LevelWiseCollisionBoxData[] =>
    rows.map((item) => ({
        level: Number(item.Level),
        collisionBoxes: parseCollisionBoxes(item.Boxes),
        obstacles: parseObstacles(item.Obstacles),
        name: parseText(item.Name),
        hint: parseText(item.Hint),
        lesson: parseText(item.Lesson),
        exitAt: parsePositive(item.ExitAt),
        trips: parseTrips(item.Trips),
        rate: parsePositive(item.Rate),
    }));
