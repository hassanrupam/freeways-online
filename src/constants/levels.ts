import { LevelWiseCollisionBoxData, Obstacle, ObstacleKind } from "@/types/dataTypes";
import { CollisionBox } from "@/utils/classes/CollisionBox";

const SKY = "#38bdf8";
const PINK = "#f472b6";
const AMBER = "#fbbf24";
const MINT = "#34d399";
const VIOLET = "#a78bfa";

const box = (x: CollisionBox["locationX"], y: CollisionBox["locationY"], color: string, size = 60) =>
    new CollisionBox(x, y, size, color);

const obstacle = (kind: ObstacleKind, x: number, y: number, width: number, height: number): Obstacle =>
    ({ kind, x, y, width, height });

/** Levels per side of the map: level 1 in the middle with two rings around it. */
export const DEFAULT_MATRIX_SIZE = 5;

/**
 * Used whenever the remote level sheet is unreachable or returns nothing usable.
 * The gates joining neighbouring levels are added by `buildLevels`, so they are
 * not listed here.
 */
export const BUILT_IN_LEVELS: LevelWiseCollisionBoxData[] = [
    {
        level: 1,
        hint: "Drag from the entrance to the exit, around the lake",
        collisionBoxes: [],
        obstacles: [obstacle("lake", 580, 340, 280, 260)],
    },
    {
        level: 2,
        hint: "Start a road on another road to make a junction",
        collisionBoxes: [box("right", 160, AMBER)],
        obstacles: [obstacle("block", 320, 460, 240, 200), obstacle("lake", 860, 380, 280, 180)],
    },
    {
        level: 3,
        hint: "Cars queue where roads meet. A roundabout keeps a busy junction moving",
        collisionBoxes: [box("right", 580, MINT)],
        obstacles: [obstacle("block", 360, 150, 200, 180), obstacle("park", 880, 200, 240, 220), obstacle("lake", 500, 540, 280, 140)],
    },
    {
        level: 4,
        hint: "One shared main road can use less asphalt than many separate ones",
        collisionBoxes: [box(330, "top", SKY), box(1050, "bottom", AMBER)],
        obstacles: [obstacle("lake", 580, 300, 280, 200), obstacle("block", 200, 540, 220, 150), obstacle("block", 1000, 110, 220, 150)],
    },
    {
        level: 5,
        hint: "Roads can pass through a terminal, which saves a junction",
        collisionBoxes: [box("left", 140, PINK), box("left", 600, MINT)],
        obstacles: [obstacle("block", 330, 280, 200, 220), obstacle("lake", 880, 130, 280, 160), obstacle("park", 760, 540, 300, 150)],
    },
    {
        level: 6,
        hint: "Bend the main road before you add the branches",
        collisionBoxes: [box("left", "center", VIOLET), box("right", 140, AMBER)],
        obstacles: [obstacle("lake", 560, 300, 320, 190), obstacle("block", 220, 110, 180, 170), obstacle("park", 1020, 460, 220, 200)],
    },
    {
        level: 7,
        hint: "The river has a single crossing, so everyone has to share it",
        collisionBoxes: [box(300, "top", SKY), box("left", 520, PINK)],
        obstacles: [obstacle("lake", 940, 0, 110, 310), obstacle("lake", 940, 490, 110, 310), obstacle("block", 420, 230, 200, 190)],
    },
    {
        level: 8,
        hint: "Pick one street through downtown and join the others to it",
        collisionBoxes: [box(460, "top", MINT), box(920, "bottom", AMBER)],
        obstacles: [
            obstacle("block", 210, 130, 180, 180), obstacle("block", 210, 490, 180, 180),
            obstacle("park", 620, 290, 200, 220),
            obstacle("block", 1050, 130, 180, 180), obstacle("block", 1050, 490, 180, 180),
        ],
    },
    {
        level: 9,
        hint: "Six terminals: a jam at one junction stops everyone, so spread the traffic",
        collisionBoxes: [box(400, "top", MINT), box(980, "top", AMBER), box(400, "bottom", PINK), box(980, "bottom", SKY)],
        obstacles: [
            obstacle("lake", 560, 290, 320, 220),
            obstacle("block", 150, 120, 170, 160), obstacle("block", 150, 520, 170, 160),
            obstacle("park", 1130, 120, 170, 160), obstacle("park", 1130, 520, 170, 160),
        ],
    },
    {
        level: 10,
        hint: "The freeway turns south here. Leave room for the curve",
        collisionBoxes: [box(900, "top", SKY), box("right", 140, AMBER)],
        obstacles: [
            obstacle("lake", 400, 200, 280, 170),
            obstacle("block", 980, 420, 220, 190),
            obstacle("park", 220, 560, 240, 150),
        ],
    },
    {
        level: 11,
        hint: "One side of the lake is enough for everyone",
        collisionBoxes: [box("left", 160, PINK), box("right", 560, MINT)],
        obstacles: [
            obstacle("lake", 600, 240, 240, 320),
        ],
    },
    {
        level: 12,
        hint: "Give the two branches on the right one road in",
        collisionBoxes: [box("left", "center", VIOLET), box("right", 120, AMBER), box("right", 620, SKY)],
        obstacles: [
            obstacle("block", 280, 120, 200, 180),
            obstacle("block", 280, 500, 200, 180),
            obstacle("park", 960, 300, 220, 200),
        ],
    },
    {
        level: 13,
        hint: "Terminals on the same side can share a road",
        collisionBoxes: [box("right", 200, PINK), box("right", 560, MINT), box(1000, "bottom", AMBER)],
        obstacles: [
            obstacle("lake", 400, 480, 300, 180),
            obstacle("block", 860, 180, 200, 180),
        ],
    },
    {
        level: 14,
        hint: "Two bridges cross this river. Do you need both?",
        collisionBoxes: [box(460, "bottom", MINT), box(1080, "bottom", AMBER), box(860, "top", SKY)],
        obstacles: [
            obstacle("lake", 0, 540, 380, 90),
            obstacle("lake", 580, 540, 400, 90),
            obstacle("lake", 1240, 540, 200, 90),
            obstacle("block", 420, 130, 200, 160),
        ],
    },
    {
        level: 15,
        hint: "The main street is the short way, but it fills up fast",
        collisionBoxes: [box(260, "top", SKY), box(1120, "top", PINK), box(260, "bottom", MINT), box(1120, "bottom", AMBER)],
        obstacles: [
            obstacle("block", 480, 110, 180, 190),
            obstacle("block", 780, 110, 180, 190),
            obstacle("block", 480, 500, 180, 190),
            obstacle("block", 780, 500, 180, 190),
        ],
    },
    {
        level: 16,
        hint: "A slalom: follow the gaps in one smooth line",
        collisionBoxes: [box("center", "top", VIOLET), box(420, "bottom", AMBER)],
        obstacles: [
            obstacle("lake", 340, 180, 200, 280),
            obstacle("park", 860, 330, 220, 290),
        ],
    },
    {
        level: 17,
        hint: "Turn the corner first, then add the rest",
        collisionBoxes: [box("left", 180, SKY), box("left", 580, PINK), box(900, "bottom", MINT)],
        obstacles: [
            obstacle("lake", 420, 320, 300, 220),
            obstacle("block", 980, 120, 220, 170),
        ],
    },
    {
        level: 18,
        hint: "Build along the lake and keep the junctions apart",
        collisionBoxes: [box("left", "center", MINT), box("right", 160, AMBER), box("right", 600, PINK)],
        obstacles: [
            obstacle("lake", 460, 260, 170, 280),
            obstacle("block", 940, 300, 220, 200),
        ],
    },
    {
        level: 19,
        hint: "Four corners and one way through. Go round, not across",
        collisionBoxes: [box("left", 140, SKY), box("right", 140, PINK), box("left", 600, MINT), box("right", 600, AMBER)],
        obstacles: [
            obstacle("park", 620, 280, 200, 240),
            obstacle("block", 260, 290, 180, 220),
            obstacle("block", 1000, 290, 180, 220),
        ],
    },
    {
        level: 20,
        hint: "Everyone meets on this bridge. Keep the junctions away from it",
        collisionBoxes: [box("left", 120, PINK), box("right", 120, AMBER), box("left", 600, MINT)],
        obstacles: [
            obstacle("lake", 0, 360, 540, 90),
            obstacle("lake", 900, 360, 540, 90),
        ],
    },
    {
        level: 21,
        hint: "The last corner. Turn east",
        collisionBoxes: [box(280, "top", SKY), box("left", "center", VIOLET), box(1080, "bottom", AMBER)],
        obstacles: [
            obstacle("block", 400, 260, 200, 180),
            obstacle("lake", 880, 140, 260, 160),
            obstacle("park", 220, 570, 240, 140),
        ],
    },
    {
        level: 22,
        hint: "Three branches, one main road",
        collisionBoxes: [box(360, "top", MINT), box(1020, "top", AMBER), box("center", "bottom", PINK)],
        obstacles: [
            obstacle("lake", 580, 220, 280, 170),
            obstacle("block", 240, 520, 200, 170),
            obstacle("block", 1000, 520, 200, 170),
        ],
    },
    {
        level: 23,
        hint: "Zigzagging through the terminals beats a straight main road",
        collisionBoxes: [box(300, "bottom", SKY), box("center", "top", VIOLET), box(1080, "bottom", MINT)],
        obstacles: [
            obstacle("park", 340, 190, 200, 170),
            obstacle("lake", 600, 470, 240, 190),
            obstacle("park", 900, 190, 200, 170),
        ],
    },
    {
        level: 24,
        hint: "Plan the whole chain before you draw the first road",
        collisionBoxes: [box(260, "top", PINK), box(600, "bottom", MINT), box(860, "top", SKY), box(1140, "bottom", AMBER)],
        obstacles: [
            obstacle("block", 440, 170, 200, 160),
            obstacle("lake", 700, 400, 240, 160),
            obstacle("block", 260, 500, 180, 170),
            obstacle("park", 1060, 170, 200, 160),
        ],
    },
    {
        level: 25,
        hint: "The end of the freeway: seven terminals and everything you have learned",
        collisionBoxes: [box(340, "top", MINT), box(1040, "top", AMBER), box(340, "bottom", PINK), box(1040, "bottom", SKY), box("center", "top", VIOLET)],
        obstacles: [
            obstacle("lake", 470, 240, 180, 320),
            obstacle("lake", 790, 240, 180, 320),
            obstacle("block", 130, 130, 150, 160),
            obstacle("block", 1160, 510, 150, 160),
        ],
    },
];
