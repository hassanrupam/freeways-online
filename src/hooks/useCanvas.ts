import { useEffect, useRef, useState } from "react";
import { BoardNotice, BoardStatus, CanvasManager } from "@/utils/canvasManager";
import { LevelTargets } from "@/utils/scoring";
import { CoordinateGroup, Level, RunResult } from "@/types/dataTypes";
import { store, useAppDispatch } from "@/store";
import { setLevelRoads } from "@/store/slices/levelWiseRoadSlice";

const NOTICE_MS = 2400;

const EMPTY_STATUS: BoardStatus = {
  phase: "build", roads: 0, terminals: 0, connected: 0, used: 0, canUndo: false,
  secondsLeft: 0, delivered: 0, points: 0, flow: 0, planning: false, tool: "road",
};

/** Binds one playable board to a canvas and keeps its roads saved per level. */
export const useCanvas = (level: Level, targets: LevelTargets, onFinish: (result: RunResult, roads: CoordinateGroup[]) => void) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const managerRef = useRef<CanvasManager | null>(null);
  const [status, setStatus] = useState<BoardStatus>(EMPTY_STATUS);
  const [notice, setNotice] = useState<BoardNotice | null>(null);
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (!canvasRef.current) return;
    let noticeTimer: ReturnType<typeof setTimeout>;
    // Read once: afterwards the manager is the source of truth and the store follows it.
    const { levelWiseRoad, progress } = store.getState();
    const finished = Boolean(progress.records[level.number]);
    const manager = new CanvasManager(canvasRef.current, levelWiseRoad.roadsByLevel[level.number] ?? [], level, {
      targets,
      finished,
      showGuide: level.number === 1 && !finished,
      onRoadsChange: (roads) => dispatch(setLevelRoads({ level: level.number, roads })),
      onStatusChange: setStatus,
      onFinish,
      onNotice: (next) => {
        clearTimeout(noticeTimer);
        setNotice(next);
        noticeTimer = setTimeout(() => setNotice(null), NOTICE_MS);
      },
    });
    managerRef.current = manager;
    return () => {
      clearTimeout(noticeTimer);
      manager.destroy();
      managerRef.current = null;
    };
  }, [level, targets, onFinish, dispatch]);

  return { canvasRef, managerRef, status, notice };
};
