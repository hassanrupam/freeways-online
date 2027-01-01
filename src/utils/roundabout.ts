import { Coordinate } from "@/types/dataTypes";
import { Road } from "./classes/Road";
import { circlePoints, ROUNDABOUT_RADIUS } from "./roundaboutShape";

/** Shorter leftovers than this are not worth keeping when a road is cut. */
const SHORTEST_PIECE = 12;

const gapTo = (centre: Coordinate, point: Coordinate) => Math.hypot(point.x - centre.x, point.y - centre.y);

/** Where a road coming from `towards` meets the roundabout: straight at its centre. */
export const getRoundaboutDoor = (centre: Coordinate, towards: Coordinate): Coordinate => {
    const gap = gapTo(centre, towards);
    if (gap < 1) return { x: centre.x + ROUNDABOUT_RADIUS, y: centre.y };
    return {
        x: centre.x + (towards.x - centre.x) * (ROUNDABOUT_RADIUS / gap),
        y: centre.y + (towards.y - centre.y) * (ROUNDABOUT_RADIUS / gap),
    };
};

/** The parts of a road outside the circle, each ending exactly on it. */
const cutRoad = (road: Road, centre: Coordinate): Road[] => {
    const path = road.getPath();
    if (!road.isDrivable || road.centre || path.every((point) => gapTo(centre, point) >= ROUNDABOUT_RADIUS)) return [road];

    const pieces: Coordinate[][] = [];
    let piece: Coordinate[] = [];
    path.forEach((point, i) => {
        const isOutside = gapTo(centre, point) > ROUNDABOUT_RADIUS;
        const wasOutside = i > 0 && gapTo(centre, path[i - 1]) > ROUNDABOUT_RADIUS;
        if (isOutside) {
            if (!wasOutside && i > 0) piece.push(getRoundaboutDoor(centre, point));
            piece.push(point);
        } else if (wasOutside) {
            piece.push(getRoundaboutDoor(centre, path[i - 1]));
            pieces.push(piece);
            piece = [];
        }
    });
    if (piece.length) pieces.push(piece);
    return pieces.map((points) => Road.fromTrail(points, road.kind === "ramp" ? "ramp" : "road")).filter((cut) => cut.getLength() >= SHORTEST_PIECE);
};

/** Builds a roundabout. Roads that ran across the spot are connected to it instead. */
export const addRoundabout = (roads: Road[], centre: Coordinate): Road[] => {
    const ring = new Road(circlePoints(centre));
    return [...roads.flatMap((road) => cutRoad(road, ring.centre!)), ring];
};

/** Takes a roundabout away and lets the roads that led to it meet in the middle. */
export const removeRoundabout = (roads: Road[], ring: Road): Road[] => {
    const centre = ring.centre!;
    const touches = (point: Coordinate) => Math.abs(gapTo(centre, point) - ROUNDABOUT_RADIUS) < 3;
    const others = roads.filter((road) => road !== ring);
    const arms = others.filter((road) => road.isDrivable && !road.centre && (touches(road.points[0]) || touches(road.getLastPoint())));
    if (arms.length < 2) return others;
    return others.map((road) => arms.includes(road)
        ? Road.fromTrail([
            ...(touches(road.points[0]) ? [centre] : []),
            ...road.points,
            ...(touches(road.getLastPoint()) ? [centre] : []),
        ], road.kind === "ramp" ? "ramp" : "road")
        : road);
};
