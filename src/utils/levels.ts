import { GAME_PREFERENCE } from "@/constants/settings";
import { Gate, Level, LevelWiseCollisionBoxData, Side } from "@/types/dataTypes";
import { CollisionBox, getBoxRect } from "./classes/CollisionBox";
import { generateCenteredSpiralMatrix } from "./helperFunctions";

const { GATE_SIZE, GATE_COLOR } = GAME_PREFERENCE.COLLISION_BOX;

const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

const createGateBox = (side: Side) =>
    side === "left" || side === "right"
        ? new CollisionBox(side, "center", GATE_SIZE, GATE_COLOR)
        : new CollisionBox("center", side, GATE_SIZE, GATE_COLOR);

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
        const gateBoxes = gates.map((gate) => createGateBox(gate.side));
        const design = designs.find((item) => item.level === number);
        return {
            number,
            gates,
            terminals: [
                ...gateBoxes,
                ...(design?.collisionBoxes ?? []).filter((own) => !gateBoxes.some((gate) => overlaps(gate, own))),
            ],
            obstacles: design?.obstacles ?? [],
            hint: design?.hint,
        };
    });
};
