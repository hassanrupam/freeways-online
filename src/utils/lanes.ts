import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";
import { PATH_STEP } from "./classes/Road";
import { Ring, RoutePoint } from "./network";
import { ROUNDABOUT_RADIUS } from "./roundaboutShape";

const { MAX_SPEED, LENGTH } = GAME_PREFERENCE.TRAFFIC;

export const BRAKING = 420;

/** Cars on lanes closer together than this could touch. */
const CONFLICT_DISTANCE = 17;
/** Lanes this close and this well aligned are one and the same. Allows for points that fall half a step apart. */
const SAME_LANE_DISTANCE = 6;
const SAME_LANE_ALIGNMENT = 0.94;
const LOOK_BACK = 12;
const DRIFT = 3;
const MERGE_STEPS = 7;
/** Conflicts closer together than this leave no room to wait between them. */
const CLUSTER_DISTANCE = 36;
/** Conflicts this far outside a roundabout still belong to the arm they are on. */
const RING_REACH = 40;
/** A car needs this much room to wait between two junctions. */
const WAITING_ROOM = LENGTH + 4;
const CELL = 8;
/** From a car's centre to beyond its bumper. */
const REACH = LENGTH / 2;

/** Cars that were on a roundabout this many steps ago go first, also while they leave it: stopping there would block the ring. */
const ON_RING_STEPS = 5;
/** Share of the top speed cars keep on a roundabout, whose entries are wider than ordinary corners. */
const ROUNDABOUT_PACE = 0.75;

const gapBetween = (a: Coordinate, b: Coordinate) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
const isOnRoundabout = (point: Coordinate, rings: Coordinate[]) =>
    rings.some((ring) => gapBetween(ring, point) < ROUNDABOUT_RADIUS + GAME_PREFERENCE.ROAD.WIDTH / 2 - 4);

/** `deck` tells cars on a flyover from those below it, see `RoutePoint`. `offBoard` is out of sight. */
export type LanePoint = Coordinate & { dx: number; dy: number; limit: number; /** The speed limit, before slowing down for bends. */ pace: number; deck: number; offBoard: boolean };

/** One is on a flyover and the other right below it, so they cannot touch. */
export const isOverhead = (a: { deck: number }, b: { deck: number }) => a.deck !== 0 && a.deck === -b.deck;

/** Part of a lane that crosses or joins others. Cars wait at `start` for their turn. */
export type Passage = {
    junction: number;
    start: number;
    end: number;
    /** Coming from a roundabout, so joining cars have to wait. */
    hasPriority: boolean;
    /** Index of the last passage a car has to claim along with this one, because there is no room to wait before it. */
    through: number;
};

export type Lane = { from: number; to: number; weight: number; points: LanePoint[]; passages: Passage[] };

export type Junction = Coordinate & {
    /** For every lane, the lanes it gets in the way of and the distance at which it is clear of them. */
    conflicts: Map<number, Map<number, number>>;
};

// Rounded so tiny differences between browsers never grow into another score.
const round = (value: number, unit: number) => Math.round(value * unit) / unit;

/** Evenly spaced copy of a route. The deck changes from one point to the next, everything else gradually. */
const spread = (line: RoutePoint[]): RoutePoint[] => {
    const gaps = line.map((p, i) => (i ? gapBetween(p, line[i - 1]) : 0));
    const total = gaps.reduce((sum, gap) => sum + gap, 0);
    const count = Math.max(1, Math.round(total / PATH_STEP));
    const spacing = total / count;
    const result = [line[0]];
    let walked = 0;
    for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        while (gaps[i] && result.length < count && result.length * spacing <= walked + gaps[i]) {
            const t = (result.length * spacing - walked) / gaps[i];
            result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, lane: a.lane + (b.lane - a.lane) * t, pace: a.pace + (b.pace - a.pace) * t, deck: t < 0.5 ? a.deck : b.deck });
        }
        walked += gaps[i];
    }
    result.push(line[line.length - 1]);
    return result;
};

/** Shifts a route into its lane and works out safe speeds. */
const buildLanePoints = (route: RoutePoint[], rings: Coordinate[]): LanePoint[] => {
    let line = spread(route);
    for (let pass = 0; pass < 14; pass++) {
        line = line.map((p, i) => i === 0 || i === line.length - 1 ? p : {
            x: (line[i - 1].x + 2 * p.x + line[i + 1].x) / 4,
            y: (line[i - 1].y + 2 * p.y + line[i + 1].y) / 4,
            lane: (line[i - 1].lane + 2 * p.lane + line[i + 1].lane) / 4,
            pace: (line[i - 1].pace + 2 * p.pace + line[i + 1].pace) / 4,
            deck: p.deck,
        });
    }
    const last = line.length - 1;
    const heading = (i: number) => {
        const a = line[Math.max(0, Math.min(last - 1, i - 1))];
        const b = line[Math.min(last, Math.max(1, i + 1))];
        const length = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2) || 1;
        return { dx: (b.x - a.x) / length, dy: (b.y - a.y) / length };
    };
    const shifted = spread(line.map((p, i) => {
        const { dx, dy } = heading(i);
        return { ...p, x: p.x - dy * p.lane, y: p.y + dx * p.lane };
    })).map(({ x, y, lane, pace, deck }) => ({ x: round(x, 256), y: round(y, 256), lane, pace: round(pace, 16), deck }));

    const end = shifted.length - 1;
    const lane = shifted.map((p, i) => {
        const a = shifted[Math.max(0, Math.min(end - 1, i - 1))];
        const b = shifted[Math.min(end, Math.max(1, i + 1))];
        const length = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2) || 1;
        const offBoard = p.x < -REACH || p.y < -REACH || p.x > WORLD.WIDTH + REACH || p.y > WORLD.HEIGHT + REACH;
        return { x: p.x, y: p.y, deck: p.deck, dx: round((b.x - a.x) / length, 65536), dy: round((b.y - a.y) / length, 65536), limit: p.pace, pace: p.pace, offBoard };
    });
    lane.forEach((p, i) => {
        const a = lane[Math.max(0, i - 3)];
        const b = lane[Math.min(end, i + 3)];
        const bend = Math.sqrt(Math.max(0, 2 - 2 * (a.dx * b.dx + a.dy * b.dy)));
        const slowest = isOnRoundabout(p, rings) ? ROUNDABOUT_PACE : 0.3;
        // Bends only matter where they are slower than the road already is.
        p.limit = Math.min(p.pace, MAX_SPEED * Math.max(slowest, Math.min(1, 1.1 - bend * 0.9)));
    });
    // Brake early enough to meet the limit of the bend ahead.
    for (let i = end - 1; i >= 0; i--) {
        lane[i].limit = Math.min(lane[i].limit, Math.sqrt(lane[i + 1].limit ** 2 + 2 * BRAKING * 0.6 * PATH_STEP));
    }
    lane.forEach((p) => { p.limit = round(p.limit, 16); });
    return lane;
};

const alignment = (a: LanePoint, b: LanePoint) => a.dx * b.dx + a.dy * b.dy;

/** True where two lanes have only just split: there, one simply follows the other. */
const haveJustSplit = (a: LanePoint[], i: number, b: LanePoint[], j: number) => {
    for (let k = 1; k <= LOOK_BACK && i >= k; k++) {
        // One of the two may have taken the longer way since they split.
        for (let m = Math.max(0, j - k - DRIFT); m <= Math.min(j, j - k + DRIFT); m++) {
            if (gapBetween(a[i - k], b[m]) < SAME_LANE_DISTANCE && alignment(a[i - k], b[m]) > SAME_LANE_ALIGNMENT) return true;
        }
    }
    return false;
};

/** True once two merging lanes have run side by side for a while: cars are in single file by then. */
const haveMerged = (a: LanePoint[], i: number, b: LanePoint[], j: number) => {
    for (let k = 0; k <= MERGE_STEPS; k++) {
        if (i < k || j < k) return true;
        if (alignment(a[i - k], b[j - k]) <= SAME_LANE_ALIGNMENT || gapBetween(a[i - k], b[j - k]) >= CONFLICT_DISTANCE) return false;
    }
    return true;
};

/** Marks where lane `a` crosses or joins lane `b`. */
const findConflicts = (a: LanePoint[], b: LanePoint[]) => {
    const marks = new Set<number>();
    a.forEach((point, i) => {
        if (point.offBoard) return;
        for (let j = 0; j < b.length;) {
            const gap = gapBetween(point, b[j]);
            if (gap >= CONFLICT_DISTANCE) {
                j += Math.max(1, Math.floor((gap - CONFLICT_DISTANCE) / (PATH_STEP * 1.2)));
                continue;
            }
            // Only the nearest spot counts: others are further along the same lane, not beside it.
            const isNearest = (j === 0 || gap <= gapBetween(point, b[j - 1])) && (j === b.length - 1 || gap <= gapBetween(point, b[j + 1]));
            const isSameLane = gap < SAME_LANE_DISTANCE && alignment(point, b[j]) > SAME_LANE_ALIGNMENT;
            if (isNearest && !b[j].offBoard && !isOverhead(point, b[j]) && !isSameLane && !haveJustSplit(a, i, b, j) && !haveMerged(a, i, b, j)) marks.add(i);
            j++;
        }
    });
    return marks;
};

/** Splits a list into groups whose members are linked to each other, directly or through others. */
const cluster = <T>(items: T[], isLinked: (a: T, b: T) => boolean): T[][] => {
    const open = new Set(items);
    const groups: T[][] = [];
    items.forEach((seed) => {
        if (!open.delete(seed)) return;
        const group = [seed];
        for (let m = 0; m < group.length; m++) {
            open.forEach((other) => {
                if (!isLinked(group[m], other)) return;
                open.delete(other);
                group.push(other);
            });
        }
        groups.push(group);
    });
    return groups;
};

const middleOf = (spots: Coordinate[]): Coordinate => ({
    x: spots.reduce((sum, { x }) => sum + x, 0) / spots.length,
    y: spots.reduce((sum, { y }) => sum + y, 0) / spots.length,
});

/** Where cars will drive, for painting the junctions they need. */
export const traceLane = (line: RoutePoint[], rings: Coordinate[]): Coordinate[] => buildLanePoints(line, rings);

/** Lanes for every trip, plus the junctions where they get in each other's way. */
export const buildLanes = (routes: { from: number; to: number; weight: number; line: RoutePoint[] }[], rings: Ring[]): { lanes: Lane[]; junctions: Junction[] } => {
    const lanes: Lane[] = routes.map(({ line, ...trip }) => ({ ...trip, points: buildLanePoints(line, rings), passages: [] }));

    const pairs: { a: number; b: number; onA: Set<number>; onB: Set<number> }[] = [];
    lanes.forEach((first, a) => {
        for (let b = a + 1; b < lanes.length; b++) {
            const onA = findConflicts(first.points, lanes[b].points);
            const onB = findConflicts(lanes[b].points, first.points);
            if (onA.size || onB.size) pairs.push({ a, b, onA, onB });
        }
    });

    // Everything two lanes do to each other in one place belongs together.
    type Conflict = { a: number; b: number; onA: number[]; onB: number[]; cells: Coordinate[]; junction: number };
    const conflicts: Conflict[] = pairs.flatMap(({ a, b, onA, onB }) => {
        const marks = [...[...onA].map((i) => ({ lane: a, i })), ...[...onB].map((i) => ({ lane: b, i }))];
        return cluster(marks, (p, q) => gapBetween(lanes[p.lane].points[p.i], lanes[q.lane].points[q.i]) < CLUSTER_DISTANCE).map((group) => ({
            a, b,
            onA: group.filter(({ lane }) => lane === a).map(({ i }) => i),
            onB: group.filter(({ lane }) => lane === b).map(({ i }) => i),
            cells: [...new Map(group.map(({ lane, i }) => {
                const { x, y } = lanes[lane].points[i];
                const cell = { x: Math.round(x / CELL) * CELL, y: Math.round(y / CELL) * CELL };
                return [`${cell.x},${cell.y}`, cell];
            })).values()],
            junction: -1,
        }));
    });

    const junctions: Junction[] = [];
    const addJunction = (members: Conflict[]) => {
        if (!members.length) return;
        members.forEach((conflict) => { conflict.junction = junctions.length; });
        junctions.push({ ...middleOf(members.flatMap(({ cells }) => cells)), conflicts: new Map() });
    };
    // On a roundabout every arm is a junction of its own, or a car on one side would hold up the other.
    rings.forEach((ring) => {
        const near = conflicts.filter(({ junction, cells }) => junction < 0 && gapBetween(ring, middleOf(cells)) < ROUNDABOUT_RADIUS + RING_REACH);
        const doorOf = ({ cells }: Conflict) => ring.doors.reduce((best, door, d) =>
            (gapBetween(door, middleOf(cells)) < gapBetween(ring.doors[best], middleOf(cells)) ? d : best), 0);
        ring.doors.forEach((_, d) => addJunction(near.filter((conflict) => doorOf(conflict) === d)));
    });
    // Elsewhere, conflicts that sit close together are one junction.
    cluster(conflicts.filter(({ junction }) => junction < 0), (p, q) => p.cells.some((one) => q.cells.some((other) => gapBetween(one, other) < CLUSTER_DISTANCE)))
        .forEach(addJunction);

    const spans = lanes.map(() => new Map<number, { first: number; last: number }>());
    conflicts.forEach(({ a, b, onA, onB, junction }) => {
        const mark = (lane: number, other: number, marks: number[]) => {
            const { conflicts: known } = junctions[junction];
            if (!known.has(lane)) known.set(lane, new Map());
            if (!known.has(other)) known.set(other, new Map());
            marks.forEach((i) => {
                const span = spans[lane].get(junction);
                spans[lane].set(junction, { first: Math.min(span?.first ?? i, i), last: Math.max(span?.last ?? i, i) });
                const rivals = known.get(lane)!;
                rivals.set(other, Math.max(rivals.get(other) ?? 0, i * PATH_STEP + REACH));
            });
        };
        mark(a, b, onA);
        mark(b, a, onB);
    });
    lanes.forEach((lane, l) => {
        lane.passages = [...spans[l]]
            .sort(([, p], [, q]) => p.first - q.first || p.last - q.last)
            .map(([junction, { first, last }]) => ({
                junction,
                start: first * PATH_STEP - REACH,
                end: last * PATH_STEP + REACH,
                hasPriority: first >= ON_RING_STEPS && isOnRoundabout(lane.points[first - ON_RING_STEPS], rings),
                through: 0,
            }));
        for (let p = lane.passages.length - 1; p >= 0; p--) {
            const next = lane.passages[p + 1];
            const mustClear = next && !next.hasPriority && next.start - lane.passages[p].end < WAITING_ROOM;
            lane.passages[p].through = mustClear ? next.through : p;
        }
    });
    return { lanes, junctions };
};
