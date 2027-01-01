import { useEffect, useRef } from "react";
import { CoordinateGroup, Level } from "@/types/dataTypes";
import { CanvasManager } from "@/utils/canvasManager";
import { Seams } from "@/utils/mapSeams";
import { MapTraffic } from "@/utils/mapTraffic";

interface LevelPreviewProps {
    level: Level;
    roads: CoordinateGroup[];
    /** Finished levels keep their traffic moving on the map. */
    finished: boolean;
    /** Where it lies on the map. Leave out for a board on its own. */
    column?: number;
    columns?: number;
    /** How its roads meet those of the levels around it. */
    seams?: Seams;
    /** Its place in the traffic that all levels on the map share. */
    board?: number;
    traffic?: MapTraffic;
    /** Milliseconds before traffic starts, or null for no traffic. */
    trafficDelay?: number | null;
}

/** Miniature of a level, including any roads saved for it. */
const LevelPreview = ({ level, roads, finished, column, columns = 1, seams, board = 0, traffic, trafficDelay = 0 }: LevelPreviewProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const manager = new CanvasManager(canvasRef.current!, roads, level, {
            finished,
            map: column === undefined ? undefined : { column, columns, trafficDelay, seams, board, traffic },
        });
        return () => manager.destroy();
    }, [level, roads, finished, column, columns, trafficDelay, seams, board, traffic]);

    return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />;
};

export default LevelPreview;
