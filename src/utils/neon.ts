import { GAME_PREFERENCE } from "@/constants/settings";

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const mix = (from: string, to: string, t: number) => {
    const a = channels(from);
    const b = channels(to);
    return a.map((v, i) => Math.round(v + (b[i] - v) * t));
};

/** Colour on the shared sky-to-pink ramp, for a position from 0 (left) to 1 (right). */
export const neonAt = (position: number, alpha = 1): string => {
    const { FROM, MID, TO } = GAME_PREFERENCE.NEON;
    const t = Math.max(0, Math.min(1, position));
    const [r, g, b] = t < 0.5 ? mix(FROM, MID, t * 2) : mix(MID, TO, (t - 0.5) * 2);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};
