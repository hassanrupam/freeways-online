import { BUILT_IN_LEVELS, DEFAULT_MATRIX_SIZE } from "@/constants/levels";
import { LevelWiseCollisionBoxData } from "@/types/dataTypes";
import { parseCompletedLevels, parseLevelDesigns, parseMatrixSize } from "@/utils/levelSheet";
import { createSlice } from "@reduxjs/toolkit";

// Explicitly export the type
export interface GameLevelState {
    levelMatrixNumber: number;
    /** Levels the sheet marks as open from the start. */
    levelCompleted: number[];
    collisionBoxes: LevelWiseCollisionBoxData[];
    /** True while playing the bundled levels because the remote sheet failed. */
    usingBuiltInLevels: boolean;
}

const initialState: GameLevelState = {
    levelMatrixNumber: DEFAULT_MATRIX_SIZE,
    levelCompleted: [],
    collisionBoxes: BUILT_IN_LEVELS,
    usingBuiltInLevels: true,
};

const gameLevelSlice = createSlice({
    name: "gameLevel",
    initialState,
    reducers: {
        setLevelSettings: (state, action) => {
            const { payload } = action;
            return {
                ...state,
                levelMatrixNumber: parseMatrixSize(payload?.LevelMatrix),
                levelCompleted: parseCompletedLevels(payload?.Completed),
            };
        },
        resetLevelSettings: (state) => {
            return {
                ...state,
                levelMatrixNumber: initialState.levelMatrixNumber,
                levelCompleted: initialState.levelCompleted,
            };
        },
        setLevelDesign: (state, action) => {
            return {
                ...state,
                collisionBoxes: parseLevelDesigns(action.payload),
                usingBuiltInLevels: false,
            };
        },
        resetLevelDesign: (state) => {
            return {
                ...state,
                collisionBoxes: initialState.collisionBoxes,
                usingBuiltInLevels: true,
            };
        },
    },
});

export const { setLevelSettings, resetLevelSettings, setLevelDesign, resetLevelDesign } = gameLevelSlice.actions;
export default gameLevelSlice.reducer;
