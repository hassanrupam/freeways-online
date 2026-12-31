import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { setLevelRoads } from "./levelWiseRoadSlice";
import { recordRun, rescoreRecords, resetProgress } from "./progressSlice";
import { countTry } from "./triesSlice";
import { adoptSave } from "../actions";

/** What this browser still has to send to the database. Survives closing the page. */
export interface SyncState {
    /** Whose progress is stored locally; null for progress from before online saves. */
    owner: string | null;
    revision: number;
    /** Revision at which each level last changed. */
    levels: Record<number, number>;
    achievements: number | null;
    reset: boolean;
}

export type SentChanges = Pick<SyncState, "levels" | "achievements" | "reset">;

const initialState: SyncState = {
    owner: null,
    revision: 0,
    levels: {},
    achievements: null,
    reset: false,
};

const syncSlice = createSlice({
    name: "sync",
    initialState,
    reducers: {
        /** Clears what was sent, unless it changed again while on its way. */
        markSent: (state, action: PayloadAction<SentChanges>) => {
            const sent = action.payload;
            Object.entries(sent.levels).forEach(([level, revision]) => {
                if (state.levels[Number(level)] === revision) delete state.levels[Number(level)];
            });
            if (sent.achievements !== null && state.achievements === sent.achievements) state.achievements = null;
            if (sent.reset) state.reset = false;
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(setLevelRoads, (state, { payload }) => {
                state.levels[payload.level] = ++state.revision;
            })
            .addCase(recordRun, (state, { payload }) => {
                state.levels[payload.result.level] = ++state.revision;
                state.achievements = state.revision;
            })
            .addCase(countTry, (state, { payload: level }) => {
                state.levels[level] = ++state.revision;
            })
            .addCase(rescoreRecords, (state, { payload }) => {
                Object.keys(payload).forEach((level) => { state.levels[Number(level)] = ++state.revision; });
            })
            .addCase(resetProgress, (state) => {
                state.levels = {};
                state.achievements = null;
                state.reset = true;
            })
            .addCase(adoptSave, (state, { payload }) => ({
                ...initialState,
                revision: state.revision,
                owner: payload.owner,
            }));
    },
});

export const { markSent } = syncSlice.actions;
export default syncSlice.reducer;
