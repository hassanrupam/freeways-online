import { useEffect, useRef } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowUpRightFromSquare, faXmark } from "@fortawesome/free-solid-svg-icons";
import { AUTHOR, getCopyright } from "@/constants/author";

/** Who made the game, how to reach them and who owns it. */
const AboutDialog = ({ onClose }: { onClose: () => void }) => {
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = dialogRef.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="about-title"
            className="dialog"
            onCancel={(event) => { event.preventDefault(); onClose(); }}
            onClick={(event) => event.target === dialogRef.current && onClose()}
        >
            <div className="px-6 pb-6 pt-5">
                <header className="flex items-center justify-between gap-4">
                    <h2 id="about-title" className="text-2xl font-semibold">About Freeways Online</h2>
                    <button type="button" className="btn btn-quiet -mr-2" onClick={onClose} aria-label="Close">
                        <FontAwesomeIcon icon={faXmark} className="h-5 w-5" />
                    </button>
                </header>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-line pt-5">
                    <div className="leading-snug">
                        <p className="text-2xl font-semibold">{AUTHOR.name}</p>
                        <p className="text-lg text-soft">{AUTHOR.role}</p>
                    </div>
                    <ul className="flex flex-wrap gap-2">
                        {AUTHOR.links.map(({ label, href }) => (
                            <li key={label}>
                                <a href={href} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
                                    {label}
                                    <FontAwesomeIcon icon={faArrowUpRightFromSquare} className="h-3.5 w-3.5" />
                                </a>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="mt-5 border-t border-line pt-5 text-lg leading-snug">
                    <p>{getCopyright()}</p>
                    <p className="mt-2 text-base text-muted">
                        The game, its levels and its code may not be copied, changed or published elsewhere without written permission.
                        The Barlow typeface is used under the SIL Open Font License.
                    </p>
                </div>
            </div>
        </dialog>
    );
};

export default AboutDialog;
