import axios from "axios";
import type { NextApiHandler } from "next";

const TIMEOUT_MS = 8000;

export const SHEET_URLS = {
  gameSettings: process.env.GAME_SETTINGS_URL
    || "https://script.google.com/macros/s/AKfycbzFi-KbXMRoMdDSXeVwkWpse4mXxch1AnrGgRcRguqJ_aSnQXkmYVx8E6RBQoEgbEDn/exec",
  levelDesign: process.env.LEVEL_DESIGN_URL
    || "https://script.google.com/macros/s/AKfycbwDnQrws8XUqzmtdk3ByNlFPn70DTCiz8d-4Piw53N1Hypt_VfeW-piNriWzKQA_1LG/exec",
};

/** Reads a published Google Apps Script sheet, rejecting anything that is not row data. */
export const fetchSheet = async (url: string): Promise<any[]> => {
  const { data } = await axios.get(url, { timeout: TIMEOUT_MS });
  // Without public access Google answers with an HTML sign-in page, sometimes as a 200.
  if (!Array.isArray(data) || data.length === 0) throw new Error("response was not a list of rows");
  return data;
};

export const createSheetProxy = (name: string, url: string): NextApiHandler => async (_req, res) => {
  try {
    res.status(200).json(await fetchSheet(url));
  } catch (error: any) {
    console.error(`Error fetching ${name}:`, error.message || error);
    res.status(502).json({ error: `${name} is unavailable` });
  }
};
