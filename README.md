# NHL props data

Builds the daily data file for the NHL Props Board.

- `.github/workflows/refresh.yml` builds the slate every day at about 10 AM and 1:30 PM Eastern, plus a 5 PM evening refresh (NHL rebuild with confirmed lines and goalies, NBA lineups and injuries), and on demand from the Actions tab: **Run workflow**.
- `scripts/fetch.mjs` pulls the slate, projected lineups, odds and player props from Balldontlie and player stats from the NHL, then writes `data/latest.json` plus a dated copy (`data/YYYY-MM-DD.json`) as a pre-game archive. Once a game starts, later runs keep that game's pre-game snapshot (odds, lines, prices) and only update its score and status.
- `scripts/grade.mjs` grades finished slates from NHL box scores before each build, using `scripts/model.mjs` (a copy of the board page's model: keep the two in sync), and writes `data/graded/<date>.json` plus running totals in `data/track.json`, which the board's Track record shows.
- The Balldontlie key is read from the repository secret `BDL_KEY`; it is never stored in the repo.
- Scheduled Claude tasks publish the day's files to the board in the afternoon and again before the 7 PM games; the board also checks this repo for a newer file each time it opens.
