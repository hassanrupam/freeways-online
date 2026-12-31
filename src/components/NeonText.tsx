import { CSSProperties } from "react";
import { neonAt } from "@/utils/neon";

interface NeonTextProps {
    text: string;
    className?: string;
    /** Index of the one tube that is slightly faulty. */
    flickerIndex?: number;
    /** Seconds before the sign powers on. */
    delay?: number;
}

/** A neon sign: every letter is a tube coloured by its place on the ramp. */
const NeonText = ({ text, className = "", flickerIndex, delay = 0 }: NeonTextProps) => (
    <span className={`neon ${className}`}>
        <span className="sr-only">{text}</span>
        <span aria-hidden="true">
            {Array.from(text).map((letter, i) => (
                <span
                    key={i}
                    className={`neon-tube ${i === flickerIndex ? "neon-tube-faulty" : ""}`}
                    style={{
                        "--tube": neonAt(i / Math.max(1, text.length - 1)),
                        // Tubes strike in an uneven order, like a real sign.
                        "--strike": `${delay + ((i * 5) % 7) * 0.07}s`,
                    } as CSSProperties}
                >
                    {letter}
                </span>
            ))}
        </span>
    </span>
);

export default NeonText;
