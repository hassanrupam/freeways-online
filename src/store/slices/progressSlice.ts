import { ACHIEVEMENTS } from "@/constants/achievements";
import { CoordinateGroup, LevelRecord, RunResult } from "@/types/dataTypes";
import { RULES_VERSION } from "@/utils/scoring";
import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { adoptSave } from "../actions";

// Explicitly export the type
export interface ProgressState {
    /** Best result per finished level. */
    records: Record<number, LevelRecord>;
    /** Ids of earned achievements, oldest first. */
    achievements: string[];
}

const initialState: ProgressState = {
    records: {},
    achievements: [],
};

const progressSlice = createSlice({
    name: "progress",
    initialState,
    reducers: {
        recordRun: (state, action: PayloadAction<{ result: RunResult; roads: CoordinateGroup[]; totalLevels: number }>) => {
            const { result, roads, totalLevels } = action.payload;
            const previous = state.records[result.level];
            const isBest = !previous?.run || result.score > previous.score;
            const records = {
                ...state.records,
                [result.level]: {
                    score: isBest ? result.score : previous.score,
                    run: isBest ? roads : previous.run,
                    rules: RULES_VERSION,
                    asphalt: result.goals.asphalt || Boolean(previous?.asphalt),
                    flow: result.goals.flow || Boolean(previous?.flow),
                },
            };
            const earned = ACHIEVEMENTS
                .filter(({ id, isEarned }) => !state.achievements.includes(id) && isEarned({ result, records, totalLevels }))
                .map(({ id }) => id);
            return { records, achievements: [...state.achievements, ...earned] };
        },
        /** Replaces records whose score was earned under older rules. */
        rescoreRecords: (state, action: PayloadAction<Record<number, LevelRecord>>) => {
            Object.assign(state.records, action.payload);
        },
        resetProgress: () => initialState,
    },
    extraReducers: (builder) => {
        builder.addCase(adoptSave, (_, { payload: { save } }) => ({
            records: Object.fromEntries(save.levels.flatMap(({ level, score, asphalt, flow, run, rules }) =>
                score === null ? [] : [[level, { score, asphalt, flow, rules, run: run ?? undefined }]])),
            achievements: save.achievements,
        }));
    },
});

export const { recordRun, rescoreRecords, resetProgress } = progressSlice.actions;
export default progressSlice.reducer;
