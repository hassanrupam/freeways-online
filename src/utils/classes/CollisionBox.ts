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
