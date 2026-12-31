// pages/api/level-design.ts
import { createSheetProxy, SHEET_URLS } from "@/utils/requests/sheetProxy";

export default createSheetProxy("Level design", SHEET_URLS.levelDesign);
