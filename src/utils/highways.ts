import { Trip } from "@/types/dataTypes";
import { Road } from "./classes/Road";
import { isAtHead, Mouth } from "./mouths";

/** The way in and the way out of a level are its main road, however busy the others are. */
const GATES = 2;
/** Anything with more than this share of the traffic at the busiest entrance is a main road too. */
const MAIN_SHARE = 0.75;

/** What is built as a highway. Everything else is a narrower and slower local road or ramp. */
export type Highways = { mouths: boolean[]; roads: Set<Road> };

/**
 * Roads follow from their traffic: the busy ones become wide, fast highways. All
 * of them have one lane each way. `traffic` is the weight of all trips per road.
 */
export const findHighways = (mouths: Mouth[], roads: Road[], trips: Trip[], traffic: Map<Road, number>): Highways => {
    const demand = mouths.map((_, i) => trips.reduce((sum, { from, to, weight }) => sum + (from === i || to === i ? weight : 0), 0));
    const busiest = Math.max(0, ...demand);
    const isMain = demand.map((cars, i) => i < GATES || cars > busiest * MAIN_SHARE);

    const lines = roads.filter(({ kind }) => kind === "road");
    const meets = (road: Road, mouth: number) => isAtHead(mouths[mouth], road.points[0]) || isAtHead(mouths[mouth], road.getLastPoint());
    const isHighway = (road: Road) => {
        const cars = traffic.get(road) ?? 0;
        // The only road from a main entrance will carry its traffic, even if it leads nowhere yet.
        return cars > busiest * MAIN_SHARE || isMain.some((main, m) => main && meets(road, m)
            && (cars > demand[m] / 2 || !roads.some((other) => other !== road && other.isDrivable && meets(other, m))));
    };
    return { mouths: isMain, roads: new Set(lines.filter(isHighway)) };
};
