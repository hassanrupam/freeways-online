# Freeways Online

A browser game about drawing roads. Link every terminal in a level, get enough cars home in thirty seconds of traffic, and drive on to the next level until one freeway runs through the whole map.

## How it plays

- **Build:** drag to draw, or click point by point, which is easier on a trackpad. Shaky lines are straightened and bends rounded, and a clicked road finds its own way around obstacles. Roads go around lakes, parks and city blocks, and each level has a limited amount of asphalt. Start or end a road on another road to make a junction.
- **Roundabout:** pick the tool and click a junction to replace it, or place one on open land and connect roads to it. Traffic goes round one way and cars on it have priority. It helps most where three or more busy roads meet. It is saved as a closed ring in the same format as any road (`src/utils/roundaboutShape.ts`).
- **Open to traffic:** cars queue behind each other, slow down in bends and wait for their turn at every junction, so badly placed junctions cause real jams. Too few cars home in time, or a complete gridlock, fails the level; a red ring marks the slowest junction. The simulation uses a fixed time step, so the same roads always score the same.
- **Points:** 100 per car home, 50 more if it never stopped, 10 per percent of flow, and 1 per metre of asphalt left over.
- **Stars:** one for finishing, one for using little asphalt, one for good flow.
- **Best solution:** after 5 tries on a level, players who do not have all three stars and the best score can look at the best known roads. The roads are in `src/constants/solutions.json` and are scored with the normal rules when loaded, so a solution that no longer fits a redesigned level is not offered. Tries are part of the save, so they follow a signed-in player to other devices.
- **Progress:** passing a level unlocks the next. The map starts with 9 levels, and the next ring only shows once the last level in sight is finished. Points, stars, achievements and roads are saved online, with a copy in the browser for playing offline.

## Run it

```bash
npm ci
cp .env.example .env.local   # optional, see below
npm run dev
```

Open http://localhost:3000. No configuration is needed to play as a guest.

## Configuration

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. The button is hidden while either is empty. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Online saves. Without them progress stays in the browser. |
| `FREEWAYS_SERVER_KEY` | Lets this server, and nothing else, write scores. See `database/freeways.sql`. |
| `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | Required by NextAuth in production. The secret also derives the save key of signed-in players, so changing it disconnects them from their saves. |
| `GAME_SETTINGS_URL`, `LEVEL_DESIGN_URL` | Apps Script URLs for the level sheets. They must be deployed with access set to "Anyone". |

If the sheets cannot be reached, the game uses the levels in `src/constants/levels.ts`.

## Saved games

Saves share the Supabase project of DevExplore but live in their own `freeways` schema, created by `database/freeways.sql`:

| Table | Holds |
| --- | --- |
| `players` | One row per player, identified by the hash of a secret key, plus their leaderboard name |
| `level_progress` | Best score, stars, tries and roads per level, and the roads that earned the score |
| `achievements` | Earned achievements and when |
| `settings` | Hash of the game server's key |

The tables are not reachable from outside. The game's server calls the `freeways_*` functions through `/api/progress` and `/api/leaderboard`. Signed-in players have one save on every device; guests have one per browser, which joins their account when they sign in.

### Leaderboard

`/leaderboard` is public and ranks players by their best score on every level, added up. Signed-in players appear under their first name until they change it or leave; guests appear once they pick a name.

Scores cannot be made up: the server replays the submitted roads with the same simulation (`evaluateRoads`) and stores what they really earn, and the database only accepts writes that carry `FREEWAYS_SERVER_KEY`. When a change makes the same roads score differently, raise `RULES_VERSION` in `src/utils/scoring.ts` and older scores are worked out again.

Apply schema changes with `supabase db query --remote=<project ref> -f database/freeways.sql`. Do not use `supabase db push` from this repository: DevExplore owns the migration history of that project.

## Levels

Levels live in a fixed 1440 × 800 space (`WORLD` in `src/constants/settings.ts`) and are scaled to the screen. The gates that join neighbouring levels are added automatically, and the car, asphalt and flow targets are worked out from the layout (`src/utils/scoring.ts`).

A row in the level design sheet has these columns:

| Column | Example |
| --- | --- |
| `Level` | `1` |
| `Boxes` | `[{'left', 140, 60, '#38bdf8'}, {'right', 'top', 60, '#f472b6'}]` as x, y, size, color |
| `Obstacles` (optional) | `[{580, 340, 280, 260, 'lake'}]` as x, y, width, height, and `lake`, `park` or `block` |
| `Hint` (optional) | `Go around the lake` |

`x` is a number, `left`, `center` or `right`; `y` is a number, `top`, `center` or `bottom`.

The game settings sheet has `LevelMatrix` (3, 5, 7 or 9 levels per side) and `Completed`, a comma-separated list of levels to leave unlocked for everyone.
