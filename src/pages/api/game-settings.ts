// pages/api/game-settings.ts
import { createSheetProxy, SHEET_URLS } from "@/utils/requests/sheetProxy";

export default createSheetProxy("Game settings", SHEET_URLS.gameSettings);
