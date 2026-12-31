import { Coordinate } from "@/types/dataTypes";
import { Rect } from "./CollisionBox";

const EPSILON = 1e-6;

export class IntersectionDetector {
    /** Where AB crosses CD, with `t` the position along AB (0 at A, 1 at B). */
    static getIntersection(A: Coordinate, B: Coordinate, C: Coordinate, D: Coordinate): (Coordinate & { t: number }) | null {
        const denominator = (B.x - A.x) * (D.y - C.y) - (B.y - A.y) * (D.x - C.x);
        if (denominator === 0) return null;

        const t = ((C.x - A.x) * (D.y - C.y) - (C.y - A.y) * (D.x - C.x)) / denominator;
        const u = ((C.x - A.x) * (B.y - A.y) - (C.y - A.y) * (B.x - A.x)) / denominator;

        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
            return { x: A.x + t * (B.x - A.x), y: A.y + t * (B.y - A.y), t };
        }
        return null;
    }

    /**
     * First point where AB enters the rectangle. A segment that merely starts on
     * the outline does not count, otherwise a road leaving a terminal would be
     * blocked by the edge it starts from.
     */
    static getEntryPoint(A: Coordinate, B: Coordinate, r: Rect): (Coordinate & { t: number }) | null {
        const corners = [
            { x: r.left, y: r.top },
            { x: r.right, y: r.top },
            { x: r.right, y: r.bottom },
            { x: r.left, y: r.bottom },
        ];
        let entry: (Coordinate & { t: number }) | null = null;
        corners.forEach((corner, i) => {
            const hit = this.getIntersection(A, B, corner, corners[(i + 1) % 4]);
            if (hit && hit.t > EPSILON && (!entry || hit.t < entry.t)) entry = hit;
        });
        return entry;
    }
}
