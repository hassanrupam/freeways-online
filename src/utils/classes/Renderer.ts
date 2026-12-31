import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, Obstacle, Side } from "@/types/dataTypes";
import { CollisionBox, getBoxRect } from "./CollisionBox";
import { circlePoints, ROUNDABOUT_RADIUS } from "../roundaboutShape";
import { Road } from "./Road";
import { Car } from "./TrafficSimulation";

const { CANVAS, ROAD, TRAFFIC, NEON } = GAME_PREFERENCE;

const OBSTACLE_LOOK = {
    lake: { fill: "#11598f", edge: "#5cc4f5" },
    park: { fill: "#1c6b43", edge: "#52cf8b" },
    block: { fill: "#352a5c", edge: "#a493e8" },
};

/** Which column of the map a board is in, so colours can run on from one level to the next. */
export type MapPlace = { column: number; columns: number };
const WHOLE_BOARD: MapPlace = { column: 0, columns: 1 };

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
        ctx.fillStyle = CANVAS.GROUND;
        ctx.fillRect(0, 0, WORLD.WIDTH, WORLD.HEIGHT);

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

    /** Drawn in passes, not road by road, so crossings merge into real junctions. */
    drawRoads(roads: Road[], opacity = 1, map: MapPlace = WHOLE_BOARD) {
        const { ctx } = this;
        const visible = roads.filter((road) => road.points.length > 1);
        if (!visible.length) return;

        const neon = ctx.createLinearGradient(-map.column * WORLD.WIDTH, 0, (map.columns - map.column) * WORLD.WIDTH, 0);
        neon.addColorStop(0, NEON.FROM);
        neon.addColorStop(0.5, NEON.MID);
        neon.addColorStop(1, NEON.TO);

        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        const pass = (style: string | CanvasGradient, width: number, alpha = 1) => {
            ctx.strokeStyle = style;
            ctx.lineWidth = width;
            ctx.globalAlpha = alpha * opacity;
            visible.forEach((road) => {
                this.trace(road.getPath());
                ctx.stroke();
            });
        };
        pass(neon, ROAD.WIDTH + 26, 0.07);
        pass(neon, ROAD.WIDTH + 14, 0.12);
        pass(neon, ROAD.WIDTH);
        pass(ROAD.COLOR, ROAD.WIDTH - ROAD.EDGE * 2);

        ctx.lineCap = "butt";
        ctx.setLineDash([ROAD.MARKING.LENGTH, ROAD.MARKING.GAP]);
        const rings = visible.filter((road) => road.centre);
        visible.splice(0, visible.length, ...visible.filter((road) => !road.centre));
        pass(ROAD.MARKING.COLOR, ROAD.MARKING.WIDTH, 0.75);
        ctx.setLineDash([]);
        ctx.globalAlpha = opacity;
        rings.forEach((ring) => this.drawRing(ring.centre!));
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
            const angle = Math.atan2(ring[i + 1].y - ring[i - 1].y, ring[i + 1].x - ring[i - 1].x);
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(angle);
            ctx.beginPath();
            ctx.moveTo(-6, -5.5);
            ctx.lineTo(5, 0);
            ctx.lineTo(-6, 5.5);
            ctx.stroke();
            ctx.restore();
        }
    }

    drawRoundaboutGhost(centre: Coordinate, fits: boolean) {
        const { ctx } = this;
        if (fits) return this.drawRoads([new Road(circlePoints(centre))], 0.75);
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
    drawBrush({ x, y }: Coordinate, connects: boolean) {
        const { ctx } = this;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, ROAD.WIDTH / 2, 0, Math.PI * 2);
        ctx.fillStyle = connects ? "rgba(253, 230, 138, 0.4)" : "rgba(245, 240, 255, 0.16)";
        ctx.fill();
        ctx.strokeStyle = connects ? ROAD.MARKING.COLOR : "rgba(245, 240, 255, 0.85)";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
    }

    drawBox(box: CollisionBox, linked: boolean, gate?: { side: Side; isExit: boolean }) {
        const { ctx } = this;
        const { left, top } = getBoxRect(box);
        const { size, color } = box;
        const inset = 4;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(left + inset, top + inset, size - inset * 2, size - inset * 2, 12);
        ctx.fillStyle = CANVAS.BACKGROUND;
        ctx.fill();
        ctx.fillStyle = color;
        ctx.globalAlpha = linked ? 0.32 : 0.12;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        if (linked) {
            ctx.shadowColor = color;
            ctx.shadowBlur = 26;
        }
        ctx.stroke();

        if (gate) {
            this.drawGateArrow(left + size / 2, top + size / 2, size, gate, color, linked);
            ctx.restore();
            return;
        }
        const core = size * 0.32;
        ctx.beginPath();
        ctx.roundRect(left + (size - core) / 2, top + (size - core) / 2, core, core, core * 0.28);
        ctx.fillStyle = color;
        ctx.globalAlpha = linked ? 1 : 0.55;
        ctx.fill();
        ctx.restore();
    }

    /** Two chevrons: into the board at the entrance, out of it at the exit. */
    private drawGateArrow(x: number, y: number, size: number, { side, isExit }: { side: Side; isExit: boolean }, color: string, linked: boolean) {
        const { ctx } = this;
        const outward = { right: 0, bottom: Math.PI / 2, left: Math.PI, top: -Math.PI / 2 }[side];
        ctx.shadowBlur = 0;
        ctx.translate(x, y);
        ctx.rotate(isExit ? outward : outward + Math.PI);
        ctx.strokeStyle = color;
        ctx.lineWidth = size * 0.085;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        [-0.16, 0.08].forEach((offset, i) => {
            ctx.globalAlpha = (linked ? 1 : 0.75) * (i ? 1 : 0.5);
            ctx.beginPath();
            ctx.moveTo(size * offset, -size * 0.17);
            ctx.lineTo(size * (offset + 0.16), 0);
            ctx.lineTo(size * offset, size * 0.17);
            ctx.stroke();
        });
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
        ctx.strokeStyle = "#fb3b6c";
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

    highlightRoad(road: Road) {
        const { ctx } = this;
        ctx.save();
        ctx.strokeStyle = "rgba(251, 59, 108, 0.6)";
        ctx.lineWidth = road.width;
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
            ctx.strokeStyle = "#fb3b6c";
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
        ctx.strokeStyle = "#fb3b6c";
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

    drawCar({ x, y, angle, id, braking }: Car) {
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

        ctx.fillStyle = TRAFFIC.COLORS[id % TRAFFIC.COLORS.length];
        ctx.beginPath();
        ctx.roundRect(-halfLength, -halfWidth, TRAFFIC.LENGTH, TRAFFIC.WIDTH, 3.5);
        ctx.fill();
        ctx.fillStyle = "rgba(12, 7, 24, 0.7)";
        ctx.fillRect(-halfLength + 5, -halfWidth + 1.5, TRAFFIC.LENGTH - 11, TRAFFIC.WIDTH - 3);
        ctx.fillStyle = "#fb3b6c";
        const lamp = braking ? 4 : 2.5;
        ctx.fillRect(-halfLength - lamp / 2, -halfWidth + 0.5, lamp, 3);
        ctx.fillRect(-halfLength - lamp / 2, halfWidth - 3.5, lamp, 3);
        ctx.restore();
    }

    /** A car on the map is a few pixels long, so lights and windows would only cost time. */
    drawTinyCar({ x, y, angle, id }: Car) {
        const { ctx } = this;
        const across = Math.cos(angle);
        const down = Math.sin(angle);
        const half = TRAFFIC.LENGTH / 2 + 2;
        ctx.strokeStyle = TRAFFIC.COLORS[id % TRAFFIC.COLORS.length];
        ctx.lineWidth = TRAFFIC.WIDTH + 2;
        ctx.beginPath();
        ctx.moveTo(x - across * half, y - down * half);
        ctx.lineTo(x + across * half, y + down * half);
        ctx.stroke();
    }

    private trace(path: Coordinate[]) {
        this.ctx.beginPath();
        path.forEach(({ x, y }, i) => (i === 0 ? this.ctx.moveTo(x, y) : this.ctx.lineTo(x, y)));
    }
}
