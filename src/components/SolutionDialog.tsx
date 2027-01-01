import { useEffect, useRef } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faXmark } from "@fortawesome/free-solid-svg-icons";
import { Level, LevelRecord } from "@/types/dataTypes";
import { formatNumber } from "@/utils/progress";
import { Solution } from "@/utils/solutions";
import LevelPreview from "./LevelPreview";

interface SolutionDialogProps {
    level: Level;
    solution: Solution;
    record?: LevelRecord;
    onClose: () => void;
}

/** Shows the best known roads of a level with traffic on them. The player still has to build them. */
const SolutionDialog = ({ level, solution: { roads, result }, record, onClose }: SolutionDialogProps) => {
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = dialogRef.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    const facts = [
        { label: "Points", value: formatNumber(result.score) },
        { label: "Your best", value: record?.score ? formatNumber(record.score) : "None yet" },
        { label: "Cars home", value: String(result.delivered) },
        { label: "Flow", value: `${result.flow}%` },
        { label: "Asphalt", value: `${formatNumber(result.used)} m` },
    ];

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="solution-title"
            className="dialog solution"
            onCancel={(event) => { event.preventDefault(); onClose(); }}
            onClick={(event) => event.target === dialogRef.current && onClose()}
        >
            <div className="flex flex-col gap-4 p-4 sm:p-6">
                <header className="flex items-center justify-between gap-4">
                    <h2 id="solution-title" className="text-2xl font-semibold">Best solution for level {level.number}</h2>
                    <button type="button" className="btn btn-quiet -mr-2" onClick={onClose} aria-label="Close">
                        <FontAwesomeIcon icon={faXmark} className="h-5 w-5" />
                    </button>
                </header>
                <div className="solution-frame">
                    <div className="board-frame">
                        <div className="board overflow-hidden rounded-2xl">
                            <LevelPreview level={level} roads={roads} finished />
                        </div>
                    </div>
                </div>
                {level.lesson && <p className="text-balance text-lg leading-snug sm:text-xl">{level.lesson}</p>}
                <dl className="grid grid-cols-3 gap-x-4 gap-y-3 sm:flex sm:justify-between">
                    {facts.map(({ label, value }) => (
                        <div key={label} className="flex flex-col-reverse">
                            <dt className="text-base leading-tight text-soft">{label}</dt>
                            <dd className="text-2xl font-semibold leading-tight tabular-nums">{value}</dd>
                        </div>
                    ))}
                </dl>
            </div>
        </dialog>
    );
};

export default SolutionDialog;
