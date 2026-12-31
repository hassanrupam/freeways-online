import { ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { SessionProvider } from "next-auth/react";
import { Provider } from "react-redux";
import { store } from "@/store";

export default function Providers({ children }: { children: ReactNode }) {
    return (
        <Provider store={store}>
            <SessionProvider>
                <MotionConfig reducedMotion="user">{children}</MotionConfig>
            </SessionProvider>
        </Provider>
    );
}
