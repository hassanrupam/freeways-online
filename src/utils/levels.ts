import { GAME_PREFERENCE } from "@/constants/settings";
import { Gate, Level, LevelWiseCollisionBoxData, Side, Trip } from "@/types/dataTypes";
import { CollisionBox, getBoxRect } from "./classes/CollisionBox";
import { generateCenteredSpiralMatrix } from "./helperFunctions";

const { GATE_SIZE, GATE_COLORS } = GAME_PREFERENCE.COLLISION_BOX;

const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/** Traffic between the gates, compared with every other pair of highways. */
const FREEWAY_WEIGHT = 3;

/** Placed by its middle, or in the middle of the side. */
const createGateBox = (side: Side, color: string, at?: number) => {
    const start = at === undefined ? "center" : at - GATE_SIZE / 2;
    return side === "left" || side === "right"
        ? new CollisionBox(side, start, GATE_SIZE, color)
        : new CollisionBox(start, side, GATE_SIZE, color);
};

const listEveryTrip = (terminals: number): Trip[] =>
    Array.from({ length: terminals }, (_, from) =>
        Array.from({ length: terminals - 1 }, (_, step) => (from + step + 1) % terminals)
            .map((to) => ({ from, to, weight: from < 2 && to < 2 ? FREEWAY_WEIGHT : 1 }))).flat();

const overlaps = (a: CollisionBox, b: CollisionBox) => {
    const p = getBoxRect(a);
    const q = getBoxRect(b);
    return p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
};

/** Column and row of every level on the map, which spirals out from the centre. */
export const getMapCells = (matrixSize: number): { x: number; y: number }[] => {
    const cells: { x: number; y: number }[] = [];
    generateCenteredSpiralMatrix(matrixSize).forEach((row, y) =>
        row.forEach((level, x) => { cells[level - 1] = { x, y }; }),
    );
    return cells;
};

/**
 * Turns the level designs into one continuous freeway. Levels spiral out from
 * the centre of the map, and each one gets a gate on the side it shares with the
 * level before it and the level after it.
 */
export const buildLevels = (designs: LevelWiseCollisionBoxData[], matrixSize: number): Level[] => {
    const cells = getMapCells(matrixSize);

    const exitSide = (index: number): Side | null => {
        const from = cells[index];
        const to = cells[index + 1];
        if (!from || !to) return null;
        if (to.x !== from.x) return to.x > from.x ? "right" : "left";
        return to.y > from.y ? "bottom" : "top";
    };

    return cells.map((_, index) => {
        const number = index + 1;
        const exit = exitSide(index);
        const previousExit = exitSide(index - 1);
        const entry = previousExit && OPPOSITE[previousExit];
        // The freeway needs somewhere to begin and end, opposite its only gate.
        const gates: Gate[] = [
            { side: entry ?? (exit ? OPPOSITE[exit] : "left"), leadsTo: entry ? number - 1 : null },
            { side: exit ?? (entry ? OPPOSITE[entry] : "right"), leadsTo: exit ? number + 1 : null },
        ];
        const design = designs.find((item) => item.level === number);
        // Both sides of a border agree on where the freeway crosses it.
        const crossings = [designs.find((item) => item.level === number - 1)?.exitAt, design?.exitAt];
        const gateBoxes = gates.map((gate, i) => createGateBox(gate.side, GATE_COLORS[i], gate.leadsTo ? crossings[i] : undefined));
        const terminals = [
            ...gateBoxes,
            ...(design?.collisionBoxes ?? []).filter((own) => !gateBoxes.some((gate) => overlaps(gate, own))),
        ];
        const trips = design?.trips
            ?.map(([from, to, weight]) => ({ from, to, weight }))
            .filter(({ from, to, weight }) => from !== to && terminals[from] && terminals[to] && weight > 0);
        return {
            number,
            gates,
            terminals,
            obstacles: design?.obstacles ?? [],
            trips: trips?.length ? trips : listEveryTrip(terminals.length),
            rate: design?.rate ?? GAME_PREFERENCE.TRAFFIC.CARS_PER_SECOND,
            name: design?.name,
            hint: design?.hint,
            lesson: design?.lesson,
            targets: design?.targets,
        };
    });
};
