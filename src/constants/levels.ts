import { LevelWiseCollisionBoxData, Obstacle, ObstacleKind, Side } from "@/types/dataTypes";
import { CollisionBox } from "@/utils/classes/CollisionBox";

/** Highway colours. Cars wear the colour of the highway they are heading for, so these have to be easy to tell apart. */
const COLORS = ["#fbbf24", "#34d399", "#38bdf8", "#fb7185", "#a3e635"];

const SIZE = 60;

/** A highway through the given side, placed by its middle. */
const highways = (...places: [side: Side, at: number][]) =>
    places.map(([side, at], i) => side === "left" || side === "right"
        ? new CollisionBox(side, at - SIZE / 2, SIZE, COLORS[i])
        : new CollisionBox(at - SIZE / 2, side, SIZE, COLORS[i]));

const obstacle = (kind: ObstacleKind) => (x: number, y: number, width: number, height: number): Obstacle => ({ kind, x, y, width, height });
const lake = obstacle("lake");
const park = obstacle("park");
const block = obstacle("block");

type Flow = [from: number, to: number, weight: number];
/** As many cars one way as the other. */
const both = (a: number, b: number, weight: number): Flow[] => [[a, b, weight], [b, a, weight]];
const oneWay = (from: number, to: number, weight: number): Flow[] => [[from, to, weight]];

/** Levels per side of the map: level 1 in the middle with two rings around it. */
export const DEFAULT_MATRIX_SIZE = 5;

/**
 * Used whenever the remote level sheet is unreachable or returns nothing usable.
 * `buildLevels` adds the gates joining neighbouring levels as highways 0 (the
 * entrance) and 1 (the exit), so the ones listed here count from 2.
 *
 * Every level is built around one traffic problem with a known solution, which is
 * in `solutions.json`.
 */
export const BUILT_IN_LEVELS: LevelWiseCollisionBoxData[] = [
    {
        level: 1, name: "First mile", exitAt: 300, rate: 1.6,
        hint: "Drag from the entrance to the exit, around the lake",
        lesson: "One wide curve around the lake. Gentle bends let cars keep their speed.",
        collisionBoxes: [],
        obstacles: [lake(540, 290, 300, 220)],
        trips: both(0, 1, 1),
        targets: { cars: 31, par: 1450, budget: 1900, flow: 88 },
    },
    {
        level: 2, name: "The turn-off", exitAt: 900, rate: 1.7,
        hint: "Most cars stay on the freeway. Build that first, then join the side road to it",
        lesson: "The busy freeway gets the smooth curve. The quiet side road meets it at a single junction.",
        collisionBoxes: highways(["right", 300]),
        obstacles: [block(330, 440, 260, 180), park(1040, 480, 200, 150)],
        trips: [...both(0, 1, 4), ...both(0, 2, 1), ...both(1, 2, 1)],
        targets: { cars: 33, par: 1850, budget: 2450, flow: 88 },
    },
    {
        level: 3, name: "Three busy roads", exitAt: 480, rate: 3,
        hint: "Three busy roads meet here. Put a roundabout where they join",
        lesson: "On a roundabout nobody has to cross traffic, so all three roads keep moving.",
        collisionBoxes: highways(["right", 480]),
        obstacles: [lake(340, 160, 300, 180), park(1060, 160, 180, 170)],
        trips: [...both(0, 1, 1), ...both(0, 2, 1), ...both(1, 2, 1)],
        targets: { cars: 58, par: 1900, budget: 2500, flow: 83 },
    },
    {
        level: 4, name: "Crossroads", exitAt: 340, rate: 3.1,
        hint: "Two roads want to cross. A plain crossing will not cope for long",
        lesson: "A roundabout lets four roads cross without anyone waiting for a turn.",
        collisionBoxes: highways(["top", 520], ["bottom", 900]),
        obstacles: [block(180, 480, 300, 170), block(960, 150, 260, 170)],
        trips: [...both(0, 1, 4), ...both(2, 3, 1), ...both(0, 2, 1), ...both(1, 3, 1), ...both(0, 3, 1), ...both(1, 2, 1)],
        targets: { cars: 52, par: 2250, budget: 2950, flow: 75 },
    },
    {
        level: 5, name: "Over and under", exitAt: 560, rate: 3,
        hint: "Nobody changes roads here. Let them cross, then put a flyover on the crossing",
        lesson: "The freeway and the side road have nothing to exchange, so they never need to meet. The flyover keeps them apart.",
        collisionBoxes: highways(["top", 1060], ["bottom", 420]),
        obstacles: [lake(180, 200, 220, 200), park(960, 500, 280, 150)],
        trips: [...both(0, 1, 2), ...both(2, 3, 1)],
        targets: { cars: 59, par: 2200, budget: 2900, flow: 88 },
    },
    {
        level: 6, name: "Twin bridges", exitAt: 840, rate: 2.6,
        hint: "The river has two gaps. Give the freeway one and the local road the other",
        lesson: "Each road has its own bridge, and a flyover lifts one over the other. Local traffic joins where it is quiet.",
        collisionBoxes: highways(["left", 220], ["right", 580]),
        obstacles: [lake(0, 370, 460, 80), lake(660, 370, 240, 80), lake(1100, 370, 340, 80)],
        trips: [...both(0, 1, 5), ...both(2, 3, 2), ...both(1, 2, 1), ...both(0, 3, 1)],
        targets: { cars: 49, par: 3800, budget: 4950, flow: 86 },
    },
    {
        level: 7, name: "Morning rush", exitAt: 300, rate: 2.7,
        hint: "Most cars drive from C to B. Give them the straight road, and use one-way ramps for the rest",
        lesson: "The rush from C to B runs straight through. The other roads join it with ramps or pass under it, so nobody has to turn across.",
        collisionBoxes: highways(["left", 340]),
        obstacles: [block(260, 480, 300, 170), lake(1040, 440, 220, 190)],
        trips: [...both(0, 1, 2), ...oneWay(2, 1, 4), ...oneWay(1, 2, 1), ...both(0, 2, 1)],
        targets: { cars: 53, par: 2850, budget: 3750, flow: 88 },
    },
    {
        level: 8, name: "The diamond", exitAt: 460, rate: 3,
        hint: "Lift the freeway over the main street, then connect them with four ramps",
        lesson: "A diamond interchange: through traffic flies over, and everyone else uses a ramp.",
        collisionBoxes: highways(["top", 720], ["bottom", 720]),
        obstacles: [block(170, 520, 240, 140), block(1030, 140, 240, 140)],
        trips: [...both(0, 1, 5), ...both(2, 3, 2), ...both(0, 2, 1), ...both(0, 3, 1), ...both(1, 2, 1), ...both(1, 3, 1)],
        targets: { cars: 58, par: 3200, budget: 4200, flow: 88 },
    },
    {
        level: 9, name: "Six roads home", exitAt: 360, rate: 3.4,
        hint: "Two streets, one freeway. Roundabouts will do. Flyovers with a few corner roads do better",
        lesson: "Both streets pass under the freeway. Corner roads connect each one to the side it trades with.",
        collisionBoxes: highways(["top", 420], ["top", 1020], ["bottom", 420], ["bottom", 1020]),
        obstacles: [lake(610, 150, 220, 170), park(610, 520, 220, 140), block(170, 150, 130, 150), block(1150, 520, 130, 140)],
        trips: [...both(0, 1, 4), ...both(2, 4, 2), ...both(3, 5, 2), ...both(0, 2, 1), ...both(1, 3, 1), ...both(0, 5, 1), ...both(1, 4, 1)],
        targets: { cars: 66, par: 4200, budget: 5500, flow: 88 },
    },
    {
        level: 10, name: "Two cities", exitAt: 620, rate: 2.7,
        hint: "The freeway runs from A to B while C and D trade with each other. Give those two their own road",
        lesson: "Every side road splits in two before it joins, so left and right turns do not wait for each other.",
        collisionBoxes: highways(["top", 1000], ["right", 420]),
        obstacles: [lake(300, 460, 200, 190), block(480, 140, 260, 130), park(940, 540, 240, 120)],
        trips: [...both(0, 1, 6), ...both(2, 3, 2), ...both(0, 2, 1), ...both(1, 3, 1), ...both(0, 3, 1)],
        targets: { cars: 55, par: 2900, budget: 3800, flow: 91 },
    },
    {
        level: 11, name: "The only bridge", exitAt: 820, rate: 2.9,
        hint: "Everyone has to share this bridge. Keep the junctions away from it",
        lesson: "Each side road splits before it joins the freeway, and the bridge itself stays free of junctions.",
        collisionBoxes: highways(["left", 220], ["right", 590]),
        obstacles: [lake(0, 370, 620, 80), lake(820, 370, 620, 80), park(960, 150, 240, 130)],
        trips: [...both(0, 1, 3), ...both(2, 3, 1), ...both(0, 2, 1), ...both(1, 3, 1), ...both(0, 3, 1), ...both(1, 2, 1)],
        targets: { cars: 56, par: 2800, budget: 3650, flow: 85 },
    },
    {
        level: 12, name: "Collector road", exitAt: 640, rate: 3.2,
        hint: "D and E are neighbours. Join them to each other before they reach the freeway",
        lesson: "The towns share a road under the freeway. Short links join it on both sides, away from the crossing.",
        collisionBoxes: highways(["left", 400], ["right", 240], ["right", 560]),
        obstacles: [block(220, 150, 240, 150), lake(240, 520, 220, 130), park(1130, 330, 150, 140)],
        trips: [...both(0, 1, 5), ...both(3, 4, 2), ...both(0, 3, 1), ...both(1, 4, 1), ...both(0, 2, 1), ...both(1, 2, 1), ...both(2, 3, 1)],
        targets: { cars: 63, par: 4200, budget: 5500, flow: 88 },
    },
    {
        level: 13, name: "Evening rush", exitAt: 440, rate: 3.1,
        hint: "Everyone is driving home to B. Let the busy roads merge one after another",
        lesson: "The side roads pair up first. One roundabout then feeds them all to B without a crossing.",
        collisionBoxes: highways(["right", 260], ["right", 560], ["bottom", 760]),
        obstacles: [lake(260, 140, 220, 170), block(900, 340, 220, 120)],
        trips: [...both(0, 1, 2), ...oneWay(2, 1, 3), ...oneWay(3, 1, 3), ...oneWay(4, 1, 2), ...oneWay(1, 2, 1), ...oneWay(1, 3, 1), ...oneWay(1, 4, 1), ...both(2, 4, 1)],
        targets: { cars: 55, par: 3100, budget: 4050, flow: 82 },
    },
    {
        level: 14, name: "River bank", exitAt: 320, rate: 2.7,
        hint: "Two bridges cross the river. Do C and D need the freeway to reach each other?",
        lesson: "A road along the river bank links C and D, so their traffic never has to cross a bridge.",
        collisionBoxes: highways(["bottom", 420], ["bottom", 1020], ["top", 720]),
        obstacles: [lake(0, 510, 320, 70), lake(520, 510, 400, 70), lake(1120, 510, 320, 70), block(200, 140, 260, 90)],
        trips: [...both(0, 1, 6), ...both(2, 3, 2), ...both(1, 2, 1), ...both(0, 3, 1), ...both(2, 4, 1), ...both(3, 4, 1)],
        targets: { cars: 51, par: 3200, budget: 4200, flow: 79 },
    },
    {
        level: 15, name: "Downtown", exitAt: 460, rate: 3.6,
        hint: "Four side streets and one main street. Keep the junctions few and far apart",
        lesson: "Pairs of side streets share a roundabout, with a long clear stretch between them.",
        collisionBoxes: highways(["top", 400], ["top", 1040], ["bottom", 400], ["bottom", 1040]),
        obstacles: [block(520, 140, 170, 160), block(750, 140, 170, 160), block(520, 510, 170, 150), block(750, 510, 170, 150)],
        trips: [...both(0, 1, 6), ...both(2, 4, 2), ...both(3, 5, 2), ...both(2, 3, 1), ...both(4, 5, 1), ...both(0, 5, 1), ...both(1, 2, 1)],
        targets: { cars: 62, par: 2800, budget: 3650, flow: 72 },
    },
    {
        level: 16, name: "Slalom", exitAt: 360, rate: 2.7,
        hint: "Follow the gaps in one smooth line. Where does the side road fit in?",
        lesson: "The freeway weaves through in one line and flies over the cross street. Corner roads connect the two.",
        collisionBoxes: highways(["top", 720], ["bottom", 480]),
        obstacles: [lake(380, 160, 200, 250), park(860, 390, 220, 260), block(180, 540, 170, 110)],
        trips: [...both(0, 1, 5), ...both(2, 3, 2), ...both(1, 3, 1), ...both(0, 2, 1)],
        targets: { cars: 52, par: 2950, budget: 3850, flow: 88 },
    },
    {
        level: 17, name: "The interchange", exitAt: 800, rate: 3.2,
        hint: "Two freeways cross and swap traffic. A flyover first, then connect them around it",
        lesson: "Both freeways run straight through. Connecting roads on opposite corners carry everyone who changes.",
        collisionBoxes: highways(["left", 440], ["bottom", 640]),
        obstacles: [lake(180, 140, 200, 150), block(1060, 520, 210, 140)],
        trips: [...both(0, 2, 5), ...both(1, 3, 5), ...both(0, 1, 2), ...both(2, 3, 2), ...both(0, 3, 1), ...both(1, 2, 1)],
        targets: { cars: 58, par: 3050, budget: 4000, flow: 86 },
    },
    {
        level: 18, name: "Lake road", exitAt: 620, rate: 3.2,
        hint: "The lake squeezes everyone to one side. Let D and E meet before they reach the freeway",
        lesson: "D and E have their own road. It meets the freeway at two quiet spots, not one busy one.",
        collisionBoxes: highways(["left", 400], ["right", 250], ["right", 560]),
        obstacles: [lake(520, 270, 200, 260), block(960, 330, 200, 140)],
        trips: [...both(0, 1, 5), ...both(3, 4, 3), ...both(1, 2, 1), ...both(0, 4, 1), ...both(1, 3, 1), ...both(0, 2, 1)],
        targets: { cars: 62, par: 3200, budget: 4200, flow: 87 },
    },
    {
        level: 19, name: "Double cross", exitAt: 760, rate: 3,
        hint: "Two streets cross the freeway. Only one of them needs to connect to it",
        lesson: "The street with no turning traffic simply flies over. The other one gets the interchange.",
        collisionBoxes: highways(["left", 230], ["right", 230], ["left", 570], ["right", 570]),
        obstacles: [park(220, 340, 220, 120), park(1000, 340, 220, 120)],
        trips: [...both(0, 1, 5), ...both(2, 3, 3), ...both(4, 5, 2), ...both(0, 4, 1), ...both(1, 5, 1), ...both(0, 5, 1), ...both(1, 4, 1)],
        targets: { cars: 56, par: 3650, budget: 4750, flow: 84 },
    },
    {
        level: 20, name: "Bottleneck", exitAt: 600, rate: 2.5,
        hint: "One bridge for four roads. Sort the traffic before it gets there",
        lesson: "A roundabout sorts the traffic on one side of the bridge, and the last road joins well away from it on the other.",
        collisionBoxes: highways(["left", 220], ["right", 220], ["left", 590]),
        obstacles: [lake(0, 370, 580, 80), lake(780, 370, 660, 80)],
        trips: [...both(0, 1, 5), ...both(2, 3, 2), ...both(1, 4, 1), ...both(0, 2, 1), ...both(0, 3, 1), ...both(2, 4, 1)],
        targets: { cars: 47, par: 2850, budget: 3750, flow: 80 },
    },
    {
        level: 21, name: "The last corner", exitAt: 420, rate: 3.5,
        hint: "C and D mostly trade with each other. Do they need the freeway for that?",
        lesson: "The freeway takes the corner in one smooth curve. C and D have their own road, with a single link to the freeway.",
        collisionBoxes: highways(["left", 420], ["top", 420], ["top", 1000]),
        obstacles: [block(560, 150, 280, 130), lake(220, 540, 240, 110), park(1080, 560, 180, 100)],
        trips: [...both(0, 1, 6), ...both(2, 3, 2), ...both(1, 4, 2), ...both(0, 2, 1), ...both(3, 4, 1), ...both(0, 3, 1)],
        targets: { cars: 66, par: 2550, budget: 3350, flow: 78 },
    },
    {
        level: 22, name: "Three exits", exitAt: 320, rate: 3.2,
        hint: "Three side roads on one freeway. Left and right turns should not wait for each other",
        lesson: "Every side road splits in two, so turning cars join the freeway at different spots.",
        collisionBoxes: highways(["top", 380], ["bottom", 720], ["top", 1060]),
        obstacles: [lake(520, 140, 400, 120), block(240, 520, 280, 130), block(920, 500, 280, 150)],
        trips: [...both(0, 1, 6), ...both(0, 2, 1), ...both(2, 3, 1), ...both(3, 4, 1), ...both(1, 4, 1), ...both(0, 3, 1), ...both(1, 3, 1)],
        targets: { cars: 63, par: 3250, budget: 4250, flow: 87 },
    },
    {
        level: 23, name: "The weave", exitAt: 480, rate: 3,
        hint: "A side road crosses the freeway, and E wants to reach both. How often do they really have to meet?",
        lesson: "Both crossings are flyovers. Corner roads near the edges take care of everyone who changes roads.",
        collisionBoxes: highways(["bottom", 360], ["top", 720], ["bottom", 1080]),
        obstacles: [park(260, 150, 260, 100), lake(620, 540, 220, 110), park(960, 150, 260, 130)],
        trips: [...both(0, 1, 6), ...both(2, 3, 2), ...both(3, 4, 2), ...both(0, 2, 1), ...both(1, 4, 1)],
        targets: { cars: 58, par: 3900, budget: 5100, flow: 88 },
    },
    {
        level: 24, name: "Harbour town", exitAt: 380, rate: 3.6,
        hint: "Trucks from the harbour, commuters from the hills. Plan it all before you draw",
        lesson: "Between E and F, a flyover with two corner roads. Between C and D, a roundabout is enough.",
        collisionBoxes: highways(["top", 360], ["bottom", 420], ["top", 1040], ["bottom", 1040]),
        obstacles: [block(520, 140, 340, 130), lake(560, 540, 320, 120), park(1180, 540, 100, 110)],
        trips: [...both(0, 1, 5), ...both(4, 5, 5), ...both(2, 3, 3), ...both(0, 2, 1), ...both(1, 4, 1), ...both(0, 3, 1), ...both(1, 5, 1)],
        targets: { cars: 73, par: 3450, budget: 4550, flow: 85 },
    },
    {
        level: 25, name: "Grand junction", rate: 3.8,
        hint: "Seven highways, and everything you have learned",
        lesson: "The freeway flies over both cross streets, corner roads connect them, and the last road splits before it joins.",
        collisionBoxes: highways(["top", 360], ["top", 720], ["top", 1080], ["bottom", 440], ["bottom", 1000]),
        obstacles: [lake(460, 150, 160, 140), lake(820, 150, 160, 140), park(580, 540, 280, 110)],
        trips: [...both(0, 1, 6), ...both(2, 5, 2), ...both(4, 6, 2), ...both(3, 5, 1), ...both(3, 6, 1), ...both(0, 2, 1), ...both(1, 4, 1), ...both(0, 5, 1), ...both(1, 6, 1)],
        targets: { cars: 75, par: 4900, budget: 6450, flow: 87 },
    },
];
