import { FormEvent, useEffect, useState } from "react";
import type { GetServerSideProps } from "next";
import Head from "next/head";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/router";
import { signIn } from "next-auth/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowLeft, faTrophy } from "@fortawesome/free-solid-svg-icons";
import NeonText from "@/components/NeonText";
import { LeaderboardEntry, LeaderboardResponse } from "@/types/saveTypes";
import { formatNumber } from "@/utils/progress";

type Props = { googleEnabled: boolean };

export const getServerSideProps: GetServerSideProps<Props> = async () => ({
  props: { googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) },
});

const MEDALS = ["text-amber", "text-soft", "text-[#d99a6c]"];

const request = async (name?: string | null): Promise<LeaderboardResponse> => {
  const response = await fetch("/api/leaderboard", name === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
};

const Row = ({ entry }: { entry: LeaderboardEntry }) => (
  <tr className={entry.isYou ? "ranking-you" : ""} aria-current={entry.isYou || undefined}>
    <td className="w-14 pl-3 tabular-nums text-soft">
      {entry.rank <= 3 && entry.points > 0
        ? <><FontAwesomeIcon icon={faTrophy} className={`h-5 w-5 ${MEDALS[entry.rank - 1]}`} /><span className="sr-only">{entry.rank}</span></>
        : entry.rank}
    </td>
    <td className="max-w-0 font-medium">
      <span className="flex gap-1.5">
        <span className="truncate">{entry.name}</span>
        {entry.isYou && <span className="shrink-0 font-normal text-muted">(you)</span>}
      </span>
    </td>
    <td className="w-16 text-right tabular-nums text-soft">{entry.levels}</td>
    <td className="w-24 pr-3 text-right font-semibold tabular-nums">{formatNumber(entry.points)}</td>
  </tr>
);

const Leaderboard = ({ googleEnabled }: Props) => {
  const router = useRouter();
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const load = () => {
    setLoadError(false);
    request().then(setBoard, () => setLoadError(true));
  };
  useEffect(load, []);

  const save = async (next: string | null) => {
    setIsSaving(true);
    setNameError(null);
    try {
      setBoard(await request(next));
      setIsEditing(false);
    } catch (error) {
      setNameError((error as Error).message);
    } finally {
      setIsSaving(false);
    }
  };
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    save(name);
  };

  const isOutsideList = board?.you && !board.entries.some((entry) => entry.isYou);

  return (
    <>
      <Head>
        <title>Leaderboard | Freeways Online</title>
      </Head>
      <main className="game min-h-dvh">
        <header className="toolbar">
          <button type="button" className="btn btn-quiet" onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}>
            <FontAwesomeIcon icon={faArrowLeft} className="h-4 w-4" />
            Back
          </button>
          <NeonText text="FREEWAYS" className="toolbar-logo" />
        </header>

        <div className="mx-auto w-full max-w-2xl px-4 pb-12 pt-4 sm:pt-8">
          <h1 className="text-4xl font-semibold">Leaderboard</h1>
          <p className="mt-2 text-lg text-soft sm:text-xl">Best score on every level, added up.</p>

          <section aria-label="Your name" className="mt-6 rounded-2xl bg-plate p-5">
            {!board ? (
              <p className="flex min-h-12 items-center text-lg text-soft">{loadError ? "Your place could not be loaded." : "Looking up your place"}</p>
            ) : board.name && !isEditing ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
                <p className="mr-auto text-lg leading-snug sm:text-xl">
                  {board.you
                    ? <>You are <strong className="font-semibold">number {board.you.rank}</strong> as {board.name}</>
                    : <>Finish a level to put <strong className="font-semibold">{board.name}</strong> on the board</>}
                </p>
                <button type="button" className="btn btn-quiet" onClick={() => { setName(board.name!); setIsEditing(true); }}>Change name</button>
                <button type="button" className="btn btn-quiet" onClick={() => save(null)} disabled={isSaving}>Leave</button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate>
                <label htmlFor="player-name" className="text-lg sm:text-xl">
                  {board.name ? "New name" : "Join with a name everyone can see"}
                </label>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    id="player-name"
                    className="field flex-1"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={20}
                    autoComplete="nickname"
                    placeholder="Player name"
                    aria-invalid={nameError !== null}
                    aria-describedby={nameError ? "name-error" : undefined}
                  />
                  <button type="submit" className="btn btn-primary min-h-12 px-6" disabled={isSaving}>{board.name ? "Save name" : "Join"}</button>
                  {isEditing && <button type="button" className="btn btn-quiet min-h-12" onClick={() => { setIsEditing(false); setNameError(null); }}>Cancel</button>}
                </div>
                {nameError && <p id="name-error" role="alert" className="mt-2 text-lg text-danger-soft">{nameError}</p>}
              </form>
            )}
            {board && !board.isSignedIn && googleEnabled && (
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                <p className="mr-auto text-lg leading-snug text-soft">Sign in to keep your score on every device.</p>
                <button type="button" className="btn btn-outline" onClick={() => signIn("google", { callbackUrl: "/home" })}>
                  <Image src="/assets/images/google.png" alt="" width={20} height={20} />
                  Sign in with Google
                </button>
              </div>
            )}
          </section>

          <section aria-label="Ranking" className="mt-6">
            {loadError ? (
              <div className="flex flex-col items-start gap-4 py-6">
                <p className="text-xl">The leaderboard could not be loaded.</p>
                <button type="button" className="btn btn-outline" onClick={load}>Try again</button>
              </div>
            ) : board && board.entries.length === 0 ? (
              <div className="flex flex-col items-start gap-4 py-6">
                <p className="text-xl">Nobody is on the board yet. The first place is free.</p>
                <Link href="/home?guest=1" className="btn btn-primary min-h-12 px-6">Play now</Link>
              </div>
            ) : board && (
              <table className="ranking">
                <thead>
                  <tr>
                    <th scope="col" className="pl-3">Rank</th>
                    <th scope="col">Player</th>
                    <th scope="col" className="text-right">Levels</th>
                    <th scope="col" className="pr-3 text-right">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {board.entries.map((entry, i) => <Row key={i} entry={entry} />)}
                  {isOutsideList && <Row entry={board.you!} />}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </main>
    </>
  );
};

export default Leaderboard;
