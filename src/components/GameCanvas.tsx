import { CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowLeft, faArrowsSpin, faArrowUpLong, faBridge, faEraser, faLightbulb, faRoad, faRotateLeft, faTrashCan } from "@fortawesome/free-solid-svg-icons";
import { ASSIST_CHOICE_LEVEL, TOOL_LEVELS, WORLD } from "@/constants/settings";
import { useCanvas } from "@/hooks/useCanvas";
import { useSolution } from "@/hooks/useSolution";
import { store, useAppDispatch, useAppSelector } from "@/store";
import { recordRun } from "@/store/slices/progressSlice";
import { setAssist } from "@/store/slices/settingsSlice";
import { countTry } from "@/store/slices/triesSlice";
import { CoordinateGroup, Level, RunResult, Side } from "@/types/dataTypes";
import { BoardTool } from "@/utils/canvasManager";
import { getMouth } from "@/utils/mouths";
import { getLevelTargets } from "@/utils/scoring";
import BoardHud from "./BoardHud";
import ResultPanel from "./ResultPanel";
import SolutionDialog from "./SolutionDialog";

interface GameCanvasProps {
    level: Level;
    totalLevels: number;
    /** Levels the player knows about so far. */
    shownLevels: number;
    onExit: () => void;
    onNext: () => void;
}

type Outcome = { result: RunResult; previousBest: number | null; newAchievements: string[] };

const NOTICES = {
    blocked: "Roads cannot cross this. Go around it.",
    "no-room": "A roundabout needs more room. Move it away from the edge and from obstacles.",
    "no-crossing": "Flyovers go on a spot where two roads cross. Draw the crossing first.",
    "no-flyover-room": "There is a junction too close to this crossing for a flyover.",
    "flyover-gone": "That flyover is gone: its crossing changed, or a junction came too close.",
    "assist-on": "Assist is on. Your roads are straightened and smoothed.",
    "assist-off": "Assist is off. Roads follow your hand exactly, so draw gentle bends.",
    "out-of-asphalt": "Out of asphalt. Erase a road or find a shorter route.",
};

const TOOLS: { id: BoardTool; label: string; icon: IconDefinition }[] = [
    { id: "road", label: "Road", icon: faRoad },
    { id: "ramp", label: "One-way", icon: faArrowUpLong },
    { id: "roundabout", label: "Roundabout", icon: faArrowsSpin },
    { id: "flyover", label: "Flyover", icon: faBridge },
    { id: "erase", label: "Erase", icon: faEraser },
];

/** Full class names, so the build does not take them for unused. */
const GATE_LABELS: Record<Side, string> = {
    left: "board-gate-left",
    right: "board-gate-right",
    top: "board-gate-top",
    bottom: "board-gate-bottom",
};

const isUnlocked = (tool: BoardTool, level: number) => tool === "road" || tool === "erase" || level >= TOOL_LEVELS[tool];

const GameCanvas = ({ level, totalLevels, shownLevels, onExit, onNext }: GameCanvasProps) => {
    const dispatch = useAppDispatch();
    const targets = useMemo(() => getLevelTargets(level), [level]);
    const record = useAppSelector((state) => state.progress.records[level.number]);
    // Kept from when the board opened: finishing the last level in sight must not give away that there are more.
    const [levelsInSight] = useState(shownLevels);
    const isEndOfMap = level.number === levelsInSight;
    const [outcome, setOutcome] = useState<Outcome | null>(null);

    const [showSolution, setShowSolution] = useState(false);
    const access = useSolution(level);
    const canChooseAssist = level.number >= ASSIST_CHOICE_LEVEL;
    const wantsAssist = useAppSelector((state) => state.settings.assist);
    const assist = !canChooseAssist || wantsAssist;

    const handleFinish = useCallback((result: RunResult, roads: CoordinateGroup[]) => {
        dispatch(countTry(level.number));
        const before = store.getState().progress;
        if (result.passed) dispatch(recordRun({ result, roads, totalLevels }));
        const after = store.getState().progress;
        setOutcome({
            result,
            previousBest: before.records[level.number]?.score ?? null,
            newAchievements: after.achievements.filter((id) => !before.achievements.includes(id)),
        });
    }, [dispatch, level.number, totalLevels]);

    const { canvasRef, managerRef, status, notice } = useCanvas(level, targets, assist, handleFinish);
    const { tool } = status;
    const isRunning = status.phase === "running";
    const isLinked = status.linked === status.routes;
    const getHint = () => {
        if (notice) return NOTICES[notice];
        if (isRunning) return `Get ${targets.cars} cars home before the time is up.`;
        if (tool === "roundabout") return "Place it on a junction to replace the crossing, or anywhere there is room.";
        if (tool === "flyover") return "Click a crossing to lift one road over the other. Click it again to swap them.";
        if (tool === "erase") return "Click a road, roundabout or flyover to remove it.";
        if (status.planning) return "Click to add a bend. Click a highway, a road or the last bend to finish.";
        if (tool === "ramp" && !isLinked) return "Draw in the direction cars should go. Join it to a road at a gentle angle.";
        if (status.roads === 0) return level.hint ?? "Drag from one highway to another to build a road";
        if (status.phase === "build" && isLinked) return "Every route is connected. Open the road when you are ready.";
        return "The dots on a sign show where its cars want to go. Filled dots are connected.";
    };

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            // The dialog handles its own keys.
            if (showSolution) return;
            if (event.key === "Escape") {
                if (outcome) setOutcome(null);
                else if (managerRef.current?.isPlanning) managerRef.current.cancelDrawing();
                else if (tool !== "road") managerRef.current?.setTool("road");
                else onExit();
            } else if (event.key === "Enter" && managerRef.current?.isPlanning) {
                event.preventDefault();
                managerRef.current.finishPlan();
            } else if (!outcome && (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
                event.preventDefault();
                managerRef.current?.undo();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [managerRef, onExit, outcome, showSolution, tool]);

    return (
        <div className="build relative flex h-full flex-col">
            <div className="flex min-h-0 flex-1 flex-col" inert={outcome !== null}>
                <header className="toolbar">
                    <button type="button" className="btn btn-quiet" onClick={onExit} autoFocus>
                        <FontAwesomeIcon icon={faArrowLeft} className="h-4 w-4" />
                        Map
                    </button>
                    <h1 className="text-center text-xl font-semibold tabular-nums sm:text-2xl">
                        <span className={level.name ? "max-sm:sr-only" : ""}>Level </span>{level.number}
                        {level.name && <span className="ml-2 font-normal text-soft sm:ml-2.5">{level.name}</span>}
                    </h1>
                    <div className="flex justify-end gap-0.5 sm:gap-1">
                        {access?.solution && (
                            <button type="button" className="btn btn-quiet" onClick={() => setShowSolution(true)} disabled={isRunning} title="See the best solution">
                                <FontAwesomeIcon icon={faLightbulb} className="h-4 w-4 text-amber" />
                                <span className="max-lg:sr-only">Best solution</span>
                            </button>
                        )}
                        <button type="button" className="btn btn-quiet" onClick={() => managerRef.current?.undo()} disabled={!status.canUndo || isRunning} title="Undo (Ctrl+Z)">
                            <FontAwesomeIcon icon={faRotateLeft} className="h-4 w-4" />
                            <span className="max-md:sr-only">Undo</span>
                        </button>
                        <button type="button" className="btn btn-quiet" onClick={() => managerRef.current?.clearCanvas()} disabled={(status.roads === 0 && !status.planning) || isRunning} title="Clear all roads">
                            <FontAwesomeIcon icon={faTrashCan} className="h-4 w-4" />
                            <span className="max-md:sr-only">Clear all</span>
                        </button>
                    </div>
                </header>

                <div className="min-h-0 flex-1 px-3 sm:px-6">
                    <div className="board-frame">
                        <div className="board overflow-hidden rounded-2xl">
                            <canvas
                                ref={canvasRef}
                                role="img"
                                aria-label={`Level ${level.number} board. Drag to draw roads, or click point by point.`}
                                className={`absolute inset-0 h-full w-full touch-none ${isRunning ? "" : tool === "erase" ? "cursor-pointer" : "cursor-crosshair"}`}
                                onPointerDown={(e) => {
                                    if (e.button !== 0 || !e.isPrimary) return;
                                    e.currentTarget.setPointerCapture(e.pointerId);
                                    managerRef.current?.startDrawing(e.clientX, e.clientY);
                                }}
                                onPointerMove={(e) => e.isPrimary && managerRef.current?.draw(e.clientX, e.clientY)}
                                onPointerUp={(e) => {
                                    if (!e.isPrimary) return;
                                    managerRef.current?.stopDrawing();
                                    if (e.pointerType === "touch") managerRef.current?.leave();
                                }}
                                onPointerLeave={() => managerRef.current?.leave()}
                                onPointerCancel={() => managerRef.current?.cancelDrawing()}
                                onContextMenu={(e) => { e.preventDefault(); managerRef.current?.cancelDrawing(); }}
                            />
                            {status.roads === 0 && !status.planning && level.gates.map((gate, i) => {
                                const { edge } = getMouth(level.terminals[i]);
                                return (
                                    <span
                                        key={gate.side}
                                        className={`board-gate ${GATE_LABELS[gate.side]}`}
                                        style={{
                                            "--u": edge.x / WORLD.WIDTH,
                                            "--v": edge.y / WORLD.HEIGHT,
                                        } as CSSProperties}
                                    >
                                        {i === 0 ? "Entrance" : "Exit"}
                                    </span>
                                );
                            })}
                        </div>
                    </div>
                </div>

                <div className="build-bar">
                    {!isRunning && (
                        <div role="group" aria-label="Tools" className="tools">
                            {TOOLS.filter(({ id }) => isUnlocked(id, level.number)).map(({ id, label, icon }) => (
                                <button key={id} type="button" className="tool" aria-pressed={tool === id} disabled={id === "erase" && status.roads === 0} onClick={() => managerRef.current?.setTool(id)}>
                                    <FontAwesomeIcon icon={icon} className="h-4 w-4" />
                                    {label}
                                    {!record && id in TOOL_LEVELS && TOOL_LEVELS[id as keyof typeof TOOL_LEVELS] === level.number && <span className="tool-new">New</span>}
                                </button>
                            ))}
                        </div>
                    )}
                    {!isRunning && canChooseAssist && (
                        <button type="button" role="switch" aria-checked={assist} className="assist" onClick={() => dispatch(setAssist(!assist))} title="Straighten and smooth the roads I draw">
                            <span className="assist-track" aria-hidden="true" />
                            Assist
                            {!record && level.number === ASSIST_CHOICE_LEVEL && <span className="tool-new">New</span>}
                        </button>
                    )}
                    <p role="status" className={`board-hint ${notice && !notice.startsWith("assist") ? "board-hint-notice" : ""}`}>
                        {getHint()}
                    </p>
                </div>

                <BoardHud
                    status={status}
                    targets={targets}
                    record={record}
                    onRun={() => managerRef.current?.startRun()}
                    onSkip={() => managerRef.current?.skipRun()}
                />
            </div>

            <AnimatePresence>
                {outcome && (
                    <ResultPanel
                        {...outcome}
                        access={access}
                        onShowSolution={() => setShowSolution(true)}
                        targets={targets}
                        isLastLevel={level.number === totalLevels}
                        isEndOfMap={isEndOfMap}
                        onNext={isEndOfMap ? onExit : onNext}
                        onImprove={() => setOutcome(null)}
                        onRetry={() => {
                            setOutcome(null);
                            managerRef.current?.clearCanvas();
                        }}
                    />
                )}
            </AnimatePresence>
            {showSolution && access?.solution && (
                <SolutionDialog level={level} solution={access.solution} record={record} onClose={() => setShowSolution(false)} />
            )}
        </div>
    );
};

export default GameCanvas;
