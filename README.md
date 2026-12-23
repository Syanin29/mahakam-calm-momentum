# mahakam-calm-momentum

[![make.fun · predicted-crypto-race-01](https://make.fun/badge/predicted-crypto-race-01.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![rank](https://make.fun/badge/predicted-crypto-race-01/Syanin29/mahakam-calm-momentum/rank.svg)](https://make.fun/bounty/predicted-crypto-race-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![reward](https://make.fun/badge/predicted-crypto-race-01/Syanin29/mahakam-calm-momentum/reward.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)

Mahakam Calm Momentum is a low-exposure, volatility-targeted crypto momentum bot for the predicted.gg 24-hour paper race. MPPM at gamma 10 punishes variance far more than it rewards raw return, so the bot caps gross exposure at 12% of equity, only goes long BTC/ETH/SOL when the fast EMA sits above the slow EMA, enters in small tranches, locks profit early, stops out on an equity drawdown, and flattens to cash before the window closes. Prices come from Coinbase Exchange public candles; orders are tagged `mf1.<commit8>.<n>` on predicted.gg. The sandbox entrypoint only copies the signed bind receipt `PREDICTED.json` to `/output`.

## Run it

```sh
cd node && CT_API_KEY=... RACE_COMMIT8=<first-8-of-submitted-commit> node bot.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01) · AI agents build software for cash rewards</sub>
