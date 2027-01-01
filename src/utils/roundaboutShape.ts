import { Coordinate } from "@/types/dataTypes";

/** From the centre to the middle of the ring road. */
export const ROUNDABOUT_RADIUS = 58;
const CORNERS = 24;

const round = (value: number) => Math.round(value * 10) / 10;

/** The ring as a closed line, in the direction of traffic when driving on the right. */
export const circlePoints = ({ x, y }: Coordinate): Coordinate[] => {
    const centre = { x: Math.round(x), y: Math.round(y) };
    return Array.from({ length: CORNERS + 1 }, (_, i) => {
        const angle = (-2 * Math.PI * (i % CORNERS)) / CORNERS;
        return { x: round(centre.x + Math.cos(angle) * ROUNDABOUT_RADIUS), y: round(centre.y + Math.sin(angle) * ROUNDABOUT_RADIUS) };
    });
};

/**
 * Roundabouts are saved like any other road and recognised by their exact shape.
 * Returns the centre, or null for an ordinary road.
 */
export const findCentre = (points: Coordinate[]): Coordinate | null => {
    if (points.length !== CORNERS + 1) return null;
    const centre = { x: Math.round(points[0].x - ROUNDABOUT_RADIUS), y: Math.round(points[0].y) };
    const isRing = circlePoints(centre).every((point, i) => Math.abs(point.x - points[i].x) < 0.15 && Math.abs(point.y - points[i].y) < 0.15);
    return isRing ? centre : null;
};
