import { GAME_PREFERENCE } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";
import { findKind, rampPoints, RoadKind } from "../roadKinds";
import { findCentre, ROUNDABOUT_RADIUS } from "../roundaboutShape";

/** Asphalt it takes to lift one road over another. */
export const FLYOVER_COST = 120;
/** A ramp is barely half as wide as a road. */
const RAMP_COST = 0.6;

const CURVE_SAMPLES = 4;
export const PATH_STEP = 8;

/** Rounds a raw pointer trail by running a quadratic curve through its midpoints. */
const smooth = (points: Coordinate[]): Coordinate[] => {
    if (points.length < 3) return points.slice();
    const path = [points[0]];
    let from = points[0];
    for (let i = 1; i < points.length - 1; i++) {
        const control = points[i];
        const to = i === points.length - 2
            ? points[i + 1]
            : { x: (control.x + points[i + 1].x) / 2, y: (control.y + points[i + 1].y) / 2 };
        for (let s = 1; s <= CURVE_SAMPLES; s++) {
            const t = s / CURVE_SAMPLES;
            const k = 1 - t;
            path.push({
                x: k * k * from.x + 2 * k * t * control.x + t * t * to.x,
                y: k * k * from.y + 2 * k * t * control.y + t * t * to.y,
            });
        }
        from = to;
    }
    return path;
};

/** Evenly spaced copy of a line that keeps both ends exactly. */
export const resample = (line: Coordinate[], step = PATH_STEP): Coordinate[] => {
    const total = line.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0), 0);
    const count = Math.max(1, Math.round(total / step));
    const spacing = total / count;
    if (!spacing) return line.slice(0, 1);
    const result = [line[0]];
    let walked = 0;
    for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        while (result.length < count && result.length * spacing <= walked + length) {
            const t = (result.length * spacing - walked) / length;
            result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
        walked += length;
    }
    result.push(line[line.length - 1]);
    return result;
};

export class Road {
    public readonly points: Coordinate[];
    private path: Coordinate[] | null = null;
    private distances: number[] = [];
    /** Set when this road is a roundabout: a closed ring with one-way traffic. */
    public readonly centre: Coordinate | null;

    public readonly kind: RoadKind;

    /** `kind` only has to be given for a ramp that is still being drawn. */
    constructor(points: Coordinate[] = [], kind?: RoadKind) {
        this.points = points.map(({ x, y }) => ({ x, y }));
        this.kind = kind ?? findKind(this.points);
        this.centre = this.kind === "roundabout" ? findCentre(this.points) : null;
    }

    /** Room it takes up. What is painted can be wider or narrower, see `Renderer`. */
    get width(): number {
        return this.kind === "ramp" ? GAME_PREFERENCE.ROAD.RAMP_WIDTH : GAME_PREFERENCE.ROAD.WIDTH;
    }

    /** Cars only drive it in the direction it was drawn. */
    get isOneWay() {
        return this.kind === "ramp" || this.kind === "roundabout";
    }

    /** Roads that cars drive on, as opposed to the mark of a flyover. */
    get isDrivable() {
        return this.kind !== "flyover";
    }

    /**
     * A road as it will be saved: positions are rounded, so scores can be checked
     * exactly. Repeated points go, since a repeated first point marks a ramp.
     */
    static fromTrail(points: Coordinate[], kind: "road" | "ramp" = "road") {
        const line = points
            .map(({ x, y }) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }))
            .filter((point, i, all) => i === 0 || point.x !== all[i - 1].x || point.y !== all[i - 1].y);
        return new Road(kind === "ramp" ? rampPoints(line) : line);
    }

    addPoint(x: number, y: number) {
        this.points.push({ x, y });
        this.path = null;
    }

    moveLastPoint(x: number, y: number) {
        this.points[this.points.length - 1] = { x, y };
        this.path = null;
    }

    getLastPoint() {
        return this.points[this.points.length - 1];
    }

    /** The smoothed centre line. Drawing, junctions and traffic all share it. */
    getPath(): Coordinate[] {
        if (!this.path) {
            this.path = resample(this.centre ? this.points : smooth(this.points));
            this.distances = [0];
            for (let i = 1; i < this.path.length; i++) {
                const a = this.path[i - 1];
                const b = this.path[i];
                this.distances.push(this.distances[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
            }
        }
        return this.path;
    }

    /** Distance along the road of each path point. */
    getDistances(): number[] {
        this.getPath();
        return this.distances;
    }

    getLength() {
        return this.getDistances()[this.distances.length - 1] ?? 0;
    }

    /** Asphalt it takes. A roundabout costs what it saves on three roads that end at its edge. */
    getCost() {
        if (this.kind === "flyover") return FLYOVER_COST;
        if (this.kind === "ramp") return this.getLength() * RAMP_COST;
        return this.centre ? ROUNDABOUT_RADIUS * 3 : this.getLength();
    }

    /** Unit vector along the road at a distance from its start. */
    getHeading(distance: number): Coordinate {
        const a = this.getPointAt(Math.max(0, distance - 10));
        const b = this.getPointAt(Math.min(this.getLength(), distance + 10));
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    }

    getPointAt(distance: number): Coordinate {
        const path = this.getPath();
        let i = 1;
        while (i < path.length - 1 && this.distances[i] < distance) i++;
        const t = Math.max(0, Math.min(1, (distance - this.distances[i - 1]) / (this.distances[i] - this.distances[i - 1] || 1)));
        return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * t, y: path[i - 1].y + (path[i].y - path[i - 1].y) * t };
    }

    /** The stretch between two distances, reversed when `from` lies beyond `to`. */
    getStretch(from: number, to: number): Coordinate[] {
        const low = Math.min(from, to);
        const high = Math.max(from, to);
        const between = this.getPath().filter((_, i) => this.distances[i] > low && this.distances[i] < high);
        const stretch = [this.getPointAt(low), ...between, this.getPointAt(high)];
        return from > to ? stretch.reverse() : stretch;
    }

    /** Closest spot on the road, and how far away it is. */
    getNearest(point: Coordinate): { gap: number; distance: number } {
        const path = this.getPath();
        let best = { gap: Infinity, distance: 0 };
        for (let i = 1; i < path.length; i++) {
            const a = path[i - 1];
            const dx = path[i].x - a.x;
            const dy = path[i].y - a.y;
            const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
            const gap = Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
            if (gap < best.gap) best = { gap, distance: this.distances[i - 1] + t * (this.distances[i] - this.distances[i - 1]) };
        }
        return best;
    }
}
