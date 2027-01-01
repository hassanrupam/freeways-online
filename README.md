# Freeways Online

A browser game about traffic. Every level is a piece of land with highways coming in from the edges and a traffic problem to solve. Connect them so that enough cars get home in thirty seconds, and drive on to the next level until one freeway runs through the whole map.

## How it plays

- **Highways:** each one enters the board at a right angle and has a direction. Roads continue from the end of a highway, straight on at first, and cannot run along the edge or through another highway's entrance. Each highway has a sign with the places its cars want to go: bigger dots mean more cars, filled dots are connected. Cars wear the colour of the highway they are heading for.
- **Road:** drag to draw, or click point by point, which is easier on a trackpad. A clicked road finds its own way around lakes, parks and city blocks. Start or end a road on another road to make a junction. Cars cannot make hairpin turns at a junction, so the angle at which roads join matters.
- **Highways and side roads:** roads follow from their traffic. The entrance, the exit and every road that carries more than three quarters as much as the busiest entrance are highways: wide, with a median and shoulders, and a limit of 260. All others are narrow side roads, where cars drive at 65% of that, and ramps have a single lane and 80% (`src/utils/highways.ts`). Flow compares cars with the limit of the road they are on, so a side road does not lower it just for being slow. Every road has one lane each way and costs the same per metre.
- **Assist** (a switch from level 2, always on in level 1): straightens shaky lines and rounds the bends. With assist off, a road follows the mouse or finger exactly, except for a short straight stretch where it leaves a highway. Cars slow down in every kink, so a steady hand pays off. The choice is kept in the browser.
- **Roundabout** (from level 3): click a junction to replace it, or place one on open land. Cars on it have priority.
- **Flyover** (from level 5): click a crossing to lift one road over the other. Click again to swap them. It costs 120 m, and cars on the two roads no longer meet, so connecting roads are needed for those who want to turn.
- **One-way road** (from level 7): narrower and 40% cheaper, and driven in the direction it was drawn. Made for ramps that join and leave a freeway without crossing it.
- **Open to traffic:** cars queue behind each other, slow down in bends and wait for their turn wherever lanes cross. Too few cars home in time, or a complete gridlock, fails the level; a red ring marks the slowest junction. The simulation uses a fixed time step, so the same roads always score the same.
- **Points:** 100 per car home, 50 more if it never stopped, 40 per percent of flow, and 1 per two metres of asphalt left over.
- **Stars:** one for finishing, one for using little asphalt, one for good flow.
- **Best solution:** after 5 tries on a level, players who do not have all three stars and the best score can look at a well-designed road network for it, with a line on why it works. The roads are in `src/constants/solutions.json` and are scored with the normal rules when loaded, so a solution that no longer fits a redesigned level is not offered. Tries are part of the save, so they follow a signed-in player to other devices.
- **Progress:** passing a level unlocks the next. The map starts with 9 levels and grows to 25 and then 49: the next ring only shows once the last level in sight is finished. Points, stars, achievements and roads are saved online, with a copy in the browser for playing offline.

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

So that the board never looks empty, 112 made-up players from `src/constants/botPlayers.ts` are mixed in when it is read (`src/utils/leaderboard.ts`). They are not in the database, and emptying that list removes them.

Scores cannot be made up: the server replays the submitted roads with the same simulation (`evaluateRoads`) and stores what they really earn, and the database only accepts writes that carry `FREEWAYS_SERVER_KEY`. When a change makes the same roads score differently, raise `RULES_VERSION` in `src/utils/scoring.ts` and older scores are worked out again.

Apply schema changes with `supabase db query --remote=<project ref> -f database/freeways.sql`. Do not use `supabase db push` from this repository: DevExplore owns the migration history of that project.

## Levels

Levels live in a fixed 1440 × 800 space (`WORLD` in `src/constants/settings.ts`) and are scaled to the screen. The highways that join neighbouring levels are added automatically: number 0 is the entrance and number 1 the exit, and a level's own ones count from 2. Built-in levels have targets for cars, asphalt and flow that were measured with their best solution; for other levels they are worked out from the layout (`src/utils/scoring.ts`).

On the map, every road that reaches the border of a level has to go on in the next one. `src/utils/mapSeams.ts` takes care of that: highways at the same height meet directly, small differences are bent, and a road without a partner gets a short link to the nearest road. Designs look best when a level's own highways line up with those of its neighbours. Cars use those roads too: `src/utils/mapTraffic.ts` hands them over from one finished level to the next, so nobody disappears at a border.

Roads are saved as plain lists of points. Roundabouts, one-way roads and flyovers are recognised by the shape of their points (`src/utils/roadKinds.ts`).

A row in the level design sheet has these columns:

| Column | Example |
| --- | --- |
| `Level` | `1` |
| `Boxes` | `[{'left', 140, 60, '#38bdf8'}, {'right', 'top', 60, '#f472b6'}]` as x, y, size, color |
| `Obstacles` (optional) | `[{580, 340, 280, 260, 'lake'}]` as x, y, width, height, and `lake`, `park` or `block` |
| `Trips` (optional) | `[{0, 1, 4}, {1, 0, 4}, {2, 1, 1}]` as from, to, weight. Every pair of highways if left out |
| `Rate` (optional) | `2.4` cars per second over all highways together |
| `ExitAt` (optional) | `480`, where along its side the exit lies. The middle if left out |
| `Name`, `Hint`, `Lesson` (optional) | A title, one line shown on the empty board, and why the best solution works |

`x` is a number, `left`, `center` or `right`; `y` is a number, `top`, `center` or `bottom`. Boxes have to touch an edge of the board. Keep at least 100 units free along the edges, where only highways can be.

The game settings sheet has `LevelMatrix` (3, 5, 7 or 9 levels per side) and `Completed`, a comma-separated list of levels to leave unlocked for everyone.

## Author

Developed and maintained by [Hassan Rupam](https://github.com/hassanrupam). The credits on the start page come from `src/constants/author.ts`.

© 2025–2027 Hassan Rupam. All rights reserved. See [LICENSE](LICENSE).
