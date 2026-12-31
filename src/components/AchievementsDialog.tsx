import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTrophy, faXmark } from "@fortawesome/free-solid-svg-icons";
import { ACHIEVEMENTS } from "@/constants/achievements";
import { useAppDispatch, useAppSelector } from "@/store";
import { clearAllRoads } from "@/store/slices/levelWiseRoadSlice";
import { resetProgress } from "@/store/slices/progressSlice";

const AchievementsDialog = ({ onClose }: { onClose: () => void }) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const dispatch = useAppDispatch();
    const earned = useAppSelector((state) => state.progress.achievements);
    const [isConfirming, setIsConfirming] = useState(false);

    useEffect(() => {
        const dialog = dialogRef.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    const startOver = () => {
        dispatch(resetProgress());
        dispatch(clearAllRoads());
        onClose();
    };

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="achievements-title"
            className="dialog"
            onCancel={(event) => { event.preventDefault(); onClose(); }}
            onClick={(event) => event.target === dialogRef.current && onClose()}
        >
            <div className="flex max-h-[inherit] flex-col">
                <header className="flex items-center justify-between gap-4 px-6 pb-3 pt-5">
                    <h2 id="achievements-title" className="text-2xl font-semibold">
                        Achievements <span className="font-normal tabular-nums text-soft">{earned.length} of {ACHIEVEMENTS.length}</span>
                    </h2>
                    <button type="button" className="btn btn-quiet -mr-2" onClick={onClose} aria-label="Close">
                        <FontAwesomeIcon icon={faXmark} className="h-5 w-5" />
                    </button>
                </header>
                <ul className="min-h-0 flex-1 overflow-y-auto px-6">
                    {ACHIEVEMENTS.map(({ id, name, description }) => {
                        const isEarned = earned.includes(id);
                        return (
                            <li key={id} className="flex items-center gap-4 border-t border-line py-2.5">
                                <FontAwesomeIcon icon={faTrophy} className={`h-6 w-6 shrink-0 ${isEarned ? "text-amber" : "text-line"}`} />
                                <div className="min-w-0 flex-1 leading-snug">
                                    <h3 className={`text-lg font-semibold ${isEarned ? "" : "text-soft"}`}>{name}</h3>
                                    <p className="text-base text-muted">{description}</p>
                                </div>
                                {isEarned && <span className="text-base text-mint">Earned</span>}
                            </li>
                        );
                    })}
                </ul>
                <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4">
                    {isConfirming ? (
                        <>
                            <p className="mr-auto text-lg leading-snug">Erase all roads, points and stars?</p>
                            <button type="button" className="btn btn-quiet" onClick={() => setIsConfirming(false)}>Keep them</button>
                            <button type="button" className="btn btn-danger" onClick={startOver}>Erase everything</button>
                        </>
                    ) : (
                        <button type="button" className="btn btn-quiet" onClick={() => setIsConfirming(true)}>Start over</button>
                    )}
                </footer>
            </div>
        </dialog>
    );
};

export default AchievementsDialog;
