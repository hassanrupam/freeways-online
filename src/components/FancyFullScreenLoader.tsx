import { motion, AnimatePresence } from "framer-motion";

interface FancyFullScreenLoaderProps {
  loading: boolean;
  message?: string;
}

const FancyFullScreenLoader = ({
  loading,
  message = "Loading levels",
}: FancyFullScreenLoaderProps) => {
  return (
    <AnimatePresence>
      {loading && (
        <motion.div
          key="loader"
          role="status"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-night"
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="loader-road" aria-hidden="true" />
          <p className="text-lg text-muted">{message}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default FancyFullScreenLoader;
