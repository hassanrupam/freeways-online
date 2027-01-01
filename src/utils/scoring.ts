import { TOOL_LEVELS } from "@/constants/settings";
import { CoordinateGroup, Level, LevelRecord, LevelTargets, RunResult } from "@/types/dataTypes";
import { isInsideRect } from "./classes/CollisionBox";
import { Road } from "./classes/Road";
import { TIME_STEP, TrafficSimulation } from "./classes/TrafficSimulation";
import { getMouth, isBuildable, leavesStraight } from "./mouths";
import { analyseNetwork } from "./network";
import { planShortestNetwork } from "./pathfinding";
import { RoadKind } from "./roadKinds";

/** Raise this whenever the same roads would score differently; older scores are then worked out again. */
export const RULES_VERSION = 5;

export const RUN_SECONDS = 30;
export const STARS_PER_LEVEL = 3;

export const POINTS = {
    CAR: 100,
    NON_STOP: 50,
    /** Per percent of flow. */
    FLOW: 40,
    /** Per metre of asphalt left over. */
    ASPHALT: 0.5,
};

const roundUp = (value: number) => Math.ceil(value / 50) * 50;

/** Set by hand for the built-in levels. Levels from the sheet get values that suit most layouts. */
export const getLevelTargets = (level: Level): LevelTargets => {
    if (level.targets) return level.targets;
    const cars = Math.round(level.rate * RUN_SECONDS * 0.6);
    const flow = Math.max(50, 80 - 5 * level.terminals.length);
    const { length } = planShortestNetwork(level);
    // An impossible sheet design should still be drawable rather than have no budget.
    if (!Number.isFinite(length)) return { cars, par: 3000, budget: 5000, flow };
    return { cars, par: roundUp(length * 1.3), budget: roundUp(length * 2), flow };
};

export const isToolUnlocked = (kind: RoadKind, level: number) => kind === "road" || level >= TOOL_LEVELS[kind];

/** Whether something may be built here: with tools the level has, on open land, and following its highway. */
export const isAllowed = (road: Road, level: Level): boolean => {
    if (!isToolUnlocked(road.kind, level.number)) return false;
    if (!road.isDrivable) return true;
    const mouths = level.terminals.map(getMouth);
    return leavesStraight(road.getPath(), mouths) && road.getPath().every((point) =>
        isBuildable(point, mouths)
        && !level.obstacles.some(({ x, y, width, height }) => isInsideRect(point, { left: x, top: y, right: x + width, bottom: y + height })));
};

/** Roads that are allowed on this level. A level can be redesigned after roads were saved for it. */
export const loadRoads = (groups: CoordinateGroup[], level: Level): Road[] =>
    groups.filter((points) => points.length > 1).map((points) => new Road(points)).filter((road) => isAllowed(road, level));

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
        asphalt: Math.round(Math.max(0, targets.budget - used) * POINTS.ASPHALT),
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
 * the roads could not have been built or do not serve every trip.
 */
export const evaluateRoads = (level: Level, groups: CoordinateGroup[], targets = getLevelTargets(level)): RunResult | null => {
    const roads = loadRoads(groups, level);
    const used = roads.reduce((sum, road) => sum + road.getCost(), 0);
    if (!roads.length || used > targets.budget + 2) return null;
    const network = analyseNetwork(roads, level.terminals.map(getMouth), level.trips);
    if (!network.isComplete) return null;
    const simulation = new TrafficSimulation(network, level);
    while (!isRunOver(simulation)) simulation.step();
    return scoreRun(simulation, { level: level.number, terminals: level.terminals.length, roads: roads.length, used, targets });
};

export const countStars = (record?: LevelRecord): number =>
    record ? 1 + Number(record.asphalt) + Number(record.flow) : 0;
