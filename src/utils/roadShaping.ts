import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";
import { isInsideRect, Rect } from "./classes/CollisionBox";
import { IntersectionDetector } from "./classes/IntersectionDetector";

/** Furthest a wobble may stray from the shaped line before it counts as intended. */
const TOLERANCES = [22, 15, 10, 6, 3];
/** How far before and after a corner the road starts to turn; tighter where space is short. */
const TURN_LENGTHS = [170, 90, 45];
/** Lines this close to level or upright (rise over run) are straightened. */
const LEVEL_SLOPE = 0.07;
const POINT_STEP = 14;
const NUDGE = 9;
const MAX_NUDGES = 40;
/** Roads stay this far from the edge of the board. */
const MARGIN = GAME_PREFERENCE.ROAD.WIDTH / 2;

const distance = (a: Coordinate, b: Coordinate) => Math.hypot(b.x - a.x, b.y - a.y);

export const roundPoint = ({ x, y }: Coordinate): Coordinate => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });

/** Keeps only the corners that matter (Ramer-Douglas-Peucker). */
const simplify = (points: Coordinate[], tolerance: number): Coordinate[] => {
    if (points.length < 3) return points.slice();
    const a = points[0];
    const b = points[points.length - 1];
    const length = distance(a, b);
    let worst = 0;
    let index = 0;
    for (let i = 1; i < points.length - 1; i++) {
        const p = points[i];
        const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2)) : 0;
        const gap = Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
        if (gap > worst) [worst, index] = [gap, i];
    }
    if (worst <= tolerance) return [a, b];
    return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
};

/** Straight stretches joined by wide, even bends. */
const roundCorners = (corners: Coordinate[], turnLength: number): Coordinate[] => {
    const line = [corners[0]];
    const straightTo = (to: Coordinate) => {
        const from = line[line.length - 1];
        const steps = Math.max(1, Math.round(distance(from, to) / POINT_STEP));
        for (let i = 1; i <= steps; i++) line.push({ x: from.x + (to.x - from.x) * (i / steps), y: from.y + (to.y - from.y) * (i / steps) });
    };
    for (let i = 1; i < corners.length - 1; i++) {
        const corner = corners[i];
        const before = distance(corners[i - 1], corner);
        const after = distance(corner, corners[i + 1]);
        // Neighbouring bends share the stretch between them; the first and last have it to themselves.
        const turn = Math.min(turnLength, before * (i === 1 ? 0.8 : 0.5), after * (i === corners.length - 2 ? 0.8 : 0.5));
        if (!before || !after) continue;
        const start = { x: corner.x + (corners[i - 1].x - corner.x) * (turn / before), y: corner.y + (corners[i - 1].y - corner.y) * (turn / before) };
        const end = { x: corner.x + (corners[i + 1].x - corner.x) * (turn / after), y: corner.y + (corners[i + 1].y - corner.y) * (turn / after) };
        straightTo(start);
        const steps = Math.max(2, Math.round((turn * 2) / POINT_STEP));
        for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            const k = 1 - t;
            line.push({
                x: k * k * start.x + 2 * k * t * corner.x + t * t * end.x,
                y: k * k * start.y + 2 * k * t * corner.y + t * t * end.y,
            });
        }
    }
    straightTo(corners[corners.length - 1]);
    return line;
};

/** Index at which a new corner belongs, going by the stretch it lies closest to. */
const findStretch = (corners: Coordinate[], point: Coordinate) => {
    let best = { index: 1, detour: Infinity };
    for (let i = 1; i < corners.length; i++) {
        const detour = distance(corners[i - 1], point) + distance(point, corners[i]) - distance(corners[i - 1], corners[i]);
        if (detour < best.detour) best = { index: i, detour };
    }
    return best.index;
};

/** Levels out stretches that were clearly meant to be horizontal or vertical. */
const straighten = (corners: Coordinate[]): Coordinate[] => {
    const result = corners.map((corner) => ({ ...corner }));
    const last = result.length - 1;
    for (let i = 1; i <= last; i++) {
        const a = result[i - 1];
        const b = result[i];
        (["x", "y"] as const).forEach((axis) => {
            const other = axis === "x" ? "y" : "x";
            if (Math.abs(b[axis] - a[axis]) > LEVEL_SLOPE * Math.abs(b[other] - a[other])) return;
            // The ends are fixed to terminals and junctions, so only corners move.
            if (i < last) b[axis] = a[axis];
            else if (i > 1) a[axis] = b[axis];
        });
    }
    return result;
};

/** Which way to move a spot that may not be built on, or null if it is fine. */
const findPush = (point: Coordinate, areas: Rect[]): Coordinate | null => {
    if (point.x < MARGIN - 1 || point.x > WORLD.WIDTH - MARGIN + 1) return { x: point.x < WORLD.WIDTH / 2 ? 1 : -1, y: 0 };
    if (point.y < MARGIN - 1 || point.y > WORLD.HEIGHT - MARGIN + 1) return { x: 0, y: point.y < WORLD.HEIGHT / 2 ? 1 : -1 };
    const area = areas.find((rect) => isInsideRect(point, rect));
    if (!area) return null;
    const x = (point.x - (area.left + area.right) / 2) / (area.right - area.left);
    const y = (point.y - (area.top + area.bottom) / 2) / (area.bottom - area.top);
    const length = Math.hypot(x, y);
    return length ? { x: x / length, y: y / length } : { x: 0, y: -1 };
};

const isOpen = (from: Coordinate, to: Coordinate, areas: Rect[]) =>
    !areas.some((rect) => isInsideRect(from, rect) || isInsideRect(to, rect) || IntersectionDetector.getEntryPoint(from, to, rect));

/** Shortest way between two spots that goes around the corners of everything in between. */
const findWayAround = (from: Coordinate, to: Coordinate, areas: Rect[]): Coordinate[] | null => {
    const nodes = [from, to, ...areas.flatMap(({ left, top, right, bottom }) => [
        { x: left - 2, y: top - 2 }, { x: right + 2, y: top - 2 }, { x: right + 2, y: bottom + 2 }, { x: left - 2, y: bottom + 2 },
    ]).filter((p) => !findPush(p, areas))];
    const cost = nodes.map((_, i) => (i ? Infinity : 0));
    const previous = nodes.map(() => -1);
    const open = new Set(nodes.keys());
    while (open.size) {
        const node = [...open].reduce((best, i) => (cost[i] < cost[best] ? i : best));
        if (cost[node] === Infinity) return null;
        if (node === 1) break;
        open.delete(node);
        open.forEach((next) => {
            const total = cost[node] + distance(nodes[node], nodes[next]);
            if (total >= cost[next]) return;
            // Terminals sit against the scenery now and then, so the ends themselves are exempt.
            const others = areas.filter((rect) => !isInsideRect(from, rect) && !isInsideRect(to, rect));
            if (!isOpen(nodes[node], nodes[next], others)) return;
            cost[next] = total;
            previous[next] = node;
        });
    }
    const way: Coordinate[] = [];
    for (let i = 1; i >= 0; i = previous[i]) way.unshift(nodes[i]);
    return way;
};

/** The corners of a road through a few chosen points, going around anything between them. */
export const planTrail = (corners: Coordinate[], areas: Rect[]): Coordinate[] | null => {
    const trail = [corners[0]];
    for (let i = 1; i < corners.length; i++) {
        const way = findWayAround(corners[i - 1], corners[i], areas);
        if (!way) return null;
        trail.push(...way.slice(1));
    }
    return trail;
};

/**
 * Turns a shaky trail, or a few clicked points, into a road with straight
 * stretches and smooth bends. Bends widen until they clear every closed area.
 * Returns null when no tidy version fits.
 */
export const shapeRoad = (trail: Coordinate[], areas: Rect[]): Coordinate[] | null => {
    for (const turnLength of TURN_LENGTHS) for (const tolerance of TOLERANCES) {
        const simple = simplify(trail, tolerance);
        for (const start of [straighten(simple), simple]) {
            const corners = start.map((corner) => ({ ...corner }));
            for (let attempt = 0; attempt < MAX_NUDGES; attempt++) {
                const line = roundCorners(corners, turnLength).map(roundPoint);
                let hit: Coordinate | null = null;
                let push: Coordinate | null = null;
                for (let i = 1; i < line.length - 1 && !push; i++) {
                    push = findPush(line[i], areas);
                    hit = line[i];
                }
                if (!push) return line;
                const inner = corners.slice(1, -1);
                let nearest = inner.reduce<Coordinate | null>((best, corner) => (!best || distance(corner, hit!) < distance(best, hit!) ? corner : best), null);
                if (!nearest || distance(nearest, hit!) > turnLength * 1.5) {
                    // A straight stretch runs into something: give it a bend of its own.
                    nearest = { ...hit! };
                    corners.splice(findStretch(corners, nearest), 0, nearest);
                }
                nearest.x += push.x * NUDGE;
                nearest.y += push.y * NUDGE;
            }
        }
    }
    return null;
};
