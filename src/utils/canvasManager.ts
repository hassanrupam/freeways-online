import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, CoordinateGroup, Level, Obstacle, RunResult } from "@/types/dataTypes";
import { distanceToRect, getBoxRect, getDockPoint, isInsideRect, Rect } from "./classes/CollisionBox";
import { IntersectionDetector } from "./classes/IntersectionDetector";
import { MapPlace, Renderer } from "./classes/Renderer";
import { Road } from "./classes/Road";
import { Delivery, TIME_STEP, TrafficSimulation } from "./classes/TrafficSimulation";
import { analyseNetwork, RoadNetwork } from "./network";
import { getBlockedRect, planShortestNetwork } from "./pathfinding";
import { planTrail, shapeRoad } from "./roadShaping";
import { addRoundabout, getRoundaboutDoor, removeRoundabout } from "./roundabout";
import { ROUNDABOUT_RADIUS } from "./roundaboutShape";
import { isRunOver, LevelTargets, loadRoads, POINTS, RUN_SECONDS, scoreRun } from "./scoring";

const MAX_PIXEL_RATIO = 2;
/** Long pointer jumps are walked in steps so they cannot skip over an obstacle. */
const DRAW_STEP = 20;
/** The road trails the pointer by this much, which irons out a shaky hand. */
const LEASH = 16;
/** Pressing and letting go within this many screen pixels is a click, not a drag. */
const CLICK_DISTANCE = 6;
/** Clicking this close to the last bend ends the road there. */
const FINISH_DISTANCE = 24;
/** Planned stretches this close to level or upright snap to it. */
const STRAIGHT_SNAP = 16;
/** Grazing an obstacle by up to this much slides the road along it. */
const SLIDE_DEPTH = 60;
const BLOCKED_FLASH_MS = 500;
const POPUP_MS = 1000;
/** Traffic already on the road when a finished level is opened again. */
const WARM_UP_SECONDS = 5;

const { ROAD, NEON } = GAME_PREFERENCE;

/** Room a roundabout takes up, from its centre to the outer edge. */
const RING_SIZE = ROUNDABOUT_RADIUS + GAME_PREFERENCE.ROAD.WIDTH / 2;
/** A roundabout placed this close to a junction moves onto it. */
const RING_SNAP = 60;
/** Roads that come this close to a roundabout connect to it. */
const RING_REACH = RING_SIZE + 18;

export type BoardTool = "road" | "roundabout" | "erase";

const MAP_FRAME_MS = 28;

/** Pieces in the bend that leads a road through a gate on the map. */
const PASSAGE_STEPS = 8;

const getAsphalt = (roads: Road[]) => roads.reduce((sum, road) => sum + road.getCost(), 0);

/** `open` is a finished level with everyday traffic; any edit returns it to `build`. */
export type BoardPhase = "build" | "running" | "open";

export type BoardStatus = {
    phase: BoardPhase;
    roads: number;
    terminals: number;
    /** Terminals in the largest connected group. */
    connected: number;
    used: number;
    canUndo: boolean;
    secondsLeft: number;
    delivered: number;
    points: number;
    flow: number;
    /** A road is being laid out click by click. */
    planning: boolean;
    tool: BoardTool;
};

export type BoardNotice = "blocked" | "out-of-asphalt" | "no-room";

type Options = {
    targets?: LevelTargets;
    /** Shows everyday traffic straight away if the network is still complete. */
    finished?: boolean;
    showGuide?: boolean;
    onRoadsChange?: (roads: CoordinateGroup[]) => void;
    /** Set for a miniature on the map, where finished roads run straight into the next level. */
    map?: MapPlace & { trafficDelay: number | null };
    onStatusChange?: (status: BoardStatus) => void;
    onNotice?: (notice: BoardNotice) => void;
    onFinish?: (result: RunResult, roads: CoordinateGroup[]) => void;
};

/**
 * Owns one board. Scenery and roads are painted once onto one offscreen layer
 * and terminals onto another; each frame only adds what moves between the two.
 */
export class CanvasManager {
    private ctx: CanvasRenderingContext2D;
    private ground = document.createElement("canvas");
    private overlay = document.createElement("canvas");
    private renderer: Renderer;
    private roads: Road[];
    private rects: Rect[];
    private blocked: { obstacle: Obstacle; rect: Rect }[];
    private targets: LevelTargets;
    private network!: RoadNetwork;
    private history: Road[][] = [];
    private phase: BoardPhase = "build";
    private simulation: TrafficSimulation | null = null;
    private currentRoad: Road | null = null;
    private startRect: Rect | null = null;
    private pressedAt: Coordinate | null = null;
    private pointer: Coordinate | null = null;
    /** Bends clicked so far. The first one is the start of the road. */
    private plan: Coordinate[] | null = null;
    private planned: Road | null = null;
    private jam: Coordinate | null = null;
    private guide: Road | null = null;
    private tool: BoardTool = "road";
    /** Where the mouse is while nothing is being drawn. */
    private hover: Coordinate | null = null;
    /** Roundabout under the pointer, not built yet. */
    private ghost: { centre: Coordinate; fits: boolean } | null = null;
    private startRing: Road | null = null;
    private hoveredRoad: Road | null = null;
    private flash: { obstacle: Obstacle; at: number } | null = null;
    private popups: (Delivery & { at: number })[] = [];
    private joinsNeighbours: boolean;
    private trafficTimer?: ReturnType<typeof setTimeout>;
    private lastFrame = 0;
    private lag = 0;
    private frame = 0;
    private lastStatus = "";
    private resizeObserver: ResizeObserver;
    private reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    constructor(
        private canvas: HTMLCanvasElement,
        roads: CoordinateGroup[],
        private level: Level,
        private options: Options = {},
    ) {
        this.ctx = canvas.getContext("2d")!;
        this.renderer = new Renderer(this.ctx);
        this.targets = options.targets ?? { cars: 0, par: Infinity, budget: Infinity, flow: 0 };
        this.rects = level.terminals.map(getBoxRect);
        this.blocked = level.obstacles.map((obstacle) => ({ obstacle, rect: getBlockedRect(obstacle) }));
        this.roads = loadRoads(roads, level);
        if (options.showGuide) this.guide = this.planGuide();
        this.network = analyseNetwork(this.roads, this.rects);
        this.joinsNeighbours = Boolean(options.map && options.finished && this.isComplete());
        if (options.finished && this.isComplete()) {
            if (!options.map) this.openRoads();
            else if (options.map.trafficDelay !== null) {
                // One after another: starting a whole map of traffic at once would freeze it.
                this.trafficTimer = setTimeout(() => {
                    this.openRoads();
                    this.requestFrame();
                }, options.map.trafficDelay);
            }
        }
        this.emitStatus();

        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(canvas);
        this.reducedMotion.addEventListener("change", this.requestFrame);
        this.resize();
    }

    public destroy() {
        cancelAnimationFrame(this.frame);
        clearTimeout(this.trafficTimer);
        this.resizeObserver.disconnect();
        this.reducedMotion.removeEventListener("change", this.requestFrame);
    }

    // ---- Building ----------------------------------------------------------

    public startDrawing(clientX: number, clientY: number) {
        if (this.phase === "running") return;
        const point = this.toWorld(clientX, clientY);
        if (this.tool === "erase") {
            const road = this.findRoad(point);
            if (!road) return;
            const joined = road.centre ? removeRoundabout(this.roads, road) : null;
            const fits = joined && getAsphalt(joined) <= this.targets.budget;
            this.commit(fits ? joined : this.roads.filter((other) => other !== road));
            return;
        }
        if (this.tool === "roundabout") return this.aimRoundabout(point);
        if (this.plan) return this.placeBend(point);

        this.startRect = this.findTerminal(point);
        this.startRing = this.startRect ? null : this.findRing(point);
        if (!this.startRect && !this.startRing) {
            const obstacle = this.findObstacle(point, point);
            if (obstacle) return this.reportBlocked(obstacle);
        }
        this.pressedAt = { x: clientX, y: clientY };
        this.pointer = point;
        this.currentRoad = new Road([this.getStart(point) ?? this.findJoin(point) ?? point]);
    }

    public draw(clientX: number, clientY: number) {
        const pointer = this.toWorld(clientX, clientY);
        this.hover = this.phase === "running" ? null : pointer;
        if (this.tool === "roundabout") {
            if (this.phase !== "running") this.aimRoundabout(pointer);
            return;
        }
        if (this.tool === "erase") {
            const hovered = this.phase === "running" ? null : this.findRoad(pointer);
            if (hovered !== this.hoveredRoad) {
                this.hoveredRoad = hovered;
                this.requestFrame();
            }
            return;
        }
        if (this.plan) {
            this.pointer = pointer;
            this.updatePlan();
            return;
        }

        const road = this.currentRoad;
        if (!road) return this.requestFrame();
        this.pointer = pointer;
        if (this.pressedAt && Math.hypot(clientX - this.pressedAt.x, clientY - this.pressedAt.y) > CLICK_DISTANCE) this.pressedAt = null;

        // Still leaving the terminal: slide the start along its edge.
        const start = road.points.length === 1 && this.getStart(pointer);
        if (start) {
            road.moveLastPoint(start.x, start.y);
            if (this.startRect ? isInsideRect(pointer, this.startRect) : this.isInsideRing(pointer, this.startRing!)) return this.requestFrame();
        }
        const from = road.getLastPoint();
        const distance = Math.hypot(pointer.x - from.x, pointer.y - from.y);
        if (distance <= LEASH) return;
        const reach = (distance - LEASH) / distance;
        this.extendTo({ x: from.x + (pointer.x - from.x) * reach, y: from.y + (pointer.y - from.y) * reach });
    }

    /** Builds towards a point, stopping at terminals and sliding along obstacles. */
    private extendTo(pointer: Coordinate) {
        const road = this.currentRoad!;
        const start = road.getLastPoint();
        const distance = Math.hypot(pointer.x - start.x, pointer.y - start.y);
        if (distance < ROAD.MIN_POINT_DISTANCE) return;

        const steps = Math.ceil(distance / DRAW_STEP);
        let built = this.getUsed();
        for (let i = 1; i <= steps; i++) {
            const previous = road.getLastPoint();
            const next = this.slideAround({ x: start.x + (pointer.x - start.x) * (i / steps), y: start.y + (pointer.y - start.y) * (i / steps) });

            const terminal = this.findEnteredTerminal(previous, next);
            if (terminal) {
                const dock = this.getDoor(terminal.hit, terminal.rect);
                road.addPoint(dock.x, dock.y);
                this.finishDrawing();
                return;
            }
            const ring = this.rings.find((other) => this.isInsideRing(next, other));
            if (ring) {
                const door = getRoundaboutDoor(ring.centre!, previous);
                road.addPoint(door.x, door.y);
                this.finishDrawing(ring);
                return;
            }
            const obstacle = this.findObstacle(previous, next);
            const corner = obstacle && this.findCorner(obstacle, previous, next);
            if (obstacle && !corner) {
                this.reportBlocked(obstacle);
                break;
            }
            const via = corner ?? previous;
            const added = Math.hypot(via.x - previous.x, via.y - previous.y) + Math.hypot(next.x - via.x, next.y - via.y);
            if (added < 1) continue;
            built += added;
            if (built > this.targets.budget) {
                this.options.onNotice?.("out-of-asphalt");
                this.finishDrawing();
                return;
            }
            if (corner) road.addPoint(corner.x, corner.y);
            road.addPoint(next.x, next.y);
        }
        this.emitStatus();
        this.requestFrame();
    }

    public stopDrawing() {
        if (this.tool === "roundabout") return this.placeRoundabout();
        const road = this.currentRoad;
        if (!road) return;
        if (this.pressedAt) {
            // A click: lay the road out bend by bend, with no button to hold down.
            this.plan = [road.points[0]];
            this.currentRoad = null;
            this.pressedAt = null;
            this.updatePlan();
            return;
        }
        if (this.pointer) this.extendTo(this.pointer);
        this.finishDrawing();
    }

    private finishDrawing(entered: Road | null = null) {
        const road = this.currentRoad;
        if (!road) return;
        const starts = [this.startRect, this.startRing];
        this.currentRoad = null;
        this.startRect = null;
        this.startRing = null;
        this.pressedAt = null;

        const end = road.getLastPoint();
        const terminal = entered ? null : this.findTerminal(end);
        const ring = entered ?? (terminal ? null : this.findRing(end));
        if (road.points.length > 1 && !entered) {
            const target = terminal ? this.getDoor(end, terminal) : ring ? getRoundaboutDoor(ring.centre!, end) : this.findJoin(end);
            if (target && Math.hypot(target.x - end.x, target.y - end.y) > 1) road.addPoint(target.x, target.y);
        }
        if (road.getLength() < ROAD.WIDTH / 2) {
            this.emitStatus();
            this.requestFrame();
            return;
        }
        const line = shapeRoad(road.points, this.getClosedAreas([...starts, terminal, ring]));
        const tidy = line && new Road(line);
        const fits = tidy && this.getUsed() + tidy.getLength() <= this.targets.budget;
        this.commit([...this.roads, fits ? tidy : Road.fromTrail(road.points)]);
    }

    /** Where a road may not run: around scenery and terminals it does not serve. */
    private getClosedAreas(served: (Rect | Road | null)[]): Rect[] {
        const margin = ROAD.WIDTH / 2;
        return [
            ...this.rings.map((ring) => {
                // Even a road that connects to a roundabout has to stay off its island.
                const { x, y } = ring.centre!;
                const half = served.includes(ring) ? ROUNDABOUT_RADIUS / 2 : RING_SIZE + margin;
                return { left: x - half, top: y - half, right: x + half, bottom: y + half };
            }),
            ...this.blocked.map(({ rect }) => rect),
            ...this.rects.filter((rect) => !served.includes(rect)).map((rect) => ({
                left: rect.left - margin, top: rect.top - margin, right: rect.right + margin, bottom: rect.bottom + margin,
            })),
        ];
    }

    // ---- Laying a road out click by click ------------------------------------

    /** The spot a click would use: an end to connect to, or a bend lined up with the last one. */
    private aim(point: Coordinate): { point: Coordinate; terminal: Rect | null; ring: Road | null; ends: boolean } {
        const plan = this.plan!;
        const previous = plan[plan.length - 1];
        const terminal = this.findTerminal(point);
        if (terminal && (terminal !== this.startRect || plan.length > 1)) {
            return { point: this.getDoor(previous, terminal), terminal, ring: null, ends: true };
        }
        const ring = this.findRing(point);
        if (ring && (ring !== this.startRing || plan.length > 1)) {
            return { point: getRoundaboutDoor(ring.centre!, previous), terminal: null, ring, ends: true };
        }
        const join = terminal || ring ? null : this.findJoin(point);
        if (join && Math.hypot(join.x - previous.x, join.y - previous.y) > FINISH_DISTANCE) return { point: join, terminal: null, ring: null, ends: true };
        return {
            point: {
                x: Math.abs(point.x - previous.x) < STRAIGHT_SNAP ? previous.x : point.x,
                y: Math.abs(point.y - previous.y) < STRAIGHT_SNAP ? previous.y : point.y,
            },
            terminal: null,
            ring: null,
            ends: plan.length > 1 && Math.hypot(point.x - previous.x, point.y - previous.y) < FINISH_DISTANCE,
        };
    }

    private planTo(corners: Coordinate[], terminal: Rect | null, ring: Road | null) {
        const areas = this.getClosedAreas([this.startRect, this.startRing, terminal, ring]);
        const line = corners.slice();
        // Use the doors that face the way the road really leaves and arrives.
        const fitDoors = (trail: Coordinate[]) => {
            line[0] = this.getStart(trail[1]) ?? line[0];
            if (ring) line[line.length - 1] = getRoundaboutDoor(ring.centre!, trail[trail.length - 2]);
            if (terminal) line[line.length - 1] = this.getDoor(trail[trail.length - 2], terminal);
        };
        fitDoors(line);
        const firstTrail = planTrail(line, areas);
        if (!firstTrail) return null;
        fitDoors(firstTrail);
        const trail = planTrail(line, areas);
        const planned = trail && shapeRoad(trail, areas);
        return planned && new Road(planned);
    }

    private updatePlan() {
        if (!this.plan) return;
        const target = this.pointer && this.aim(this.pointer);
        const isExtending = target && (target.terminal || target.ring || !this.isNearLastBend(this.pointer!));
        const corners = isExtending ? [...this.plan, target.point] : this.plan;
        this.planned = corners.length > 1 ? this.planTo(corners, target?.terminal ?? null, target?.ring ?? null) : null;
        this.emitStatus();
        this.requestFrame();
    }

    private isNearLastBend(point: Coordinate) {
        const last = this.plan![this.plan!.length - 1];
        return Math.hypot(point.x - last.x, point.y - last.y) < FINISH_DISTANCE;
    }

    private placeBend(point: Coordinate) {
        const plan = this.plan!;
        this.pointer = point;
        const target = this.aim(point);
        const connects = target.terminal !== null || target.ring !== null;
        if (plan.length === 1 && !connects && (this.isNearLastBend(point) || (this.startRing && this.isInsideRing(point, this.startRing)))) return this.cancelDrawing();
        if (!target.ends) {
            const obstacle = this.findObstacle(target.point, target.point);
            if (obstacle) return this.reportBlocked(obstacle);
        }
        const corners = this.isNearLastBend(point) && !connects ? plan : [...plan, target.point];
        const road = this.planTo(corners, target.terminal, target.ring);
        if (!road) {
            const obstacle = this.findObstacle(plan[plan.length - 1], target.point);
            if (obstacle) this.reportBlocked(obstacle);
            else this.options.onNotice?.("blocked");
            return;
        }
        if (getAsphalt(this.roads) + road.getLength() > this.targets.budget) {
            this.options.onNotice?.("out-of-asphalt");
            return;
        }
        if (!target.ends) {
            this.plan = corners;
            this.updatePlan();
            return;
        }
        this.endPlan();
        this.commit([...this.roads, road]);
    }

    /** Ends the planned road at its last bend. */
    public finishPlan() {
        if (this.plan && this.plan.length > 1) this.placeBend(this.plan[this.plan.length - 1]);
    }

    private endPlan() {
        this.plan = null;
        this.planned = null;
        this.startRect = null;
        this.startRing = null;
    }

    public get isPlanning() {
        return this.plan !== null;
    }

    public cancelDrawing() {
        this.endPlan();
        this.currentRoad = null;
        this.pressedAt = null;
        this.emitStatus();
        this.requestFrame();
    }

    public setTool(tool: BoardTool) {
        this.tool = tool;
        this.endPlan();
        this.currentRoad = null;
        this.hoveredRoad = null;
        this.ghost = null;
        this.emitStatus();
        this.requestFrame();
    }

    /** The mouse left the board, or a finger was lifted. */
    public leave() {
        this.hover = null;
        this.ghost = null;
        this.hoveredRoad = null;
        this.requestFrame();
    }

    // ---- Roundabouts ---------------------------------------------------------

    private get rings() {
        return this.roads.filter((road) => road.centre);
    }

    private isInsideRing(point: Coordinate, ring: Road) {
        return Math.hypot(point.x - ring.centre!.x, point.y - ring.centre!.y) < ROUNDABOUT_RADIUS - 0.5;
    }

    private findRing(point: Coordinate): Road | null {
        return this.rings.find(({ centre }) => Math.hypot(point.x - centre!.x, point.y - centre!.y) <= RING_REACH) ?? null;
    }

    /** Where a road that starts at a terminal or roundabout leaves it. */
    private getStart(towards: Coordinate): Coordinate | null {
        if (this.startRect) return this.getDoor(towards, this.startRect);
        return this.startRing && getRoundaboutDoor(this.startRing.centre!, towards);
    }

    /** Shows a roundabout under the pointer, on the junction or road next to it if there is one. */
    private aimRoundabout(point: Coordinate) {
        const near = (spot: Coordinate) => Math.hypot(spot.x - point.x, spot.y - point.y);
        const [crossing] = this.network.crossings.filter((spot) => near(spot) <= RING_SNAP).sort((a, b) => near(a) - near(b));
        const options = [crossing, this.findJoin(point), point].filter((spot): spot is Coordinate => Boolean(spot));
        const centre = options.find((spot) => this.hasRoomForRing(spot));
        this.ghost = { centre: centre ?? options[0], fits: centre !== undefined };
        this.requestFrame();
    }

    private hasRoomForRing({ x, y }: Coordinate) {
        const room = RING_SIZE + GAME_PREFERENCE.OBSTACLE_CLEARANCE;
        return x >= room && y >= room && x <= WORLD.WIDTH - room && y <= WORLD.HEIGHT - room
            && this.rects.every((rect) => distanceToRect({ x, y }, rect) >= room)
            && this.level.obstacles.every((o) => distanceToRect({ x, y }, { left: o.x, top: o.y, right: o.x + o.width, bottom: o.y + o.height }) >= room)
            && this.rings.every(({ centre }) => Math.hypot(centre!.x - x, centre!.y - y) >= RING_SIZE * 2 + 10);
    }

    private placeRoundabout() {
        const ghost = this.ghost;
        if (!ghost || this.phase === "running") return;
        if (!ghost.fits) {
            this.options.onNotice?.("no-room");
            return;
        }
        const roads = addRoundabout(this.roads, ghost.centre);
        if (getAsphalt(roads) > this.targets.budget) {
            this.options.onNotice?.("out-of-asphalt");
            return;
        }
        // Connecting it is what comes next.
        this.tool = "road";
        this.ghost = null;
        this.commit(roads);
    }

    public clearCanvas() {
        if (this.phase === "running") return;
        this.endPlan();
        if (this.roads.length) this.commit([]);
    }

    public undo() {
        if (this.phase === "running") return;
        if (this.plan) {
            this.plan.pop();
            if (!this.plan.length) this.cancelDrawing();
            else this.updatePlan();
            return;
        }
        const previous = this.history.pop();
        if (previous) this.apply(previous);
    }

    private commit(roads: Road[]) {
        this.history.push(this.roads);
        this.apply(roads);
    }

    private apply(roads: Road[]) {
        this.roads = roads;
        this.hoveredRoad = null;
        // Nothing left to erase, so hand the pointer back to drawing.
        if (!roads.length && this.tool === "erase") this.tool = "road";
        this.phase = "build";
        this.simulation = null;
        this.popups = [];
        this.jam = null;
        this.network = analyseNetwork(roads, this.rects);
        this.paintLayers();
        this.emitStatus();
        this.options.onRoadsChange?.(this.getRoadPoints());
    }

    private getRoadPoints(): CoordinateGroup[] {
        return this.roads.map((road) => road.points.map(({ x, y }) => ({ x, y })));
    }

    // ---- Traffic -----------------------------------------------------------

    private isComplete() {
        return this.network.largestGroup === this.rects.length;
    }

    /** Opens the finished network to a timed, scored rush of traffic. */
    public startRun() {
        if (this.phase === "running" || !this.isComplete()) return;
        this.setTool("road");
        this.jam = null;
        this.hover = null;
        this.simulation = new TrafficSimulation(this.network, this.rects.length);
        this.phase = "running";
        this.popups = [];
        this.lag = 0;
        this.lastFrame = performance.now();
        this.emitStatus();
        this.requestFrame();
    }

    /** Jumps to the result. The outcome is the same as watching it. */
    public skipRun() {
        if (this.phase !== "running" || !this.simulation) return;
        while (!isRunOver(this.simulation)) this.simulation.step();
        this.finishRun();
    }

    private finishRun() {
        const simulation = this.simulation!;
        const result = scoreRun(simulation, {
            level: this.level.number,
            terminals: this.rects.length,
            roads: this.roads.length,
            used: this.getUsed(),
            targets: this.targets,
        });
        // Leaves a mark where to look first when improving the roads.
        this.jam = result.goals.flow ? null : simulation.worstJunction;
        this.phase = result.passed ? "open" : "build";
        if (!result.passed) this.simulation = null;
        this.emitStatus();
        this.options.onFinish?.(result, this.getRoadPoints());
        this.requestFrame();
    }

    private openRoads() {
        this.phase = "open";
        this.simulation = new TrafficSimulation(this.network, this.rects.length);
        for (let i = 0; i < WARM_UP_SECONDS / TIME_STEP; i++) this.simulation.step();
    }

    private advanceTraffic(now: number) {
        const simulation = this.simulation;
        if (!simulation) return;
        // Capped so a background tab does not return to a burst of catching up.
        this.lag += Math.min(0.1, Math.max(0, (now - this.lastFrame) / 1000));
        while (this.lag >= TIME_STEP) {
            this.lag -= TIME_STEP;
            const arrivals = simulation.step();
            if (this.phase !== "running") {
                // Everyday traffic has no finish line, so a stuck board starts afresh.
                if (simulation.isGridlocked) this.simulation = new TrafficSimulation(this.network, this.rects.length);
                continue;
            }
            arrivals.forEach((delivery) => this.popups.push({ ...delivery, at: now }));
            if (isRunOver(simulation)) {
                this.finishRun();
                break;
            }
        }
        if (this.phase === "running") this.emitStatus();
    }

    // ---- Geometry ----------------------------------------------------------

    private getUsed() {
        return getAsphalt(this.roads) + (this.currentRoad?.getLength() ?? this.planned?.getLength() ?? 0);
    }

    private findTerminal(point: Coordinate): Rect | null {
        const nearest = this.rects
            .map((rect) => ({ rect, distance: distanceToRect(point, rect) }))
            .sort((a, b) => a.distance - b.distance)[0];
        return nearest && nearest.distance <= ROAD.SNAP_DISTANCE ? nearest.rect : null;
    }

    private getDoor(towards: Coordinate, rect: Rect): Coordinate {
        return getDockPoint(towards, rect, this.roads.flatMap((road) => [road.points[0], road.getLastPoint()]));
    }

    private findEnteredTerminal(from: Coordinate, to: Coordinate) {
        return this.rects
            .flatMap((rect) => {
                const hit = IntersectionDetector.getEntryPoint(from, to, rect);
                return hit ? [{ rect, hit }] : [];
            })
            .sort((a, b) => a.hit.t - b.hit.t)[0];
    }

    private findObstacle(from: Coordinate, to: Coordinate): Obstacle | null {
        const found = this.blocked.find(({ rect }) => isInsideRect(to, rect) || IntersectionDetector.getEntryPoint(from, to, rect));
        return found?.obstacle ?? null;
    }

    /** Moves a point that is just inside an obstacle's clearance to its nearest edge. */
    private slideAround(point: Coordinate): Coordinate {
        const rect = this.blocked.find((area) => isInsideRect(point, area.rect))?.rect;
        if (!rect) return point;
        const exits = [
            { depth: point.x - rect.left, x: rect.left - 0.5, y: point.y },
            { depth: rect.right - point.x, x: rect.right + 0.5, y: point.y },
            { depth: point.y - rect.top, x: point.x, y: rect.top - 0.5 },
            { depth: rect.bottom - point.y, x: point.x, y: rect.bottom + 0.5 },
        ].filter(({ x, y }) => x > 0 && x < WORLD.WIDTH && y > 0 && y < WORLD.HEIGHT);
        const nearest = exits.sort((a, b) => a.depth - b.depth)[0];
        return nearest && nearest.depth <= SLIDE_DEPTH ? { x: nearest.x, y: nearest.y } : point;
    }

    /** The corner to turn at when a short step would clip an obstacle, if one is close. */
    private findCorner(obstacle: Obstacle, from: Coordinate, to: Coordinate): Coordinate | null {
        const { left, top, right, bottom } = getBlockedRect(obstacle);
        const corners = [
            { x: left - 0.5, y: top - 0.5 }, { x: right + 0.5, y: top - 0.5 },
            { x: right + 0.5, y: bottom + 0.5 }, { x: left - 0.5, y: bottom + 0.5 },
        ];
        const detour = (corner: Coordinate) =>
            Math.hypot(corner.x - from.x, corner.y - from.y) + Math.hypot(to.x - corner.x, to.y - corner.y);
        return corners
            .filter((corner) => detour(corner) <= SLIDE_DEPTH * 2 && !this.findObstacle(from, corner) && !this.findObstacle(corner, to))
            .sort((a, b) => detour(a) - detour(b))[0] ?? null;
    }

    private findRoad(point: Coordinate): Road | null {
        const ring = this.rings.find((other) => this.isInsideRing(point, other));
        if (ring) return ring;
        const nearest = this.roads
            .map((road) => ({ road, gap: road.getNearest(point).gap }))
            .sort((a, b) => a.gap - b.gap)[0];
        return nearest && nearest.gap <= ROAD.WIDTH * 0.7 ? nearest.road : null;
    }

    /** Where a road ending here should meet a road it is already touching. */
    private findJoin(point: Coordinate): Coordinate | null {
        const nearest = this.roads
            .filter((road) => !road.centre)
            .map((road) => ({ road, ...road.getNearest(point) }))
            .sort((a, b) => a.gap - b.gap)[0];
        return nearest && nearest.gap <= ROAD.JOIN_DISTANCE ? nearest.road.getPointAt(nearest.distance) : null;
    }

    private reportBlocked(obstacle: Obstacle) {
        this.flash = { obstacle, at: performance.now() };
        this.options.onNotice?.("blocked");
        this.requestFrame();
    }

    private planGuide(): Road | null {
        const [route] = planShortestNetwork(this.level).routes;
        if (!route) return null;
        let line = route.filter((point) => !this.rects.some((rect) => isInsideRect(point, rect)));
        for (let pass = 0; pass < 20; pass++) {
            line = line.map((p, i) => i === 0 || i === line.length - 1 ? p : {
                x: (line[i - 1].x + 2 * p.x + line[i + 1].x) / 4,
                y: (line[i - 1].y + 2 * p.y + line[i + 1].y) / 4,
            });
        }
        return new Road(line);
    }

    /** Kept half a road away from the border so nothing is drawn off the board. */
    private toWorld(clientX: number, clientY: number): Coordinate {
        const rect = this.canvas.getBoundingClientRect();
        const u = (clientX - rect.left) / rect.width;
        const v = (clientY - rect.top) / rect.height;
        const [x, y] = this.canvas.height > this.canvas.width ? [v, u] : [u, v];
        const margin = ROAD.WIDTH / 2;
        return {
            x: Math.max(margin, Math.min(WORLD.WIDTH - margin, x * WORLD.WIDTH)),
            y: Math.max(margin, Math.min(WORLD.HEIGHT - margin, y * WORLD.HEIGHT)),
        };
    }

    // ---- Output ------------------------------------------------------------

    private emitStatus() {
        const { onStatusChange } = this.options;
        if (!onStatusChange) return;
        const run = this.phase === "running" ? this.simulation : null;
        const status: BoardStatus = {
            phase: this.phase,
            roads: this.roads.length,
            terminals: this.rects.length,
            connected: this.network.largestGroup,
            used: Math.round(this.getUsed() / 10) * 10,
            canUndo: this.history.length > 0 || this.plan !== null,
            secondsLeft: run ? Math.max(0, Math.ceil(RUN_SECONDS - run.time)) : 0,
            delivered: run?.delivered ?? 0,
            points: run ? run.delivered * POINTS.CAR + run.nonStop * POINTS.NON_STOP : 0,
            flow: run ? Math.round(run.flow * 100) : 0,
            planning: this.plan !== null,
            tool: this.tool,
        };
        // Called every frame during a run; React only needs to hear about changes.
        const key = JSON.stringify(status);
        if (key === this.lastStatus) return;
        this.lastStatus = key;
        onStatusChange(status);
    }

    private resize() {
        const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
        const width = Math.round(this.canvas.clientWidth * ratio);
        const height = Math.round(this.canvas.clientHeight * ratio);
        if (!width || !height || (this.ground.width === width && this.ground.height === height)) return;
        [this.canvas, this.ground, this.overlay].forEach((canvas) => {
            canvas.width = width;
            canvas.height = height;
        });
        this.paintLayers();
    }

    private paintLayers() {
        if (!this.ground.width) return;
        const ground = new Renderer(this.ground.getContext("2d")!);
        ground.applyWorldTransform();
        ground.drawGround();
        this.level.obstacles.forEach((obstacle) => ground.drawObstacle(obstacle));
        ground.drawRoads(this.joinsNeighbours ? [...this.roads, ...this.getPassages()] : this.roads, 1, this.options.map);

        const context = this.overlay.getContext("2d")!;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, this.overlay.width, this.overlay.height);
        const overlay = new Renderer(context);
        overlay.applyWorldTransform();
        this.level.terminals.forEach((box, i) => {
            const gate = this.level.gates[i];
            if (this.joinsNeighbours && gate?.leadsTo) return;
            overlay.drawBox(box, this.network.linkedBoxes[i], gate && { side: gate.side, isExit: i === 1 });
        });

        // Paint now: resizing a canvas blanks it, and waiting a frame would flash.
        this.render(performance.now());
    }

    /** Short roads through the gates, from the edge of the board to the roads that end there. */
    private getPassages(): Road[] {
        return this.level.gates.flatMap(({ side, leadsTo }, i) => {
            if (!leadsTo) return [];
            const { left, top, right, bottom } = this.rects[i];
            const centre = { x: (left + right) / 2, y: (top + bottom) / 2 };
            // Past the edge, so the rounded end of the road stays out of sight.
            const outside = {
                x: side === "left" ? -ROAD.WIDTH : side === "right" ? WORLD.WIDTH + ROAD.WIDTH : centre.x,
                y: side === "top" ? -ROAD.WIDTH : side === "bottom" ? WORLD.HEIGHT + ROAD.WIDTH : centre.y,
            };
            return this.roads
                .flatMap((road) => (road.centre ? [] : [road.points[0], road.getLastPoint()]))
                .filter((end) => distanceToRect(end, this.rects[i]) < 4)
                .map((door) => new Road(Array.from({ length: PASSAGE_STEPS + 1 }, (_, step) => {
                    const t = step / PASSAGE_STEPS;
                    const bend = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t ** 2 * c;
                    return { x: bend(outside.x, centre.x, door.x), y: bend(outside.y, centre.y, door.y) };
                })));
        });
    }

    private requestFrame = () => {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(this.render);
    };

    private render = (now: number) => {
        // Many boards share the map, and small ones look just as good at half the rate.
        if (this.options.map && this.simulation && now - this.lastFrame < MAP_FRAME_MS && now >= this.lastFrame) return this.requestFrame();
        const { ctx, renderer } = this;
        const still = this.reducedMotion.matches;
        // A run is the game itself, so it plays even with reduced motion.
        const moving = this.simulation && (this.phase === "running" || !still);
        if (moving) this.advanceTraffic(now);
        this.lastFrame = now;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(this.ground, 0, 0);
        renderer.applyWorldTransform();

        const showGuide = this.guide && !this.roads.length && !this.currentRoad && !this.plan;
        if (showGuide) renderer.drawGuide(this.guide!, still ? null : now / 1000);
        if (this.currentRoad) renderer.drawRoads([this.currentRoad]);
        if (this.plan) {
            if (this.planned) renderer.drawRoads([this.planned], 0.7);
            renderer.drawPlan(this.plan, this.planned ? null : this.pointer);
        }
        if (this.ghost) renderer.drawRoundaboutGhost(this.ghost.centre, this.ghost.fits);
        else if (this.hover && this.tool === "road" && !this.currentRoad && !this.plan) {
            renderer.drawBrush(this.hover, this.findTerminal(this.hover) !== null || this.findRing(this.hover) !== null || this.findJoin(this.hover) !== null);
        }
        if (this.hoveredRoad) renderer.highlightRoad(this.hoveredRoad);
        // The preview shows the roads as they will be, without the traffic that is there now.
        const isHidden = (spot: Coordinate) => this.ghost !== null
            && Math.hypot(spot.x - this.ghost.centre.x, spot.y - this.ghost.centre.y) < RING_SIZE + 8;
        this.simulation?.cars.forEach((car) => car.indoors || isHidden(car) || (this.options.map ? renderer.drawTinyCar(car) : renderer.drawCar(car)));

        const jam = this.phase === "running" ? this.simulation?.worstJunction : this.jam;
        if (jam && !isHidden(jam)) renderer.drawJam(jam, still ? 0.5 : (now / 1400) % 1);

        const flashAge = this.flash ? (now - this.flash.at) / BLOCKED_FLASH_MS : 1;
        if (this.flash && flashAge < 1) renderer.drawBlocked(this.flash.obstacle, 1 - Math.max(0, flashAge));
        else this.flash = null;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(this.overlay, 0, 0);
        renderer.applyWorldTransform();
        this.popups = this.popups.filter((popup) => now - popup.at < POPUP_MS);
        this.popups.forEach((popup) => renderer.drawPopup(
            `+${POINTS.CAR + (popup.nonStop ? POINTS.NON_STOP : 0)}`,
            popup,
            Math.max(0, (now - popup.at) / POPUP_MS),
            popup.nonStop ? ROAD.MARKING.COLOR : NEON.MID,
        ));

        if (moving || (jam && !still) || this.flash || this.popups.length || (showGuide && !still)) this.requestFrame();
    };
}
