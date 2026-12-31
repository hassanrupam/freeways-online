import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faStar } from "@fortawesome/free-solid-svg-icons";

/** Row of earned and missing stars. Always paired with text for screen readers. */
const Stars = ({ earned, className = "" }: { earned: boolean[]; className?: string }) => (
    <span aria-hidden="true" className={`stars ${className}`}>
        {earned.map((isEarned, i) => (
            <FontAwesomeIcon key={i} icon={faStar} className={isEarned ? "star star-earned" : "star"} />
        ))}
    </span>
);

export default Stars;
