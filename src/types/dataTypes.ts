import { CollisionBox } from "@/utils/classes/CollisionBox";

export type Coordinate = {
    x: number;
    y: number;
};

export type CoordinateGroup = Coordinate[];

/** Saved roads for every level, in world coordinates. */
export type RoadsByLevel = Record<number, CoordinateGroup[]>;

export type ObstacleKind = "lake" | "park" | "block";

/** Roads cannot be built here. */
export type Obstacle = {
    x: number;
    y: number;
    width: number;
    height: number;
    kind: ObstacleKind;
};

/** Traffic between two highways, by their place in `Level.terminals`. A bigger weight means more cars. */
export type Trip = { from: number; to: number; weight: number };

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

export type LevelWiseCollisionBoxData = {
    level: number;
    name?: string;
    collisionBoxes: CollisionBox[];
    obstacles?: Obstacle[];
    /** One line about the traffic problem, shown while the board is empty. */
    hint?: string;
    /** Why the best solution works. */
    lesson?: string;
    /** Where along its side the exit lies, in world coordinates. The middle if left out. */
    exitAt?: number;
    /** Every pair of highways if left out, with the most traffic between the gates. */
    trips?: [from: number, to: number, weight: number][];
    /** Cars setting off per second, over all highways together. */
    rate?: number;
    /** Worked out from the layout if left out. */
    targets?: LevelTargets;
}

export type Side = "left" | "right" | "top" | "bottom";

/** A terminal on the edge of the board that continues into a neighbouring level. */
export type Gate = {
    side: Side;
    /** The level on the other side, or null at either end of the freeway. */
    leadsTo: number | null;
};

export type Level = {
    number: number;
    /** Gates first, in the same order as `gates`, then the level's own terminals. */
    terminals: CollisionBox[];
    gates: Gate[];
    obstacles: Obstacle[];
    trips: Trip[];
    rate: number;
    name?: string;
    hint?: string;
    lesson?: string;
    targets?: LevelTargets;
};

export type RunResult = {
    level: number;
    terminals: number;
    /** Enough cars got home in time. A failed run earns nothing. */
    passed: boolean;
    /** Traffic came to a complete stop before the time was up. */
    gridlocked: boolean;
    delivered: number;
    /** Cars that had to get home to pass. */
    quota: number;
    /** Deliveries that never had to stop. */
    nonStop: number;
    /** Average speed as a percentage of the limit. */
    flow: number;
    roads: number;
    used: number;
    budget: number;
    goals: { asphalt: boolean; flow: boolean };
    points: { cars: number; nonStop: number; flow: number; asphalt: number };
    score: number;
};

/** Best outcome so far. Goals stay earned even if a later run misses them. */
export type LevelRecord = {
    score: number;
    asphalt: boolean;
    flow: boolean;
    /** Scoring rules the score was earned under. */
    rules?: number;
    /** The roads that earned the score, so the server can check it. */
    run?: CoordinateGroup[];
};
