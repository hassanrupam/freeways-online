import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, Side } from "@/types/dataTypes";
import { CollisionBox, getBoxRect } from "./classes/CollisionBox";
import { Road } from "./classes/Road";

const { MOUTH_LENGTH, VERGE, ROAD } = GAME_PREFERENCE;

/** How far off the board cars appear and disappear. */
const RUNWAY = 40;
/** How far a road may drift off a highway's axis while it crosses the verge. */
const CORRIDOR = 16;
/** Roads leave a highway straight ahead, give or take this much (cosine). */
const STRAIGHT_ON = 0.7;

/** Where a highway enters the board. */
export type Mouth = {
    side: Side;
    /** On the edge of the board. */
    edge: Coordinate;
    /** Inner end, where roads connect. */
    head: Coordinate;
    /** Unit vector pointing onto the board. */
    inward: Coordinate;
};

const INWARD: Record<Side, Coordinate> = { left: { x: 1, y: 0 }, right: { x: -1, y: 0 }, top: { x: 0, y: 1 }, bottom: { x: 0, y: -1 } };

/** Terminals are authored as boxes; each is the mouth of a highway through the nearest edge. */
export const getMouth = (box: CollisionBox): Mouth => {
    const { left, top, right, bottom } = getBoxRect(box);
    const gaps: [Side, number][] = [["left", left], ["right", WORLD.WIDTH - right], ["top", top], ["bottom", WORLD.HEIGHT - bottom]];
    const side = gaps.sort((a, b) => a[1] - b[1])[0][0];
    const inward = INWARD[side];
    const edge = {
        x: side === "left" ? 0 : side === "right" ? WORLD.WIDTH : (left + right) / 2,
        y: side === "top" ? 0 : side === "bottom" ? WORLD.HEIGHT : (top + bottom) / 2,
    };
    return { side, edge, inward, head: { x: edge.x + inward.x * MOUTH_LENGTH, y: edge.y + inward.y * MOUTH_LENGTH } };
};

/** The highway itself, from out of sight to where the player's roads begin. */
export const getMouthRoad = ({ edge, head, inward }: Mouth): Road =>
    new Road([{ x: edge.x - inward.x * RUNWAY, y: edge.y - inward.y * RUNWAY }, head]);

/** Distance onto the board and sideways, seen from the highway. */
const measure = ({ edge, inward }: Mouth, { x, y }: Coordinate) => ({
    ahead: (x - edge.x) * inward.x + (y - edge.y) * inward.y,
    aside: Math.abs((x - edge.x) * inward.y - (y - edge.y) * inward.x),
});

/** On the paved part of the highway, or close enough to its end to mean it. */
export const isAtMouth = (mouth: Mouth, point: Coordinate): boolean => {
    const { ahead, aside } = measure(mouth, point);
    return (ahead < MOUTH_LENGTH && aside < ROAD.WIDTH) || Math.hypot(point.x - mouth.head.x, point.y - mouth.head.y) <= ROAD.SNAP_DISTANCE;
};

/** At least this far onto the board, seen from the highway. */
export const isPastVerge = (mouth: Mouth, point: Coordinate, depth: number): boolean => measure(mouth, point).ahead >= depth;

/** On the stretch between the edge of the board and the level's own roads. */
export const isInVerge = (mouth: Mouth, point: Coordinate): boolean => {
    const { ahead, aside } = measure(mouth, point);
    return ahead < MOUTH_LENGTH - 2 && aside < ROAD.WIDTH;
};

export const isAtHead = (mouth: Mouth, point: Coordinate): boolean => Math.hypot(point.x - mouth.head.x, point.y - mouth.head.y) < 2;

/** Land for roads: everything inside the verge, plus the way in from each highway. */
export const isBuildable = (point: Coordinate, mouths: Mouth[]): boolean =>
    (point.x >= VERGE - 1 && point.y >= VERGE - 1 && point.x <= WORLD.WIDTH - VERGE + 1 && point.y <= WORLD.HEIGHT - VERGE + 1)
    || mouths.some((mouth) => {
        const { ahead, aside } = measure(mouth, point);
        return ahead >= MOUTH_LENGTH - 1 && ahead <= VERGE + 1 && aside <= CORRIDOR;
    });

/** True if a road that begins at a highway's end follows it onto the board. */
export const leavesStraight = (line: Coordinate[], mouths: Mouth[]): boolean =>
    [line, line.slice().reverse()].every((path) => {
        const mouth = mouths.find((other) => isAtHead(other, path[0]));
        if (!mouth) return true;
        const next = path.find((point) => Math.hypot(point.x - path[0].x, point.y - path[0].y) >= 20) ?? path[path.length - 1];
        const length = Math.hypot(next.x - path[0].x, next.y - path[0].y) || 1;
        return ((next.x - path[0].x) * mouth.inward.x + (next.y - path[0].y) * mouth.inward.y) / length > STRAIGHT_ON;
    });
