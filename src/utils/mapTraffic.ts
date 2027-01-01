import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate } from "@/types/dataTypes";
import { PATH_STEP, resample } from "./classes/Road";
import { Car, TIME_STEP, TrafficSimulation } from "./classes/TrafficSimulation";
import { getMapCells } from "./levels";
import { Connection, Door, HANDOVER } from "./mapSeams";
import { isPastVerge, Mouth } from "./mouths";

const { ROAD, MOUTH_LENGTH, TRAFFIC } = GAME_PREFERENCE;
const { MAX_SPEED, LOCAL_PACE, LENGTH } = TRAFFIC;

const ACCELERATION = 240;
const BRAKING = 420;
/** Drivers plan their stops with some braking power in reserve. */
const COMFORTABLE_BRAKING = 300;
/** From the middle of one car to the middle of the next one in a queue. */
const SPACING = LENGTH + 8;
const LOOK_AHEAD = 90;
/** Cars this far to the side are in another lane. */
const ASIDE = 12;
/** A car that has been stuck on the border for this long gives up, so that no jam lasts for ever. */
const PATIENCE = 20;
/** Over this distance, cars drift from the middle of the lane to where they drove on the board. */
const DRIFT = 70;
/** A slow device shows slow traffic, not fewer frames. */
const MAX_STEPS = 2;

/** A way from one highway to another, in the coordinates of the whole map. */
type Crossing = { to: Door; line: Coordinate[]; isWide: boolean; /** Where cars drive, worked out when it is first needed. */ lane: Coordinate[] | null; sent: number; due: number };
type Board = { simulation: TrafficSimulation; mouths: Mouth[]; colors: string[]; entries: number[]; exits: number[]; /** Per highway: from where cars come in to the first junction. */ clear: number[]; /** Cars it has on an ordinary day. */ usual: number };
type Traveller = Coordinate & { crossing: Crossing; from: Door; distance: number; speed: number; angle: number; dx: number; dy: number; tint: string; waited: number };

/** From where cars come in to the junction behind it, at least. */
const STOP_LINE = 14;
/** Cars always keep rolling up to the border, however close the first junction is. */
const MIN_CLEAR = 2;
/** Cars a level takes in, compared with an ordinary day. Any more, and its junctions would seize up. */
const CROWDED = 1.35;

/** How fast a car may go with another one this far ahead. */
const getFollowingSpeed = (gap: number, pace: number) =>
    (gap < SPACING ? Math.max(0, pace - 30) : Math.sqrt(Math.max(0, pace) ** 2 + 2 * COMFORTABLE_BRAKING * (gap - SPACING)));

const keyOf = ({ board, index }: Door) => `${board}:${index}`;

/**
 * Everyday traffic on the map. Every finished level simulates its own cars; the
 * ones that leave it here drive on over the border and into the next level.
 */
export class MapTraffic {
    private boards = new Map<number, Board>();
    private crossings = new Map<string, Crossing[]>();
    private travellers: Traveller[] = [];
    private cells: Coordinate[];
    private time = -1;
    private lag = 0;

    constructor(connections: Connection[], size: number) {
        this.cells = getMapCells(size).map(({ x, y }) => ({ x: x * WORLD.WIDTH, y: y * WORLD.HEIGHT }));
        const add = (from: Door, to: Door, line: Coordinate[], isWide: boolean) => {
            const all = this.crossings.get(keyOf(from)) ?? [];
            all.push({ to, line, isWide, lane: null, sent: 0, due: 1 });
            this.crossings.set(keyOf(from), all);
        };
        connections.forEach(({ from, to, line, isWide }) => {
            add(from, to, line, isWide);
            add(to, from, line.slice().reverse(), isWide);
        });
    }

    /** Takes over the traffic of a level. */
    join(board: number, simulation: TrafficSimulation, mouths: Mouth[], colors: string[]) {
        const { lanes } = simulation;
        // Lanes start and end out of sight; cars are handed over where the level's own land begins.
        // If there is a junction right there, that has to happen on the other side of it.
        const snap = (distance: number) => Math.floor(distance / PATH_STEP) * PATH_STEP;
        const entries = lanes.map(({ from, points, passages }) => {
            const entry = points.findIndex((point) => isPastVerge(mouths[from], point, HANDOVER)) * PATH_STEP;
            return Math.max(0, snap(Math.min(entry, (passages[0]?.start ?? Infinity) - STOP_LINE)));
        });
        // All cars from one highway come in at the same place.
        const shared = lanes.map(({ from }) => Math.min(...lanes.flatMap((lane, i) => (lane.from === from ? [entries[i]] : []))));
        shared.forEach((entry, lane) => { entries[lane] = entry; });
        const exits = lanes.map(({ to, points, passages }) => {
            const exit = points.length - 1 - points.slice().reverse().findIndex((point) => isPastVerge(mouths[to], point, HANDOVER));
            return Math.min((points.length - 1) * PATH_STEP, snap(Math.max(exit * PATH_STEP, passages[passages.length - 1]?.end ?? 0)));
        });
        const clear = mouths.map((_, index) => lanes.reduce((least, { from, passages }, lane) =>
            (from === index && passages.length ? Math.min(least, passages[0].start - entries[lane]) : least), Infinity));
        const usual = Math.max(4, simulation.cars.length);
        mouths.forEach((_, index) => {
            if (!this.crossings.has(keyOf({ board, index }))) return;
            simulation.feed(index);
            simulation.exitLimits.set(index, ({ lane, distance }) => this.getLimit({ board, index }, exits[lane] - distance));
        });
        simulation.cars = simulation.cars.filter(({ lane, distance }) =>
            !(this.isJoined(board, lanes[lane].from) && distance < entries[lane]) && !(this.isJoined(board, lanes[lane].to) && distance >= exits[lane]));
        this.boards.set(board, { simulation, mouths, colors, entries, exits, clear, usual });
        this.forgetLanes();
    }

    leave(board: number, simulation: TrafficSimulation) {
        if (this.boards.get(board)?.simulation !== simulation) return;
        this.boards.delete(board);
        this.travellers = this.travellers.filter(({ from, crossing }) => from.board !== board && crossing.to.board !== board);
        this.forgetLanes();
    }

    /** Called by every board on every frame; the first one moves everybody. */
    advance(now: number) {
        if (now === this.time) return;
        this.lag = Math.min(this.lag + Math.max(0, now - this.time) / 1000, TIME_STEP * (MAX_STEPS + 1));
        this.time = now;
        for (let i = 0; i < MAX_STEPS && this.lag >= TIME_STEP; i++) {
            this.lag -= TIME_STEP;
            this.step();
        }
    }

    /** Cars between the levels, as far as they are on this one's land. */
    getTravellers(board: number): (Coordinate & Pick<Car, "angle"> & { tint: string })[] {
        const { x: left, y: top } = this.cells[board];
        return this.travellers
            .filter(({ x, y }) => x > left - LENGTH && y > top - LENGTH && x < left + WORLD.WIDTH + LENGTH && y < top + WORLD.HEIGHT + LENGTH)
            .map(({ x, y, angle, tint }) => ({ x: x - left, y: y - top, angle, tint }));
    }

    step() {
        this.boards.forEach((board, number) => {
            const { simulation, colors, exits } = board;
            simulation.isFull = simulation.cars.length > board.usual * 1.1;
            simulation.step();
            // Should a level ever lock up, one car makes way for all the others.
            if (simulation.isGridlocked) {
                const blocking = simulation.cars.find(({ next, granted }) => granted > next) ?? simulation.cars[0];
                simulation.cars = simulation.cars.filter((car) => car !== blocking);
            }
            const { lanes } = simulation;
            simulation.cars = simulation.cars.filter((car) => {
                if (car.distance < exits[car.lane] || !this.isJoined(number, lanes[car.lane].to)) return true;
                const last = this.getLast({ board: number, index: car.to });
                if (last && last.distance < LENGTH) {
                    car.speed = 0;
                    return true;
                }
                this.send({ board: number, index: car.to }, car.speed, car.tint ?? colors[car.to]);
                return false;
            });
        });
        this.fillGaps();
        this.move();
    }

    private isJoined(board: number, index: number) {
        return this.crossings.has(keyOf({ board, index }));
    }

    private forgetLanes() {
        this.crossings.forEach((all) => all.forEach((crossing) => { crossing.lane = null; }));
    }

    /** How inviting a way is: quiet levels attract traffic, full ones and queues keep it away. */
    private getRoom({ to }: Crossing): number {
        const target = this.boards.get(to.board);
        const coming = this.travellers.filter(({ crossing }) => crossing.to.board === to.board && crossing.to.index === to.index);
        const queue = coming.filter(({ speed }) => speed < 20).length;
        const load = target ? (target.simulation.cars.length + coming.length) / target.usual : 1;
        return 1 / (0.15 + load * load + queue);
    }

    /** Where a highway has several ways on, they take turns. */
    private send(from: Door, speed: number, tint: string) {
        const ways = this.crossings.get(keyOf(from))!;
        const crossing = ways.length === 1 ? ways[0] : ways.reduce((best, way) => (way.sent < best.sent ? way : best));
        crossing.sent += 1 / this.getRoom(crossing);
        this.start(from, crossing, 0, speed, tint);
    }

    private start(from: Door, crossing: Crossing, distance: number, speed: number, tint: string) {
        const traveller: Traveller = { crossing, from, distance, speed, tint, waited: 0, x: 0, y: 0, dx: 0, dy: 0, angle: 0 };
        this.place(traveller);
        this.travellers.push(traveller);
    }

    /** Levels that are not finished yet send cars from where their roads end. */
    private fillGaps() {
        this.crossings.forEach((ways, key) => {
            const [board, index] = key.split(":").map(Number);
            if (this.boards.has(board)) return;
            ways.forEach((crossing) => {
                const target = this.boards.get(crossing.to.board);
                const interval = target?.simulation.getInterval(crossing.to.index);
                if (!target || !interval) return;
                crossing.due -= TIME_STEP / (interval * this.crossings.get(keyOf(crossing.to))!.length);
                if (crossing.due > 0) return;
                crossing.due += 1;
                const { lanes } = target.simulation;
                const own = lanes.filter(({ from }) => from === crossing.to.index);
                this.start({ board, index }, crossing, HANDOVER - MOUTH_LENGTH / 2, MAX_SPEED * LOCAL_PACE, target.colors[own[crossing.sent++ % own.length].to]);
            });
        });
    }

    /** Cars that are about to leave a level keep their distance from the last one that did. */
    private getLimit(from: Door, left: number): number {
        if (left > LOOK_AHEAD) return Infinity;
        const last = this.getLast(from);
        return last ? getFollowingSpeed(left + last.distance, last.speed) : Infinity;
    }

    private getLast({ board, index }: Door): Traveller | null {
        return this.travellers.reduce<Traveller | null>((last, car) =>
            (car.from.board === board && car.from.index === index && (!last || car.distance < last.distance) ? car : last), null);
    }

    private move() {
        const order = this.travellers;
        this.travellers = order.filter((car, i) => {
            const { crossing } = car;
            const lane = this.getLane(car.from, crossing);
            const length = (lane.length - 1) * PATH_STEP;
            const target = this.boards.get(crossing.to.board);
            const left = length - car.distance;
            let speed = MAX_SPEED * (crossing.isWide ? 1 : LOCAL_PACE);
            const follow = (gap: number, pace: number) => {
                speed = Math.min(speed, getFollowingSpeed(gap, pace));
            };
            order.forEach((other, j) => {
                if (i === j) return;
                const gx = other.x - car.x;
                const gy = other.y - car.y;
                if (Math.abs(gx) > LOOK_AHEAD || Math.abs(gy) > LOOK_AHEAD) return;
                const ahead = gx * car.dx + gy * car.dy;
                const along = other.dx * car.dx + other.dy * car.dy;
                if (ahead <= 0 || Math.abs(gx * car.dy - gy * car.dx) > ASIDE || along < -0.3) return;
                // Each is in the way of the other: one of them has to go first.
                const isMutual = -(gx * other.dx + gy * other.dy) > 0 && along < 0.9;
                if (!isMutual || j < i) follow(ahead, other.speed * along);
            });
            if (target && left < LOOK_AHEAD) target.simulation.cars.forEach((other) => {
                if (target.simulation.lanes[other.lane].from === crossing.to.index && other.distance >= target.entries[other.lane] - SPACING) {
                    follow(left + other.distance - target.entries[other.lane], other.speed);
                }
            });
            // Nobody rolls into a junction before it is their turn.
            if (target) speed = Math.min(speed, Math.sqrt(2 * COMFORTABLE_BRAKING * Math.max(MIN_CLEAR, left + target.clear[crossing.to.index] - 2)));
            speed = Math.max(0, speed);
            car.speed = car.speed > speed ? Math.max(speed, car.speed - BRAKING * TIME_STEP) : Math.min(speed, car.speed + ACCELERATION * TIME_STEP);
            car.distance = Math.min(length, car.distance + car.speed * TIME_STEP);
            car.waited = car.speed < 2 ? car.waited + TIME_STEP : 0;
            this.place(car);
            if (car.waited > PATIENCE) return false;
            if (!target) return length - car.distance > HANDOVER - MOUTH_LENGTH / 2;
            if (car.distance < length) return true;
            if (!target.simulation.getInterval(crossing.to.index)) return false;
            const isCrowded = target.simulation.cars.length > target.usual * CROWDED;
            const entered = isCrowded ? null : target.simulation.enter(crossing.to.index, (own) => target.entries[own], car.speed, (index) => {
                const ways = this.crossings.get(keyOf({ board: crossing.to.board, index }));
                return ways ? Math.max(...ways.map((way) => this.getRoom(way))) : 1;
            });
            if (entered) entered.tint = car.tint;
            else car.speed = 0;
            return !entered;
        });
    }

    private place(car: Traveller) {
        const lane = this.getLane(car.from, car.crossing);
        const index = Math.min(lane.length - 2, Math.floor(car.distance / PATH_STEP));
        const a = lane[index];
        const b = lane[index + 1];
        const t = car.distance / PATH_STEP - index;
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        car.x = a.x + (b.x - a.x) * t;
        car.y = a.y + (b.y - a.y) * t;
        car.dx = (b.x - a.x) / length;
        car.dy = (b.y - a.y) / length;
        car.angle = Math.atan2(car.dy, car.dx);
    }

    /** The right-hand side of a crossing, running exactly from where cars leave one level to where they drive on in the next. */
    private getLane(from: Door, crossing: Crossing): Coordinate[] {
        if (crossing.lane) return crossing.lane;
        const middle = resample(crossing.line);
        const aside = crossing.isWide ? ROAD.HIGHWAY_LANE : ROAD.WIDTH / 4;
        const lane = middle.map((point, i) => {
            const a = middle[Math.max(0, i - 1)];
            const b = middle[Math.min(middle.length - 1, i + 1)];
            const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            return { x: point.x - ((b.y - a.y) / length) * aside, y: point.y + ((b.x - a.x) / length) * aside };
        });
        const pull = (wanted: Coordinate | null, isStart: boolean) => {
            if (!wanted) return;
            const end = isStart ? 0 : lane.length - 1;
            const off = { x: wanted.x - lane[end].x, y: wanted.y - lane[end].y };
            lane.forEach((point, i) => {
                const share = Math.max(0, 1 - (Math.abs(i - end) * PATH_STEP) / DRIFT);
                point.x += off.x * share;
                point.y += off.y * share;
            });
        };
        const start = this.getHandover(from, "exits");
        const end = this.getHandover(crossing.to, "entries");
        const nearest = (wanted: Coordinate) => lane.reduce((best, { x, y }, i) =>
            (Math.hypot(x - wanted.x, y - wanted.y) < Math.hypot(lane[best].x - wanted.x, lane[best].y - wanted.y) ? i : best), 0);
        if (end) lane.length = Math.max(2, nearest(end) + 1);
        if (start) lane.splice(0, Math.min(lane.length - 2, nearest(start)));
        pull(start, true);
        pull(end, false);
        crossing.lane = resample(lane);
        return crossing.lane;
    }

    private getHandover({ board, index }: Door, kind: "entries" | "exits"): Coordinate | null {
        const own = this.boards.get(board);
        const lane = own?.simulation.lanes.findIndex((other) => (kind === "entries" ? other.from : other.to) === index) ?? -1;
        if (!own || lane < 0) return null;
        const { x, y } = own.simulation.lanes[lane].points[own[kind][lane] / PATH_STEP];
        return { x: x + this.cells[board].x, y: y + this.cells[board].y };
    }
}
