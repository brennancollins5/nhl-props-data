# NHL props data

Builds the daily data file for the NHL Props Board.

- `.github/workflows/refresh.yml` runs every day at about 12:20 PM Eastern (and on demand from the Actions tab: **Run workflow**).
- `scripts/fetch.mjs` pulls the slate, projected lineups, odds and player props from Balldontlie and player stats from the NHL, then writes `data/latest.json` plus a dated copy (`data/YYYY-MM-DD.json`) as a pre-game archive.
- The Balldontlie key is read from the repository secret `BDL_KEY`; it is never stored in the repo.
- A scheduled Claude task publishes `data/latest.json` to the board each afternoon.
