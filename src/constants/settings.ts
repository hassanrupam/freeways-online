/**
 * Every level is authored and saved in this fixed coordinate space, then scaled
 * to whatever size the canvas is on screen. Never store screen pixels.
 */
export const WORLD = {
    WIDTH: 1440,
    HEIGHT: 800,
};

export const GAME_PREFERENCE = {
    CANVAS: {
        BACKGROUND: "#0c0718",
        /** Land that can be built on. Lighter than everything around the board. */
        GROUND: "#234a50",
        GRID: "rgba(190, 240, 235, 0.13)",
        GRID_FINE: "rgba(190, 240, 235, 0.055)",
        GRID_STEP: 160,
    },
    ROAD: {
        COLOR: "#1d1730",
        WIDTH: 50,
        EDGE: 3,
        /** Endpoints this close to a terminal snap onto it. */
        SNAP_DISTANCE: 36,
        /** Endpoints whose surface touches another road join its centre line. */
        JOIN_DISTANCE: 46,
        /** Pointer samples closer together than this are dropped. */
        MIN_POINT_DISTANCE: 8,
        MARKING: {
            LENGTH: 12,
            GAP: 20,
            WIDTH: 2.5,
            COLOR: "#fde68a",
        },
    },
    /** Gap kept between a road's edge and any obstacle. */
    OBSTACLE_CLEARANCE: 6,
    TRAFFIC: {
        MAX_SPEED: 260,
        /** Cars setting off across the whole board, shared between its terminals. */
        CARS_PER_SECOND: 2.8,
        LENGTH: 20,
        WIDTH: 10,
        COLORS: ["#e0f2fe", "#f5d0fe", "#fde68a", "#c4b5fd", "#fbcfe8"],
    },
    COLLISION_BOX: {
        SIZE: 60,
        COLOR: "#f472b6",
        GATE_SIZE: 80,
        GATE_COLOR: "#e9d5ff",
    },
    /** Left-to-right neon ramp shared by the logo, roads and route shields. */
    NEON: {
        FROM: "#38bdf8",
        MID: "#a78bfa",
        TO: "#f472b6",
    },
};
