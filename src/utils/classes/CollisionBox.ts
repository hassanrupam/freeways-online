import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";

export type HorizontalLocation = number | "left" | "right" | "center";
export type VerticalLocation = number | "top" | "bottom" | "center";

export type Rect = { left: number; top: number; right: number; bottom: number };

/** Plain data only: instances are persisted, so methods would be lost on reload. */
export class CollisionBox {
    constructor(
        public locationX: HorizontalLocation = "left",
        public locationY: VerticalLocation = "top",
        public size: number = GAME_PREFERENCE.COLLISION_BOX.SIZE,
        public color: string = GAME_PREFERENCE.COLLISION_BOX.COLOR,
    ) {}
}

const resolve = (location: number | string, extent: number, size: number): number => {
    switch (location) {
        case "left":
        case "top":
            return 0;
        case "right":
        case "bottom":
            return extent - size;
        case "center":
            return (extent - size) / 2;
        default:
            // Keep sheet values that overshoot the board visible.
            return Math.max(0, Math.min(extent - size, Number(location) || 0));
    }
};

export const getBoxRect = (box: CollisionBox): Rect => {
    const left = resolve(box.locationX, WORLD.WIDTH, box.size);
    const top = resolve(box.locationY, WORLD.HEIGHT, box.size);
    return { left, top, right: left + box.size, bottom: top + box.size };
};

export const isInsideRect = (p: Coordinate, r: Rect): boolean =>
    p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;

export const distanceToRect = (p: Coordinate, r: Rect): number =>
    Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));

/**
 * Where a road should meet the terminal: the middle of the side nearest to `p`.
 * If that door is taken, another one that also faces `p` is used when there is one.
 */
export const getDockPoint = (p: Coordinate, r: Rect, taken: Coordinate[] = []): Coordinate => {
    const x = (r.left + r.right) / 2;
    const y = (r.top + r.bottom) / 2;
    const candidates = [
        { x: r.left, y },
        { x: r.right, y },
        { x, y: r.top },
        { x, y: r.bottom },
    ];
    const byDistance = candidates
        .map((c) => ({ ...c, distance: Math.hypot(c.x - p.x, c.y - p.y), facing: (c.x - x) * (p.x - x) + (c.y - y) * (p.y - y) }))
        .sort((a, b) => a.distance - b.distance);
    const isFree = (c: Coordinate) => !taken.some((other) => Math.hypot(other.x - c.x, other.y - c.y) < 4);
    const reach = Math.hypot(p.x - x, p.y - y) * (r.right - r.left) / 2;
    const door = byDistance.find((c) => isFree(c) && c.facing > 0.45 * reach) ?? byDistance[0];
    return { x: door.x, y: door.y };
};
