import { CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { AnimatePresence, motion } from "framer-motion";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRightFromBracket, faRankingStar, faRotateRight, faStar, faTrophy } from "@fortawesome/free-solid-svg-icons";
import { useCloudSave } from "@/hooks/useCloudSave";
import { API_ENDPOINTS } from "@/constants/static";
import { store, useAppDispatch, useAppSelector } from "@/store";
import { resetLevelDesign, resetLevelSettings, setLevelDesign, setLevelSettings } from "@/store/slices/gameLevelSlice";
import { startLoading, stopLoading } from "@/store/slices/globalSlice";
import { setLevelRoads } from "@/store/slices/levelWiseRoadSlice";
import { rescoreRecords } from "@/store/slices/progressSlice";
import { Side } from "@/types/dataTypes";
import { buildLevels, getMapCells } from "@/utils/levels";
import { formatNumber, getShownSize, summarise } from "@/utils/progress";
import { evaluateRoads, RULES_VERSION, STARS_PER_LEVEL } from "@/utils/scoring";
import { getApiFromOutboundMiddleware } from "@/utils/requests/internalRequestHelper";
import AchievementsDialog from "./AchievementsDialog";
import FancyFullScreenLoader from "./FancyFullScreenLoader";
import GameCanvas from "./GameCanvas";
import LevelMap from "./LevelMap";
import NeonText from "./NeonText";
import SaveStatus from "./SaveStatus";

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

type Shift = { x: number; y: number };

/** Null zooms between map and board; otherwise the view drives into the next level. */
type Travel = Shift | null;

const HEADINGS: Record<Side, Shift> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

const boardVariants = {
  enter: (travel: Travel) => travel
    ? { x: `${travel.x * 100}%`, y: `${travel.y * 100}%`, opacity: 1, scale: 1 }
    : { x: 0, y: 0, opacity: 0, scale: 0.94 },
  rest: { x: 0, y: 0, opacity: 1, scale: 1, transition: { duration: 0.45, ease: EASE_OUT } },
  leave: (travel: Travel) => travel
    ? { x: `${travel.x * -100}%`, y: `${travel.y * -100}%`, opacity: 1, transition: { duration: 0.26, ease: [0.5, 0, 0.9, 0.4] as const } }
    : { opacity: 0, scale: 0.94, transition: { duration: 0.12 } },
};

const GridCanvas = () => {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [lastLevel, setLastLevel] = useState<number | null>(null);
  const [travel, setTravel] = useState<Travel>(null);
  const [showAchievements, setShowAchievements] = useState(false);
  const { collisionBoxes, levelMatrixNumber, levelCompleted, usingBuiltInLevels } = useAppSelector((state) => state.gameLevel);
  const { records, achievements } = useAppSelector((state) => state.progress);
  const levels = useMemo(() => buildLevels(collisionBoxes, levelMatrixNumber), [collisionBoxes, levelMatrixNumber]);
  const { status: saveStatus, connect } = useCloudSave(selectedLevel !== null);
  const shownSize = getShownSize(records, levelCompleted, levelMatrixNumber);
  const shownLevels = useMemo(() => levels.slice(0, shownSize * shownSize), [levels, shownSize]);
  const summary = summarise(records, shownLevels.length);
  // Size of the map when it was last on screen, to show it growing afterwards.
  const [lastSize, setLastSize] = useState<number | null>(null);
  const { isLoading } = useAppSelector((state) => state.global);

  const loadLevels = useCallback(async () => {
    dispatch(startLoading());
    await Promise.all([
      getApiFromOutboundMiddleware(
        API_ENDPOINTS.GAME_SETTINGS,
        (response) => dispatch(setLevelSettings(response[0])),
        () => dispatch(resetLevelSettings())
      ),
      getApiFromOutboundMiddleware(
        API_ENDPOINTS.LEVEL_DESIGN,
        (response) => dispatch(setLevelDesign(response)),
        () => dispatch(resetLevelDesign())
      ),
      // Before the map shows, so it never opens with someone's older progress.
      connect(),
    ]);
    dispatch(stopLoading());
  }, [connect, dispatch]);

  useEffect(() => {
    loadLevels();
  }, [loadLevels]);

  // Scores from older rules cannot be compared, so their roads are scored again.
  useEffect(() => {
    if (isLoading) return;
    const { progress, levelWiseRoad } = store.getState();
    const outdated = levels.filter(({ number }) => progress.records[number] && progress.records[number].rules !== RULES_VERSION);
    if (!outdated.length) return;
    const unusable: number[] = [];
    dispatch(rescoreRecords(Object.fromEntries(outdated.map((level) => {
      const { asphalt, flow, run = levelWiseRoad.roadsByLevel[level.number] ?? [] } = progress.records[level.number];
      const result = evaluateRoads(level, run);
      if (!result?.passed) unusable.push(level.number);
      return [level.number, { asphalt, flow, rules: RULES_VERSION, ...(result?.passed ? { score: result.score, run } : { score: 0 }) }];
    }))));
    // Roads that no longer fit a redesigned level would only be in the way.
    unusable
      .filter((level) => levelWiseRoad.roadsByLevel[level]?.length && !evaluateRoads(levels[level - 1], levelWiseRoad.roadsByLevel[level]))
      .forEach((level) => dispatch(setLevelRoads({ level, roads: [] })));
  }, [dispatch, isLoading, levels, records]);

  // The view zooms into the level that was picked, and back out from it.
  const zoomOrigin = useMemo(() => {
    const cell = lastLevel ? getMapCells(shownSize)[lastLevel - 1] : null;
    if (!cell) return "50% 50%";
    const [column, row] = window.matchMedia("(orientation: portrait)").matches ? [cell.y, cell.x] : [cell.x, cell.y];
    return [column, row].map((place) => `${((place + 0.5) / shownSize) * 100}%`).join(" ");
  }, [lastLevel, shownSize]);

  const selectLevel = (level: number) => {
    setLastSize(shownSize);
    setTravel(null);
    setSelectedLevel(level);
    setLastLevel(level);
  };
  const exitLevel = useCallback(() => {
    setTravel(null);
    setSelectedLevel(null);
  }, []);
  const driveToNextLevel = (from: number) => {
    const { x, y } = HEADINGS[levels[from - 1].gates[1].side];
    // Boards are turned on their side in portrait, and the way out turns with them.
    setTravel(window.matchMedia("(orientation: portrait)").matches ? { x: y, y: x } : { x, y });
    setSelectedLevel(from + 1);
    setLastLevel(from + 1);
  };

  return (
    <main className="game h-dvh w-full overflow-hidden" style={{ "--zoom-origin": zoomOrigin } as CSSProperties}>
      <FancyFullScreenLoader loading={isLoading} />
      {!isLoading && (
        <AnimatePresence mode="wait" initial={false} custom={travel}>
          {selectedLevel === null ? (
            <motion.div
              key="map"
              className="flex h-full flex-col"
              style={{ transformOrigin: "var(--zoom-origin)" }}
              initial={{ opacity: 0, scale: 2 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 2, transition: { duration: 0.2, ease: [0.5, 0, 0.9, 0.4] } }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            >
              <header className="toolbar">
                <h1>
                  <NeonText text="FREEWAYS" className="toolbar-logo" />
                  <span className="sr-only"> levels</span>
                </h1>
                <button type="button" className="btn btn-quiet gap-4 tabular-nums" onClick={() => setShowAchievements(true)} title="Achievements">
                  <span className="max-sm:sr-only">{formatNumber(summary.points)} points</span>
                  <span className="flex items-center gap-1.5">
                    <FontAwesomeIcon icon={faStar} className="star star-earned h-4 w-4" />
                    {summary.stars}<span className="sr-only"> of {shownLevels.length * STARS_PER_LEVEL} stars</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <FontAwesomeIcon icon={faTrophy} className="h-4 w-4 text-amber" />
                    {achievements.length}<span className="sr-only"> achievements</span>
                  </span>
                </button>
                <div className="flex items-center justify-end">
                  <SaveStatus status={saveStatus} />
                  <Link href="/leaderboard" className="btn btn-quiet">
                    <FontAwesomeIcon icon={faRankingStar} className="h-5 w-5" />
                    <span className="max-lg:sr-only">Leaderboard</span>
                  </Link>
                  {usingBuiltInLevels && (
                    <button type="button" className="btn btn-quiet max-sm:hidden" onClick={loadLevels} title="Playing the built-in levels. Try loading the online ones again.">
                      <FontAwesomeIcon icon={faRotateRight} className="h-4 w-4" />
                      <span className="sr-only">Reload online levels</span>
                    </button>
                  )}
                  <button type="button" className="btn btn-quiet" onClick={() => router.push("/")}>
                    <FontAwesomeIcon icon={faArrowRightFromBracket} className="h-4 w-4" />
                    <span className="max-sm:sr-only">Exit game</span>
                  </button>
                </div>
              </header>
              <p className="map-brief">
                {summary.nextLevel === null
                  ? `The whole freeway is open. ${summary.stars === shownLevels.length * STARS_PER_LEVEL ? "Every star is yours." : `${shownLevels.length * STARS_PER_LEVEL - summary.stars} stars left to earn.`}`
                  : summary.finished === 0
                    ? `Build one freeway through all ${shownLevels.length} levels. Start at level 1.`
                    : shownSize > 3 && summary.nextLevel === (shownSize - 2) ** 2 + 1
                      ? `The freeway goes on! ${shownLevels.length - (shownSize - 2) ** 2} new levels, starting at level ${summary.nextLevel}.`
                      : `${summary.finished} of ${shownLevels.length} levels open. The road continues at level ${summary.nextLevel}.`}
              </p>
              <div className="min-h-0 flex-1 px-3 pb-3 sm:px-6 sm:pb-6">
                <LevelMap levels={shownLevels} size={shownSize} growsFrom={lastSize} onSelect={selectLevel} lastLevel={lastLevel} />
              </div>
            </motion.div>
          ) : (
            <motion.div
              key={`board-${selectedLevel}`}
              className="h-full"
              custom={travel}
              variants={boardVariants}
              initial="enter"
              animate="rest"
              exit="leave"
            >
              <GameCanvas
                level={levels[selectedLevel - 1]}
                totalLevels={levels.length}
                shownLevels={shownLevels.length}
                onExit={exitLevel}
                onNext={() => driveToNextLevel(selectedLevel)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      )}
      {showAchievements && <AchievementsDialog onClose={() => setShowAchievements(false)} />}
    </main>
  );
};

export default GridCanvas;
