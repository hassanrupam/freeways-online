import { Coordinate } from "@/types/dataTypes";
import { findCentre } from "./roundaboutShape";

/**
 * Everything built is saved as a list of points, so the kind has to follow from
 * the points alone: a roundabout is an exact circle, a ramp repeats its first
 * point, and a flyover goes one step along the upper road and back.
 */
export type RoadKind = "road" | "ramp" | "roundabout" | "flyover";

const isSame = (a: Coordinate, b: Coordinate) => a.x === b.x && a.y === b.y;
const round = (value: number) => Math.round(value * 10) / 10;

export const findKind = (points: Coordinate[]): RoadKind => {
    if (points.length === 3 && isSame(points[0], points[2]) && !isSame(points[0], points[1])) return "flyover";
    if (points.length > 2 && isSame(points[0], points[1])) return "ramp";
    return findCentre(points) ? "roundabout" : "road";
};

/** Marks a line as one-way, in the direction it was drawn. */
export const rampPoints = (line: Coordinate[]): Coordinate[] => [{ ...line[0] }, ...line];

/** Lifts the road that runs along `heading` over the one it crosses at `spot`. */
export const flyoverPoints = (spot: Coordinate, heading: Coordinate): Coordinate[] => {
    const at = { x: round(spot.x), y: round(spot.y) };
    return [at, { x: round(at.x + heading.x * 20), y: round(at.y + heading.y * 20) }, { ...at }];
};
