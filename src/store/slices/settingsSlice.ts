import { createSlice, PayloadAction } from "@reduxjs/toolkit";

/** How the player likes to play. Kept in this browser, apart from the progress. */
export interface SettingsState {
    /** Drawn roads are straightened and their bends rounded. */
    assist: boolean;
}

const initialState: SettingsState = { assist: true };

const settingsSlice = createSlice({
    name: "settings",
    initialState,
    reducers: {
        setAssist: (state, { payload }: PayloadAction<boolean>) => {
            state.assist = payload;
        },
    },
});

export const { setAssist } = settingsSlice.actions;
export default settingsSlice.reducer;
