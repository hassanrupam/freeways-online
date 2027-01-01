import { GAME_PREFERENCE, WORLD } from "@/constants/settings";
import { Coordinate, Level, Obstacle, Side } from "@/types/dataTypes";
import { findHighways } from "./highways";
import { getMapCells } from "./levels";
import { getMouth, Mouth } from "./mouths";

const { MOUTH_LENGTH, ROAD, VERGE } = GAME_PREFERENCE;
const { WIDTH, HEIGHT } = WORLD;

/** Two roads this far apart bend towards each other. Anything more takes a link along the border. */
const MAX_BEND = 100;
/** How far from the border links run, and the radius of their corners. */
const LINK_DEPTH = 54;
const LINK_CORNER = 50;
/** Links end this far onto the board. Roads leave a highway straight ahead until they are past the verge, so they lie on top of them there. */
export const HANDOVER = VERGE + 4;
/** Drawn past the border, so there is no gap between two boards. */
const OVERLAP = 12;
const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/**
 * How the roads of a level run over the borders on the map. On its own board a
 * level's highways simply end at the edge; side by side they have to meet.
 */
export type Seams = {
    /** Per highway: another line for its last stretch, empty if a link replaces it, or null to leave it straight. */
    mouths: (Coordinate[] | null)[];
    /** Highways that are as wide as what they meet on the other side. */
    wide: boolean[];
    /** Short roads along the border, for neighbours that have no road of their own to run into. */
    links: Coordinate[][];
};

/** A highway of one of the levels on the map. */
export type Door = { board: number; index: number };
/** The road between two of them, in the coordinates of the whole map, driven both ways. */
export type Connection = { from: Door; to: Door; line: Coordinate[]; isWide: boolean };

type End = { board: number; index: number; mouth: Mouth; at: number };

const place = (side: Side, at: number, depth: number): Coordinate => ({
    x: side === "left" ? depth : side === "right" ? WIDTH - depth : at,
    y: side === "top" ? depth : side === "bottom" ? HEIGHT - depth : at,
});

/** Distance clockwise around the board, from the top left corner. */
const around = (side: Side, at: number) =>
    side === "top" ? at : side === "right" ? WIDTH + at : side === "bottom" ? WIDTH + HEIGHT + (WIDTH - at) : 2 * WIDTH + HEIGHT + (HEIGHT - at);
const LAP = 2 * (WIDTH + HEIGHT);
const CORNERS = [
    { s: 0, x: LINK_DEPTH, y: LINK_DEPTH },
    { s: WIDTH, x: WIDTH - LINK_DEPTH, y: LINK_DEPTH },
    { s: WIDTH + HEIGHT, x: WIDTH - LINK_DEPTH, y: HEIGHT - LINK_DEPTH },
    { s: 2 * WIDTH + HEIGHT, x: LINK_DEPTH, y: HEIGHT - LINK_DEPTH },
];

/** Cuts every corner of a line with a curve. */
const roundCorners = (line: Coordinate[]): Coordinate[] => line.flatMap((corner, i) => {
    if (!i || i === line.length - 1) return [corner];
    const towards = (other: Coordinate) => {
        const length = Math.hypot(other.x - corner.x, other.y - corner.y) || 1;
        // Two corners share the stretch between them.
        const isEnd = other === line[0] || other === line[line.length - 1];
        const reach = Math.min(LINK_CORNER, isEnd ? length - 1 : length / 2);
        return { x: corner.x + ((other.x - corner.x) / length) * reach, y: corner.y + ((other.y - corner.y) / length) * reach };
    };
    const from = towards(line[i - 1]);
    const to = towards(line[i + 1]);
    return Array.from({ length: 7 }, (_, step) => {
        const t = step / 6;
        const k = 1 - t;
        return { x: k * k * from.x + 2 * k * t * corner.x + t * t * to.x, y: k * k * from.y + 2 * k * t * corner.y + t * t * to.y };
    });
});

/** Both ways along the border from one place to another, shortest first. */
const getLaps = (from: { side: Side; at: number }, to: { side: Side; at: number }) => {
    const start = around(from.side, from.at);
    const clockwise = (around(to.side, to.at) - start + LAP) % LAP;
    const walk = (length: number, direction: 1 | -1) => ({
        length,
        line: [
            place(from.side, from.at, LINK_DEPTH),
            ...CORNERS.map((corner) => ({ ...corner, gone: ((corner.s - start) * direction + LAP) % LAP }))
                .filter(({ gone }) => gone > 0 && gone < length)
                .sort((a, b) => a.gone - b.gone)
                .map(({ x, y }) => ({ x, y })),
            place(to.side, to.at, LINK_DEPTH),
        ],
    });
    return [walk(clockwise, 1), walk(LAP - clockwise, -1)].sort((a, b) => a.length - b.length);
};

const isClear = (line: Coordinate[], obstacles: Obstacle[]) => {
    const room = ROAD.LOCAL_WIDTH / 2;
    return obstacles.every(({ x, y, width, height }) => line.slice(1).every((to, i) => {
        const from = line[i];
        return Math.max(from.x, to.x) < x - room || Math.min(from.x, to.x) > x + width + room
            || Math.max(from.y, to.y) < y - room || Math.min(from.y, to.y) > y + height + room;
    }));
};

/** Half of an S-curve from one level to the next: slanted at the border, straight where the level's own roads begin. */
const bend = ({ mouth, at }: End, meetAt: number): Coordinate[] => [
    ...Array.from({ length: 13 }, (_, i) => {
        const depth = -OVERLAP + (i / 12) * (MOUTH_LENGTH + OVERLAP);
        return place(mouth.side, meetAt + (at - meetAt) * Math.sin((depth / MOUTH_LENGTH) * (Math.PI / 2)), depth);
    }),
];

/** Joins every road that reaches a border to one on the other side, so the whole map is a single network. */
export const joinBorders = (levels: Level[], size: number): { seams: Seams[]; connections: Connection[] } => {
    const cells = getMapCells(size);
    const numberAt = new Map(cells.map(({ x, y }, i) => [`${x},${y}`, i]));
    const mouths = levels.map((level) => level.terminals.map(getMouth));
    const ends = mouths.map((all, board) => all.map((mouth, index): End => ({
        board, index, mouth, at: mouth.side === "left" || mouth.side === "right" ? mouth.edge.y : mouth.edge.x,
    })));
    const busy = levels.map((level, i) => findHighways(mouths[i], [], level.trips, new Map()).mouths);
    const seams = levels.map((level, i): Seams => ({ mouths: level.terminals.map(() => null), wide: [...busy[i]], links: [] }));
    const loose: { board: number; side: Side; at: number; end: End }[] = [];
    const connections: Connection[] = [];
    const onMap = (board: number, line: Coordinate[]) => line.map(({ x, y }) => ({ x: x + cells[board].x * WIDTH, y: y + cells[board].y * HEIGHT }));
    const toBorder = ({ mouth, board }: End) => onMap(board, [mouth.head, mouth.edge]);
    const connect = (from: End, to: End, line: Coordinate[], isWide = false) => {
        const [start, end] = [from, to].map(({ mouth, at, board }) => onMap(board, [place(mouth.side, at, HANDOVER)])[0]);
        connections.push({ from: { board: from.board, index: from.index }, to: { board: to.board, index: to.index }, line: [start, ...line, end], isWide });
    };

    /** Within one border: a highway without a partner runs along it to the nearest one that is there. */
    const linkToEnd = (from: End, to: End) => {
        const seam = seams[to.board];
        const { side } = to.mouth;
        seam.mouths[to.index] = [];
        const link = roundCorners([
            place(side, from.at, -OVERLAP), place(side, from.at, LINK_DEPTH), place(side, to.at, LINK_DEPTH), place(side, to.at, HANDOVER),
        ]);
        seam.links.push(link);
        connect(from, to, [...toBorder(from), ...onMap(to.board, link.slice(1))]);
    };

    levels.forEach((_, board) => (["right", "bottom"] as const).forEach((side) => {
        const { x, y } = cells[board];
        const next = numberAt.get(side === "right" ? `${x + 1},${y}` : `${x},${y + 1}`);
        if (next === undefined || !levels[next]) return;
        let ours = ends[board].filter(({ mouth }) => mouth.side === side);
        let theirs = ends[next].filter(({ mouth }) => mouth.side === OPPOSITE[side]);
        const match = (a: End, b: End) => {
            ours = ours.filter((end) => end !== a);
            theirs = theirs.filter((end) => end !== b);
            const isWide = busy[a.board][a.index] && busy[b.board][b.index];
            [a, b].forEach((end) => {
                seams[end.board].wide[end.index] = isWide;
                if (Math.abs(a.at - b.at) >= 1) seams[end.board].mouths[end.index] = bend(end, (a.at + b.at) / 2);
            });
            const half = (end: End) => onMap(end.board, bend(end, (a.at + b.at) / 2).slice(3));
            connect(a, b, [...half(a).reverse(), ...half(b)], isWide);
        };
        const pairs = ours.flatMap((a) => theirs.map((b) => ({ a, b, gap: Math.abs(a.at - b.at) })))
            .filter(({ gap }) => gap <= MAX_BEND)
            .sort((p, q) => p.gap - q.gap);
        pairs.forEach(({ a, b }) => { if (ours.includes(a) && theirs.includes(b)) match(a, b); });

        const [many, few] = ours.length >= theirs.length ? [ours, theirs] : [theirs, ours];
        const taken = new Set<End>();
        if (few.length) many.forEach((from) => {
            const to = few.slice().sort((a, b) => Math.abs(a.at - from.at) - Math.abs(b.at - from.at))[0];
            taken.add(to);
            seams[from.board].wide[from.index] = false;
            linkToEnd(from, to);
        });
        else many.forEach((end) => {
            seams[end.board].wide[end.index] = false;
            loose.push({ board: end.board === board ? next : board, side: OPPOSITE[end.mouth.side], at: end.at, end });
        });
        few.filter((end) => !taken.has(end)).forEach((end) => {
            seams[end.board].wide[end.index] = false;
            loose.push({ board: end.board === board ? next : board, side: OPPOSITE[end.mouth.side], at: end.at, end });
        });
    }));

    // What is left runs along the inside of the border to the nearest road, or to another one in the same position.
    while (loose.length) {
        const from = loose.shift()!;
        const seam = seams[from.board];
        const others = loose.filter(({ board }) => board === from.board);
        const routes = [
            ...others.map((to) => ({ to, isLoose: true })),
            ...ends[from.board].map((end) => ({ to: { board: from.board, side: end.mouth.side, at: end.at, end }, isLoose: false })),
        ].flatMap((target) => getLaps(from, target.to).map((lap) => ({ ...target, ...lap })))
            .sort((a, b) => a.length - b.length);
        const { to, isLoose, line } = routes.find((route) => isClear(route.line, levels[from.board].obstacles)) ?? routes[0];
        // Either over the border again, or round the corner onto the road that is there.
        const link = roundCorners([place(from.side, from.at, -OVERLAP), ...line, place(to.side, to.at, isLoose ? -OVERLAP : HANDOVER)]);
        seam.links.push(link);
        connect(from.end, to.end, [...toBorder(from.end), ...onMap(from.board, link.slice(1, isLoose ? -1 : undefined)), ...(isLoose ? toBorder(to.end).reverse() : [])]);
        if (isLoose) loose.splice(loose.indexOf(to), 1);
    }
    return { seams, connections };
};
