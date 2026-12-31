import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, Level, Obstacle } from "@/types/dataTypes";
import { getBoxRect, isInsideRect, Rect } from "./classes/CollisionBox";

const CELL = 20;
const COLUMNS = WORLD.WIDTH / CELL;
const ROWS = WORLD.HEIGHT / CELL;
const HALF_ROAD = GAME_PREFERENCE.ROAD.WIDTH / 2;

/** Area a road's centre line has to stay out of. */
export const getBlockedRect = ({ x, y, width, height }: Obstacle): Rect => {
    const margin = HALF_ROAD + GAME_PREFERENCE.OBSTACLE_CLEARANCE;
    return { left: x - margin, top: y - margin, right: x + width + margin, bottom: y + height + margin };
};

const centreOf = (cell: number): Coordinate => ({
    x: (cell % COLUMNS + 0.5) * CELL,
    y: (Math.floor(cell / COLUMNS) + 0.5) * CELL,
});

/** Shortest distances over a coarse grid, from one terminal to everywhere. */
const explore = (level: Level, from: number) => {
    const rects = level.terminals.map(getBoxRect);
    const blocked = level.obstacles.map(getBlockedRect);
    const cells = COLUMNS * ROWS;
    const distance = new Float64Array(cells).fill(Infinity);
    const previous = new Int32Array(cells).fill(-1);
    const terminalAt = (p: Coordinate) => rects.findIndex((rect) => isInsideRect(p, rect));

    const start = rects[from];
    const startCell = Math.floor((start.top + start.bottom) / 2 / CELL) * COLUMNS + Math.floor((start.left + start.right) / 2 / CELL);
    distance[startCell] = 0;
    let frontier = [startCell];
    while (frontier.length) {
        // Relaxing in waves is enough here: the grid is small and nearly uniform.
        const next = new Set<number>();
        for (const cell of frontier) {
            const inside = terminalAt(centreOf(cell));
            // Roads end at terminals: once inside another one, only its centre is left to reach.
            const arrivedAt = inside >= 0 && inside !== from ? inside : -1;
            const column = cell % COLUMNS;
            const row = Math.floor(cell / COLUMNS);
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const c = column + dx;
                    const r = row + dy;
                    if ((!dx && !dy) || c < 0 || r < 0 || c >= COLUMNS || r >= ROWS) continue;
                    const neighbour = r * COLUMNS + c;
                    if (arrivedAt >= 0 && terminalAt(centreOf(neighbour)) !== arrivedAt) continue;
                    const total = distance[cell] + Math.hypot(dx, dy) * CELL;
                    if (total >= distance[neighbour] - 1e-6) continue;
                    if (blocked.some((rect) => isInsideRect(centreOf(neighbour), rect))) continue;
                    distance[neighbour] = total;
                    previous[neighbour] = cell;
                    next.add(neighbour);
                }
            }
        }
        frontier = [...next];
    }
    return { distance, previous };
};

const cellOf = (rect: Rect) =>
    Math.floor((rect.top + rect.bottom) / 2 / CELL) * COLUMNS + Math.floor((rect.left + rect.right) / 2 / CELL);

/** Shortest set of roads joining every terminal, going around obstacles. */
export const planShortestNetwork = (level: Level): { length: number; routes: Coordinate[][] } => {
    const rects = level.terminals.map(getBoxRect);
    const explored = rects.map((_, i) => explore(level, i));
    const joined = new Set([0]);
    const routes: Coordinate[][] = [];
    let length = 0;

    while (joined.size < rects.length) {
        let best = { from: -1, to: -1, distance: Infinity };
        joined.forEach((from) => rects.forEach((rect, to) => {
            if (joined.has(to)) return;
            const distance = explored[from].distance[cellOf(rect)] - (level.terminals[from].size + level.terminals[to].size) / 2;
            if (distance < best.distance) best = { from, to, distance };
        }));
        if (best.to < 0) return { length: Infinity, routes };
        joined.add(best.to);
        length += best.distance;

        const route: Coordinate[] = [];
        for (let cell = cellOf(rects[best.to]); cell >= 0; cell = explored[best.from].previous[cell]) route.unshift(centreOf(cell));
        routes.push(route);
    }
    return { length, routes };
};
