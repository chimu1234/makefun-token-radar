[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/chimu1234/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/chimu1234/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — which protocol's token would be worth the most?

A token-launch radar for make.fun's "Build the best token launch radar" bounty. It reads a sealed snapshot of every protocol DefiLlama tracks, ranks the ones that record no token yet by what their launch would be worth, and hands in a web dashboard with the board, a detail view for every protocol, a filter, and the steps to farm each one.

Bounty: https://make.fun/bounty/token-radar-01 — $1,325 total, 10 places, 1st $1,000. Entry fee $0.
Deadline: **2026-12-14 18:00 Beijing**.

## The model (radar-2)

The implied value follows only from the snapshot's own figures — never from a hardcoded list of names:

```
implied = TVL × category multiple × (1 + growth × 0.50) × maturity × chains
```

- **Category multiple** — an FDV/TVL ratio by what the protocol does: perpetuals 0.60, DEXs 0.45, lending 0.40, yield and RWA 0.35, risk curators 0.30, staking 0.20, bridges 0.10, anything else 0.25.
- **Growth** — the 7-day TVL change, clamped to −60%…+120%.
- **Maturity** — 0.60 + up to 0.40 for up to 3 years running with no token.
- **Chains** — +3% per extra chain, up to 4.

The board covers all 40 watchlist protocols plus every rankable pre-token protocol below the $50M floor — 226 rows — and sets the 24 biggest live-token protocols aside with the market's own values, never mixed into the ranking. The dashboard's model sandbox re-runs the formula live, so any reader can check the numbers.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Reads `/input/snapshot.json` by default and writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory only — never back into the repository. Node 22.18 or later, standard library only, no network.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
