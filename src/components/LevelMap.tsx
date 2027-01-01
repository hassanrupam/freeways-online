import { CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faLock, faPlay } from "@fortawesome/free-solid-svg-icons";
import { WORLD } from "@/constants/settings";
import { useAppSelector } from "@/store";
import { CoordinateGroup, Level } from "@/types/dataTypes";
import { getBoxRect, Rect } from "@/utils/classes/CollisionBox";
import { getMapCells } from "@/utils/levels";
import { joinBorders } from "@/utils/mapSeams";
import { MapTraffic } from "@/utils/mapTraffic";
import { neonAt } from "@/utils/neon";
import { formatNumber, isUnlocked, summarise } from "@/utils/progress";
import { countStars } from "@/utils/scoring";
import LevelPreview from "./LevelPreview";
import Stars from "./Stars";

const NO_ROADS: CoordinateGroup[] = [];
/** Beyond this many levels, moving traffic in every tile costs more than it adds. */
const MAX_LIVE_TILES = 49;
const TRAFFIC_STAGGER_MS = 60;

type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
/** Full class names, so the build does not take them for unused. */
const CORNERS: Record<Corner, string> = {
    "top-left": "level-label-top-left",
    "top-right": "level-label-top-right",
    "bottom-left": "level-label-bottom-left",
    "bottom-right": "level-label-bottom-right",
};

/** Puts the label where it hides the least: never on a terminal if that can be helped, then off roads and scenery. */
const findLabelCorner = (level: Level, roads: CoordinateGroup[], isPortrait: boolean): Corner => {
    // Share of the tile a label takes up on screen.
    const width = isPortrait ? 0.8 : 0.3;
    const height = isPortrait ? 0.24 : 0.28;
    const toScreen = (x: number, y: number) => isPortrait ? { x: y / WORLD.HEIGHT, y: x / WORLD.WIDTH } : { x: x / WORLD.WIDTH, y: y / WORLD.HEIGHT };
    const cost = (corner: Corner) => {
        const left = corner.endsWith("right") ? 1 - width : 0;
        const top = corner.startsWith("bottom") ? 1 - height : 0;
        const covers = (rect: Rect) => {
            const from = toScreen(rect.left, rect.top);
            const to = toScreen(rect.right, rect.bottom);
            return from.x < left + width && to.x > left && from.y < top + height && to.y > top;
        };
        const hidden = roads.flat().filter(({ x, y }) => covers({ left: x, top: y, right: x, bottom: y })).length;
        return level.terminals.filter((box) => covers(getBoxRect(box))).length * 1000
            + hidden * 2
            + level.obstacles.filter((o) => covers({ left: o.x, top: o.y, right: o.x + o.width, bottom: o.y + o.height })).length * 5;
    };
    return (Object.keys(CORNERS) as Corner[]).map((corner) => ({ corner, cost: cost(corner) })).sort((a, b) => a.cost - b.cost)[0].corner;
};

interface LevelMapProps {
    levels: Level[];
    /** Levels per side. */
    size: number;
    /** Levels per side when the map was last seen. A bigger map opens by zooming out from there. */
    growsFrom: number | null;
    onSelect: (level: number) => void;
    /** Level to return keyboard focus to after leaving its board. */
    lastLevel: number | null;
}

/** Level select: every board laid edge to edge as one piece of land, with one freeway spiralling out from level 1. */
const LevelMap = ({ levels, size, growsFrom, onSelect, lastLevel }: LevelMapProps) => {
    const { levelCompleted } = useAppSelector((state) => state.gameLevel);
    const roadsByLevel = useAppSelector((state) => state.levelWiseRoad.roadsByLevel);
    const records = useAppSelector((state) => state.progress.records);
    const { nextLevel } = summarise(records, levels.length);

    // Boards turn on their side in tall spaces; the map has to turn with them so
    // every gate still faces the level it leads to.
    const containerRef = useRef<HTMLDivElement>(null);
    const [isPortrait, setIsPortrait] = useState<boolean | null>(null);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setIsPortrait(entry.contentRect.height > entry.contentRect.width));
        observer.observe(containerRef.current!);
        return () => observer.disconnect();
    }, []);

    const cells = useMemo(() => getMapCells(size), [size]);
    const { seams, traffic } = useMemo(() => {
        const { seams, connections } = joinBorders(levels, size);
        return { seams, traffic: new MapTraffic(connections, size) };
    }, [levels, size]);
    const corners = useMemo(
        () => levels.map((level) => findLabelCorner(level, roadsByLevel[level.number] ?? NO_ROADS, Boolean(isPortrait))),
        [levels, roadsByLevel, isPortrait],
    );

    return (
        <div ref={containerRef} className="board-frame">
            {isPortrait !== null && (
                <div className="board level-map">
                    <motion.ol
                        className="level-grid"
                        // At this scale the old levels fill the frame exactly as they did before.
                        initial={{ scale: growsFrom && growsFrom < size ? size / growsFrom : 1 }}
                        animate={{ scale: 1 }}
                        transition={{ delay: 0.8, duration: 1.8, ease: [0.65, 0, 0.2, 1] }}
                        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${size}, minmax(0, 1fr))` }}
                    >
                        {levels.map((level, i) => {
                            const { number } = level;
                            const { x, y } = cells[i];
                            const record = records[number];
                            const isOpen = isUnlocked(number, records, levelCompleted);
                            const label = record
                                ? `Level ${number}, ${countStars(record)} of 3 stars, ${formatNumber(record.score)} points`
                                : isOpen ? `Level ${number}` : `Level ${number}, locked. Finish level ${number - 1} first.`;
                            return (
                                <li key={number} className="level-cell" style={{ gridColumn: (isPortrait ? y : x) + 1, gridRow: (isPortrait ? x : y) + 1 }}>
                                    <button
                                        type="button"
                                        autoFocus={number === lastLevel}
                                        disabled={!isOpen}
                                        onClick={() => onSelect(number)}
                                        aria-label={label}
                                        title={isOpen ? undefined : `Finish level ${number - 1} to unlock`}
                                        className={`level-tile ${number === nextLevel ? "level-tile-next" : ""}`}
                                        style={{ "--lane": neonAt((x + 0.5) / size) } as CSSProperties}
                                    >
                                        <LevelPreview
                                            level={level}
                                            roads={roadsByLevel[number] ?? NO_ROADS}
                                            finished={Boolean(record)}
                                            column={x}
                                            columns={size}
                                            seams={seams[i]}
                                            board={i}
                                            traffic={traffic}
                                            trafficDelay={levels.length <= MAX_LIVE_TILES ? 300 + i * TRAFFIC_STAGGER_MS : null}
                                        />
                                        <span className={`level-label ${CORNERS[corners[i]]}`} aria-hidden="true">
                                            <span className="level-name">
                                                {!isOpen && <FontAwesomeIcon icon={faLock} className="level-lock" />}
                                                <span className="level-word">Level</span> {number}
                                            </span>
                                            {record && <Stars earned={[true, record.asphalt, record.flow]} className="level-stars" />}
                                        </span>
                                        {isOpen && !record && <FontAwesomeIcon icon={faPlay} className="level-play" />}
                                    </button>
                                </li>
                            );
                        })}
                    </motion.ol>
                </div>
            )}
        </div>
    );
};

export default LevelMap;
