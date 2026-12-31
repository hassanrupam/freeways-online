import { faArrowRightFromBracket } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { Session } from "next-auth";
import { signOut } from "next-auth/react";
import Image from "next/image";

const UserInfo = ({ user }: { user: Session["user"] }) => {
    const label = user.name || user.email || "Player";

    return (
        <div className="flex items-center gap-3">
            {user.image ? (
                <Image src={user.image} width={40} height={40} alt="" className="h-10 w-10 rounded-full object-cover" />
            ) : (
                <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-plate-strong text-lg font-semibold">
                    {label.charAt(0).toUpperCase()}
                </span>
            )}
            <span className="hidden max-w-[24ch] truncate text-lg sm:block">{label}</span>
            <button type="button" className="btn btn-quiet" onClick={() => signOut()}>
                <FontAwesomeIcon icon={faArrowRightFromBracket} className="h-4 w-4" />
                Sign out
            </button>
        </div>
    );
};

export default UserInfo;
