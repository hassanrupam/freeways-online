import { Coordinate } from "@/types/dataTypes";
import { distanceToRect, Rect } from "./classes/CollisionBox";
import { IntersectionDetector } from "./classes/IntersectionDetector";
import { Road } from "./classes/Road";

/** `oneWay` edges can only be driven from `a` to `b`. */
type Edge = { road: Road; from: number; to: number; a: number; b: number; oneWay: boolean };

export type RoadNetwork = {
    boxes: Rect[];
    /** Centres of the roundabouts. */
    rings: Coordinate[];
    /** Whether each terminal can reach at least one other terminal by road. */
    linkedBoxes: boolean[];
    /** Every spot where roads cross or join. */
    crossings: Coordinate[];
    /** Number of terminals in the largest connected group (0 when none are joined). */
    largestGroup: number;
    /** Centre line of the shortest drive between two terminals, or null. */
    getRoute: (from: number, to: number) => Coordinate[] | null;
};

const TOUCH = 2;
/** Junctions closer together than this along a road count as one. */
const MERGE_DISTANCE = 30;
/** Makes drivers prefer a road over cutting through somebody else's terminal. */
const TERMINAL_DETOUR = 300;
/** Cars cut the corner by this much when they join or leave a roundabout. */
const RING_CORNER = 18;

class Groups {
    private parent: number[] = [];

    constructor(size: number) {
        for (let i = 0; i < size; i++) this.add();
    }

    add() {
        return this.parent.push(this.parent.length) - 1;
    }

    find(i: number): number {
        while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]];
        return i;
    }

    /** The lower index becomes the representative, so terminals keep their identity. */
    join(a: number, b: number) {
        const [low, high] = [this.find(a), this.find(b)].sort((p, q) => p - q);
        this.parent[high] = low;
    }

    get size() {
        return this.parent.length;
    }
}

/** Turns drawn roads into a graph of terminals, junctions and dead ends. */
export const analyseNetwork = (roads: Road[], boxes: Rect[]): RoadNetwork => {
    const nodes = new Groups(boxes.length);
    const cuts = roads.map(() => [] as { distance: number; node: number }[]);
    const crossings: Coordinate[] = [];

    roads.forEach((road, r) => {
        if (!road.centre) return;
        // The ring closes on itself.
        const node = nodes.add();
        cuts[r].push({ distance: 0, node }, { distance: road.getLength(), node });
    });
    const ends = roads.flatMap((road, r) => road.centre ? [] : [0, road.getLength()].map((distance, side) => {
        const point = side === 0 ? road.points[0] : road.getLastPoint();
        const box = boxes.findIndex((rect) => distanceToRect(point, rect) <= TOUCH);
        const node = box >= 0 ? box : nodes.add();
        cuts[r].push({ distance, node });
        return { road: r, point, box, node };
    }));

    roads.forEach((first, i) => {
        for (let j = i; j < roads.length; j++) {
            const second = roads[j];
            if (i === j && first.centre) continue;
            const a = first.getPath();
            const b = second.getPath();
            for (let p = 1; p < a.length; p++) {
                // On the same road, neighbouring pieces always touch.
                for (let q = i === j ? p + 6 : 1; q < b.length; q++) {
                    if (
                        Math.abs(a[p].x - b[q].x) > 40 || Math.abs(a[p].y - b[q].y) > 40
                    ) continue;
                    const hit = IntersectionDetector.getIntersection(a[p - 1], a[p], b[q - 1], b[q]);
                    if (!hit) continue;
                    const node = nodes.add();
                    if (!first.centre && !second.centre) crossings.push({ x: hit.x, y: hit.y });
                    const along = (road: Road, index: number) =>
                        road.getDistances()[index - 1] + Math.hypot(hit.x - road.getPath()[index - 1].x, hit.y - road.getPath()[index - 1].y);
                    cuts[i].push({ distance: along(first, p), node });
                    cuts[j].push({ distance: along(second, q), node });
                }
            }
        }
    });

    // Ends that stop on, or just short of, another road's surface form a junction.
    ends.forEach((end) => roads.forEach((road, r) => {
        if (r === end.road) return;
        if (end.box >= 0 && ends.some((other) => other.road === r && other.box === end.box)) return;
        const nearest = road.getNearest(end.point);
        if (nearest.gap > road.width / 2) return;
        cuts[r].push({ distance: nearest.distance, node: end.node });
        if (!road.centre && end.box < 0) crossings.push(end.point);
    }));

    const edges: Edge[] = [];
    cuts.forEach((list) => list.sort((p, q) => p.distance - q.distance));
    cuts.forEach((list, r) => {
        // Entries of a roundabout stay separate however close they are.
        if (roads[r].centre) return;
        for (let i = 1; i < list.length; i++) {
            const a = nodes.find(list[i - 1].node);
            const b = nodes.find(list[i].node);
            const bothTerminals = a < boxes.length && b < boxes.length;
            if (a !== b && !bothTerminals && list[i].distance - list[i - 1].distance < MERGE_DISTANCE) nodes.join(a, b);
        }
    });
    const groups = new Groups(nodes.size);
    cuts.forEach((list, r) => {
        for (let i = 1; i < list.length; i++) {
            const a = nodes.find(list[i - 1].node);
            const b = nodes.find(list[i].node);
            if (a === b) continue;
            edges.push({ road: roads[r], from: list[i - 1].distance, to: list[i].distance, a, b, oneWay: roads[r].centre !== null });
            groups.join(a, b);
        }
    });

    const groupSizes = new Map<number, number>();
    boxes.forEach((_, b) => groupSizes.set(groups.find(b), (groupSizes.get(groups.find(b)) ?? 0) + 1));
    const largest = Math.max(0, ...groupSizes.values());

    const getRoute = (from: number, to: number): Coordinate[] | null => {
        const cost = new Map<number, number>([[from, 0]]);
        const arrivedBy = new Map<number, Edge>();
        const done = new Set<number>();
        for (;;) {
            let node = -1;
            cost.forEach((value, key) => {
                if (!done.has(key) && (node < 0 || value < cost.get(node)!)) node = key;
            });
            if (node < 0) return null;
            if (node === to) break;
            done.add(node);
            const toll = node < boxes.length && node !== from ? TERMINAL_DETOUR : 0;
            edges.forEach((edge) => {
                if (edge.a !== node && (edge.oneWay || edge.b !== node)) return;
                const next = edge.a === node ? edge.b : edge.a;
                const total = cost.get(node)! + toll + edge.to - edge.from;
                if (total < (cost.get(next) ?? Infinity)) {
                    cost.set(next, total);
                    arrivedBy.set(next, edge);
                }
            });
        }
        const pieces: Coordinate[][] = [];
        let onwards: Edge | null = null;
        for (let node = to; node !== from;) {
            const edge = arrivedBy.get(node)!;
            const forward = edge.oneWay || edge.b === node;
            const before: Edge | undefined = arrivedBy.get(forward ? edge.a : edge.b);
            // Round the corner wherever the route changes between a road and a roundabout.
            const room = Math.min(RING_CORNER, (edge.to - edge.from) * 0.4);
            const leaves = onwards && onwards.oneWay !== edge.oneWay ? room : 0;
            const enters = before && before.oneWay !== edge.oneWay ? room : 0;
            const [start, end] = forward ? [edge.from + enters, edge.to - leaves] : [edge.to - enters, edge.from + leaves];
            pieces.unshift(edge.road.getStretch(start, end));
            onwards = edge;
            node = forward ? edge.a : edge.b;
            // Through traffic changes roads inside the terminal, out of everyone's way.
            if (node < boxes.length && node !== from) {
                const { left, top, right, bottom } = boxes[node];
                pieces.unshift([{ x: (left + right) / 2, y: (top + bottom) / 2 }]);
            }
        }
        return pieces.flat();
    };

    return {
        boxes,
        crossings,
        rings: roads.flatMap((road) => (road.centre ? [road.centre] : [])),
        linkedBoxes: boxes.map((_, b) => groupSizes.get(groups.find(b))! > 1),
        largestGroup: largest > 1 ? largest : 0,
        getRoute,
    };
};
