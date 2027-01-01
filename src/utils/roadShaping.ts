import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";
import { isInsideRect, Rect } from "./classes/CollisionBox";
import { IntersectionDetector } from "./classes/IntersectionDetector";
import { isAtHead, isBuildable, Mouth } from "./mouths";

/** Furthest a wobble may stray from the shaped line before it counts as intended. */
const TOLERANCES = [22, 15, 10, 6, 3];
/** How far before and after a corner the road starts to turn; tighter where space is short. */
const TURN_LENGTHS = [170, 90, 45];
/** Lines this close to level or upright (rise over run) are straightened. */
const LEVEL_SLOPE = 0.07;
const POINT_STEP = 14;
const NUDGE = 9;
const MAX_NUDGES = 40;
/** A road follows its highway straight ahead for at least this long before it bends. */
const SHORTEST_LEAD = 48;
const LONGEST_LEAD = 130;

/** Where roads may go. */
export type Land = {
    /** Closed areas: scenery, and whatever this road does not connect to. */
    areas: Rect[];
    mouths: Mouth[];
};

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
const findPush = (point: Coordinate, { areas, mouths }: Land): Coordinate | null => {
    if (!isBuildable(point, mouths)) {
        const { VERGE } = GAME_PREFERENCE;
        if (point.x < VERGE || point.x > WORLD.WIDTH - VERGE) return { x: point.x < VERGE ? 1 : -1, y: 0 };
        return { x: 0, y: point.y < VERGE ? 1 : -1 };
    }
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
const findWayAround = (from: Coordinate, to: Coordinate, land: Land): Coordinate[] | null => {
    const { areas } = land;
    const nodes = [from, to, ...areas.flatMap(({ left, top, right, bottom }) => [
        { x: left - 2, y: top - 2 }, { x: right + 2, y: top - 2 }, { x: right + 2, y: bottom + 2 }, { x: left - 2, y: bottom + 2 },
    ]).filter((p) => !findPush(p, land))];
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
export const planTrail = (corners: Coordinate[], land: Land): Coordinate[] | null => {
    const trail = [corners[0]];
    for (let i = 1; i < corners.length; i++) {
        const way = findWayAround(corners[i - 1], corners[i], land);
        if (!way) return null;
        trail.push(...way.slice(1));
    }
    return trail;
};

/** Bends right next to a highway are noise: the road has to follow it anyway. */
const clearHead = (trail: Coordinate[], mouths: Mouth[]) => {
    const heads = [trail[0], trail[trail.length - 1]].filter((end) => mouths.some((mouth) => isAtHead(mouth, end)));
    return trail.filter((point, i) => i === 0 || i === trail.length - 1 || heads.every((head) => distance(head, point) > SHORTEST_LEAD));
};

/** Makes both ends of a road follow the highways they connect to before the first bend. */
const addLeads = (corners: Coordinate[], { mouths, areas }: Land): { corners: Coordinate[]; fixed: Set<Coordinate> } => {
    const result = corners.slice();
    const fixed = new Set<Coordinate>();
    [true, false].forEach((isStart) => {
        const [end, next] = isStart ? [result[0], result[1]] : [result[result.length - 1], result[result.length - 2]];
        const mouth = mouths.find((other) => isAtHead(other, end));
        if (!mouth) return;
        const { inward } = mouth;
        const ahead = (next.x - end.x) * inward.x + (next.y - end.y) * inward.y;
        const aside = Math.abs((next.x - end.x) * inward.y - (next.y - end.y) * inward.x);
        if (aside < 2 && ahead > 0) return;
        const place = (length: number) => ({ x: end.x + inward.x * length, y: end.y + inward.y * length });
        let length = Math.max(SHORTEST_LEAD, Math.min(LONGEST_LEAD, ahead * 0.5));
        while (length > SHORTEST_LEAD && areas.some((area) => isInsideRect(place(length), area))) length = Math.max(SHORTEST_LEAD, length - 10);
        const lead = place(length);
        fixed.add(lead);
        result.splice(isStart ? 1 : result.length - 1, 0, lead);
    });
    return { corners: result, fixed };
};

/**
 * Turns a shaky trail, or a few clicked points, into a road with straight
 * stretches and smooth bends. Bends widen until they clear every closed area.
 * Returns null when no tidy version fits.
 */
export const shapeRoad = (drawn: Coordinate[], land: Land): Coordinate[] | null => {
    const trail = clearHead(drawn, land.mouths);
    for (const turnLength of TURN_LENGTHS) for (const tolerance of TOLERANCES) {
        const simple = simplify(trail, tolerance);
        for (const start of [straighten(simple), simple]) {
            const { corners, fixed } = addLeads(start.map((corner) => ({ ...corner })), land);
            for (let attempt = 0; attempt < MAX_NUDGES; attempt++) {
                const line = roundCorners(corners, turnLength).map(roundPoint);
                let hit: Coordinate | null = null;
                let push: Coordinate | null = null;
                for (let i = 1; i < line.length - 1 && !push; i++) {
                    push = findPush(line[i], land);
                    hit = line[i];
                }
                if (!push) return line;
                const inner = corners.slice(1, -1).filter((corner) => !fixed.has(corner));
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

/**
 * The road exactly as it was drawn, for players who want the pen to themselves.
 * Only the first stretch at a highway is straight, since cars have to follow it.
 */
export const followHand = (drawn: Coordinate[], { mouths }: Land): Coordinate[] => {
    const trail = clearHead(drawn, mouths);
    const addLead = (line: Coordinate[]) => {
        const [head] = line;
        const mouth = mouths.find((other) => isAtHead(other, head));
        if (!mouth) return line;
        const ahead = (length: number) => ({ x: head.x + mouth.inward.x * length, y: head.y + mouth.inward.y * length });
        return [head, ahead(SHORTEST_LEAD / 2), ahead(SHORTEST_LEAD), ...line.slice(1)];
    };
    const corners = addLead(addLead(trail).reverse()).reverse();
    // Points close together keep clicked corners sharp when the line is drawn as a curve.
    return corners.flatMap((to, i) => {
        if (!i) return [to];
        const from = corners[i - 1];
        const steps = Math.max(1, Math.ceil(distance(from, to) / POINT_STEP));
        return Array.from({ length: steps }, (_, s) => ({ x: from.x + (to.x - from.x) * ((s + 1) / steps), y: from.y + (to.y - from.y) * ((s + 1) / steps) }));
    }).map(roundPoint);
};
