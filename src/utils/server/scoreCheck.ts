import { BUILT_IN_LEVELS, DEFAULT_MATRIX_SIZE } from "@/constants/levels";
import { Level, LevelTargets } from "@/types/dataTypes";
import { SavedLevel } from "@/types/saveTypes";
import { buildLevels } from "@/utils/levels";
import { parseLevelDesigns, parseMatrixSize } from "@/utils/levelSheet";
import { fetchSheet, SHEET_URLS } from "@/utils/requests/sheetProxy";
import { evaluateRoads, getLevelTargets, RULES_VERSION } from "@/utils/scoring";

const REFRESH_MS = 5 * 60 * 1000;

type Course = { level: Level; targets: LevelTargets };

let courses: Promise<Course[]> | null = null;
let loadedAt = 0;

/** The same levels the players see: from the sheets when they answer, otherwise the built-in ones. */
const loadCourses = async (): Promise<Course[]> => {
  const [settings, designs] = await Promise.all([
    fetchSheet(SHEET_URLS.gameSettings).then((rows) => parseMatrixSize(rows[0]?.LevelMatrix), () => DEFAULT_MATRIX_SIZE),
    fetchSheet(SHEET_URLS.levelDesign).then(parseLevelDesigns, () => BUILT_IN_LEVELS),
  ]);
  return buildLevels(designs, settings).map((level) => ({ level, targets: getLevelTargets(level) }));
};

const getCourses = () => {
  if (!courses || Date.now() - loadedAt > REFRESH_MS) {
    loadedAt = Date.now();
    courses = loadCourses();
  }
  return courses;
};

/** Replaces the score a player claims with what their roads really earn. */
export const checkScores = async (levels: SavedLevel[]): Promise<SavedLevel[]> => {
  if (!levels.some(({ score }) => score !== null)) return levels;
  const all = await getCourses();
  return levels.map((saved) => {
    if (saved.score === null) return saved;
    const course = all[saved.level - 1];
    const result = course && saved.run ? evaluateRoads(course.level, saved.run, course.targets) : null;
    // The level stays finished either way; only the points need proof.
    return result?.passed
      ? { ...saved, score: result.score, rules: RULES_VERSION }
      : { ...saved, score: 0, run: null, rules: RULES_VERSION };
  });
};
