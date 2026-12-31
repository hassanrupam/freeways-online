import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCloud, faCloudArrowUp, faHardDrive } from "@fortawesome/free-solid-svg-icons";
import { CloudStatus } from "@/hooks/useCloudSave";

const LOOK = {
    connecting: { icon: faCloudArrowUp, text: "Saving", title: "Connecting to your saved game" },
    saving: { icon: faCloudArrowUp, text: "Saving", title: "Saving your progress" },
    saved: { icon: faCloud, text: "Saved", title: "Your progress is saved online" },
    offline: { icon: faHardDrive, text: "On this device", title: "No connection. Progress is kept on this device and saved online once you are back." },
    local: { icon: faHardDrive, text: "On this device", title: "Online saves are not set up. Progress is kept in this browser." },
};

const SaveStatus = ({ status }: { status: CloudStatus }) => {
    const { icon, text, title } = LOOK[status];
    return (
        <p role="status" title={title} className="flex items-center gap-2 px-1 text-base sm:px-2 text-muted">
            <FontAwesomeIcon icon={icon} className="h-4 w-4" />
            <span className="max-md:sr-only">{text}</span>
        </p>
    );
};

export default SaveStatus;
