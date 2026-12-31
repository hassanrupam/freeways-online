import LandingPage from "@/components/LandingPage";
import type { GetServerSideProps } from "next";

type Props = { googleEnabled: boolean };

export const getServerSideProps: GetServerSideProps<Props> = async () => ({
  props: {
    googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  },
});

const App = ({ googleEnabled }: Props) => <LandingPage googleEnabled={googleEnabled} />;

export default App;
