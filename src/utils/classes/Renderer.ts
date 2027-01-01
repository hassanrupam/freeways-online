import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, Obstacle } from "@/types/dataTypes";
import { Mouth } from "../mouths";
import { circlePoints, ROUNDABOUT_RADIUS } from "../roundaboutShape";
import { Road } from "./Road";
import { Car } from "./TrafficSimulation";

const { CANVAS, ROAD, TRAFFIC, NEON, VERGE } = GAME_PREFERENCE;

const OBSTACLE_LOOK = {
    lake: { fill: "#11598f", edge: "#5cc4f5" },
    park: { fill: "#1c6b43", edge: "#52cf8b" },
    block: { fill: "#352a5c", edge: "#a493e8" },
};

/** Which column of the map a board is in, so colours can run on from one level to the next. */
export type MapPlace = { column: number; columns: number };
const WHOLE_BOARD: MapPlace = { column: 0, columns: 1 };

/** Room between the arrows on a one-way ramp. */
const ARROW_GAP = 90;
const WARNING = "#fb3b6c";

/** A destination on a highway's sign. */
export type SignLine = { color: string; weight: number; isLinked: boolean };

type RoadLook = {
    opacity?: number;
    map?: MapPlace;
    /** The lines cars take, which round off the corners of junctions. */
    turns?: Coordinate[][];
    highways?: Set<Road>;
    /** Where roads meet, so their markings stop there. */
    junctions?: Coordinate[];
};

/** Markings keep this far from the middle of a junction. */
const JUNCTION_GAP = 34;
/** From the edge of a highway to the line along its shoulder, and how thick that line is. */
const SHOULDER = 6;
const SHOULDER_LINE = 1.8;

/** How wide a road is paved. */
export const getPavedWidth = (road: Road, isHighway: boolean) => {
    if (road.kind === "ramp") return ROAD.RAMP_WIDTH;
    if (road.centre) return ROAD.WIDTH;
    return isHighway ? ROAD.HIGHWAY_WIDTH : ROAD.LOCAL_WIDTH;
};

/** Below this width, in pixels, the fine grid would only add noise. */
const FINE_GRID_WIDTH = 640;

/** Keeps scenery identical between repaints and between devices. */
const seededRandom = (seed: number) => () => {
    seed = (seed * 16807 + 11) % 2147483647;
    return seed / 2147483647;
};

export class Renderer {
    constructor(private ctx: CanvasRenderingContext2D) {}

    /**
     * Maps the world onto the canvas. Tall canvases get the board turned on its
     * side so phones in portrait still use the full screen.
     */
    applyWorldTransform() {
        const { width, height } = this.ctx.canvas;
        if (height > width) {
            this.ctx.setTransform(0, height / WORLD.WIDTH, width / WORLD.HEIGHT, 0, 0, 0);
        } else {
            this.ctx.setTransform(width / WORLD.WIDTH, 0, 0, height / WORLD.HEIGHT, 0, 0);
        }
    }

    drawGround() {
        const { ctx } = this;
        ctx.fillStyle = CANVAS.VERGE;
        ctx.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);
        // Roads keep half their width inside the line, so they stop where the ground changes.
        const inset = VERGE - ROAD.HIGHWAY_WIDTH / 2;
        ctx.fillStyle = CANVAS.GROUND;
        ctx.beginPath();
        ctx.roundRect(inset, inset, WORLD.WIDTH - inset * 2, WORLD.HEIGHT - inset * 2, 28);
        ctx.fill();

        const grid = (step: number, color: string, width: number) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            for (let x = step; x < WORLD.WIDTH; x += step) {
                ctx.moveTo(x, 0);
                ctx.lineTo(x, WORLD.HEIGHT);
            }
            for (let y = step; y < WORLD.HEIGHT; y += step) {
                ctx.moveTo(0, y);
                ctx.lineTo(WORLD.WIDTH, y);
            }
            ctx.stroke();
        };
        if (Math.max(ctx.canvas.width, ctx.canvas.height) < FINE_GRID_WIDTH) return;
        grid(CANVAS.GRID_STEP / 4, CANVAS.GRID_FINE, 1);
        grid(CANVAS.GRID_STEP, CANVAS.GRID, 1.5);
    }

    private createNeon({ column, columns }: MapPlace = WHOLE_BOARD) {
        const neon = this.ctx.createLinearGradient(-column * WORLD.WIDTH, 0, (columns - column) * WORLD.WIDTH, 0);
        neon.addColorStop(0, NEON.FROM);
        neon.addColorStop(0.5, NEON.MID);
        neon.addColorStop(1, NEON.TO);
        return neon;
    }

    /**
     * Drawn in passes, not road by road, so crossings merge into real junctions.
     */
    drawRoads(roads: Road[], { opacity = 1, map = WHOLE_BOARD, turns = [], highways = new Set(), junctions = [] }: RoadLook = {}) {
        const { ctx } = this;
        const visible = roads.filter((road) => road.points.length > 1);
        if (!visible.length) return;

        const neon = this.createNeon(map);
        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        const busy = visible.filter((road) => highways.has(road) && road.kind === "road");
        const quiet = visible.filter((road) => !busy.includes(road));
        const shapes = new Map(visible.map((road) => [road, this.getPaving(road, busy)]));
        const strokeAll = (some: Road[], extra: number) => some.forEach((road) => {
            ctx.lineWidth = getPavedWidth(road, highways.has(road)) + extra;
            this.trace(shapes.get(road)!);
            ctx.stroke();
        });
        const pass = (style: string | CanvasGradient, extra: number, alpha = 1) => {
            ctx.strokeStyle = style;
            ctx.globalAlpha = alpha * opacity;
            strokeAll(visible, extra);
            if (alpha < 1) return;
            // One lane, as wide as its half of a local road.
            ctx.lineWidth = ROAD.LOCAL_WIDTH - ROAD.WIDTH / 2 + extra;
            turns.forEach((turn) => {
                this.trace(turn);
                ctx.stroke();
            });
        };
        pass(neon, 26, 0.07);
        pass(neon, 14, 0.12);
        pass(neon, 0);
        pass(ROAD.COLOR, -ROAD.EDGE * 2);
        if (busy.length) {
            // Paving everything once more opens the shoulder wherever another road joins.
            ctx.strokeStyle = ROAD.MARKING.SHOULDER;
            strokeAll(busy, -SHOULDER * 2);
            ctx.strokeStyle = ROAD.COLOR;
            strokeAll(busy, -(SHOULDER + SHOULDER_LINE) * 2);
            strokeAll(quiet, -ROAD.EDGE * 2);
            ctx.lineWidth = ROAD.LOCAL_WIDTH - ROAD.WIDTH / 2 - ROAD.EDGE * 2;
            turns.forEach((turn) => {
                this.trace(turn);
                ctx.stroke();
            });
        }

        // Slivers of edge line can be left between the turns in the middle of a junction.
        ctx.globalAlpha = opacity;
        ctx.fillStyle = ROAD.COLOR;
        junctions.forEach(({ x, y }) => {
            ctx.beginPath();
            ctx.arc(x, y, ROAD.LOCAL_WIDTH / 2 - ROAD.EDGE, 0, Math.PI * 2);
            ctx.fill();
        });

        ctx.globalAlpha = 0.75 * opacity;
        busy.forEach((road) => this.drawMedian(road.getPath(), junctions));
        quiet.filter(({ kind }) => kind === "road").forEach((road) => this.drawMarkings(road.getPath(), junctions));
        visible.filter(({ kind }) => kind === "ramp").forEach((road) => this.drawArrows(road));
        ctx.globalAlpha = opacity;
        visible.forEach((road) => road.centre && this.drawRing(road.centre));
        ctx.restore();
    }

    /** A highway stops a little short of a narrower road, or its round end would stick out on the far side. */
    private getPaving(road: Road, highways: Road[]): Coordinate[] {
        const length = road.getLength();
        const excess = (ROAD.HIGHWAY_WIDTH - ROAD.LOCAL_WIDTH) / 2;
        if (!highways.includes(road) || length < excess * 4) return road.getPath();
        const goesOn = (end: Coordinate) => highways.some((other) => other !== road
            && [other.points[0], other.getLastPoint()].some((point) => Math.hypot(point.x - end.x, point.y - end.y) < 3));
        return road.getStretch(goesOn(road.points[0]) ? 0 : excess, goesOn(road.getLastPoint()) ? length : length - excess);
    }

    /** Two solid lines between the directions of a highway. */
    private drawMedian(path: Coordinate[], junctions: Coordinate[] = []) {
        const { ctx } = this;
        ctx.save();
        ctx.lineCap = "butt";
        this.trace(path, junctions);
        ctx.strokeStyle = ROAD.MARKING.COLOR;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = ROAD.COLOR;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
    }

    private drawMarkings(path: Coordinate[], junctions: Coordinate[] = []) {
        const { ctx } = this;
        ctx.save();
        ctx.lineCap = "butt";
        ctx.setLineDash([ROAD.MARKING.LENGTH, ROAD.MARKING.GAP]);
        ctx.strokeStyle = ROAD.MARKING.COLOR;
        ctx.lineWidth = ROAD.MARKING.WIDTH;
        this.trace(path, junctions);
        ctx.stroke();
        ctx.restore();
    }

    /** Which way a ramp may be driven. */
    private drawArrows(road: Road) {
        const { ctx } = this;
        const length = road.getLength();
        const count = Math.max(1, Math.round(length / ARROW_GAP));
        ctx.strokeStyle = ROAD.MARKING.COLOR;
        ctx.lineWidth = 3;
        for (let i = 0; i < count; i++) {
            const distance = ((i + 0.5) / count) * length;
            const { x, y } = road.getPointAt(distance);
            const heading = road.getHeading(distance);
            this.drawChevron(x, y, Math.atan2(heading.y, heading.x), 6);
        }
    }

    private drawChevron(x: number, y: number, angle: number, size: number) {
        const { ctx } = this;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(-size, -size * 0.9);
        ctx.lineTo(size * 0.8, 0);
        ctx.lineTo(-size, size * 0.9);
        ctx.stroke();
        ctx.restore();
    }

    /** The lifted stretch of a road, with its shadow on whatever is below. */
    drawFlyover(road: Road, from: number, to: number, isHighway: boolean, map: MapPlace = WHOLE_BOARD) {
        const { ctx } = this;
        const deck = road.getStretch(from, to);
        const width = getPavedWidth(road, isHighway);
        const hasMedian = isHighway && road.kind === "road";
        const stroke = (style: string | CanvasGradient, lineWidth: number) => {
            ctx.strokeStyle = style;
            ctx.lineWidth = lineWidth;
            this.trace(deck);
            ctx.stroke();
        };
        ctx.save();
        ctx.lineCap = "butt";
        ctx.lineJoin = "round";
        ctx.save();
        ctx.translate(5, 9);
        stroke("rgba(5, 2, 14, 0.5)", width + 12);
        ctx.restore();
        stroke("#f5f0ff", width + 8);
        stroke(this.createNeon(map), width + 3);
        stroke("#2b2342", width - ROAD.EDGE);
        if (hasMedian) {
            stroke(ROAD.MARKING.SHOULDER, width - SHOULDER * 2);
            stroke("#2b2342", width - (SHOULDER + SHOULDER_LINE) * 2);
        }
        ctx.globalAlpha = 0.75;
        if (hasMedian) this.drawMedian(deck);
        else if (road.kind === "road") this.drawMarkings(deck);
        ctx.restore();
    }

    /** The island and arrows of a roundabout, over the markings of the roads that reach it. */
    private drawRing(centre: Coordinate) {
        const { ctx } = this;
        const inner = ROUNDABOUT_RADIUS - ROAD.WIDTH / 2;
        ctx.strokeStyle = ROAD.COLOR;
        ctx.lineWidth = ROAD.WIDTH - ROAD.EDGE * 2;
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, ROUNDABOUT_RADIUS, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(centre.x, centre.y, inner + ROAD.EDGE / 2, 0, Math.PI * 2);
        ctx.fillStyle = "#1c6b43";
        ctx.fill();
        ctx.strokeStyle = ROAD.MARKING.COLOR;
        ctx.lineWidth = ROAD.EDGE;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, inner * 0.42, 0, Math.PI * 2);
        ctx.fillStyle = "#52cf8b";
        ctx.fill();

        const ring = circlePoints(centre);
        ctx.strokeStyle = ROAD.MARKING.COLOR;
        ctx.lineWidth = 3.5;
        for (let i = 3; i < ring.length; i += 6) {
            const { x, y } = ring[i];
            this.drawChevron(x, y, Math.atan2(ring[i + 1].y - ring[i - 1].y, ring[i + 1].x - ring[i - 1].x), 6);
        }
    }

    drawRoundaboutGhost(centre: Coordinate, fits: boolean) {
        const { ctx } = this;
        if (fits) return this.drawRoads([new Road(circlePoints(centre))], { opacity: 0.75 });
        ctx.save();
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, ROUNDABOUT_RADIUS + ROAD.WIDTH / 2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(251, 59, 108, 0.3)";
        ctx.fill();
        ctx.strokeStyle = "#ff6d92";
        ctx.lineWidth = 4;
        ctx.setLineDash([14, 10]);
        ctx.stroke();
        ctx.restore();
    }

    /** Shows the width of the road a press would start, brighter where it would connect. */
    drawBrush({ x, y }: Coordinate, radius: number, connects: boolean) {
        const { ctx } = this;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = connects ? "rgba(253, 230, 138, 0.4)" : "rgba(245, 240, 255, 0.16)";
        ctx.fill();
        ctx.strokeStyle = connects ? ROAD.MARKING.COLOR : "rgba(245, 240, 255, 0.85)";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
    }

    /** A crossing the flyover tool can use, or the flyover about to be changed. */
    drawTarget({ x, y }: Coordinate, state: "hint" | "add" | "remove" | "blocked") {
        const { ctx } = this;
        const isRed = state === "blocked" || state === "remove";
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, state === "hint" ? 30 : 38, 0, Math.PI * 2);
        ctx.fillStyle = isRed ? "rgba(251, 59, 108, 0.25)" : "rgba(253, 230, 138, 0.25)";
        ctx.fill();
        ctx.strokeStyle = isRed ? "#ff6d92" : ROAD.MARKING.COLOR;
        ctx.lineWidth = state === "add" || state === "remove" ? 5 : 3;
        if (state === "hint" || state === "blocked") ctx.setLineDash([10, 8]);
        ctx.stroke();
        ctx.restore();
    }

    /** A highway on the map, where a sign would be too small to read. */
    drawMarker({ edge, inward }: Mouth, color: string) {
        const { ctx } = this;
        ctx.beginPath();
        ctx.arc(edge.x + inward.x * 34, edge.y + inward.y * 34, 24, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = CANVAS.BACKGROUND;
        ctx.lineWidth = 6;
        ctx.stroke();
    }

    /**
     * The road sign next to a highway: its letter, and a dot for everywhere its
     * cars want to go. Bigger dots mean more cars, filled ones can be reached.
     */
    drawSign({ edge, head, inward }: Mouth, letter: string, color: string, lines: SignLine[], isHighway: boolean) {
        const { ctx } = this;
        const isDone = lines.every(({ isLinked }) => isLinked);
        const across = (isHighway ? ROAD.HIGHWAY_WIDTH : ROAD.LOCAL_WIDTH) / 2 + 3;
        ctx.save();
        // A band in the highway's colour where it enters the board.
        ctx.strokeStyle = color;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(edge.x + inward.x * 4 - inward.y * across, edge.y + inward.y * 4 + inward.x * across);
        ctx.lineTo(edge.x + inward.x * 4 + inward.y * across, edge.y + inward.y * 4 - inward.x * across);
        ctx.stroke();
        if (!isDone) {
            ctx.lineWidth = 5;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            [6, 24].forEach((ahead) => this.drawChevron(head.x + inward.x * ahead, head.y + inward.y * ahead, Math.atan2(inward.y, inward.x), 9));
        }

        const columns = Math.max(1, Math.ceil(lines.length / 2));
        const width = 44 + columns * 18;
        const height = 40;
        const isUpright = inward.x === 0;
        const spot = isUpright
            ? { x: edge.x + across + 12 + width < WORLD.WIDTH ? edge.x + across + 12 : edge.x - across - 12 - width, y: inward.y > 0 ? 12 : WORLD.HEIGHT - 12 - height }
            : { x: inward.x > 0 ? 10 : WORLD.WIDTH - 10 - width, y: edge.y - across - 12 - height > 0 ? edge.y - across - 12 - height : edge.y + across + 12 };
        ctx.beginPath();
        ctx.roundRect(spot.x, spot.y, width, height, 10);
        ctx.fillStyle = CANVAS.BACKGROUND;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(spot.x + 21, spot.y + height / 2, 14, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        this.writeText(letter, { x: spot.x + 21, y: spot.y + height / 2 }, 21, CANVAS.BACKGROUND);

        const heaviest = Math.max(...lines.map(({ weight }) => weight));
        lines.forEach((line, i) => {
            const isPair = lines.length > 1;
            const x = spot.x + 50 + Math.floor(i / 2) * 18;
            const y = spot.y + (isPair ? 11.5 + (i % 2) * 17 : height / 2);
            const radius = 4 + 3.6 * Math.sqrt(line.weight / heaviest);
            ctx.beginPath();
            ctx.arc(x, y, line.isLinked ? radius : radius - 1.2, 0, Math.PI * 2);
            ctx.fillStyle = line.color;
            ctx.strokeStyle = line.color;
            ctx.lineWidth = 2.4;
            if (line.isLinked) ctx.fill();
            else ctx.stroke();
        });
        ctx.restore();
    }

    /** Upright on screen, also when the board is turned on its side. */
    private writeText(text: string, { x, y }: Coordinate, size: number, color: string) {
        const { ctx } = this;
        const matrix = ctx.getTransform();
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const unit = Math.max(ctx.canvas.width, ctx.canvas.height) / WORLD.WIDTH;
        ctx.font = `700 ${size * unit}px barlow, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = color;
        ctx.fillText(text, matrix.a * x + matrix.c * y, matrix.b * x + matrix.d * y + size * unit * 0.35);
        ctx.restore();
    }

    drawObstacle({ x, y, width, height, kind }: Obstacle) {
        const { ctx } = this;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, width, height, kind === "lake" ? Math.min(width, height) * 0.36 : 14);
        const look = OBSTACLE_LOOK[kind];
        ctx.fillStyle = look.fill;
        ctx.fill();
        ctx.strokeStyle = look.edge;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.clip();
        if (kind === "lake") this.drawWaves(x, y, width, height);
        else if (kind === "park") this.drawTrees(x, y, width, height);
        else this.drawBuildings(x, y, width, height);
        ctx.restore();
    }

    private drawWaves(x: number, y: number, width: number, height: number) {
        const { ctx } = this;
        ctx.strokeStyle = "rgba(186, 230, 253, 0.5)";
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        for (let row = 0, top = y + 30; top < y + height - 14; row++, top += 34) {
            for (let left = x + 26 + (row % 2) * 44; left < x + width - 40; left += 88) {
                ctx.beginPath();
                ctx.moveTo(left, top);
                ctx.quadraticCurveTo(left + 9, top - 9, left + 18, top);
                ctx.quadraticCurveTo(left + 27, top + 9, left + 36, top);
                ctx.stroke();
            }
        }
    }

    private drawTrees(x: number, y: number, width: number, height: number) {
        const { ctx } = this;
        const random = seededRandom(x * 31 + y);
        for (let top = y + 24; top < y + height - 8; top += 40) {
            for (let left = x + 24; left < x + width - 8; left += 40) {
                const radius = 11 + random() * 7;
                const cx = left + (random() - 0.5) * 12;
                const cy = top + (random() - 0.5) * 12;
                ctx.fillStyle = "#2a9560";
                ctx.beginPath();
                ctx.arc(cx, cy, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "rgba(134, 239, 172, 0.6)";
                ctx.beginPath();
                ctx.arc(cx - radius * 0.25, cy - radius * 0.25, radius * 0.5, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    private drawBuildings(x: number, y: number, width: number, height: number) {
        const { ctx } = this;
        const random = seededRandom(x * 17 + y);
        const columns = Math.max(1, Math.round(width / 84));
        const rows = Math.max(1, Math.round(height / 84));
        const gap = 10;
        const w = (width - gap * (columns + 1)) / columns;
        const h = (height - gap * (rows + 1)) / rows;
        for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
                const left = x + gap + column * (w + gap);
                const top = y + gap + row * (h + gap);
                ctx.fillStyle = "#57479a";
                ctx.beginPath();
                ctx.roundRect(left, top, w, h, 6);
                ctx.fill();
                for (let wy = top + 11; wy < top + h - 11; wy += 15) {
                    for (let wx = left + 11; wx < left + w - 11; wx += 15) {
                        const lit = random();
                        ctx.fillStyle = lit > 0.62 ? "rgba(253, 230, 138, 0.85)" : lit > 0.5 ? "rgba(244, 114, 182, 0.7)" : "rgba(12, 7, 24, 0.5)";
                        ctx.fillRect(wx, wy, 7, 7);
                    }
                }
            }
        }
    }

    /** Outline shown on whatever the road being drawn just ran into. */
    drawBlocked({ x, y, width, height, kind }: Obstacle, strength: number) {
        const { ctx } = this;
        ctx.save();
        ctx.globalAlpha = strength;
        ctx.beginPath();
        ctx.roundRect(x, y, width, height, kind === "lake" ? Math.min(width, height) * 0.36 : 14);
        ctx.fillStyle = "rgba(251, 59, 108, 0.22)";
        ctx.fill();
        ctx.strokeStyle = WARNING;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.restore();
    }

    /** Suggested route for the first level, with a dot travelling along it. */
    drawGuide(route: Road, seconds: number | null) {
        const { ctx } = this;
        ctx.save();
        ctx.strokeStyle = "rgba(245, 240, 255, 0.55)";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.setLineDash([2, 18]);
        this.trace(route.getPath());
        ctx.stroke();
        if (seconds !== null) {
            const path = route.getPath();
            const progress = Math.min(1, (seconds % 3.2) / 2.4);
            const eased = progress < 0.5 ? 2 * progress ** 2 : 1 - (-2 * progress + 2) ** 2 / 2;
            const { x, y } = path[Math.round(eased * (path.length - 1))];
            ctx.fillStyle = "rgba(245, 240, 255, 0.2)";
            ctx.beginPath();
            ctx.arc(x, y, 26, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#f5f0ff";
            ctx.beginPath();
            ctx.arc(x, y, 11, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    highlightRoad(road: Road, isHighway: boolean) {
        const { ctx } = this;
        ctx.save();
        ctx.strokeStyle = "rgba(251, 59, 108, 0.6)";
        ctx.lineWidth = getPavedWidth(road, isHighway);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        this.trace(road.getPath());
        ctx.stroke();
        ctx.restore();
    }

    /** Clicked bends, plus a warning line when the next stretch does not fit. */
    drawPlan(bends: Coordinate[], blockedAt: Coordinate | null) {
        const { ctx } = this;
        const last = bends[bends.length - 1];
        ctx.save();
        if (blockedAt) {
            ctx.strokeStyle = WARNING;
            ctx.lineWidth = 5;
            ctx.lineCap = "round";
            ctx.setLineDash([4, 14]);
            ctx.beginPath();
            ctx.moveTo(last.x, last.y);
            ctx.lineTo(blockedAt.x, blockedAt.y);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        bends.forEach((bend) => {
            ctx.beginPath();
            ctx.arc(bend.x, bend.y, bend === last ? 11 : 8, 0, Math.PI * 2);
            ctx.fillStyle = CANVAS.BACKGROUND;
            ctx.fill();
            ctx.strokeStyle = "#f5f0ff";
            ctx.lineWidth = 4;
            ctx.stroke();
        });
        ctx.restore();
    }

    /** Pulsing ring around the junction that holds everyone up. */
    drawJam({ x, y }: Coordinate, phase: number) {
        const { ctx } = this;
        ctx.save();
        ctx.strokeStyle = WARNING;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(x, y, 52, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1 - phase;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, 52 + phase * 36, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    /** Written in screen space: the portrait board is mirrored, text must not be. */
    drawPopup(text: string, { x, y }: Coordinate, age: number, color: string) {
        const { ctx } = this;
        const matrix = ctx.getTransform();
        const px = matrix.a * x + matrix.c * y;
        const py = matrix.b * x + matrix.d * y;
        const unit = Math.max(ctx.canvas.width, ctx.canvas.height) / WORLD.WIDTH;
        const size = Math.max(26 * unit, 15 * Math.min(2, window.devicePixelRatio || 1));
        const rise = 1 - (1 - age) ** 3;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = Math.min(1, (1 - age) * 2.5);
        ctx.font = `700 ${size}px barlow, sans-serif`;
        ctx.textAlign = "center";
        const half = ctx.measureText(text).width / 2 + 4;
        ctx.lineWidth = size * 0.22;
        ctx.strokeStyle = CANVAS.BACKGROUND;
        ctx.fillStyle = color;
        const tx = Math.max(half, Math.min(ctx.canvas.width - half, px));
        const ty = Math.max(size * 2.4, py) - (0.5 + rise) * size * 1.1;
        ctx.strokeText(text, tx, ty);
        ctx.fillText(text, tx, ty);
        ctx.restore();
    }

    drawCar({ x, y, angle, braking }: Car, color: string) {
        const { ctx } = this;
        const halfLength = TRAFFIC.LENGTH / 2;
        const halfWidth = TRAFFIC.WIDTH / 2;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);

        const beam = ctx.createLinearGradient(halfLength, 0, halfLength + 46, 0);
        beam.addColorStop(0, "rgba(254, 249, 195, 0.42)");
        beam.addColorStop(1, "rgba(254, 249, 195, 0)");
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(halfLength, -halfWidth + 1);
        ctx.lineTo(halfLength + 46, -halfWidth - 5);
        ctx.lineTo(halfLength + 46, halfWidth + 5);
        ctx.lineTo(halfLength, halfWidth - 1);
        ctx.fill();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(-halfLength, -halfWidth, TRAFFIC.LENGTH, TRAFFIC.WIDTH, 3.5);
        ctx.fill();
        ctx.fillStyle = "rgba(12, 7, 24, 0.7)";
        ctx.fillRect(-halfLength + 5, -halfWidth + 1.5, TRAFFIC.LENGTH - 11, TRAFFIC.WIDTH - 3);
        ctx.fillStyle = WARNING;
        const lamp = braking ? 4 : 2.5;
        ctx.fillRect(-halfLength - lamp / 2, -halfWidth + 0.5, lamp, 3);
        ctx.fillRect(-halfLength - lamp / 2, halfWidth - 3.5, lamp, 3);
        ctx.restore();
    }

    /** A car on the map is a few pixels long, so lights and windows would only cost time. */
    drawTinyCar({ x, y, angle }: Pick<Car, "x" | "y" | "angle">, color: string) {
        const { ctx } = this;
        const across = Math.cos(angle);
        const down = Math.sin(angle);
        const half = TRAFFIC.LENGTH / 2 + 2;
        ctx.strokeStyle = color;
        ctx.lineWidth = TRAFFIC.WIDTH + 2;
        ctx.beginPath();
        ctx.moveTo(x - across * half, y - down * half);
        ctx.lineTo(x + across * half, y + down * half);
        ctx.stroke();
    }

    /** Follows a line, except where it passes one of the `gaps`. */
    private trace(path: Coordinate[], gaps: Coordinate[] = []) {
        this.ctx.beginPath();
        let isOpen = false;
        path.forEach(({ x, y }) => {
            const isGap = gaps.some((gap) => (gap.x - x) ** 2 + (gap.y - y) ** 2 < JUNCTION_GAP ** 2);
            if (isOpen && !isGap) this.ctx.lineTo(x, y);
            else if (!isGap) this.ctx.moveTo(x, y);
            isOpen = !isGap;
        });
    }
}
