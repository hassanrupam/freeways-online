import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { adoptSave } from "../actions";
import { resetProgress } from "./progressSlice";

/** How often each level was opened to traffic, passed or not. */
export interface TriesState {
    byLevel: Record<number, number>;
}

const initialState: TriesState = { byLevel: {} };

const triesSlice = createSlice({
    name: "tries",
    initialState,
    reducers: {
        countTry: (state, { payload: level }: PayloadAction<number>) => {
            state.byLevel[level] = (state.byLevel[level] ?? 0) + 1;
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(resetProgress, () => initialState)
            .addCase(adoptSave, (_, { payload: { save } }) => ({
                byLevel: Object.fromEntries(save.levels.filter(({ tries }) => tries > 0).map(({ level, tries }) => [level, tries])),
            }));
    },
});

export const { countTry } = triesSlice.actions;
export default triesSlice.reducer;
