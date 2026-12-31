import { WORLD } from "@/constants/settings";
import { CoordinateGroup, Level, LevelRecord, RunResult } from "@/types/dataTypes";
import { getBoxRect, isInsideRect } from "./classes/CollisionBox";
import { Road } from "./classes/Road";
import { TIME_STEP, TrafficSimulation } from "./classes/TrafficSimulation";
import { analyseNetwork } from "./network";
import { planShortestNetwork } from "./pathfinding";

/** Raise this whenever the same roads would score differently; older scores are then worked out again. */
export const RULES_VERSION = 3;

export const RUN_SECONDS = 30;
export const STARS_PER_LEVEL = 3;

export const POINTS = {
    CAR: 100,
    NON_STOP: 50,
    /** Per percent of flow. */
    FLOW: 10,
    /** Per metre of asphalt left over. */
    ASPHALT: 1,
};

const roundUp = (value: number) => Math.ceil(value / 50) * 50;

export type LevelTargets = {
    /** Cars that have to get home before the time is up. */
    cars: number;
    /** Finishing with this much asphalt or less earns a star. */
    par: number;
    /** All the asphalt there is. */
    budget: number;
    /** Reaching this flow percentage earns a star. */
    flow: number;
};

/** Everything follows from the layout, so sheet levels need no extra tuning. */
export const getLevelTargets = (level: Level): LevelTargets => {
    const terminals = level.terminals.length;
    const cars = Math.min(62, Math.round(44 + 2.5 * terminals));
    // Every extra terminal means more merging, so busier levels ask for less speed.
    const flow = Math.max(60, Math.round((86 - 2.75 * terminals) / 5) * 5);

    const { length } = planShortestNetwork(level);
    // An impossible sheet design should still be drawable rather than have no budget.
    if (!Number.isFinite(length)) return { cars, par: 3000, budget: 5000, flow };
    return { cars, par: roundUp(length * 1.08), budget: roundUp(length * 1.6), flow };
};

/** Roads that are allowed on this level. A level can be redesigned after roads were saved for it. */
export const loadRoads = (groups: CoordinateGroup[], level: Level): Road[] =>
    groups
        .filter((points) => points.length > 1)
        .map((points) => new Road(points))
        .filter((road) => road.getPath().every((point) =>
            point.x >= 0 && point.y >= 0 && point.x <= WORLD.WIDTH && point.y <= WORLD.HEIGHT
            && !level.obstacles.some(({ x, y, width, height }) => isInsideRect(point, { left: x, top: y, right: x + width, bottom: y + height }))));

export const isRunOver = (simulation: TrafficSimulation) =>
    simulation.time >= RUN_SECONDS - TIME_STEP / 2 || simulation.isGridlocked;

export const scoreRun = (
    simulation: TrafficSimulation,
    { targets, ...context }: { level: number; terminals: number; roads: number; used: number; targets: LevelTargets },
): RunResult => {
    const flow = Math.round(simulation.flow * 100);
    const used = Math.round(context.used);
    const passed = simulation.delivered >= targets.cars;
    const points = {
        cars: simulation.delivered * POINTS.CAR,
        nonStop: simulation.nonStop * POINTS.NON_STOP,
        flow: flow * POINTS.FLOW,
        asphalt: Math.max(0, targets.budget - used) * POINTS.ASPHALT,
    };
    return {
        ...context,
        used,
        budget: targets.budget,
        flow,
        passed,
        gridlocked: simulation.isGridlocked,
        quota: targets.cars,
        delivered: simulation.delivered,
        nonStop: simulation.nonStop,
        goals: { asphalt: passed && used <= targets.par, flow: passed && flow >= targets.flow },
        points,
        score: passed ? points.cars + points.nonStop + points.flow + points.asphalt : 0,
    };
};

/**
 * Works out what a set of roads earns without animating it. The server uses this
 * to check scores, so it has to follow the same rules as the board. Null means
 * the roads could not have been built or do not link every terminal.
 */
export const evaluateRoads = (level: Level, groups: CoordinateGroup[], targets = getLevelTargets(level)): RunResult | null => {
    const roads = loadRoads(groups, level);
    const used = roads.reduce((sum, road) => sum + road.getCost(), 0);
    if (!roads.length || used > targets.budget + 2) return null;
    const terminals = level.terminals.length;
    const network = analyseNetwork(roads, level.terminals.map(getBoxRect));
    if (network.largestGroup !== terminals) return null;
    const simulation = new TrafficSimulation(network, terminals);
    while (!isRunOver(simulation)) simulation.step();
    return scoreRun(simulation, { level: level.number, terminals, roads: roads.length, used, targets });
};

export const countStars = (record?: LevelRecord): number =>
    record ? 1 + Number(record.asphalt) + Number(record.flow) : 0;
