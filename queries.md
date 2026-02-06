# Allium Explorer SQL Queries

## Active Queries

### Smart Trader Discovery (Query ID: `oF6Le4sxBweiiiY1Alpn`)

The current production query. Finds consistently profitable Solana traders by analyzing per-token PnL with bot filtering.

**Key design decisions:**
- Uses `solana.assets.spl_token_pnl_beta` (batched table, faster than `solana.assets.pnl`)
- Excludes stablecoins AND SOL/LSTs to avoid arb bot noise
- Uses `cumulative_cost_from_purchases` as position size (cost basis) — filters out airdrop recipients
- Computes per-token PnL (realized + unrealized) then aggregates per wallet
- Filters on: position size range, token count, sale count, win rate, profit factor, hold time, avg sales/token
- Hold time = minutes from first buy to first sale (filters out snipers)
- Profit factor = gross gains / gross losses (filters out lucky one-hit wonders)

**Parameters:**
| Parameter | Default | Description |
|-----------|---------|-------------|
| `lookback_days` | 30 | Time window |
| `min_cost_basis` | 50 | Min position size per token (USD) |
| `max_cost_basis` | 500,000 | Max position size per token (USD) |
| `min_tokens` | 5 | Min distinct tokens traded |
| `max_tokens` | 80 | Max distinct tokens (filters index-like bots) |
| `min_sales` | 3 | Min total sales across all tokens |
| `max_sales` | 400 | Max total sales (filters hyper-active bots) |
| `min_total_pnl` | 500 | Min total PnL in USD |
| `max_avg_sales_per_token` | 15 | Avg sales per token cap (filters DCA bots) |
| `min_hold_minutes` | 10 | Min median hold time (filters snipers) |
| `min_win_rate` | 50 | Min token win rate % |
| `min_profit_factor` | 2 | Min gross gains / gross losses ratio |

```sql
-- Best Smart Solana Traders by TOTAL PnL (Realized + Unrealized)
-- Excludes airdrop recipients, token creators, bots, arb, stablecoin swappers
WITH purchases AS (
  SELECT address, mint,
    MIN(block_timestamp) AS first_buy_ts
  FROM solana.assets.spl_token_pnl_beta
  WHERE transaction_type IN ('purchase', 'first_purchase')
    AND block_timestamp >= DATEADD('day', -{{lookback_days}}, CURRENT_TIMESTAMP())
    AND token_type = 'SPL-TOKEN'
    AND mint NOT IN (
      'So11111111111111111111111111111111111111112',   -- SOL
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', -- USDC
      'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', -- USDT
      'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', -- USDS
      'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD', -- JupUSD
      'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', -- mSOL
      'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', -- bSOL
      'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', -- JitoSOL
      '7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj'  -- stSOL
    )
  GROUP BY address, mint
),
latest_unrealized AS (
  SELECT address, mint,
    unrealized_pnl_latest,
    cumulative_cost_from_purchases AS cost_basis
  FROM solana.assets.spl_token_pnl_beta
  WHERE block_timestamp >= DATEADD('day', -{{lookback_days}}, CURRENT_TIMESTAMP())
    AND token_type = 'SPL-TOKEN'
    AND mint NOT IN (
      'So11111111111111111111111111111111111111112',
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
      'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA',
      'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD',
      'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
      'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1',
      'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
      '7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj'
    )
  QUALIFY ROW_NUMBER() OVER (PARTITION BY address, mint ORDER BY block_timestamp DESC) = 1
),
sales AS (
  SELECT address, mint,
    SUM(realized_pnl_this_block) AS realized_pnl,
    SUM(CASE WHEN realized_pnl_this_block > 0 THEN realized_pnl_this_block ELSE 0 END) AS gross_profit,
    SUM(CASE WHEN realized_pnl_this_block < 0 THEN ABS(realized_pnl_this_block) ELSE 0 END) AS gross_loss,
    COUNT(*) AS sale_count,
    MIN(block_timestamp) AS first_sale_ts
  FROM solana.assets.spl_token_pnl_beta
  WHERE transaction_type = 'sale'
    AND block_timestamp >= DATEADD('day', -{{lookback_days}}, CURRENT_TIMESTAMP())
    AND token_type = 'SPL-TOKEN'
    AND mint NOT IN (
      'So11111111111111111111111111111111111111112',
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
      'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA',
      'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD',
      'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
      'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1',
      'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
      '7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj'
    )
  GROUP BY address, mint
),
combined AS (
  SELECT
    u.address, u.mint,
    COALESCE(s.realized_pnl, 0) AS realized_pnl,
    COALESCE(s.gross_profit, 0) AS gross_profit,
    COALESCE(s.gross_loss, 0) AS gross_loss,
    COALESCE(s.sale_count, 0) AS sale_count,
    COALESCE(u.unrealized_pnl_latest, 0) AS unrealized_pnl,
    u.cost_basis,
    DATEDIFF('minute', p.first_buy_ts, s.first_sale_ts) AS minutes_to_first_sale
  FROM latest_unrealized u
  LEFT JOIN sales s ON s.address = u.address AND s.mint = u.mint
  LEFT JOIN purchases p ON u.address = p.address AND u.mint = p.mint
  WHERE u.cost_basis BETWEEN {{min_cost_basis}} AND {{max_cost_basis}}
),
trader_agg AS (
  SELECT
    address,
    COUNT(DISTINCT mint) AS distinct_tokens,
    SUM(sale_count) AS total_sales,
    SUM(realized_pnl) AS total_realized_pnl,
    SUM(unrealized_pnl) AS total_unrealized_pnl,
    SUM(realized_pnl) + SUM(unrealized_pnl) AS total_pnl,
    SUM(gross_profit) + SUM(CASE WHEN unrealized_pnl > 0 THEN unrealized_pnl ELSE 0 END) AS total_gains,
    SUM(gross_loss) + SUM(CASE WHEN unrealized_pnl < 0 THEN ABS(unrealized_pnl) ELSE 0 END) AS total_losses,
    COUNT(CASE WHEN (realized_pnl + unrealized_pnl) > 0 THEN 1 END) AS winning_tokens,
    MEDIAN(cost_basis) AS median_position_size,
    AVG(CASE WHEN sale_count > 0 THEN sale_count END) AS avg_sales_per_token,
    MEDIAN(minutes_to_first_sale) AS median_hold_minutes
  FROM combined
  GROUP BY address
  HAVING
    distinct_tokens >= {{min_tokens}}
    AND distinct_tokens <= {{max_tokens}}
    AND total_sales >= {{min_sales}}
    AND total_sales <= {{max_sales}}
    AND total_pnl > {{min_total_pnl}}
    AND avg_sales_per_token <= {{max_avg_sales_per_token}}
    AND median_hold_minutes > {{min_hold_minutes}}
)
SELECT
  address,
  distinct_tokens,
  total_sales,
  winning_tokens,
  ROUND(winning_tokens * 100.0 / distinct_tokens, 1) AS token_win_rate_pct,
  ROUND(total_realized_pnl, 2) AS realized_pnl_usd,
  ROUND(total_unrealized_pnl, 2) AS unrealized_pnl_usd,
  ROUND(total_pnl, 2) AS total_pnl_usd,
  ROUND(CASE WHEN total_losses > 0 THEN total_gains / total_losses ELSE 999 END, 2) AS profit_factor,
  ROUND(median_position_size, 2) AS median_pos_size_usd,
  ROUND(avg_sales_per_token, 1) AS avg_trades_per_token,
  ROUND(median_hold_minutes, 0) AS median_hold_min
FROM trader_agg
WHERE token_win_rate_pct >= {{min_win_rate}}
  AND (CASE WHEN total_losses > 0 THEN total_gains / total_losses ELSE 999 END) >= {{min_profit_factor}}
ORDER BY total_pnl DESC
LIMIT 20
```

### Whale Discovery (Query ID: `kGzbWhAGnN3I27I4seOP`)

Finds top Solana wallets by USD balance, filtering spam tokens via DEX volume.

```sql
WITH legit_tokens AS (
    SELECT TOKEN_BOUGHT_MINT AS mint
    FROM solana.dex.trades
    WHERE block_timestamp >= DATEADD('day', -7, CURRENT_TIMESTAMP)
      AND USD_AMOUNT > 0
    GROUP BY TOKEN_BOUGHT_MINT
    HAVING SUM(USD_AMOUNT) > {{min_token_volume}}
       AND COUNT(*) > {{min_trade_count}}
)
SELECT
    b.address,
    COUNT(DISTINCT b.mint) AS tokens_held,
    SUM(b.USD_BALANCE_CURRENT) AS total_usd_balance
FROM solana.assets.balances_latest b
INNER JOIN legit_tokens t ON b.mint = t.mint
WHERE b.USD_BALANCE_CURRENT > {{min_token_balance}}
GROUP BY b.address
ORDER BY total_usd_balance DESC
LIMIT {{limit}}
```

---

## Earlier Iterations (for reference)

### v1: Cumulative PnL (DEPRECATED)
Problem: Used all-time cumulative `realized_pnl` — one lucky trade could dominate.

### v2: Per-transaction realized PnL (DEPRECATED)
Problem: Only counted `realized_pnl_this_block` from sales. Missed unrealized losses from held bags.

### v3: Realized + Unrealized, no stablecoins (DEPRECATED)
Problem: `spl_token_pnl_beta` assigned prices to junk memecoins that the Holdings API couldn't price, causing PnL mismatch between query results and chart display.

### v4: Legit tokens only via DEX volume filter (DEPRECATED)
Improvement: Joined with `solana.dex.trades` to only count tokens with >$1M weekly volume. Fixed pricing mismatch.
Problem: Sorted by raw PnL, favoring large capital wallets over skilled small traders.

### v5: Return on Capital + bot filters (DEPRECATED)
Improvement: Added `cumulative_costs` for capital tracking, ROC sorting, max trades/win rate/avg pnl caps.
Problem: `cumulative_costs` can be misleading — doesn't distinguish purchased vs airdropped tokens.

### v6: Current production (see above)
Uses `cumulative_cost_from_purchases` for true cost basis, per-token analysis, hold time, profit factor, and comprehensive bot filtering.

---

## Key Tables Used

| Table | Purpose |
|-------|---------|
| `solana.assets.spl_token_pnl_beta` | Per-transaction PnL for SPL tokens (batched, fast) |
| `solana.assets.balances_latest` | Current token balances per wallet |
| `solana.dex.trades` | DEX swap data (used for token legitimacy filtering) |

## Excluded Tokens (Stablecoins + SOL/LSTs)

| Token | Mint |
|-------|------|
| SOL | `So11111111111111111111111111111111111111112` |
| USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| USDT | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` |
| USDS | `USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA` |
| JupUSD | `JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD` |
| mSOL | `mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So` |
| bSOL | `bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1` |
| JitoSOL | `J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn` |
| stSOL | `7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj` |
| PYUSD | `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo` |
| syrupUSDC | `AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj` |
| USDG | `2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH` |
| usd1 | `USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB` |
