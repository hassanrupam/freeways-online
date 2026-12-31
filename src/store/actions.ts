import { ProgressResponse } from "@/types/saveTypes";
import { createAction } from "@reduxjs/toolkit";

/** Replaces local progress with the player's save from the database. */
export const adoptSave = createAction<ProgressResponse>("save/adopt");
