import { GAME_PREFERENCE } from "@/constants/settings";
import { Coordinate, Level } from "@/types/dataTypes";
import { BRAKING, buildLanes, isOverhead, Junction, Lane } from "../lanes";
import { RoadNetwork } from "../network";
import { PATH_STEP } from "./Road";

const { LENGTH } = GAME_PREFERENCE.TRAFFIC;

/** Fixed step, so the same roads always earn the same score on any device. */
export const TIME_STEP = 1 / 60;

const ACCELERATION = 240;
/** Drivers plan their stops with some braking power in reserve. */
const COMFORTABLE_BRAKING = 300;
const LOOK_AHEAD = 150;
/** Room left between bumpers in a queue. */
const QUEUE_GAP = 6;
const SPAWN_SPEED = 220;
const SPAWN_ROOM = 40;
const STOPPED_SPEED = 25;
/** Cars slower than this beyond a junction are treated as a queue. */
const QUEUE_SPEED = 70;
/** Nothing has moved for this long: it will not sort itself out. */
const GRIDLOCK_SECONDS = 4;

// Each car is covered by two circles, one over each axle.
const AXLE = LENGTH / 4;
const RADIUS = 7.1;
const TOUCHING = RADIUS * 2;

export type Car = Coordinate & {
    id: number;
    angle: number;
    speed: number;
    braking: boolean;
    /** The highway it is heading for. */
    to: number;
    deck: number;
    /** On the map: its colour, which it keeps from level to level. */
    tint?: string;
};

export type MovingCar = Car & {
    dx: number;
    dy: number;
    lane: number;
    distance: number;
    /** Index of the first passage this car has not left yet. */
    next: number;
    /** Passages before this index have been granted. */
    granted: number;
    requestedAt: number;
    stopped: boolean;
    /** Out of sight beyond the edge of the board. */
    offBoard: boolean;
};

export type Delivery = Coordinate & { nonStop: boolean; to: number };

/** Shortest distance between the circles of two cars, given one at another spot. */
const separation = (x: number, y: number, dx: number, dy: number, other: MovingCar) => {
    let nearest = Infinity;
    for (let a = -1; a <= 1; a += 2) {
        for (let b = -1; b <= 1; b += 2) {
            const gx = x + dx * AXLE * a - other.x - other.dx * AXLE * b;
            const gy = y + dy * AXLE * a - other.y - other.dy * AXLE * b;
            nearest = Math.min(nearest, gx * gx + gy * gy);
        }
    }
    return Math.sqrt(nearest);
};

/**
 * Cars follow each other, wait for their turn at every junction and never drive
 * through one another. A junction is only entered with room to leave it, so jams
 * grow back along the roads the way real ones do.
 */
export class TrafficSimulation {
    public time = 0;
    public delivered = 0;
    public nonStop = 0;
    public cars: MovingCar[] = [];
    public readonly lanes: Lane[];
    private junctions: Junction[];
    /** Car-seconds spent queueing for each junction. */
    private waiting: number[];
    /** Per highway: its lanes, how busy it is, and what is due to leave next. */
    private origins: { lanes: number[]; interval: number; next: number; credit: number[]; /** Cars come from the level next door, see `MapTraffic`. */ isFed?: boolean }[];
    /** Per highway: how fast a car heading there may go, given the traffic on the road beyond. */
    public readonly exitLimits = new Map<number, (car: MovingCar) => number>();
    /** No new cars for now, except through `enter`. */
    public isFull = false;
    private carId = 0;
    private distanceDriven = 0;
    /** How far the same cars would have got at the speed limit. */
    private distanceAllowed = 0;
    private standstill = 0;

    constructor(network: RoadNetwork, { terminals, trips, rate }: Pick<Level, "terminals" | "trips" | "rate">) {
        const routes = trips.flatMap((trip) => {
            const line = network.getRoute(trip.from, trip.to);
            return line && line.length > 1 ? [{ ...trip, line }] : [];
        });
        const { lanes, junctions } = buildLanes(routes, network.rings);
        this.lanes = lanes;
        this.junctions = junctions;
        this.waiting = junctions.map(() => 0);
        const total = trips.reduce((sum, { weight }) => sum + weight, 0);
        this.origins = terminals.map((_, from) => {
            const own = lanes.flatMap((lane, i) => (lane.from === from ? [i] : []));
            const interval = total / (rate * own.reduce((sum, i) => sum + lanes[i].weight, 0));
            // Spread out, so the highways do not all send a car at the same moment.
            return { lanes: own, interval, next: (from / terminals.length) * Math.min(interval, 1.5), credit: own.map(() => 0) };
        });
    }

    /** Average speed so far as a share of the speed limit, from 0 to 1. */
    get flow() {
        return this.distanceAllowed ? this.distanceDriven / this.distanceAllowed : 1;
    }

    get isGridlocked() {
        return this.standstill >= GRIDLOCK_SECONDS;
    }

    /** Where cars lost the most time, if anywhere stood out. */
    get worstJunction(): Coordinate | null {
        const worst = this.waiting.reduce((best, seconds, i) => (seconds > (this.waiting[best] ?? 0) ? i : best), -1);
        if (worst < 0 || this.waiting[worst] < 5) return null;
        const { x, y } = this.junctions[worst];
        return { x, y };
    }

    /** Advances one fixed step and reports cars that arrived during it. */
    step(): Delivery[] {
        this.time += TIME_STEP;
        this.spawn();
        this.grantPassages();

        const arrivals: Delivery[] = [];
        let fastest = 0;
        this.cars = this.cars.filter((car) => {
            const target = this.chooseSpeed(car);
            car.braking = target < car.speed - 1;
            car.speed = car.braking
                ? Math.max(target, car.speed - BRAKING * TIME_STEP)
                : Math.min(target, car.speed + ACCELERATION * TIME_STEP);
            const arrived = this.advance(car);

            fastest = Math.max(fastest, car.speed);
            this.distanceDriven += car.speed * TIME_STEP;
            const { passages, points } = this.lanes[car.lane];
            this.distanceAllowed += points[Math.min(points.length - 1, Math.round(car.distance / PATH_STEP))].pace * TIME_STEP;
            if (car.speed < STOPPED_SPEED) {
                car.stopped = true;
                if (passages[car.next]) this.waiting[passages[car.next].junction] += TIME_STEP;
            }
            while (passages[car.next] && car.distance >= passages[car.next].end) car.next++;
            car.granted = Math.max(car.granted, car.next);

            if (!arrived) return true;
            this.delivered++;
            if (!car.stopped) this.nonStop++;
            arrivals.push({ x: car.x, y: car.y, to: car.to, nonStop: !car.stopped });
            return false;
        });
        this.standstill = this.cars.length && fastest < 2 ? this.standstill + TIME_STEP : 0;
        return arrivals;
    }

    private spawn() {
        this.origins.forEach((origin, from) => {
            if (!origin.lanes.length || origin.isFed || this.time < origin.next) return;
            if (this.isFull) {
                origin.next = this.time + origin.interval;
                return;
            }
            if (this.cars.some((car) => this.lanes[car.lane].from === from && car.distance < SPAWN_ROOM)) return;
            this.addCar(from, () => 0, SPAWN_SPEED);
            origin.next += origin.interval;
        });
    }

    private addCar(from: number, getDistance: (lane: number) => number, speed: number, getRoom?: (to: number) => number): MovingCar {
        const origin = this.origins[from];
        // Destinations take turns in proportion to their traffic.
        const weights = origin.lanes.map((i) => (getRoom ? this.lanes[i].weight * getRoom(this.lanes[i].to) : this.lanes[i].weight));
        const credit = origin.credit.map((value, i) => value + weights[i]);
        const pick = credit.indexOf(Math.max(...credit));
        const lane = origin.lanes[pick];
        const { points, to } = this.lanes[lane];
        const distance = getDistance(lane);
        const start = points[Math.round(distance / PATH_STEP)];
        const car: MovingCar = {
            x: start.x, y: start.y, dx: start.dx, dy: start.dy, angle: Math.atan2(start.dy, start.dx), deck: 0, to,
            id: this.carId, lane, distance, speed: Math.min(start.limit, speed), braking: false,
            next: 0, granted: 0, requestedAt: 0, stopped: false, offBoard: start.offBoard,
        };
        credit[pick] -= weights.reduce((sum, weight) => sum + weight, 0);
        origin.credit = credit;
        this.carId++;
        this.cars.push(car);
        return car;
    }

    /** Seconds between cars from a highway, or null if nobody comes from there. */
    getInterval(from: number): number | null {
        const { lanes, interval } = this.origins[from];
        return lanes.length ? interval : null;
    }

    /** From now on, cars only come in through `enter`. */
    feed(from: number) {
        this.origins[from].isFed = true;
    }

    /**
     * Lets a car from next door in, already some way along its lane. Null if there is no room yet.
     * `getRoom` makes some destinations more or less popular than usual.
     */
    enter(from: number, getDistance: (lane: number) => number, speed: number, getRoom?: (to: number) => number): MovingCar | null {
        const isFull = this.cars.some((car) => {
            const lane = this.lanes[car.lane];
            return lane.from === from && Math.abs(car.distance - getDistance(car.lane)) < LENGTH + QUEUE_GAP;
        });
        return isFull ? null : this.addCar(from, getDistance, speed, getRoom);
    }

    private isTaken(junction: number, car: MovingCar) {
        const { conflicts } = this.junctions[junction];
        return this.cars.some((other) => {
            const clearAt = conflicts.get(other.lane)?.get(car.lane);
            if (other === car || clearAt === undefined || other.distance >= clearAt) return false;
            for (let p = other.next; p < other.granted; p++) {
                if (this.lanes[other.lane].passages[p].junction === junction) return true;
            }
            return false;
        });
    }

    /** Roundabout traffic first, then first come, first served, except that nobody waits for a car that cannot go yet. */
    private grantPassages() {
        const hasPriority = (car: MovingCar) => this.lanes[car.lane].passages[car.granted].hasPriority;
        const requests = this.cars
            .filter((car) => {
                const passage = this.lanes[car.lane].passages[car.granted];
                if (!passage || passage.start - car.distance > LOOK_AHEAD - PATH_STEP) return false;
                car.requestedAt ||= this.time;
                return true;
            })
            .sort((a, b) => Number(hasPriority(b)) - Number(hasPriority(a)) || a.requestedAt - b.requestedAt || a.id - b.id);

        const waiting: { junction: number; lane: number }[] = [];
        requests.forEach((car) => {
            const { passages } = this.lanes[car.lane];
            const first = passages[car.granted];
            const claimed = passages.slice(car.granted, first.through + 1);
            if (this.isBehindWaitingCar(car, first.start) || this.hasQueueAt(car, first.start, claimed[claimed.length - 1].end)) return;
            const isFree = claimed.every(({ junction }) => {
                const rivals = this.junctions[junction].conflicts.get(car.lane);
                return !this.isTaken(junction, car) && !waiting.some((other) => other.junction === junction && rivals?.has(other.lane));
            });
            if (!isFree) {
                claimed.forEach(({ junction }) => waiting.push({ junction, lane: car.lane }));
                return;
            }
            car.granted += claimed.length;
            car.requestedAt = 0;
        });
    }

    /** Whether another car is still between this one and the junction. */
    private isBehindWaitingCar(car: MovingCar, stop: number) {
        const { points } = this.lanes[car.lane];
        const junction = this.lanes[car.lane].passages[car.granted].junction;
        return this.cars.some((other) => {
            if (other === car || !this.isAheadOnLane(car, points, other, car.distance, stop)) return false;
            const passages = this.lanes[other.lane].passages;
            for (let p = other.next; p < other.granted; p++) if (passages[p].junction === junction) return false;
            return true;
        });
    }

    private hasQueueAt(car: MovingCar, start: number, end: number) {
        const { points } = this.lanes[car.lane];
        const room = end + LENGTH + QUEUE_GAP;
        return this.cars.some((other) => other !== car && other.speed < QUEUE_SPEED && this.isAheadOnLane(car, points, other, start, room));
    }

    private isAheadOnLane(car: MovingCar, points: Lane["points"], other: MovingCar, from: number, to: number) {
        const reach = to - car.distance + LENGTH;
        if (other.offBoard || Math.abs(other.x - car.x) > reach || Math.abs(other.y - car.y) > reach) return false;
        const last = Math.min(points.length - 1, Math.floor(to / PATH_STEP));
        const own = car.distance / PATH_STEP;
        for (let k = Math.max(0, Math.floor(from / PATH_STEP) + 1); k <= last; k++) {
            const p = points[k];
            if ((p.x - other.x) ** 2 + (p.y - other.y) ** 2 < 64 && !isOverhead(p, other) && p.dx * other.dx + p.dy * other.dy > 0.5
                // Next to this car, direction decides. Further along the lane it does not: on a roundabout, the way ahead turns back.
                && (k > own + 3 || (other.x - car.x) * car.dx + (other.y - car.y) * car.dy > 0)) return true;
        }
        return false;
    }

    private chooseSpeed(car: MovingCar): number {
        const { points, passages } = this.lanes[car.lane];
        let speed = points[Math.min(points.length - 1, Math.ceil(car.distance / PATH_STEP))].limit;

        const closed = passages[car.granted];
        if (closed && closed.start - car.distance < LOOK_AHEAD) {
            speed = Math.min(speed, Math.sqrt(2 * COMFORTABLE_BRAKING * Math.max(0, closed.start - car.distance - 1)));
        }

        const limit = this.exitLimits.get(car.to);
        if (limit) speed = Math.min(speed, limit(car));

        const first = Math.floor(car.distance / PATH_STEP) + 1;
        const last = Math.min(points.length - 1, first + Math.floor(LOOK_AHEAD / PATH_STEP));
        for (const other of this.cars) {
            if (other === car || other.offBoard) continue;
            const gx = other.x - car.x;
            const gy = other.y - car.y;
            if (gx * gx + gy * gy > (LOOK_AHEAD + LENGTH) ** 2 || gx * car.dx + gy * car.dy < 0) continue;
            for (let k = first; k <= last; k++) {
                const p = points[k];
                const rx = p.x - other.x;
                const ry = p.y - other.y;
                if (isOverhead(p, other) || Math.min((rx - other.dx * AXLE) ** 2 + (ry - other.dy * AXLE) ** 2, (rx + other.dx * AXLE) ** 2 + (ry + other.dy * AXLE) ** 2) >= TOUCHING ** 2) continue;
                const free = k * PATH_STEP - AXLE - car.distance - QUEUE_GAP;
                const pace = Math.max(0, other.speed * (p.dx * other.dx + p.dy * other.dy));
                speed = Math.min(speed, free <= 0 ? Math.min(pace, 0.8 * car.speed) : Math.sqrt(pace * pace + 2 * COMFORTABLE_BRAKING * free));
                break;
            }
        }
        return speed;
    }

    /** Moves a car along its lane, unless that would touch another. Reports arrival. */
    private advance(car: MovingCar): boolean {
        const { points } = this.lanes[car.lane];
        const distance = car.distance + car.speed * TIME_STEP;
        const index = Math.min(points.length - 2, Math.floor(distance / PATH_STEP));
        const t = Math.min(1, distance / PATH_STEP - index);
        const a = points[index];
        const b = points[index + 1];
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        let dx = a.dx + (b.dx - a.dx) * t;
        let dy = a.dy + (b.dy - a.dy) * t;
        const length = Math.sqrt(dx * dx + dy * dy) || 1;
        dx /= length;
        dy /= length;

        const offBoard = a.offBoard && b.offBoard;
        const { deck } = t < 0.5 ? a : b;
        for (const other of this.cars) {
            if (offBoard) break;
            if (other === car || other.offBoard || isOverhead({ deck }, other) || Math.abs(other.x - x) > LENGTH * 2 || Math.abs(other.y - y) > LENGTH * 2) continue;
            const after = separation(x, y, dx, dy, other);
            if (after < TOUCHING && (car.offBoard || after < separation(car.x, car.y, car.dx, car.dy, other))) {
                car.speed = 0;
                return false;
            }
        }
        car.distance = distance;
        car.x = x;
        car.y = y;
        car.dx = dx;
        car.dy = dy;
        car.offBoard = offBoard;
        car.deck = deck;
        car.angle = Math.atan2(dy, dx);
        return distance / PATH_STEP >= points.length - 1;
    }
}
