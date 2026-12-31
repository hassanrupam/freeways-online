import { CoordinateGroup, RoadsByLevel } from "@/types/dataTypes";
import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { adoptSave } from "../actions";

// Explicitly export the type
export interface LevelWiseRoadState {
    roadsByLevel: RoadsByLevel;
}

const initialState: LevelWiseRoadState = {
    roadsByLevel: {},
};

const levelWiseRoadSlice = createSlice({
    name: "levelWiseRoad",
    initialState,
    reducers: {
        setLevelRoads: (state, action: PayloadAction<{ level: number; roads: CoordinateGroup[] }>) => {
            const { level, roads } = action.payload;
            return {
                ...state,
                roadsByLevel: { ...state.roadsByLevel, [level]: roads },
            };
        },
        clearAllRoads: () => initialState,
    },
    extraReducers: (builder) => {
        builder.addCase(adoptSave, (_, { payload: { save } }) => ({
            roadsByLevel: Object.fromEntries(save.levels.map(({ level, roads }) => [level, roads])),
        }));
    },
});

export const { setLevelRoads, clearAllRoads } = levelWiseRoadSlice.actions;
export default levelWiseRoadSlice.reducer;
