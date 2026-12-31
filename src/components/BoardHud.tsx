import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faForwardFast, faStar, faTrafficLight } from "@fortawesome/free-solid-svg-icons";
import { LevelRecord } from "@/types/dataTypes";
import { BoardStatus } from "@/utils/canvasManager";
import { formatNumber } from "@/utils/progress";
import { LevelTargets, RUN_SECONDS } from "@/utils/scoring";

interface BoardHudProps {
    status: BoardStatus;
    targets: LevelTargets;
    record?: LevelRecord;
    onRun: () => void;
    onSkip: () => void;
}

const Stat = ({ label, value }: { label: string; value: string }) => (
    <div className="min-w-0">
        <dd className="text-2xl font-semibold leading-none tabular-nums sm:text-3xl">{value}</dd>
        <dt className="mt-1 truncate text-base leading-tight text-soft">{label}</dt>
    </div>
);

const BoardHud = ({ status, targets, record, onRun, onSkip }: BoardHudProps) => {
    if (status.phase === "running") {
        return (
            <div className="hud hud-running">
                <div className="hud-meter w-full lg:w-72">
                    <p className="flex justify-between gap-3 text-lg leading-tight">
                        <span>{status.delivered >= targets.cars ? "Enough cars are home" : "Cars home"}</span>
                        <span className="tabular-nums text-soft">{status.delivered} of {targets.cars}</span>
                    </p>
                    <div role="meter" aria-label="Cars home" aria-valuemin={0} aria-valuemax={targets.cars} aria-valuenow={Math.min(status.delivered, targets.cars)} className="meter">
                        <span className={`meter-fill ${status.delivered < targets.cars ? "meter-fill-over" : ""}`} style={{ transform: `scaleX(${Math.min(1, status.delivered / targets.cars)})` }} />
                    </div>
                </div>
                <dl className="grid flex-1 grid-cols-3 gap-3">
                    <Stat label="Points" value={formatNumber(status.points)} />
                    <Stat label="Flow" value={`${status.flow}%`} />
                    <Stat label="Time" value={`${status.secondsLeft} s`} />
                </dl>
                <button type="button" className="btn btn-outline" onClick={onSkip}>
                    <FontAwesomeIcon icon={faForwardFast} className="h-4 w-4" />
                    Skip
                </button>
            </div>
        );
    }

    const isLinked = status.connected === status.terminals;
    const isOverPar = status.used > targets.par;
    const goals = [
        { earned: Boolean(record), text: isLinked ? `Get ${targets.cars} cars home in ${RUN_SECONDS} s` : `Link the terminals: ${status.connected} of ${status.terminals}` },
        { earned: Boolean(record?.asphalt), text: `Use ${formatNumber(targets.par)} m or less` },
        { earned: Boolean(record?.flow), text: `Reach ${targets.flow}% flow` },
    ];

    return (
        <div className="hud">
            <div className="hud-meter">
                <p className="flex justify-between gap-3 text-base leading-tight sm:text-lg">
                    <span>Asphalt</span>
                    <span className="tabular-nums text-soft">
                        {formatNumber(Math.max(0, targets.budget - status.used))} m left
                    </span>
                </p>
                <div
                    role="meter"
                    aria-label="Asphalt used"
                    aria-valuemin={0}
                    aria-valuemax={targets.budget}
                    aria-valuenow={Math.min(status.used, targets.budget)}
                    className="meter"
                >
                    <span className={`meter-fill ${isOverPar ? "meter-fill-over" : ""}`} style={{ transform: `scaleX(${Math.min(1, status.used / targets.budget)})` }} />
                    <span className="meter-par" style={{ left: `${(targets.par / targets.budget) * 100}%` }} />
                </div>
            </div>
            <ul className="hud-goals">
                {goals.map((goal) => (
                    <li key={goal.text} className="flex items-center gap-2">
                        <FontAwesomeIcon icon={faStar} className={`star h-4 w-4 ${goal.earned ? "star-earned" : ""}`} />
                        {goal.text}
                        {goal.earned && <span className="sr-only">, star earned</span>}
                    </li>
                ))}
            </ul>
            <button type="button" className={`btn btn-primary hud-run ${isLinked && status.phase === "build" ? "hud-run-ready" : ""}`} onClick={onRun} disabled={!isLinked}>
                <FontAwesomeIcon icon={faTrafficLight} className="h-5 w-5" />
                Open to traffic
            </button>
        </div>
    );
};

export default BoardHud;
