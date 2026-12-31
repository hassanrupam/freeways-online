import { GAME_PREFERENCE } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";
import { BRAKING, buildLanes, Junction, Lane } from "../lanes";
import { RoadNetwork } from "../network";
import { PATH_STEP } from "./Road";

const { MAX_SPEED, CARS_PER_SECOND, LENGTH } = GAME_PREFERENCE.TRAFFIC;

/** Fixed step, so the same roads always earn the same score on any device. */
export const TIME_STEP = 1 / 60;

const ACCELERATION = 240;
/** Drivers plan their stops with some braking power in reserve. */
const COMFORTABLE_BRAKING = 300;
const LOOK_AHEAD = 150;
/** Room left between bumpers in a queue. */
const QUEUE_GAP = 6;
const SPAWN_SPEED = 140;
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
};

type MovingCar = Car & {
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
    /** Inside a terminal on the way through, where cars do not get in each other's way. */
    indoors: boolean;
};

export type Delivery = Coordinate & { nonStop: boolean };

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
    private lanes: Lane[];
    private junctions: Junction[];
    /** Car-seconds spent queueing for each junction. */
    private waiting: number[];
    private departures: number[][];
    private nextSpawn: number[];
    private spawned: number[];
    private spawnInterval: number;
    private carId = 0;
    private distanceDriven = 0;
    private timeDriven = 0;
    private standstill = 0;

    constructor(network: RoadNetwork, terminals: number) {
        const routes = Array.from({ length: terminals }, (_, from) =>
            Array.from({ length: terminals - 1 }, (_, step) => (from + step + 1) % terminals)
                .flatMap((to) => {
                    const line = network.getRoute(from, to);
                    return line && line.length > 1 ? [{ from, line }] : [];
                }),
        ).flat();
        const { lanes, junctions } = buildLanes(routes, network.boxes, network.rings);
        this.lanes = lanes;
        this.junctions = junctions;
        this.waiting = junctions.map(() => 0);
        this.departures = Array.from({ length: terminals }, (_, from) => lanes.flatMap((lane, i) => (lane.from === from ? [i] : [])));
        this.spawnInterval = terminals / CARS_PER_SECOND;
        this.nextSpawn = this.departures.map((_, i) => (i / terminals) * this.spawnInterval);
        this.spawned = this.departures.map(() => 0);
    }

    /** Average speed so far, from 0 to 1. */
    get flow() {
        return this.timeDriven ? this.distanceDriven / (this.timeDriven * MAX_SPEED) : 1;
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
            this.timeDriven += TIME_STEP;
            const { passages } = this.lanes[car.lane];
            if (car.speed < STOPPED_SPEED) {
                car.stopped = true;
                if (passages[car.next]) this.waiting[passages[car.next].junction] += TIME_STEP;
            }
            while (passages[car.next] && car.distance >= passages[car.next].end) car.next++;
            car.granted = Math.max(car.granted, car.next);

            if (!arrived) return true;
            this.delivered++;
            if (!car.stopped) this.nonStop++;
            arrivals.push({ x: car.x, y: car.y, nonStop: !car.stopped });
            return false;
        });
        this.standstill = this.cars.length && fastest < 2 ? this.standstill + TIME_STEP : 0;
        return arrivals;
    }

    private spawn() {
        this.departures.forEach((lanes, from) => {
            if (!lanes.length || this.time < this.nextSpawn[from]) return;
            const lane = lanes[this.spawned[from] % lanes.length];
            const { points, passages } = this.lanes[lane];
            const start = points[0];
            const isCrowded = this.cars.some((car) => !car.indoors && (separation(start.x, start.y, start.dx, start.dy, car) < TOUCHING + 4
                || (this.lanes[car.lane].from === from && car.distance < SPAWN_ROOM)));
            if (isCrowded) return;
            // Some junctions begin right at the terminal's door.
            const car: MovingCar = {
                x: start.x, y: start.y, dx: start.dx, dy: start.dy, angle: Math.atan2(start.dy, start.dx),
                id: this.carId, lane, distance: 0, speed: Math.min(start.limit, SPAWN_SPEED), braking: false,
                next: 0, granted: 0, requestedAt: this.time, stopped: false, indoors: false,
            };
            if (passages[0] && passages[0].start <= PATH_STEP) {
                if (this.isTaken(passages[0].junction, car)) return;
                car.granted = 1;
            }
            this.carId++;
            this.spawned[from]++;
            this.nextSpawn[from] += this.spawnInterval;
            this.cars.push(car);
        });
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
            const passage = this.lanes[car.lane].passages[car.granted];
            const { junction } = passage;
            if (this.isBehindWaitingCar(car, passage.start) || this.hasQueueAt(car, passage.start, passage.end)) return;
            const rivals = this.junctions[junction].conflicts.get(car.lane);
            if (this.isTaken(junction, car) || waiting.some((other) => other.junction === junction && rivals?.has(other.lane))) {
                waiting.push({ junction, lane: car.lane });
                return;
            }
            car.granted++;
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
        if (other.indoors || Math.abs(other.x - car.x) > reach || Math.abs(other.y - car.y) > reach) return false;
        const last = Math.min(points.length - 1, Math.floor(to / PATH_STEP));
        for (let k = Math.max(0, Math.floor(from / PATH_STEP) + 1); k <= last; k++) {
            const p = points[k];
            if ((p.x - other.x) ** 2 + (p.y - other.y) ** 2 < 64 && p.dx * other.dx + p.dy * other.dy > 0.5
                && (other.x - car.x) * car.dx + (other.y - car.y) * car.dy > 0) return true;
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

        const first = Math.floor(car.distance / PATH_STEP) + 1;
        const last = Math.min(points.length - 1, first + Math.floor(LOOK_AHEAD / PATH_STEP));
        for (const other of this.cars) {
            if (other === car || other.indoors) continue;
            const gx = other.x - car.x;
            const gy = other.y - car.y;
            if (gx * gx + gy * gy > (LOOK_AHEAD + LENGTH) ** 2 || gx * car.dx + gy * car.dy < 0) continue;
            for (let k = first; k <= last; k++) {
                const p = points[k];
                const rx = p.x - other.x;
                const ry = p.y - other.y;
                if (Math.min((rx - other.dx * AXLE) ** 2 + (ry - other.dy * AXLE) ** 2, (rx + other.dx * AXLE) ** 2 + (ry + other.dy * AXLE) ** 2) >= TOUCHING ** 2) continue;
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

        const indoors = a.indoors && b.indoors;
        for (const other of this.cars) {
            if (indoors) break;
            if (other === car || other.indoors || Math.abs(other.x - x) > LENGTH * 2 || Math.abs(other.y - y) > LENGTH * 2) continue;
            const after = separation(x, y, dx, dy, other);
            if (after < TOUCHING && (car.indoors || after < separation(car.x, car.y, car.dx, car.dy, other))) {
                car.speed = 0;
                return false;
            }
        }
        car.distance = distance;
        car.x = x;
        car.y = y;
        car.dx = dx;
        car.dy = dy;
        car.indoors = indoors;
        car.angle = Math.atan2(dy, dx);
        return distance / PATH_STEP >= points.length - 1;
    }
}
