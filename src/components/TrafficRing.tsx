import { useEffect, useRef } from "react";
import { neonAt } from "@/utils/neon";

type Lane = { rx: number; ry: number; rotation: number; drift: number; cars: { offset: number; speed: number; size: number }[] };

const TAU = Math.PI * 2;
const TRAIL_STEPS = 22;
const TRAIL_LENGTH = 0.5;
const MAX_PIXEL_RATIO = 2;

/** Fixed layout, in units of the ring radius, so every visit gets the same drawing. */
const LANES: Lane[] = [
    { rx: 1, ry: 0.93, rotation: 0.3, drift: 0.02, cars: [{ offset: 0, speed: 0.34, size: 1 }, { offset: 2.4, speed: 0.34, size: 0.8 }, { offset: 4.1, speed: 0.34, size: 1 }] },
    { rx: 0.95, ry: 1, rotation: 1.1, drift: -0.016, cars: [{ offset: 1, speed: -0.27, size: 1 }, { offset: 3.7, speed: -0.27, size: 0.9 }] },
    { rx: 0.92, ry: 0.86, rotation: 2.2, drift: 0.013, cars: [{ offset: 0.6, speed: 0.42, size: 0.8 }, { offset: 3.2, speed: 0.42, size: 1 }] },
    { rx: 0.97, ry: 0.9, rotation: 2.9, drift: -0.022, cars: [{ offset: 5, speed: -0.38, size: 0.9 }, { offset: 1.9, speed: -0.38, size: 0.7 }] },
    { rx: 0.88, ry: 0.94, rotation: 0.8, drift: 0.018, cars: [{ offset: 2.8, speed: 0.3, size: 0.8 }] },
];

/** The ring road behind the logo: night traffic seen as a long exposure. */
const TrafficRing = ({ className = "" }: { className?: string }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current!;
        const ctx = canvas.getContext("2d")!;
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        let frame = 0;

        const draw = (now: number) => {
            const { width, height } = canvas;
            const time = reducedMotion.matches ? 0 : now / 1000;
            const scale = canvas.width / (canvas.clientWidth || 1);
            const radius = Math.min(width, height) / 2 - 14 * scale;
            ctx.clearRect(0, 0, width, height);
            ctx.lineCap = "butt";
            ctx.globalCompositeOperation = "lighter";

            const rail = ctx.createLinearGradient(width / 2 - radius, 0, width / 2 + radius, 0);
            [0, 0.5, 1].forEach((stop) => rail.addColorStop(stop, neonAt(stop, 0.42)));

            LANES.forEach((lane) => {
                const rotation = lane.rotation + time * lane.drift;
                const cos = Math.cos(rotation);
                const sin = Math.sin(rotation);
                const at = (angle: number) => {
                    const x = Math.cos(angle) * lane.rx * radius;
                    const y = Math.sin(angle) * lane.ry * radius;
                    return { x: width / 2 + x * cos - y * sin, y: height / 2 + x * sin + y * cos };
                };

                ctx.strokeStyle = rail;
                ctx.lineWidth = 1.2 * scale;
                ctx.beginPath();
                ctx.ellipse(width / 2, height / 2, lane.rx * radius, lane.ry * radius, rotation, 0, TAU);
                ctx.stroke();

                lane.cars.forEach((car) => {
                    const head = car.offset + time * car.speed;
                    const direction = Math.sign(car.speed);
                    let previous = at(head);
                    for (let step = 1; step <= TRAIL_STEPS; step++) {
                        const point = at(head - direction * (step / TRAIL_STEPS) * TRAIL_LENGTH);
                        const fade = (1 - step / TRAIL_STEPS) ** 2;
                        const position = (point.x - (width / 2 - radius)) / (radius * 2);
                        ctx.beginPath();
                        ctx.moveTo(previous.x, previous.y);
                        ctx.lineTo(point.x, point.y);
                        ctx.strokeStyle = neonAt(position, fade * 0.2);
                        ctx.lineWidth = 9 * car.size * scale;
                        ctx.stroke();
                        ctx.strokeStyle = neonAt(position, fade);
                        ctx.lineWidth = 2.6 * car.size * scale;
                        ctx.stroke();
                        previous = point;
                    }
                    const tip = at(head);
                    ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
                    ctx.beginPath();
                    ctx.arc(tip.x, tip.y, 1.9 * car.size * scale, 0, TAU);
                    ctx.fill();
                });
            });
            ctx.globalCompositeOperation = "source-over";
            if (!reducedMotion.matches) schedule();
        };
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(draw);
        };

        const observer = new ResizeObserver(() => {
            const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
            canvas.width = Math.round(canvas.clientWidth * ratio);
            canvas.height = Math.round(canvas.clientHeight * ratio);
            draw(performance.now());
        });
        observer.observe(canvas);
        reducedMotion.addEventListener("change", schedule);

        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
            reducedMotion.removeEventListener("change", schedule);
        };
    }, []);

    return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
};

export default TrafficRing;
