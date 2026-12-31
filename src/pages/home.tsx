import FancyFullScreenLoader from "@/components/FancyFullScreenLoader";
import GridCanvas from "@/components/GridCanvas";
import { persistor } from "@/store";
import { useSession } from "next-auth/react";
import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect } from "react";
import { PersistGate } from "redux-persist/integration/react";

const Home = () => {
  const router = useRouter();
  const { status } = useSession();
  const isGuest = router.query.guest === "1";
  const canPlay = isGuest || status === "authenticated";
  const mustLeave = router.isReady && !isGuest && status === "unauthenticated";

  useEffect(() => {
    if (mustLeave) router.replace("/");
  }, [mustLeave, router]);

  return (
    <>
      <Head>
        <title>Levels | Freeways Online</title>
      </Head>
      {canPlay ? (
        // Wait for saved roads, otherwise the first board would open empty.
        <PersistGate loading={<FancyFullScreenLoader loading />} persistor={persistor}>
          <GridCanvas />
        </PersistGate>
      ) : (
        <FancyFullScreenLoader loading />
      )}
    </>
  );
};

export default Home;
