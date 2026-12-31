import { GAME_PREFERENCE } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";
import { isInsideRect, Rect } from "./classes/CollisionBox";
import { PATH_STEP, resample } from "./classes/Road";
import { ROUNDABOUT_RADIUS } from "./roundaboutShape";

const { MAX_SPEED, LENGTH } = GAME_PREFERENCE.TRAFFIC;

export const BRAKING = 420;

/** Cars on lanes closer together than this could touch. */
const CONFLICT_DISTANCE = 17;
/** Lanes this close and this well aligned are one and the same. Allows for points that fall half a step apart. */
const SAME_LANE_DISTANCE = 6;
const SAME_LANE_ALIGNMENT = 0.94;
const LOOK_BACK = 12;
const MERGE_STEPS = 7;
/** Conflicts closer together than this leave no room to wait between them. */
const CLUSTER_DISTANCE = 36;
const CELL = 8;
/** From a car's centre to beyond its bumper. */
const REACH = LENGTH / 2;

/** Share of the top speed cars keep on a roundabout, whose entries are wider than ordinary corners. */
const ROUNDABOUT_PACE = 0.75;

const gapBetween = (a: Coordinate, b: Coordinate) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
const isOnRoundabout = (point: Coordinate, rings: Coordinate[]) =>
    rings.some((ring) => gapBetween(ring, point) < ROUNDABOUT_RADIUS + GAME_PREFERENCE.ROAD.WIDTH / 2 - 4);

export type LanePoint = Coordinate & { dx: number; dy: number; limit: number; indoors: boolean };

/** Part of a lane that crosses or joins others. Cars wait at `start` for their turn. */
export type Passage = {
    junction: number;
    start: number;
    end: number;
    /** Already on a roundabout, so joining cars have to wait. */
    hasPriority: boolean;
};

export type Lane = { from: number; points: LanePoint[]; passages: Passage[] };

export type Junction = Coordinate & {
    /** For every lane, the lanes it gets in the way of and the distance at which it is clear of them. */
    conflicts: Map<number, Map<number, number>>;
};

// Rounded so tiny differences between browsers never grow into another score.
const round = (value: number, unit: number) => Math.round(value * unit) / unit;

/** Shifts a centre line into the right-hand lane and works out safe speeds. */
const buildLanePoints = (centre: Coordinate[], insides: Rect[], rings: Coordinate[]): LanePoint[] => {
    let line = resample(centre);
    for (let pass = 0; pass < 14; pass++) {
        line = line.map((p, i) => i === 0 || i === line.length - 1 ? p : {
            x: (line[i - 1].x + 2 * p.x + line[i + 1].x) / 4,
            y: (line[i - 1].y + 2 * p.y + line[i + 1].y) / 4,
        });
    }
    const last = line.length - 1;
    const heading = (i: number) => {
        const a = line[Math.max(0, Math.min(last - 1, i - 1))];
        const b = line[Math.min(last, Math.max(1, i + 1))];
        const length = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2) || 1;
        return { dx: (b.x - a.x) / length, dy: (b.y - a.y) / length };
    };
    const offset = GAME_PREFERENCE.ROAD.WIDTH / 4;
    const shifted = resample(line.map((p, i) => {
        const { dx, dy } = heading(i);
        return { x: p.x - dy * offset, y: p.y + dx * offset };
    })).map(({ x, y }) => ({ x: round(x, 256), y: round(y, 256) }));

    line = shifted;
    const end = shifted.length - 1;
    const lane = shifted.map((p, i) => {
        const a = shifted[Math.max(0, Math.min(end - 1, i - 1))];
        const b = shifted[Math.min(end, Math.max(1, i + 1))];
        const length = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2) || 1;
        return { ...p, dx: round((b.x - a.x) / length, 65536), dy: round((b.y - a.y) / length, 65536), limit: MAX_SPEED, indoors: insides.some((rect) => isInsideRect(p, rect)) };
    });
    lane.forEach((p, i) => {
        const a = lane[Math.max(0, i - 3)];
        const b = lane[Math.min(end, i + 3)];
        const bend = Math.sqrt(Math.max(0, 2 - 2 * (a.dx * b.dx + a.dy * b.dy)));
        const slowest = isOnRoundabout(p, rings) ? ROUNDABOUT_PACE : 0.3;
        p.limit = MAX_SPEED * Math.max(slowest, Math.min(1, 1.1 - bend * 0.9));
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
    for (let k = 1; k <= LOOK_BACK && i >= k && j >= k; k++) {
        if (gapBetween(a[i - k], b[j - k]) < SAME_LANE_DISTANCE && alignment(a[i - k], b[j - k]) > SAME_LANE_ALIGNMENT) return true;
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
        if (point.indoors) return;
        for (let j = 0; j < b.length;) {
            const gap = gapBetween(point, b[j]);
            if (gap >= CONFLICT_DISTANCE) {
                j += Math.max(1, Math.floor((gap - CONFLICT_DISTANCE) / (PATH_STEP * 1.2)));
                continue;
            }
            // Only the nearest spot counts: others are further along the same lane, not beside it.
            const isNearest = (j === 0 || gap <= gapBetween(point, b[j - 1])) && (j === b.length - 1 || gap <= gapBetween(point, b[j + 1]));
            const isSameLane = gap < SAME_LANE_DISTANCE && alignment(point, b[j]) > SAME_LANE_ALIGNMENT;
            if (isNearest && !b[j].indoors && !isSameLane && !haveJustSplit(a, i, b, j) && !haveMerged(a, i, b, j)) marks.add(i);
            j++;
        }
    });
    return marks;
};

/** Lanes for every trip, plus the junctions where they get in each other's way. */
export const buildLanes = (routes: { from: number; line: Coordinate[] }[], boxes: Rect[], rings: Coordinate[]): { lanes: Lane[]; junctions: Junction[] } => {
    // Far enough inside a terminal for the whole car to be out of sight.
    const insides = boxes.map(({ left, top, right, bottom }) => ({ left: left + REACH + 2, top: top + REACH + 2, right: right - REACH - 2, bottom: bottom - REACH - 2 }));
    const lanes: Lane[] = routes.map(({ from, line }) => ({ from, points: buildLanePoints(line, insides, rings), passages: [] }));

    const pairs: { a: number; b: number; onA: Set<number>; onB: Set<number> }[] = [];
    lanes.forEach((first, a) => {
        for (let b = a + 1; b < lanes.length; b++) {
            const onA = findConflicts(first.points, lanes[b].points);
            const onB = findConflicts(lanes[b].points, first.points);
            if (onA.size || onB.size) pairs.push({ a, b, onA, onB });
        }
    });

    // Conflicts that sit close together are one junction.
    const cells = new Map<string, { x: number; y: number; junction: number }>();
    const cellOf = ({ x, y }: Coordinate) => `${Math.round(x / CELL)},${Math.round(y / CELL)}`;
    pairs.forEach(({ a, b, onA, onB }) => {
        [[a, onA], [b, onB]].forEach(([lane, marks]) => (marks as Set<number>).forEach((i) => {
            const point = lanes[lane as number].points[i];
            cells.set(cellOf(point), { x: Math.round(point.x / CELL) * CELL, y: Math.round(point.y / CELL) * CELL, junction: -1 });
        }));
    });
    const all = [...cells.values()];
    const junctions: Junction[] = [];
    all.forEach((seed) => {
        if (seed.junction >= 0) return;
        const junction = junctions.length;
        seed.junction = junction;
        const members = [seed];
        for (let m = 0; m < members.length; m++) {
            all.forEach((other) => {
                if (other.junction < 0 && gapBetween(members[m], other) < CLUSTER_DISTANCE) {
                    other.junction = junction;
                    members.push(other);
                }
            });
        }
        junctions.push({
            x: members.reduce((sum, cell) => sum + cell.x, 0) / members.length,
            y: members.reduce((sum, cell) => sum + cell.y, 0) / members.length,
            conflicts: new Map(),
        });
    });

    const marksByLane = lanes.map(() => new Map<number, number>());
    pairs.forEach(({ a, b, onA, onB }) => {
        const mark = (lane: number, other: number, marks: Set<number>) => marks.forEach((i) => {
            const { junction } = cells.get(cellOf(lanes[lane].points[i]))!;
            marksByLane[lane].set(i, junction);
            const { conflicts } = junctions[junction];
            if (!conflicts.has(lane)) conflicts.set(lane, new Map());
            if (!conflicts.has(other)) conflicts.set(other, new Map());
            const rivals = conflicts.get(lane)!;
            rivals.set(other, Math.max(rivals.get(other) ?? 0, i * PATH_STEP + REACH));
        });
        mark(a, b, onA);
        mark(b, a, onB);
    });
    lanes.forEach((lane, l) => {
        [...marksByLane[l]].sort((p, q) => p[0] - q[0]).forEach(([i, junction]) => {
            const at = i * PATH_STEP;
            const last = lane.passages[lane.passages.length - 1];
            if (last && last.junction === junction) last.end = at + REACH;
            else lane.passages.push({
                junction,
                start: at - REACH,
                end: at + REACH,
                hasPriority: i > 3 && isOnRoundabout(lane.points[i], rings) && isOnRoundabout(lane.points[i - 4], rings),
            });
        });
    });
    return { lanes, junctions };
};
