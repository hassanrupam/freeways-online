import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, Level, Obstacle } from "@/types/dataTypes";
import { isInsideRect, Rect } from "./classes/CollisionBox";
import { getMouth, isBuildable } from "./mouths";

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

const cellOf = ({ x, y }: Coordinate) => Math.floor(y / CELL) * COLUMNS + Math.floor(x / CELL);

/** Shortest distances over a coarse grid, from one highway to everywhere. */
const explore = (from: Coordinate, isOpen: boolean[]) => {
    const distance = new Float64Array(COLUMNS * ROWS).fill(Infinity);
    const previous = new Int32Array(COLUMNS * ROWS).fill(-1);
    distance[cellOf(from)] = 0;
    let frontier = [cellOf(from)];
    while (frontier.length) {
        // Relaxing in waves is enough here: the grid is small and nearly uniform.
        const next = new Set<number>();
        for (const cell of frontier) {
            const column = cell % COLUMNS;
            const row = Math.floor(cell / COLUMNS);
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const c = column + dx;
                    const r = row + dy;
                    if ((!dx && !dy) || c < 0 || r < 0 || c >= COLUMNS || r >= ROWS) continue;
                    const neighbour = r * COLUMNS + c;
                    const total = distance[cell] + Math.hypot(dx, dy) * CELL;
                    if (total >= distance[neighbour] - 1e-6 || !isOpen[neighbour]) continue;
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

/** Shortest set of roads joining every highway, going around obstacles. */
export const planShortestNetwork = ({ terminals, obstacles }: Pick<Level, "terminals" | "obstacles">): { length: number; routes: Coordinate[][] } => {
    const mouths = terminals.map(getMouth);
    const blocked = obstacles.map(getBlockedRect);
    const isOpen = Array.from({ length: COLUMNS * ROWS }, (_, cell) =>
        isBuildable(centreOf(cell), mouths) && !blocked.some((rect) => isInsideRect(centreOf(cell), rect)));
    const explored = mouths.map(({ head }) => explore(head, isOpen));
    const joined = new Set([0]);
    const routes: Coordinate[][] = [];
    let length = 0;

    while (joined.size < mouths.length) {
        let best = { from: -1, to: -1, distance: Infinity };
        joined.forEach((from) => mouths.forEach(({ head }, to) => {
            const distance = explored[from].distance[cellOf(head)];
            if (!joined.has(to) && distance < best.distance) best = { from, to, distance };
        }));
        if (best.to < 0) return { length: Infinity, routes };
        joined.add(best.to);
        length += best.distance;

        const route: Coordinate[] = [];
        for (let cell = cellOf(mouths[best.to].head); cell >= 0; cell = explored[best.from].previous[cell]) route.unshift(centreOf(cell));
        routes.push(route);
    }
    return { length, routes };
};
