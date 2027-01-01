import { useEffect, useRef, useState } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRight, faCarBurst, faLightbulb, faTrophy } from "@fortawesome/free-solid-svg-icons";
import { ACHIEVEMENTS } from "@/constants/achievements";
import { TOOL_LEVELS } from "@/constants/settings";
import { SolutionAccess } from "@/hooks/useSolution";
import { LevelTargets, RunResult } from "@/types/dataTypes";
import { formatNumber } from "@/utils/progress";
import Stars from "./Stars";

interface ResultPanelProps {
    result: RunResult;
    targets: LevelTargets;
    previousBest: number | null;
    newAchievements: string[];
    isLastLevel: boolean;
    /** Last level on the map as the player knows it; the map may grow after this. */
    isEndOfMap: boolean;
    access: SolutionAccess | null;
    onShowSolution: () => void;
    onNext: () => void;
    onImprove: () => void;
    /** Starts the level again with an empty board. */
    onRetry: () => void;
}

const CountUp = ({ to }: { to: number }) => {
    const reducedMotion = useReducedMotion();
    const [value, setValue] = useState(reducedMotion ? to : 0);
    useEffect(() => {
        if (reducedMotion) return setValue(to);
        const controls = animate(0, to, { duration: 0.9, ease: [0.16, 1, 0.3, 1], onUpdate: (next) => setValue(Math.round(next)) });
        return () => controls.stop();
    }, [to, reducedMotion]);
    return (
        <>
            <span className="sr-only">{formatNumber(to)}</span>
            <span aria-hidden="true">{formatNumber(value)}</span>
        </>
    );
};

/** The most useful thing to try next, based on which star was missed. */
const getAdvice = ({ level, passed, gridlocked, goals, flow, used }: RunResult, targets: LevelTargets): string | null => {
    const fix = level >= TOOL_LEVELS.flyover
        ? "lift the busiest road over it with a flyover, or replace it with a roundabout"
        : level >= TOOL_LEVELS.roundabout ? "replace it with a roundabout, or give one of the roads another way" : "join the quieter road somewhere else";
    if (!passed) {
        return gridlocked
            ? `Every car was stuck waiting for another. The red ring marks where it started: ${fix}.`
            : `Cars wait wherever roads cross or join. The red ring marks the slowest junction: ${fix}.`;
    }
    if (!goals.flow) return `Flow was ${flow}% and the star needs ${targets.flow}%. Look at the junction with the red ring: ${fix}.`;
    if (!goals.asphalt) return `You used ${formatNumber(used)} m. Share more road to get down to ${formatNumber(targets.par)} m.`;
    return null;
};

/** Counts down to the best solution, then offers it. */
const SolutionOffer = ({ access, onShow }: { access: SolutionAccess | null; onShow: () => void }) => {
    if (!access) return null;
    if (access.solution) {
        return (
            <button type="button" className="btn btn-outline mt-4 min-h-12 w-full" onClick={onShow}>
                <FontAwesomeIcon icon={faLightbulb} className="h-4 w-4 text-amber" />
                See the best solution
            </button>
        );
    }
    return (
        <p className="mt-4 flex items-center justify-center gap-2.5 text-lg leading-snug text-soft">
            <FontAwesomeIcon icon={faLightbulb} className={`h-4 w-4 shrink-0 ${access.mastered ? "text-amber" : ""}`} />
            {access.mastered
                ? "You have the best score on this level."
                : `Best solution unlocks after ${access.triesLeft} more ${access.triesLeft === 1 ? "try" : "tries"}`}
        </p>
    );
};

const ResultPanel = ({ result, targets, previousBest, newAchievements, isLastLevel, isEndOfMap, access, onShowSolution, onNext, onImprove, onRetry }: ResultPanelProps) => {
    const headingRef = useRef<HTMLHeadingElement>(null);
    const advice = getAdvice(result, targets);
    const isBest = previousBest !== null && result.score > previousBest;
    const earned = [true, result.goals.asphalt, result.goals.flow];

    useEffect(() => headingRef.current?.focus(), []);

    if (!result.passed) {
        const missing = result.quota - result.delivered;
        return (
            <motion.div role="alertdialog" aria-labelledby="result-title" aria-describedby="result-advice" className="result-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                <motion.div className="result" initial={{ y: 28, scale: 0.96 }} animate={{ y: 0, scale: 1 }} transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
                    <FontAwesomeIcon icon={faCarBurst} className="mb-3 h-11 w-11 text-danger-soft" />
                    <h2 id="result-title" ref={headingRef} tabIndex={-1} className="text-3xl font-semibold outline-none">
                        {result.gridlocked ? "Gridlock" : "Traffic jam"}
                    </h2>
                    <p className="mt-1.5 text-xl text-soft">
                        {missing} {missing === 1 ? "car" : "cars"} short: {result.delivered} of {result.quota} got home
                    </p>
                    <div className="meter mt-5 w-full" aria-hidden="true">
                        <span className="meter-fill meter-fill-failed" style={{ transform: `scaleX(${result.delivered / result.quota})` }} />
                    </div>
                    <p id="result-advice" className="mt-5 text-balance text-lg leading-snug text-soft">{advice}</p>
                    <SolutionOffer access={access} onShow={onShowSolution} />
                    <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row-reverse">
                        <button type="button" className="btn btn-primary min-h-12 flex-1" onClick={onImprove}>Fix the roads</button>
                        <button type="button" className="btn btn-quiet min-h-12 flex-1" onClick={onRetry}>Start again</button>
                    </div>
                </motion.div>
            </motion.div>
        );
    }

    const rows = [
        { label: `${result.delivered} cars home`, points: result.points.cars },
        { label: `${result.nonStop} without stopping`, points: result.points.nonStop },
        { label: `${result.flow}% flow`, points: result.points.flow },
        { label: `${formatNumber(Math.max(0, result.budget - result.used))} m asphalt left`, points: result.points.asphalt },
    ];

    return (
        <motion.div
            role="dialog"
            aria-labelledby="result-title"
            className="result-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
        >
            <motion.div
                className="result"
                initial={{ y: 28, scale: 0.96 }}
                animate={{ y: 0, scale: 1 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            >
                <h2 id="result-title" ref={headingRef} tabIndex={-1} className="text-2xl font-semibold outline-none">
                    {isLastLevel ? "The last stretch is open" : `Level ${result.level} is open`}
                    <span className="sr-only">, {earned.filter(Boolean).length} of 3 stars</span>
                </h2>
                <Stars earned={earned} className="result-stars" />
                <p className="text-6xl font-semibold leading-none tabular-nums"><CountUp to={result.score} /></p>
                <p className="mt-1.5 text-lg text-soft">
                    {isBest ? "points, a new best" : previousBest !== null ? `points, best is ${formatNumber(previousBest)}` : "points"}
                </p>

                <dl className="mt-5 w-full text-lg">
                    {rows.map((row) => (
                        <div key={row.label} className="flex justify-between gap-4 border-t border-line py-1.5">
                            <dt className="text-soft">{row.label}</dt>
                            <dd className="font-medium tabular-nums">+{formatNumber(row.points)}</dd>
                        </div>
                    ))}
                </dl>

                {newAchievements.length > 0 && (
                    <ul className="mt-3 flex w-full flex-col gap-2">
                        {ACHIEVEMENTS.filter(({ id }) => newAchievements.includes(id)).map((achievement) => (
                            <li key={achievement.id} className="flex items-center gap-3 rounded-xl bg-plate-strong px-4 py-2 text-left leading-snug">
                                <FontAwesomeIcon icon={faTrophy} className="h-5 w-5 shrink-0 text-amber" />
                                <span><strong className="font-semibold">{achievement.name}</strong> <span className="text-soft">{achievement.description}</span></span>
                            </li>
                        ))}
                    </ul>
                )}

                {advice && <p className="mt-4 text-balance text-lg leading-snug text-soft">{advice}</p>}
                <SolutionOffer access={access} onShow={onShowSolution} />

                <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row-reverse">
                    <button type="button" className="btn btn-primary min-h-12 flex-1" onClick={onNext}>
                        {isEndOfMap ? "See the whole map" : "Next level"}
                        <FontAwesomeIcon icon={faArrowRight} className="h-4 w-4" />
                    </button>
                    <button type="button" className="btn btn-quiet min-h-12 flex-1" onClick={onImprove}>Improve roads</button>
                </div>
            </motion.div>
        </motion.div>
    );
};

export default ResultPanel;
