# Smart Solana Trader Finder

**Allium Query ID:** `oF6Le4sxBweiiiY1Alpn`

Finds the best Solana SPL token traders by total PnL (realized + unrealized), filtered to exclude bots, arbitrageurs, market makers, airdrop recipients, and stablecoin swappers. Designed to surface wallets suitable for copy trading with a few seconds of delay.

## Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `lookback_days` | `30` | How many days of trading history to analyze. Longer windows give more statistical significance but may surface wallets whose edge has decayed. |
| `min_cost_basis` | `50` | Minimum cost basis per token position (USD). Filters out airdrop recipients and token creators who got tokens for free but show huge unrealized PnL. Set to $50 to require real capital deployed. |
| `max_cost_basis` | `500000` | Maximum cost basis per token position (USD). Keeps positions copy-tradeable — if someone deploys $5M per trade, you can't follow without moving the market. |
| `min_tokens` | `5` | Minimum distinct tokens traded. Requires diversification so we find repeatable skill, not one lucky bet. |
| `max_tokens` | `80` | Maximum distinct tokens traded. Caps out spray-and-pray bots that ape into hundreds of tokens hoping a few moon. |
| `min_sales` | `3` | Minimum total sale transactions. Ensures the wallet has actually exited positions, not just accumulated. Pure holders have fragile unrealized PnL. |
| `max_sales` | `400` | Maximum total sale transactions. Eliminates high-frequency market makers and arb bots whose edge is in execution speed, not copy-tradeable. |
| `min_total_pnl` | `500` | Minimum total PnL in USD (realized + unrealized). Basic profitability floor. |
| `max_avg_sales_per_token` | `15` | Maximum average sales per token. Eliminates market makers who repeatedly buy/sell the same token. Real conviction traders scale out a few times and move on. |
| `min_hold_minutes` | `10` | Minimum median hold time in minutes (buy to first sale). The critical copy-trade viability filter — if holds are <10 min, the edge is in speed and you'll never copy fast enough. |
| `min_win_rate` | `50` | Minimum token-level win rate (%). At least half of tokens traded must end up profitable (realized + unrealized combined). Below 50% relies on few huge wins — risky to replicate. |
| `min_profit_factor` | `2` | Minimum profit factor (total gains / total losses). Includes both realized losses and unrealized losses on current bags. A factor of 2 means $2 gained for every $1 lost. |

## Token Exclusions (Hardcoded)

The following tokens are excluded from analysis as they are base assets, stablecoins, or liquid staking derivatives — trading them isn't alpha:

| Token | Mint Address |
|-------|-------------|
| SOL | `So11111111111111111111111111111111111111112` |
| USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| USDT | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` |
| USDS | `USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA` |
| JupUSD | `JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD` |
| mSOL | `mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So` |
| bSOL | `bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1` |
| jitoSOL | `J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn` |
| stSOL | `7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj` |

## PnL Methodology

- **Realized PnL**: Sum of `realized_pnl_this_block` across all sale transactions — the actual profit/loss locked in from completed trades.
- **Unrealized PnL**: `unrealized_pnl_latest` from the most recent row per address+mint — the paper profit/loss on tokens still held, priced at current market rates.
- **Total PnL**: Realized + Unrealized. This penalizes wallets with disposition effect (sell winners, hold losers) and rewards wallets that cut losses or have overall winning positions.
- **Profit Factor**: (Realized gross profit + positive unrealized) / (Realized gross loss + negative unrealized). Accounts for underwater bags, not just closed trades.
- **Win Rate**: Percentage of distinct tokens where total PnL (realized + unrealized) > 0.

## Data Source

- **Table**: `solana.assets.spl_token_pnl_beta` (Allium)
- **Key fields used**: `realized_pnl_this_block`, `unrealized_pnl_latest`, `cumulative_cost_from_purchases`, `transaction_type`, `block_timestamp`

## Tuning Guide

| Goal | Adjust |
|------|--------|
| Find swing traders (multi-day holds) | Increase `min_hold_minutes` to 1440+ |
| Find scalpers (but still copy-tradeable) | Lower `min_hold_minutes` to 5, lower `max_sales` to 200 |
| Smaller copy accounts | Lower `max_cost_basis` to 50000 |
| Whale tracking | Raise `min_cost_basis` to 10000, `max_cost_basis` to 5000000 |
| Higher conviction traders | Raise `min_win_rate` to 60, `min_profit_factor` to 3 |
| More diversified traders | Raise `min_tokens` to 10 |
