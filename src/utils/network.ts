import { GAME_PREFERENCE } from "@/constants/settings";
import { Coordinate, Trip } from "@/types/dataTypes";
import { IntersectionDetector } from "./classes/IntersectionDetector";
import { Road } from "./classes/Road";
import { findHighways, Highways } from "./highways";
import { getMouthRoad, Mouth } from "./mouths";

const { MAX_SPEED, LOCAL_PACE, RAMP_PACE } = GAME_PREFERENCE.TRAFFIC;

/** `oneWay` edges can only be driven from `a` to `b`. */
type Edge = { road: number; from: number; to: number; a: number; b: number; oneWay: boolean };
/** An edge in one direction. */
type Drive = { edge: Edge; length: number; forward: boolean; start: number; end: number; leaves: Coordinate; arrives: Coordinate };

/** `lane` is how far right of the line cars drive, `pace` how fast they may go. `deck` is positive on a flyover and negative below it. */
export type RoutePoint = Coordinate & { lane: number; pace: number; deck: number };

/** Centre of a roundabout, and the spots where roads meet it. */
export type Ring = Coordinate & { doors: Coordinate[] };

/** Where two roads cross. */
export type Crossing = Coordinate & {
    /** Headings of the two roads. */
    headings: [Coordinate, Coordinate];
    /** Whether one road can be lifted over the other here. */
    fitsFlyover: boolean;
};

/** A flyover that works, with the stretch of road it lifts. */
export type Flyover = { marker: Road; road: Road; from: number; to: number };

export type RoadNetwork = {
    mouths: Mouth[];
    rings: Ring[];
    /** Level crossings, where a flyover could go. */
    crossings: Crossing[];
    /** Every spot where roads meet on the same level. */
    junctions: Coordinate[];
    flyovers: Flyover[];
    /** For every trip, whether the roads allow it. */
    linkedTrips: boolean[];
    isComplete: boolean;
    highways: Highways;
    /** Shortest drive between two highways, or null. */
    getRoute: (from: number, to: number) => RoutePoint[] | null;
};

/** Junctions closer together than this along a road count as one. */
const MERGE_DISTANCE = 30;
/** Cars cut the corner by this much when they change roads. */
const CORNER = 26;
const RING_CORNER = 18;
/** Sharpest turns, in degrees. Off a ramp, cars only carry on the way it points. */
const SHARPEST_TURN = 160;
const SHARPEST_RAMP_TURN = 135;
/** Every degree of turning counts as this much extra distance. */
const TURN_TOLL = 0.4;
/** A flyover belongs to the crossing this close to it. */
const FLYOVER_REACH = 36;
/** While two roads are closer than this, one has to be above the other. */
const DECK_GAP = 44;
const LONGEST_DECK = 130;
/** Junctions need this much room on either side of a flyover. */
const DECK_ROOM = 14;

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

    join(a: number, b: number) {
        const [low, high] = [this.find(a), this.find(b)].sort((p, q) => p - q);
        this.parent[high] = low;
    }
}

const turnBetween = (a: Coordinate, b: Coordinate) => (Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y))) * 180) / Math.PI;

type Hit = Coordinate & { first: number; second: number; onFirst: number; onSecond: number };

const findHits = (roads: Road[]): Hit[] => {
    const hits: Hit[] = [];
    roads.forEach((one, first) => {
        for (let second = first; second < roads.length; second++) {
            const other = roads[second];
            if (first === second && one.centre) continue;
            const a = one.getPath();
            const b = other.getPath();
            for (let p = 1; p < a.length; p++) {
                // On the same road, neighbouring pieces always touch.
                for (let q = first === second ? p + 6 : 1; q < b.length; q++) {
                    if (Math.abs(a[p].x - b[q].x) > 40 || Math.abs(a[p].y - b[q].y) > 40) continue;
                    const hit = IntersectionDetector.getIntersection(a[p - 1], a[p], b[q - 1], b[q]);
                    if (!hit) continue;
                    const along = (road: Road, index: number) =>
                        road.getDistances()[index - 1] + Math.hypot(hit.x - road.getPath()[index - 1].x, hit.y - road.getPath()[index - 1].y);
                    const onFirst = along(one, p);
                    const onSecond = along(other, q);
                    // A crossing right on a corner of the line is found twice.
                    if (hits.some((known) => known.first === first && known.second === second && Math.abs(known.onFirst - onFirst) < 1 && Math.abs(known.onSecond - onSecond) < 1)) continue;
                    hits.push({ x: hit.x, y: hit.y, first, second, onFirst, onSecond });
                }
            }
        }
    });
    return hits;
};

/** How far from a crossing a road stays too close to the other one. */
const findDeck = (road: Road, at: number, other: Road, otherAt: number) => {
    const reach = (step: number) => {
        let distance = 0;
        while (distance < LONGEST_DECK) {
            const next = at + (distance + 6) * step;
            if (next < 0 || next > road.getLength()) break;
            const point = road.getPointAt(next);
            const nearest = other.getStretch(Math.max(0, otherAt - 160), Math.min(other.getLength(), otherAt + 160))
                .reduce((gap, p) => Math.min(gap, Math.hypot(p.x - point.x, p.y - point.y)), Infinity);
            distance += 6;
            if (nearest >= DECK_GAP) break;
        }
        return distance;
    };
    return { from: Math.max(0, at - reach(-1)), to: Math.min(road.getLength(), at + reach(1)) };
};

/** Turns what was built into a graph of highways, junctions and dead ends. */
export const analyseNetwork = (built: Road[], mouths: Mouth[], trips: Trip[]): RoadNetwork => {
    const markers = built.filter((road) => road.kind === "flyover");
    // The highways themselves come first, so their outer ends are the first nodes.
    const roads = [...mouths.map(getMouthRoad), ...built.filter((road) => road.isDrivable)];
    const nodes = new Groups(mouths.length);
    const cuts = roads.map(() => [] as { distance: number; node: number }[]);
    const junctions: Coordinate[] = [];

    roads.forEach((road, r) => {
        if (road.centre) {
            // The ring closes on itself.
            const node = nodes.add();
            cuts[r].push({ distance: 0, node }, { distance: road.getLength(), node });
            return;
        }
        const ends = [0, road.getLength()].map((distance, side) => ({ distance, node: r < mouths.length && side === 0 ? r : nodes.add() }));
        cuts[r].push(...ends);
        ends.forEach(({ distance, node }, side) => {
            if (r < mouths.length && side === 0) return;
            const point = road.getPointAt(distance);
            // Ends that stop on, or just short of, another road's surface form a junction.
            roads.forEach((other, o) => {
                if (o === r) return;
                const nearest = other.getNearest(point);
                if (nearest.gap > other.width / 2 + 1) return;
                cuts[o].push({ distance: nearest.distance, node });
                const isSeam = [0, other.getLength()].some((end) => Math.abs(end - nearest.distance) < 4);
                if (!other.centre && !isSeam) junctions.push(point);
            });
        });
    });

    const hits = findHits(roads);
    // Where a road already ends on the other one, that end is the junction.
    const crossingHits = hits.filter((hit) => !roads[hit.first].centre && !roads[hit.second].centre);
    const flyovers: Flyover[] = [];
    const decks = roads.map(() => [] as { from: number; to: number; deck: number }[]);
    const crossings: Crossing[] = [];
    const isEnd = (road: Road, distance: number) => distance < CORNER || distance > road.getLength() - CORNER;

    const level: Hit[] = hits.filter((hit) => !crossingHits.includes(hit));
    crossingHits.forEach((hit) => {
        const { first, second, onFirst, onSecond } = hit;
        const headings: [Coordinate, Coordinate] = [roads[first].getHeading(onFirst), roads[second].getHeading(onSecond)];
        const isRealCrossing = !isEnd(roads[first], onFirst) && !isEnd(roads[second], onSecond);
        const spans = isRealCrossing ? [findDeck(roads[first], onFirst, roads[second], onSecond), findDeck(roads[second], onSecond, roads[first], onFirst)] : null;
        const isFree = (r: number, span: { from: number; to: number }, at: number) =>
            cuts[r].every((cut) => cut.distance < span.from - DECK_ROOM + CORNER / 2 || cut.distance > span.to + DECK_ROOM - CORNER / 2)
            && crossingHits.every((other) => other === hit || [[other.first, other.onFirst], [other.second, other.onSecond]]
                .every(([road, distance]) => road !== r || distance < span.from || distance > span.to || (first === second && (distance === onFirst || distance === onSecond))))
            && span.from < at && span.to > at;
        const fitsFlyover = Boolean(spans && isFree(first, spans[0], onFirst) && isFree(second, spans[1], onSecond));
        const marker = markers.find(({ points: [spot] }) => Math.hypot(spot.x - hit.x, spot.y - hit.y) <= FLYOVER_REACH);
        if (marker && fitsFlyover && spans && !flyovers.some((other) => other.marker === marker)) {
            const [spot, step] = marker.points;
            const along = headings.map((heading) => Math.abs(heading.x * (step.x - spot.x) + heading.y * (step.y - spot.y)));
            const top = along[0] >= along[1] ? 0 : 1;
            const id = flyovers.length + 1;
            const [upper, lower] = top === 0 ? [first, second] : [second, first];
            decks[upper].push({ ...spans[top], deck: id });
            decks[lower].push({ ...spans[1 - top], deck: -id });
            flyovers.push({ marker, road: roads[upper], ...spans[top] });
            return;
        }
        level.push(hit);
        junctions.push({ x: hit.x, y: hit.y });
        if (isRealCrossing) crossings.push({ x: hit.x, y: hit.y, headings, fitsFlyover });
    });
    level.forEach(({ first, second, onFirst, onSecond }) => {
        const node = nodes.add();
        cuts[first].push({ distance: onFirst, node });
        cuts[second].push({ distance: onSecond, node });
    });

    cuts.forEach((list) => list.sort((p, q) => p.distance - q.distance));
    cuts.forEach((list, r) => {
        // Entries of a roundabout stay separate however close they are.
        if (roads[r].centre) return;
        for (let i = 1; i < list.length; i++) {
            if (list[i].distance - list[i - 1].distance < MERGE_DISTANCE) nodes.join(list[i - 1].node, list[i].node);
        }
    });

    const drives: Drive[] = [];
    cuts.forEach((list, r) => {
        for (let i = 1; i < list.length; i++) {
            const edge: Edge = {
                road: r, from: list[i - 1].distance, to: list[i].distance,
                a: nodes.find(list[i - 1].node), b: nodes.find(list[i].node), oneWay: roads[r].isOneWay,
            };
            if (edge.a === edge.b && edge.to - edge.from < MERGE_DISTANCE) continue;
            const atStart = roads[r].getHeading(edge.from);
            const atEnd = roads[r].getHeading(edge.to);
            const length = edge.to - edge.from;
            drives.push({ edge, length, forward: true, start: edge.a, end: edge.b, leaves: atStart, arrives: atEnd });
            if (edge.oneWay) continue;
            drives.push({
                edge, length, forward: false, start: edge.b, end: edge.a,
                leaves: { x: -atEnd.x, y: -atEnd.y }, arrives: { x: -atStart.x, y: -atStart.y },
            });
        }
    });
    const departing = new Map<number, number[]>();
    drives.forEach(({ start }, d) => departing.set(start, [...(departing.get(start) ?? []), d]));

    /** Extra distance a change of road is worth, or null where cars cannot make the turn. */
    const getToll = (a: Drive, b: Drive): number | null => {
        if (a.edge === b.edge) return null;
        const isStraight = a.edge.road === b.edge.road && a.forward === b.forward;
        if (isStraight && (roads[a.edge.road].centre || Math.abs((a.forward ? a.edge.to : a.edge.from) - (b.forward ? b.edge.from : b.edge.to)) < MERGE_DISTANCE * 2)) return 0;
        const turn = turnBetween(a.arrives, b.leaves);
        const isRamp = roads[a.edge.road].kind === "ramp" || roads[b.edge.road].kind === "ramp";
        return turn > (isRamp ? SHARPEST_RAMP_TURN : SHARPEST_TURN) ? null : turn * TURN_TOLL;
    };

    const findDrives = (from: number, to: number): Drive[] | null => {
        const cost = drives.map(() => Infinity);
        const previous = drives.map(() => -1);
        const open = new Set<number>();
        const done = new Set<number>();
        (departing.get(from) ?? []).forEach((d) => {
            cost[d] = drives[d].length;
            open.add(d);
        });
        while (open.size) {
            let best = -1;
            open.forEach((d) => { if (best < 0 || cost[d] < cost[best]) best = d; });
            open.delete(best);
            done.add(best);
            if (drives[best].end === to) {
                const way: Drive[] = [];
                for (let d = best; d >= 0; d = previous[d]) way.unshift(drives[d]);
                return way;
            }
            (departing.get(drives[best].end) ?? []).forEach((next) => {
                if (done.has(next)) return;
                const toll = getToll(drives[best], drives[next]);
                if (toll === null) return;
                const total = cost[best] + toll + drives[next].length;
                if (total >= cost[next]) return;
                cost[next] = total;
                previous[next] = best;
                open.add(next);
            });
        }
        return null;
    };

    const getRoute = (from: number, to: number): RoutePoint[] | null => {
        const way = findDrives(from, to);
        return way && way.flatMap(({ edge, forward }, i) => {
            const road = roads[edge.road];
            // Round the corner wherever the route changes roads.
            const cornerAt = (neighbour?: Drive) => {
                if (!neighbour || neighbour.edge.road === edge.road) return 0;
                const room = road.centre || roads[neighbour.edge.road].centre ? RING_CORNER : CORNER;
                return Math.min(room, (edge.to - edge.from) * 0.4);
            };
            const before = cornerAt(way[i - 1]);
            const after = cornerAt(way[i + 1]);
            const [start, end] = forward ? [edge.from + before, edge.to - after] : [edge.to - before, edge.from + after];
            const isHighway = edge.road < mouths.length ? highways.mouths[edge.road] : highways.roads.has(road);
            const lane = road.kind === "ramp" ? 0 : isHighway ? GAME_PREFERENCE.ROAD.HIGHWAY_LANE : road.width / 4;
            // Roundabouts have a limit of their own, see `buildLanes`.
            const pace = MAX_SPEED * (road.kind === "ramp" ? RAMP_PACE : isHighway || road.centre ? 1 : LOCAL_PACE);
            const line = road.getStretch(start, end);
            let distance = start;
            return line.map((point, k) => {
                if (k) distance += Math.hypot(point.x - line[k - 1].x, point.y - line[k - 1].y) * (forward ? 1 : -1);
                const deck = decks[edge.road].find((span) => distance >= span.from && distance <= span.to)?.deck ?? 0;
                return { ...point, lane, pace, deck };
            });
        });
    };

    const ways = trips.map(({ from, to }) => findDrives(from, to));
    const linkedTrips = ways.map((way) => way !== null);
    const loads = new Map<Edge, number>();
    ways.forEach((way, t) => way?.forEach(({ edge }) => loads.set(edge, (loads.get(edge) ?? 0) + trips[t].weight)));
    /** Weight of all trips over the busiest stretch of every road that is used. */
    const traffic = new Map<Road, number>();
    loads.forEach((load, { road }) => traffic.set(roads[road], Math.max(load, traffic.get(roads[road]) ?? 0)));
    const highways = findHighways(mouths, built, trips, traffic);
    return {
        mouths,
        crossings,
        junctions,
        flyovers,
        rings: roads.flatMap((road, r) => (road.centre ? [{ ...road.centre, doors: cuts[r].slice(1, -1).map(({ distance }) => road.getPointAt(distance)) }] : [])),
        linkedTrips,
        isComplete: linkedTrips.length > 0 && linkedTrips.every(Boolean),
        highways,
        getRoute,
    };
};
