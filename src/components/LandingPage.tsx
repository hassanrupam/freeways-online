import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { signIn, useSession } from "next-auth/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faGamepad, faRankingStar } from "@fortawesome/free-solid-svg-icons";
import { AUTHOR, getCopyright } from "@/constants/author";
import AboutDialog from "./AboutDialog";
import NeonText from "./NeonText";
import TrafficRing from "./TrafficRing";
import UserInfo from "./UserInfo";

const LandingPage = ({ googleEnabled }: { googleEnabled: boolean }) => {
  const { data: session, status } = useSession();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [showAbout, setShowAbout] = useState(false);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    try {
      await signIn("google");
    } catch {
      setIsSigningIn(false);
    }
  };

  return (
    <main className="landing relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-6 pb-28 pt-24">
      {session && (
        <div className="absolute right-5 top-5 z-10 sm:right-8 sm:top-7">
          <UserInfo user={session.user} />
        </div>
      )}

      <TrafficRing className="landing-ring" />

      <div className="relative flex flex-col items-center text-center">
        <h1 className="flex flex-col items-center">
          <NeonText text="FREEWAYS" className="landing-logo" flickerIndex={5} />
          <span className="sr-only"> </span>
          <NeonText text="ONLINE" className="landing-sublogo" delay={0.5} />
        </h1>
        <p className="mt-7 max-w-[30ch] text-balance text-xl leading-snug text-soft sm:text-2xl">
          Draw the roads, open them to traffic and keep the city out of a jam.
        </p>

        {/* Keeps its height while the session loads so nothing jumps. */}
        <div className={`mt-9 flex min-h-[7.5rem] w-64 flex-col gap-3 transition-opacity duration-300 ${status === "loading" ? "invisible opacity-0" : "opacity-100"}`}>
          {session ? (
            <Link href="/home" className="btn btn-primary btn-large">
              <FontAwesomeIcon icon={faGamepad} className="h-5 w-5" />
              Start game
            </Link>
          ) : (
            <>
              {googleEnabled && (
                <button type="button" className="btn btn-primary btn-large" onClick={handleSignIn} disabled={isSigningIn}>
                  <Image src="/assets/images/google.png" alt="" width={22} height={22} />
                  {isSigningIn ? "Opening Google" : "Sign in with Google"}
                </button>
              )}
              <Link href="/home?guest=1" className={`btn btn-large ${googleEnabled ? "btn-outline" : "btn-primary"}`}>
                Play as guest
              </Link>
            </>
          )}
        </div>
        <Link href="/leaderboard" className="btn btn-quiet mt-4">
          <FontAwesomeIcon icon={faRankingStar} className="h-5 w-5" />
          Leaderboard
        </Link>
      </div>

      <footer className="absolute inset-x-0 bottom-0 flex flex-col items-center px-4 pb-3 text-center text-base leading-snug text-soft">
        <button type="button" className="btn btn-quiet" onClick={() => setShowAbout(true)} aria-haspopup="dialog">
          Made by {AUTHOR.name}
        </button>
        <p>{getCopyright()}</p>
      </footer>
      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}
    </main>
  );
};

export default LandingPage;
