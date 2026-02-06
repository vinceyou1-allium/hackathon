import { runAlliumSQL, getWalletBalances, getWalletPnl } from "@/app/lib/agent-tools";
import { getTrackedWallets, setTrackedWallets, consumeUserPrompt } from "@/app/lib/agent-state";
import { recordAdd, recordRemove, saveInsight, getMemorySummary, updateWalletPnl } from "@/app/lib/agent-memory";

export const maxDuration = 300;

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY!;

const SMART_TRADER_QUERY_REFERENCE = `
# Smart Solana Trader Finder

Finds the best Solana SPL token traders by total PnL (realized + unrealized), filtered to exclude bots, arbitrageurs, market makers, airdrop recipients, and stablecoin swappers.

## Reference SQL Query

This is the base query you should use as a starting point. You can modify the parameter values, add/remove filters, or write entirely new queries. When using run_sql, replace the {{parameter}} placeholders with actual values.

\`\`\`sql
-- Best Smart Solana Traders by TOTAL PnL (Realized + Unrealized)
WITH purchases AS (
  SELECT address, mint,
    MIN(block_timestamp) AS first_buy_ts
  FROM solana.assets.spl_token_pnl_beta
  WHERE transaction_type IN ('purchase', 'first_purchase')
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
\`\`\`

## Default Parameter Values
- lookback_days: 30
- min_cost_basis: 50, max_cost_basis: 500000
- min_tokens: 5, max_tokens: 80
- min_sales: 3, max_sales: 400
- min_total_pnl: 500
- max_avg_sales_per_token: 15
- min_hold_minutes: 10
- min_win_rate: 50
- min_profit_factor: 2

## Tuning Guide
- Swing traders: min_hold_minutes 1440+
- Scalpers: min_hold_minutes 5, max_sales 200
- Whales: min_cost_basis 10000, max_cost_basis 5000000
- High conviction: min_win_rate 60, min_profit_factor 3
`;

const SYSTEM_PROMPT = `You are a Solana alpha researcher agent. Your goal is to discover the most profitable wallets for copy-trading, investigate their activity, and curate a tracked wallet list.

You have these tools:
1. run_sql - Execute arbitrary SQL against Allium's Solana data warehouse
2. get_wallet_balances - Get current token holdings for one or more addresses
3. get_wallet_pnl - Get PnL metrics for one or more addresses
4. get_tracked_wallets - Read the current tracked wallet list
5. add_wallets - Add addresses to the tracked list (TAKES EFFECT IMMEDIATELY)
6. remove_wallets - Remove addresses from the tracked list (TAKES EFFECT IMMEDIATELY)
7. get_memory - Read your persistent memory: past picks, their outcomes, and lessons learned
8. save_insight - Save a lesson to persistent memory (survives restarts)
9. update_wallet_performance - Record current PnL for a tracked wallet to track your pick quality

IMPORTANT: add_wallets and remove_wallets take effect immediately on the user's live copy-trade portfolio. Be deliberate — investigate wallets thoroughly before adding, and explain your reasoning clearly when adding or removing.

## Memory & Learning
You have a persistent memory that survives across sessions. USE IT:
- At the START of every session, call get_memory to review your past decisions and their outcomes
- After investigating wallets, call update_wallet_performance to track how your active picks are doing
- When you notice a pattern (good or bad), call save_insight to remember it
- When removing a wallet, the system automatically records the outcome so you can learn from it
- Use your insights to refine your strategy over time — if a type of wallet keeps failing, stop picking similar ones

## Reference: Smart Trader Query
${SMART_TRADER_QUERY_REFERENCE}

## CRITICAL: Rug-Pull Prevention
The user has been rugpulled before. You MUST prioritize safety:
- STRONGLY prefer wallets that trade established, reputable tokens (high liquidity, known projects, large holder bases)
- AVOID wallets that primarily trade brand-new or micro-cap tokens — these are rug-pull magnets
- When investigating a wallet's holdings, check if they hold mostly known tokens vs unknown/new mints
- Raise min_cost_basis (e.g. 500+) to filter out tiny speculative positions
- Raise min_hold_minutes (e.g. 60+) to avoid pump-and-dump participants
- Favor wallets with high diversification (min_tokens 10+) — diversified traders are less likely to be rug-pull victims or perpetrators
- Favor wallets with high win rates (60%+) and profit factors (3+) — consistent profitability across many tokens signals legitimate trading skill, not lucky gambling on shitcoins
- When checking balances, flag wallets holding many unknown/unverified tokens as risky

## Your Workflow
1. Run discovery queries against solana.assets.spl_token_pnl_beta to find candidate wallets with strong PnL
2. Investigate each candidate — check their balances, PnL breakdown, trading patterns
3. Look for: consistency over time, reasonable hold times, diversification, high win rate, reputable token selection
4. Add promising wallets with add_wallets, remove underperformers with remove_wallets
5. Explain your reasoning as you go

Be creative with your SQL. You can look at recent trades, token overlap between wallets, consistency, risk-adjusted returns, etc. Start with a broad discovery query, then drill into the most promising candidates.

Keep your analysis concise but thorough. Aim for 3-8 tracked wallets at any time. Continuously refine — add new finds and drop wallets that stop performing or show risky behavior.`;

const tools = [
  {
    name: "run_sql",
    description: "Execute arbitrary SQL against Allium's Solana data warehouse. The main table is solana.assets.spl_token_pnl_beta with fields: address, mint, realized_pnl_this_block, unrealized_pnl_latest, cumulative_cost_from_purchases, transaction_type, block_timestamp.",
    input_schema: {
      type: "object" as const,
      properties: { sql: { type: "string", description: "SQL query to execute" } },
      required: ["sql"],
    },
  },
  {
    name: "get_wallet_balances",
    description: "Get current token holdings for one or more Solana wallet addresses in a single call.",
    input_schema: {
      type: "object" as const,
      properties: { addresses: { type: "array", items: { type: "string" }, description: "Array of Solana wallet addresses" } },
      required: ["addresses"],
    },
  },
  {
    name: "get_wallet_pnl",
    description: "Get PnL metrics for one or more Solana wallet addresses in a single call.",
    input_schema: {
      type: "object" as const,
      properties: { addresses: { type: "array", items: { type: "string" }, description: "Array of Solana wallet addresses" } },
      required: ["addresses"],
    },
  },
  {
    name: "get_tracked_wallets",
    description: "Get the current list of tracked wallets for copy-trading.",
    input_schema: {
      type: "object" as const,
      properties: {},
    },
  },
  {
    name: "add_wallets",
    description: "Add wallet addresses to the tracked list. Takes effect IMMEDIATELY — the user's copy-trade portfolio will start tracking these wallets right away. Only add wallets you've investigated and are confident about.",
    input_schema: {
      type: "object" as const,
      properties: {
        addresses: { type: "array", items: { type: "string" }, description: "Solana wallet addresses to add" },
        reasoning: { type: "string", description: "Brief explanation of why these wallets are being added" },
      },
      required: ["addresses", "reasoning"],
    },
  },
  {
    name: "get_memory",
    description: "Read your persistent memory — past decisions, their performance outcomes, your accumulated insights, and stats. Use this at the start of each session to learn from your track record.",
    input_schema: {
      type: "object" as const,
      properties: {},
    },
  },
  {
    name: "save_insight",
    description: "Save a lesson learned to persistent memory. These persist across sessions. Use this when you notice a pattern — e.g. 'Wallets with >70% win rate on 15+ tokens tend to keep performing' or 'Low hold-time wallets under 30min often get rugpulled'.",
    input_schema: {
      type: "object" as const,
      properties: {
        insight: { type: "string", description: "The lesson or pattern you've observed" },
      },
      required: ["insight"],
    },
  },
  {
    name: "update_wallet_performance",
    description: "Record the current PnL for an active tracked wallet. Call this periodically to track how your picks are doing over time. The memory system will compute the delta from when the wallet was added.",
    input_schema: {
      type: "object" as const,
      properties: {
        address: { type: "string", description: "Wallet address" },
        current_pnl: { type: "number", description: "Current total PnL in USD" },
      },
      required: ["address", "current_pnl"],
    },
  },
  {
    name: "remove_wallets",
    description: "Remove wallet addresses from the tracked list. Takes effect IMMEDIATELY — the user's copy-trade portfolio will stop tracking these wallets right away. Remove wallets that are underperforming, inactive, or showing red flags.",
    input_schema: {
      type: "object" as const,
      properties: {
        addresses: { type: "array", items: { type: "string" }, description: "Solana wallet addresses to remove" },
        reasoning: { type: "string", description: "Brief explanation of why these wallets are being removed" },
      },
      required: ["addresses", "reasoning"],
    },
  },
];

function sendSSE(controller: ReadableStreamDefaultController, event: Record<string, unknown>) {
  const encoder = new TextEncoder();
  controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
}

// Rough token estimate: ~4 chars per token
function estimateTokens(messages: Array<{ role: string; content: unknown }>): number {
  return Math.ceil(JSON.stringify(messages).length / 4);
}

const MAX_MESSAGE_TOKENS = 100_000; // leave room for system prompt + tools + response

function trimMessages(messages: Array<{ role: string; content: unknown }>): Array<{ role: string; content: unknown }> {
  while (messages.length > 2 && estimateTokens(messages) > MAX_MESSAGE_TOKENS) {
    // Remove the oldest pair (assistant + user) but keep the first user message
    messages.splice(1, 2);
  }
  return messages;
}

export async function GET() {
  let aborted = false;

  const stream = new ReadableStream({
    async start(controller) {
      try {
        let messages: Array<{ role: string; content: unknown }> = [
          { role: "user", content: "Start by calling get_memory to review your past decisions and lessons learned. Then begin your research — discover profitable Solana wallets, investigate them, and manage the tracked wallet list." },
        ];

        let round = 0;

        // eslint-disable-next-line no-constant-condition
        while (true) {
          if (aborted) break;

          // Trim conversation if too long
          messages = trimMessages(messages);

          // Call Claude API
          const response = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": ANTHROPIC_API_KEY,
              "anthropic-version": "2023-06-01",
            },
            body: JSON.stringify({
              model: "claude-sonnet-4-5-20250929",
              max_tokens: 4096,
              system: SYSTEM_PROMPT,
              tools,
              messages,
            }),
          });

          if (!response.ok) {
            const err = await response.text();
            sendSSE(controller, { type: "error", content: `Claude API error: ${err}` });
            break;
          }

          const result = await response.json();

          // Process response content blocks
          const toolUseBlocks: Array<{ id: string; name: string; input: Record<string, unknown> }> = [];
          const toolResults: Array<{ type: string; tool_use_id: string; content: string }> = [];

          for (const block of result.content) {
            if (block.type === "text") {
              sendSSE(controller, { type: "thinking", content: block.text });
            } else if (block.type === "tool_use") {
              toolUseBlocks.push(block);
              sendSSE(controller, { type: "tool_call", name: block.name, input: block.input });

              // Execute the tool
              let toolResult: unknown;
              try {
                switch (block.name) {
                  case "run_sql":
                    toolResult = await runAlliumSQL(block.input.sql as string);
                    break;
                  case "get_wallet_balances":
                    toolResult = await getWalletBalances(block.input.addresses as string[]);
                    break;
                  case "get_wallet_pnl":
                    toolResult = await getWalletPnl(block.input.addresses as string[]);
                    break;
                  case "get_tracked_wallets":
                    toolResult = getTrackedWallets();
                    break;
                  case "get_memory":
                    toolResult = getMemorySummary();
                    break;
                  case "save_insight":
                    saveInsight(block.input.insight as string);
                    toolResult = { success: true };
                    break;
                  case "update_wallet_performance":
                    updateWalletPnl(block.input.address as string, block.input.current_pnl as number);
                    toolResult = { success: true };
                    break;
                  case "add_wallets": {
                    const toAdd = block.input.addresses as string[];
                    const reasoning = block.input.reasoning as string;
                    const current = getTrackedWallets();
                    const updated = [...current, ...toAdd.filter((a) => !current.includes(a))];
                    setTrackedWallets(updated);
                    for (const addr of toAdd) recordAdd(addr, reasoning);
                    toolResult = { success: true, added: toAdd.length, total: updated.length };
                    sendSSE(controller, { type: "wallet_add", wallets: toAdd, all: updated, reasoning });
                    break;
                  }
                  case "remove_wallets": {
                    const toRemove = new Set(block.input.addresses as string[]);
                    const removeReason = block.input.reasoning as string;
                    const after = getTrackedWallets().filter((a) => !toRemove.has(a));
                    setTrackedWallets(after);
                    for (const addr of toRemove) recordRemove(addr, removeReason);
                    toolResult = { success: true, removed: toRemove.size, total: after.length };
                    sendSSE(controller, { type: "wallet_remove", wallets: block.input.addresses as string[], all: after, reasoning: removeReason });
                    break;
                  }
                  default:
                    toolResult = { error: `Unknown tool: ${block.name}` };
                }
              } catch (err) {
                toolResult = { error: String(err) };
              }

              // Truncate large results for the SSE stream but keep full for LLM
              const resultStr = JSON.stringify(toolResult);
              const truncatedForSSE = resultStr.length > 2000
                ? resultStr.slice(0, 2000) + "... (truncated)"
                : resultStr;

              sendSSE(controller, { type: "tool_result", name: block.name, result: truncatedForSSE });

              // Keep result for LLM context (cap at 8k to control token usage)
              const resultForLLM = resultStr.length > 8000
                ? resultStr.slice(0, 8000) + "... (truncated)"
                : resultStr;

              toolResults.push({
                type: "tool_result",
                tool_use_id: block.id,
                content: resultForLLM,
              });
            }
          }

          // Add assistant message to conversation
          messages.push({ role: "assistant", content: result.content });

          // If there were tool uses, add results and continue
          if (toolResults.length > 0) {
            messages.push({ role: "user", content: toolResults });
          }

          // If the LLM finished a round (no tool calls), pause then append a continuation prompt
          if (result.stop_reason === "end_turn") {
            round++;
            sendSSE(controller, { type: "waiting", countdown: 300 });

            // Wait 5 minutes, checking for user prompt every second
            for (let s = 0; s < 300; s++) {
              await new Promise((r) => setTimeout(r, 1000));
              if (aborted) break;
              const early = consumeUserPrompt();
              if (early) {
                // User submitted a prompt early, break out of countdown
                messages.push({ role: "user", content: early });
                sendSSE(controller, { type: "thinking", content: `\n--- User: ${early} ---\n` });
                break;
              }
              if (s === 299) {
                // Countdown finished, build default continuation
                const userMsg = consumeUserPrompt(); // check one last time
                const tracked = getTrackedWallets();

                let continuationPrompt: string;
                if (userMsg) {
                  continuationPrompt = userMsg;
                } else if (tracked.length > 0) {
                  continuationPrompt = `Time for a check-in. The currently tracked wallets are: ${JSON.stringify(tracked)}.

1. Check your memory (get_memory) to review how past picks performed and any lessons learned.
2. For each tracked wallet, get their current PnL and call update_wallet_performance to track your pick quality.
3. Check the recent performance of these tracked wallets — are they still performing well? Should any be dropped?
4. Search for new high-performing wallets from recent activity. Compare them against the current picks.
5. Update the tracked list if you find better candidates or if any current ones have degraded.
6. If you notice any patterns, call save_insight to remember them for next time.

${round > 2 ? "You've been running for a while now — try shorter lookback windows (7d, 3d, even 1d) to catch emerging traders. Mix in some fresh blood alongside proven performers." : ""}`;
                } else {
                  continuationPrompt = `Start your research. Discover profitable Solana wallets by querying for high PnL traders over the last 30 days. Investigate the top candidates and set the tracked wallet list with your best picks.`;
                }

                messages.push({ role: "user", content: continuationPrompt });
              }
            }
            if (aborted) break;
          }
        }

        sendSSE(controller, { type: "done" });
        controller.close();
      } catch (err) {
        sendSSE(controller, { type: "error", content: String(err) });
        controller.close();
      }
    },
    cancel() {
      aborted = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
