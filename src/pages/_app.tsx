import "@/styles/globals.css";
import Providers from "@/components/Providers";
import type { AppProps } from "next/app";
import Head from "next/head";

export default function App({ Component, pageProps }: AppProps) {
  return (
    <Providers>
      <Head>
        <title>Freeways Online</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="description" content="Draw roads between terminals and watch the traffic flow." />
      </Head>
      <Component {...pageProps} />
    </Providers>
  );
}
