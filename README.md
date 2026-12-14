# College basketball player value explorer

What each NCAA Division I men's player was worth in the 2024-25 season, in points, counting the state every
possession leaves behind as well as the points scored on it.

**Open it: <https://abrahme.github.io/cbb-mm-2025-explorer/>**

## What is in it

- **Method**: why this is not plus-minus regression, how a possession's start decides what it is worth, the
  possession model, the Bellman value and its split into points now and the state left behind, the whole-game
  win probability, the momentum test, and the checks on held-out games.
- **Rankings**: every player by skill value (points per 100 possessions on the floor above a replacement
  player), by stage, by the two sources of value, by realized credit, by wins added, and by RAPM for comparison.
- **Player pages**: value by stage with posterior uncertainty, realized credit by event, and court maps of the
  fitted surfaces, of where the value comes from, and of the shot chart.
- **Player space** and the **game ledger**, which splits every final margin into its parts exactly.

## Data

Play-by-play, lineups, rosters and scores from [CollegeBasketballData.com](https://collegebasketballdata.com).

## How it is built

Plain HTML, CSS and JavaScript with no dependencies. Every number is precomputed and stored as JSON (most of it
gzipped and unpacked in the browser), so the site needs no server. Served by GitHub Pages from `main`.
