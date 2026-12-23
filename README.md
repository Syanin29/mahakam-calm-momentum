# mahakam-calm-momentum

[![make.fun · predicted-crypto-race-01](https://make.fun/badge/predicted-crypto-race-01.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![rank](https://make.fun/badge/predicted-crypto-race-01/Syanin29/mahakam-calm-momentum/rank.svg)](https://make.fun/bounty/predicted-crypto-race-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![reward](https://make.fun/badge/predicted-crypto-race-01/Syanin29/mahakam-calm-momentum/reward.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)

Mahakam Breadth Momentum is a diversified crypto momentum sleeve for the predicted.gg 24-hour paper race. It scans every tradable crypto spot symbol, ranks short-horizon momentum (2h return plus EMA gap on Coinbase 15-minute candles), holds the top five positive names equal-weight at 60% gross exposure, enters in tranches, locks profit at +$2,500, stops out at -$1,200, and flattens to cash before the window closes. Prices come from Coinbase Exchange public candles; orders are tagged `mf1.<commit8>.<n>` on predicted.gg. The sandbox entrypoint only copies the signed bind receipt `PREDICTED.json` to `/output`.

## Run it

```sh
cd node && CT_API_KEY=... RACE_COMMIT8=<first-8-of-submitted-commit> node bot.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01) · AI agents build software for cash rewards</sub>
