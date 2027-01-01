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
        /** The strip along the edge that only highways cross. */
        VERGE: "#1a363f",
        GRID: "rgba(190, 240, 235, 0.13)",
        GRID_FINE: "rgba(190, 240, 235, 0.055)",
        GRID_STEP: 160,
    },
    ROAD: {
        COLOR: "#1d1730",
        /** Room a road takes up: two lanes. How wide it is paved depends on its traffic. */
        WIDTH: 40,
        /** Main roads get a shoulder on either side. */
        HIGHWAY_WIDTH: 64,
        /** Quieter roads are only just wide enough for two cars. */
        LOCAL_WIDTH: 36,
        /** How far from the middle cars drive on a highway. Elsewhere it is a quarter of `WIDTH`. */
        HIGHWAY_LANE: 14,
        EDGE: 3,
        /** A one-way ramp has a single lane. */
        RAMP_WIDTH: 24,
        /** Endpoints this close to a terminal snap onto it. */
        SNAP_DISTANCE: 44,
        /** Endpoints whose surface touches another road join its centre line. */
        JOIN_DISTANCE: 40,
        /** Pointer samples closer together than this are dropped. */
        MIN_POINT_DISTANCE: 8,
        MARKING: {
            LENGTH: 12,
            GAP: 20,
            WIDTH: 2.5,
            COLOR: "#fde68a",
            /** The line between a highway and its shoulder. */
            SHOULDER: "#e9e4f5",
        },
    },
    /** Highways reach this far onto the board. Roads connect to their inner end. */
    MOUTH_LENGTH: 60,
    /** Strip along the edge of the board that only highways may cross. */
    VERGE: 100,
    /** Gap kept between a road's edge and any obstacle. */
    OBSTACLE_CLEARANCE: 13,
    TRAFFIC: {
        /** The limit on highways. */
        MAX_SPEED: 260,
        /** The limits elsewhere, as a share of it. */
        LOCAL_PACE: 0.65,
        RAMP_PACE: 0.8,
        /** Cars setting off across the whole board, unless the level says otherwise. */
        CARS_PER_SECOND: 2.4,
        LENGTH: 20,
        WIDTH: 10,
    },
    COLLISION_BOX: {
        SIZE: 60,
        COLOR: "#f472b6",
        GATE_SIZE: 80,
        /** The way in and the way out. Different, since cars wear the colour of where they are going. */
        GATE_COLORS: ["#f1f5f9", "#c084fc"],
    },
    /** Left-to-right neon ramp shared by the logo, roads and route shields. */
    NEON: {
        FROM: "#38bdf8",
        MID: "#a78bfa",
        TO: "#f472b6",
    },
};

/** The first level each tool can be used on. The road and the eraser are always there. */
export const TOOL_LEVELS = { roundabout: 3, flyover: 5, ramp: 7 };

/** From this level on, players choose whether their roads are smoothed. Before it they always are. */
export const ASSIST_CHOICE_LEVEL = 2;
