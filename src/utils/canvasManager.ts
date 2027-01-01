import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, CoordinateGroup, Level, LevelTargets, Obstacle, RunResult } from "@/types/dataTypes";
import { distanceToRect, isInsideRect, Rect } from "./classes/CollisionBox";
import { IntersectionDetector } from "./classes/IntersectionDetector";
import { MapPlace, Renderer } from "./classes/Renderer";
import { Road } from "./classes/Road";
import { Delivery, TIME_STEP, TrafficSimulation } from "./classes/TrafficSimulation";
import { traceLane } from "./lanes";
import { Seams } from "./mapSeams";
import { MapTraffic } from "./mapTraffic";
import { getMouth, getMouthRoad, isAtHead, isAtMouth, isInVerge, Mouth } from "./mouths";
import { analyseNetwork, Crossing, Flyover, RoadNetwork } from "./network";
import { getBlockedRect } from "./pathfinding";
import { flyoverPoints } from "./roadKinds";
import { followHand, Land, planTrail, shapeRoad } from "./roadShaping";
import { addRoundabout, getRoundaboutDoor, removeRoundabout } from "./roundabout";
import { ROUNDABOUT_RADIUS } from "./roundaboutShape";
import { isAllowed, isRunOver, loadRoads, POINTS, RUN_SECONDS, scoreRun } from "./scoring";

const MAX_PIXEL_RATIO = 2;
/** Long pointer jumps are walked in steps so they cannot skip over an obstacle. */
const DRAW_STEP = 20;
/** With assist on, the road trails the pointer by this much, which irons out a shaky hand. */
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

const { ROAD, VERGE } = GAME_PREFERENCE;

/** Room a roundabout takes up, from its centre to the outer edge. */
const RING_SIZE = ROUNDABOUT_RADIUS + GAME_PREFERENCE.ROAD.WIDTH / 2;
/** A roundabout placed this close to a junction moves onto it. */
const RING_SNAP = 60;
/** Roads that come this close to a roundabout connect to it. */
const RING_REACH = RING_SIZE + 18;

/** Clicking this close to a crossing puts a flyover there. */
const FLYOVER_SNAP = 80;

export type BoardTool = "road" | "ramp" | "roundabout" | "flyover" | "erase";

const MAP_FRAME_MS = 28;
/** At most this many boards of the map are drawn in one frame; on bigger maps they take turns. */
const MAP_BOARDS_PER_FRAME = 13;
/** Every board on the map sees the same frames, so they can agree on whose turn it is. */
const mapTurns = { boards: 0, frame: 0, time: 0 };

const getAsphalt = (roads: Road[]) => roads.reduce((sum, road) => sum + road.getCost(), 0);

/** `open` is a finished level with everyday traffic; any edit returns it to `build`. */
export type BoardPhase = "build" | "running" | "open";

export type BoardStatus = {
    phase: BoardPhase;
    roads: number;
    /** Pairs of highways with traffic between them, one way or both. */
    routes: number;
    /** Those that can be driven. */
    linked: number;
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

export type BoardNotice = "blocked" | "out-of-asphalt" | "no-room" | "no-crossing" | "no-flyover-room" | "flyover-gone" | "assist-on" | "assist-off";

type Options = {
    targets?: LevelTargets;
    /** Shows everyday traffic straight away if the network is still complete. */
    finished?: boolean;
    showGuide?: boolean;
    /** Straightens drawn roads and rounds their bends. On unless the player turned it off. */
    assist?: boolean;
    onRoadsChange?: (roads: CoordinateGroup[]) => void;
    /** Set for a miniature on the map, where finished roads run straight into the next level. */
    map?: MapPlace & { trafficDelay: number | null; seams?: Seams; /** Which level of the map this is, and the traffic they all share. */ board: number; traffic?: MapTraffic };
    onStatusChange?: (status: BoardStatus) => void;
    /** Null once the last notice no longer applies. */
    onNotice?: (notice: BoardNotice | null) => void;
    onFinish?: (result: RunResult, roads: CoordinateGroup[]) => void;
};

/**
 * Owns one board. Scenery and roads are painted once onto one offscreen layer
 * and terminals onto another; each frame only adds what moves between the two.
 */
export class CanvasManager {
    private ctx: CanvasRenderingContext2D;
    private ground = document.createElement("canvas");
    /** Flyovers, painted over the cars that pass below them. */
    private decks = document.createElement("canvas");
    private overlay = document.createElement("canvas");
    private renderer: Renderer;
    private roads: Road[];
    private mouths: Mouth[];
    private blocked: { obstacle: Obstacle; rect: Rect }[];
    private targets: LevelTargets;
    private network!: RoadNetwork;
    private assist: boolean;
    private history: Road[][] = [];
    private phase: BoardPhase = "build";
    private simulation: TrafficSimulation | null = null;
    private currentRoad: Road | null = null;
    private startMouth: Mouth | null = null;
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
    /** Crossing or flyover under the pointer while the flyover tool is out. */
    private target: { crossing?: Crossing; flyover?: Flyover; fits: boolean } | null = null;
    private startRing: Road | null = null;
    private hoveredRoad: Road | null = null;
    private flash: { obstacle: Obstacle; at: number } | null = null;
    private popups: (Delivery & { at: number })[] = [];
    private joinsNeighbours: boolean;
    private trafficTimer?: ReturnType<typeof setTimeout>;
    private lastFrame = 0;
    private lag = 0;
    private readonly mapTurn = mapTurns.boards++;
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
        this.assist = options.assist ?? true;
        this.mouths = level.terminals.map(getMouth);
        this.blocked = level.obstacles.map((obstacle) => ({ obstacle, rect: getBlockedRect(obstacle) }));
        this.roads = loadRoads(roads, level);
        if (options.showGuide) this.guide = this.planGuide();
        this.network = analyseNetwork(this.roads, this.mouths, this.level.trips);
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
        if (this.options.map && this.simulation) this.options.map.traffic?.leave(this.options.map.board, this.simulation);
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
        if (this.tool === "flyover") return this.aimFlyover(point);
        if (this.plan) return this.placeBend(point);

        this.startMouth = this.findMouth(point);
        this.startRing = this.startMouth ? null : this.findRing(point);
        const start = this.getStart(point) ?? this.findJoin(point) ?? this.toLand(point);
        if (!this.startMouth && !this.startRing) {
            const obstacle = this.findObstacle(start, start);
            if (obstacle) return this.reportBlocked(obstacle);
        }
        this.pressedAt = { x: clientX, y: clientY };
        this.pointer = point;
        this.currentRoad = new Road([start], this.drawnKind);
    }

    public draw(clientX: number, clientY: number) {
        const pointer = this.toWorld(clientX, clientY);
        this.hover = this.phase === "running" ? null : pointer;
        if (this.tool === "roundabout" || this.tool === "flyover") {
            if (this.phase === "running") return;
            if (this.tool === "flyover") this.aimFlyover(pointer);
            else this.aimRoundabout(pointer);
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

        // Still leaving the highway or roundabout it starts from.
        const start = road.points.length === 1 && this.getStart(pointer);
        if (start) {
            road.moveLastPoint(start.x, start.y);
            if (this.startMouth ? isAtMouth(this.startMouth, pointer) : this.isInsideRing(pointer, this.startRing!)) return this.requestFrame();
        }
        const from = road.getLastPoint();
        const distance = Math.hypot(pointer.x - from.x, pointer.y - from.y);
        const leash = this.assist ? LEASH : 0;
        if (distance <= leash) return;
        const reach = (distance - leash) / distance;
        this.extendTo({ x: from.x + (pointer.x - from.x) * reach, y: from.y + (pointer.y - from.y) * reach });
    }

    /** Builds towards a point, stopping at highways and sliding along obstacles. */
    private extendTo(pointer: Coordinate) {
        const road = this.currentRoad!;
        const start = road.getLastPoint();
        const distance = Math.hypot(pointer.x - start.x, pointer.y - start.y);
        if (distance < ROAD.MIN_POINT_DISTANCE) return;

        const steps = Math.ceil(distance / DRAW_STEP);
        let built = this.getUsed();
        for (let i = 1; i <= steps; i++) {
            const previous = road.getLastPoint();
            const aimed = { x: start.x + (pointer.x - start.x) * (i / steps), y: start.y + (pointer.y - start.y) * (i / steps) };

            const mouth = this.mouths.find((other) => other !== this.startMouth && isAtMouth(other, aimed));
            if (mouth) {
                road.addPoint(mouth.head.x, mouth.head.y);
                this.finishDrawing();
                return;
            }
            const next = this.slideAround(this.toLand(aimed, this.startMouth));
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
            built += road.kind === "ramp" ? added * 0.6 : added;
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
        if (this.tool === "flyover") return this.placeFlyover();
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
        // Reaching a highway or roundabout has finished it already.
        this.finishDrawing();
    }

    private finishDrawing(entered: Road | null = null) {
        const road = this.currentRoad;
        if (!road) return;
        const startRing = this.startRing;
        this.currentRoad = null;
        this.startMouth = null;
        this.startRing = null;
        this.pressedAt = null;

        const end = road.getLastPoint();
        const mouth = entered ? null : this.findMouth(end);
        const ring = entered ?? (mouth ? null : this.findRing(end));
        if (road.points.length > 1 && !entered) {
            const target = mouth ? mouth.head : ring ? getRoundaboutDoor(ring.centre!, end) : this.findJoin(end);
            if (target && Math.hypot(target.x - end.x, target.y - end.y) > 1) road.addPoint(target.x, target.y);
        }
        if (road.getLength() < ROAD.WIDTH) {
            this.emitStatus();
            this.requestFrame();
            return;
        }
        const line = this.shape(road.points, this.getLand([startRing, ring]));
        const tidy = line && Road.fromTrail(line, this.drawnKind);
        const fits = tidy && getAsphalt(this.roads) + tidy.getCost() <= this.targets.budget;
        const built = fits ? tidy : Road.fromTrail(road.points, this.drawnKind);
        if (!isAllowed(built, this.level)) {
            this.options.onNotice?.(tidy ? "out-of-asphalt" : "blocked");
            this.emitStatus();
            this.requestFrame();
            return;
        }
        this.commit([...this.roads, built]);
    }

    private shape(points: Coordinate[], land: Land) {
        return this.assist ? shapeRoad(points, land) : followHand(points, land);
    }

    /** Only roads drawn from now on are affected. */
    public setAssist(assist: boolean) {
        if (assist === this.assist) return;
        this.assist = assist;
        this.options.onNotice?.(assist ? "assist-on" : "assist-off");
        this.updatePlan();
    }

    private get drawnKind() {
        return this.tool === "ramp" ? "ramp" : "road";
    }

    /** Where a road may run: around scenery and roundabouts it does not connect to. */
    private getLand(served: (Road | null)[]): Land {
        const margin = ROAD.WIDTH / 2;
        return {
            mouths: this.mouths,
            areas: [
                ...this.rings.map((ring) => {
                    // Even a road that connects to a roundabout has to stay off its island.
                    const { x, y } = ring.centre!;
                    const half = served.includes(ring) ? ROUNDABOUT_RADIUS / 2 : RING_SIZE + margin;
                    return { left: x - half, top: y - half, right: x + half, bottom: y + half };
                }),
                ...this.blocked.map(({ rect }) => rect),
            ],
        };
    }

    // ---- Laying a road out click by click ------------------------------------

    /** The spot a click would use: an end to connect to, or a bend lined up with the last one. */
    private aim(point: Coordinate): { point: Coordinate; ring: Road | null; connects: boolean; ends: boolean } {
        const plan = this.plan!;
        const previous = plan[plan.length - 1];
        const mouth = this.findMouth(point);
        if (mouth && mouth !== this.startMouth) return { point: mouth.head, ring: null, connects: true, ends: true };
        const ring = this.findRing(point);
        if (ring && (ring !== this.startRing || plan.length > 1)) {
            return { point: getRoundaboutDoor(ring.centre!, previous), ring, connects: true, ends: true };
        }
        const join = mouth || ring ? null : this.findJoin(point);
        if (join && Math.hypot(join.x - previous.x, join.y - previous.y) > FINISH_DISTANCE) return { point: join, ring: null, connects: false, ends: true };
        const snap = this.assist ? STRAIGHT_SNAP : 0;
        return {
            point: this.toLand({
                x: Math.abs(point.x - previous.x) < snap ? previous.x : point.x,
                y: Math.abs(point.y - previous.y) < snap ? previous.y : point.y,
            }),
            ring: null,
            connects: false,
            ends: plan.length > 1 && Math.hypot(point.x - previous.x, point.y - previous.y) < FINISH_DISTANCE,
        };
    }

    private planTo(corners: Coordinate[], ring: Road | null) {
        const land = this.getLand([this.startRing, ring]);
        const line = corners.slice();
        // Meet roundabouts where the road really comes from.
        const fitDoors = (trail: Coordinate[]) => {
            if (this.startRing) line[0] = getRoundaboutDoor(this.startRing.centre!, trail[1]);
            if (ring) line[line.length - 1] = getRoundaboutDoor(ring.centre!, trail[trail.length - 2]);
        };
        fitDoors(line);
        const firstTrail = planTrail(line, land);
        if (!firstTrail) return null;
        fitDoors(firstTrail);
        const trail = planTrail(line, land);
        const planned = trail && this.shape(trail, land);
        const road = planned && Road.fromTrail(planned, this.drawnKind);
        return road && isAllowed(road, this.level) ? road : null;
    }

    private updatePlan() {
        if (!this.plan) return;
        const target = this.pointer && this.aim(this.pointer);
        const isExtending = target && (target.connects || !this.isNearLastBend(this.pointer!));
        const corners = isExtending ? [...this.plan, target.point] : this.plan;
        this.planned = corners.length > 1 ? this.planTo(corners, target?.ring ?? null) : null;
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
        const { connects } = target;
        if (plan.length === 1 && !connects && (this.isNearLastBend(point) || (this.startMouth && isAtMouth(this.startMouth, point)) || (this.startRing && this.isInsideRing(point, this.startRing)))) return this.cancelDrawing();
        if (!target.ends) {
            const obstacle = this.findObstacle(target.point, target.point);
            if (obstacle) return this.reportBlocked(obstacle);
        }
        const corners = this.isNearLastBend(point) && !connects ? plan : [...plan, target.point];
        const road = this.planTo(corners, target.ring);
        if (!road) {
            const obstacle = this.findObstacle(plan[plan.length - 1], target.point);
            if (obstacle) this.reportBlocked(obstacle);
            else this.options.onNotice?.("blocked");
            return;
        }
        if (getAsphalt(this.roads) + road.getCost() > this.targets.budget) {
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
        this.startMouth = null;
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
        this.target = null;
        this.emitStatus();
        this.requestFrame();
    }

    /** The mouse left the board, or a finger was lifted. */
    public leave() {
        this.hover = null;
        this.ghost = null;
        this.target = null;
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

    /** Where a road that starts at a highway or roundabout leaves it. */
    private getStart(towards: Coordinate): Coordinate | null {
        if (this.startMouth) return this.startMouth.head;
        return this.startRing && getRoundaboutDoor(this.startRing.centre!, towards);
    }

    /** Shows a roundabout under the pointer, on the junction or road next to it if there is one. */
    private aimRoundabout(point: Coordinate) {
        const near = (spot: Coordinate) => Math.hypot(spot.x - point.x, spot.y - point.y);
        const [crossing] = this.network.junctions.filter((spot) => near(spot) <= RING_SNAP).sort((a, b) => near(a) - near(b));
        const options = [crossing, this.findJoin(point), point].filter((spot): spot is Coordinate => Boolean(spot));
        const centre = options.find((spot) => this.hasRoomForRing(spot));
        this.ghost = { centre: centre ?? options[0], fits: centre !== undefined };
        this.requestFrame();
    }

    private hasRoomForRing({ x, y }: Coordinate) {
        const room = RING_SIZE + GAME_PREFERENCE.OBSTACLE_CLEARANCE;
        const edge = VERGE + ROUNDABOUT_RADIUS;
        return x >= edge && y >= edge && x <= WORLD.WIDTH - edge && y <= WORLD.HEIGHT - edge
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

    // ---- Flyovers ------------------------------------------------------------

    /** Picks the crossing or flyover nearest to the pointer. */
    private aimFlyover(point: Coordinate) {
        const near = (spot: Coordinate) => Math.hypot(spot.x - point.x, spot.y - point.y);
        const options = [
            ...this.network.crossings.map((crossing) => ({ crossing, fits: crossing.fitsFlyover, gap: near(crossing) })),
            ...this.network.flyovers.map((flyover) => ({ flyover, fits: true, gap: near(flyover.marker.points[0]) })),
        ].filter(({ gap }) => gap <= FLYOVER_SNAP).sort((a, b) => a.gap - b.gap);
        this.target = options[0] ?? null;
        this.requestFrame();
    }

    /** Lifts one road over the other. On a flyover that is there already, the roads trade places. */
    private placeFlyover() {
        const { target } = this;
        if (this.phase === "running") return;
        if (!target?.fits) {
            this.options.onNotice?.(target ? "no-flyover-room" : "no-crossing");
            return;
        }
        this.target = null;
        if (target.flyover) {
            const { marker } = target.flyover;
            const [spot, step] = marker.points;
            const turned = new Road(flyoverPoints(spot, { x: -(step.y - spot.y) / 20, y: (step.x - spot.x) / 20 }));
            this.commit(this.roads.map((road) => (road === marker ? turned : road)));
            return;
        }
        const roads = [...this.roads, new Road(flyoverPoints(target.crossing!, target.crossing!.headings[0]))];
        if (getAsphalt(roads) > this.targets.budget) {
            this.options.onNotice?.("out-of-asphalt");
            return;
        }
        this.tool = "road";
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
        this.network = analyseNetwork(this.roads, this.mouths, this.level.trips);
        // A flyover goes when its crossing does, or when a junction takes its place.
        const lost = roads.filter((road) => road.kind === "flyover" && !this.network.flyovers.some(({ marker }) => marker === road));
        if (lost.length) {
            this.roads = roads.filter((road) => !lost.includes(road));
        }
        this.options.onNotice?.(lost.length ? "flyover-gone" : null);
        this.paintLayers();
        this.emitStatus();
        this.options.onRoadsChange?.(this.getRoadPoints());
    }

    private getRoadPoints(): CoordinateGroup[] {
        return this.roads.map((road) => road.points.map(({ x, y }) => ({ x, y })));
    }

    // ---- Traffic -----------------------------------------------------------

    private isComplete() {
        return this.network.isComplete;
    }

    /** Opens the finished network to a timed, scored rush of traffic. */
    public startRun() {
        if (this.phase === "running" || !this.isComplete()) return;
        this.setTool("road");
        this.jam = null;
        this.hover = null;
        this.simulation = new TrafficSimulation(this.network, this.level);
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
            terminals: this.mouths.length,
            roads: this.roads.filter((road) => road.isDrivable).length,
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
        this.simulation = new TrafficSimulation(this.network, this.level);
        for (let i = 0; i < WARM_UP_SECONDS / TIME_STEP; i++) this.simulation.step();
        const { traffic, board } = this.options.map ?? {};
        if (traffic) traffic.join(board!, this.simulation, this.mouths, this.level.terminals.map(({ color }) => color));
    }

    private advanceTraffic(now: number) {
        const simulation = this.simulation;
        if (!simulation) return;
        // On the map, cars drive from level to level, so all levels move as one.
        if (this.options.map?.traffic) return this.options.map.traffic.advance(now);
        // Capped so a background tab does not return to a burst of catching up.
        this.lag += Math.min(0.1, Math.max(0, (now - this.lastFrame) / 1000));
        while (this.lag >= TIME_STEP) {
            this.lag -= TIME_STEP;
            const arrivals = simulation.step();
            if (this.phase !== "running") {
                // Everyday traffic has no finish line, so a stuck board starts afresh.
                if (simulation.isGridlocked) this.simulation = new TrafficSimulation(this.network, this.level);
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
        return getAsphalt(this.roads) + (this.currentRoad?.getCost() ?? this.planned?.getCost() ?? 0);
    }

    private findMouth(point: Coordinate): Mouth | null {
        const near = (mouth: Mouth) => Math.hypot(point.x - mouth.head.x, point.y - mouth.head.y);
        return this.mouths.filter((mouth) => isAtMouth(mouth, point)).sort((a, b) => near(a) - near(b))[0] ?? null;
    }

    /** The nearest spot inside the verge. The way in from the highway a road starts at is fine too. */
    private toLand(point: Coordinate, mouth: Mouth | null = null): Coordinate {
        if (mouth && isAtMouth(mouth, point)) return point;
        return {
            x: Math.max(VERGE, Math.min(WORLD.WIDTH - VERGE, point.x)),
            y: Math.max(VERGE, Math.min(WORLD.HEIGHT - VERGE, point.y)),
        };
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
        const flyover = this.network.flyovers.find(({ marker }) => Math.hypot(marker.points[0].x - point.x, marker.points[0].y - point.y) < ROAD.WIDTH);
        if (flyover) return flyover.marker;
        const nearest = this.roads
            .filter((road) => road.isDrivable)
            .map((road) => ({ road, gap: road.getNearest(point).gap }))
            .sort((a, b) => a.gap - b.gap)[0];
        return nearest && nearest.gap <= ROAD.WIDTH * 0.7 ? nearest.road : null;
    }

    /** Where a road ending here should meet a road it is already touching. */
    private findJoin(point: Coordinate): Coordinate | null {
        const nearest = this.roads
            .filter((road) => road.isDrivable && !road.centre)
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
        return this.planTo([this.mouths[0].head, this.mouths[1].head], null);
    }

    private toWorld(clientX: number, clientY: number): Coordinate {
        const rect = this.canvas.getBoundingClientRect();
        const u = (clientX - rect.left) / rect.width;
        const v = (clientY - rect.top) / rect.height;
        const [x, y] = this.canvas.height > this.canvas.width ? [v, u] : [u, v];
        return { x: Math.max(0, Math.min(1, x)) * WORLD.WIDTH, y: Math.max(0, Math.min(1, y)) * WORLD.HEIGHT };
    }

    // ---- Output ------------------------------------------------------------

    private emitStatus() {
        const { onStatusChange } = this.options;
        if (!onStatusChange) return;
        const run = this.phase === "running" ? this.simulation : null;
        const status: BoardStatus = {
            phase: this.phase,
            roads: this.roads.filter((road) => road.isDrivable).length,
            ...this.countRoutes(),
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

    /** Counted per pair of highways: players think of a road between two places, not of two directions. */
    private countRoutes() {
        const pairs = new Map<string, boolean>();
        this.level.trips.forEach(({ from, to }, i) => {
            const pair = [Math.min(from, to), Math.max(from, to)].join("-");
            pairs.set(pair, (pairs.get(pair) ?? true) && this.network.linkedTrips[i]);
        });
        return { routes: pairs.size, linked: [...pairs.values()].filter(Boolean).length };
    }

    private resize() {
        const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
        const width = Math.round(this.canvas.clientWidth * ratio);
        const height = Math.round(this.canvas.clientHeight * ratio);
        if (!width || !height || (this.ground.width === width && this.ground.height === height)) return;
        [this.canvas, this.ground, this.decks, this.overlay].forEach((canvas) => {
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
        const seams = this.options.map?.seams;
        const entrances = this.mouths.map((mouth, i) => seams?.mouths[i] ? new Road(seams.mouths[i]!) : getMouthRoad(mouth));
        const links = seams?.links.map((line) => new Road(line)) ?? [];
        const isWide = seams?.wide ?? this.network.highways.mouths;
        const drivable = this.roads.filter((road) => road.isDrivable);
        ground.drawRoads([...links, ...entrances, ...drivable], {
            map: this.options.map,
            turns: this.getTurns(),
            highways: new Set([...this.network.highways.roads, ...entrances.filter((_, i) => isWide[i])]),
            junctions: this.network.junctions,
        });

        const clear = (canvas: HTMLCanvasElement) => {
            const context = canvas.getContext("2d")!;
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, canvas.width, canvas.height);
            const renderer = new Renderer(context);
            renderer.applyWorldTransform();
            return renderer;
        };
        const decks = clear(this.decks);
        this.network.flyovers.forEach(({ road, from, to }) => decks.drawFlyover(road, from, to, this.network.highways.roads.has(road), this.options.map));

        const overlay = clear(this.overlay);
        this.mouths.forEach((mouth, i) => {
            // On the map, finished roads simply run on into the next level.
            if (this.joinsNeighbours) return;
            const { color } = this.level.terminals[i];
            if (this.options.map) return overlay.drawMarker(mouth, color);
            overlay.drawSign(mouth, String.fromCharCode(65 + i), color, this.level.trips.flatMap((trip, t) => trip.from === i
                ? [{ color: this.level.terminals[trip.to].color, weight: trip.weight, isLinked: this.network.linkedTrips[t] }]
                : []), this.network.highways.mouths[i]);
        });

        // Paint now: resizing a canvas blanks it, and waiting a frame would flash.
        this.render(performance.now());
    }

    /** Whether the next road from here will carry its main traffic, because there is none yet. */
    private opensHighway(mouth: Mouth) {
        return this.network.highways.mouths[this.mouths.indexOf(mouth)]
            && !this.roads.some((road) => road.isDrivable && (isAtHead(mouth, road.points[0]) || isAtHead(mouth, road.getLastPoint())));
    }

    /** The lines cars take through junctions, so the asphalt there can be as wide as they need. */
    private getTurns(): Coordinate[][] {
        return this.level.trips.flatMap(({ from, to }, t) => {
            const route = this.network.linkedTrips[t] ? this.network.getRoute(from, to) : null;
            return route ? [traceLane(route, this.network.rings).filter((point) => !this.isRerouted(point))] : [];
        });
    }

    /** On the map, the last stretch of a highway can take another line than on the board. */
    private isRerouted(point: Coordinate) {
        const { mouths } = this.options.map?.seams ?? {};
        return Boolean(mouths?.some((line, i) => line && isInVerge(this.mouths[i], point)));
    }

    private requestFrame = () => {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(this.render);
    };

    private isMapTurn(now: number, columns: number) {
        if (now !== mapTurns.time) {
            mapTurns.time = now;
            mapTurns.frame++;
        }
        const rounds = Math.ceil(columns ** 2 / MAP_BOARDS_PER_FRAME);
        return mapTurns.frame % rounds === this.mapTurn % rounds && (now - this.lastFrame >= MAP_FRAME_MS || now < this.lastFrame);
    }

    private render = (now: number) => {
        // Many boards share the map, and small ones look just as good at half the rate.
        if (this.options.map && this.simulation && !this.isMapTurn(now, this.options.map.columns)) return this.requestFrame();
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
        const draft = this.currentRoad ?? this.planned;
        const highways = new Set(draft && this.startMouth && this.opensHighway(this.startMouth) ? [draft] : []);
        if (this.currentRoad) renderer.drawRoads([this.currentRoad], { highways });
        if (this.plan) {
            if (this.planned) renderer.drawRoads([this.planned], { opacity: 0.7, highways });
            renderer.drawPlan(this.plan, this.planned ? null : this.pointer);
        }
        if (this.ghost) renderer.drawRoundaboutGhost(this.ghost.centre, this.ghost.fits);
        else if (this.hover && (this.tool === "road" || this.tool === "ramp") && !this.currentRoad && !this.plan) {
            const mouth = this.findMouth(this.hover);
            const width = this.tool === "ramp" ? ROAD.RAMP_WIDTH : mouth && this.opensHighway(mouth) ? ROAD.HIGHWAY_WIDTH : ROAD.LOCAL_WIDTH;
            renderer.drawBrush(this.hover, width / 2, mouth !== null || this.findRing(this.hover) !== null || this.findJoin(this.hover) !== null);
        }
        if (this.hoveredRoad) {
            const { kind, points } = this.hoveredRoad;
            if (kind === "flyover") renderer.drawTarget(points[0], "remove");
            else renderer.highlightRoad(this.hoveredRoad, this.network.highways.roads.has(this.hoveredRoad));
        }
        if (this.target) renderer.drawTarget(this.target.crossing ?? this.target.flyover!.marker.points[0], this.target.fits ? "add" : "blocked");
        else if (this.tool === "flyover") this.network.crossings.forEach((spot) => renderer.drawTarget(spot, spot.fitsFlyover ? "hint" : "blocked"));
        // The preview shows the roads as they will be, without the traffic that is there now.
        const isHidden = (spot: Coordinate) => this.ghost !== null
            && Math.hypot(spot.x - this.ghost.centre.x, spot.y - this.ghost.centre.y) < RING_SIZE + 8;
        const drawCars = (isBelow: boolean) => this.simulation?.cars.forEach((car) => {
            if (car.offBoard || (car.deck < 0) !== isBelow || isHidden(car)) return;
            const { color } = this.level.terminals[car.to];
            if (this.options.map) renderer.drawTinyCar(car, car.tint ?? color);
            else renderer.drawCar(car, color);
        });
        drawCars(true);
        const { traffic, board } = this.options.map ?? {};
        traffic?.getTravellers(board!).forEach((car) => renderer.drawTinyCar(car, car.tint));
        if (this.network.flyovers.length) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(this.decks, 0, 0);
            renderer.applyWorldTransform();
        }
        drawCars(false);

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
            this.mouths[popup.to].head,
            Math.max(0, (now - popup.at) / POPUP_MS),
            this.level.terminals[popup.to].color,
        ));

        if (moving || (jam && !still) || this.flash || this.popups.length || (showGuide && !still)) this.requestFrame();
    };
}
