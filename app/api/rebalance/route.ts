import { NextRequest, NextResponse } from "next/server";

const ALLIUM_API_KEY = process.env.ALLIUM_API_KEY!;
const JUPITER_API_KEY = process.env.JUPITER_API_KEY!;
const BALANCES_URL = "https://api.allium.so/api/v1/developer/wallet/balances";
const TOKENS_URL = "https://api.allium.so/api/v1/developer/tokens/chain-address";
const JUPITER_HOLDINGS_URL = "https://api.jup.ag/ultra/v1/holdings";
const MY_WALLET = process.env.NEXT_PUBLIC_MY_WALLET!;
const SOL_MINT = "So11111111111111111111111111111111111111112";

interface TokenInfo {
  mint: string;
  symbol: string;
  decimals: number;
  price: number;
  amount: number;
  usdValue: number;
}

interface BalanceItem {
  address: string;
  token?: {
    address?: string;
    price?: number;
    decimals?: number;
    info?: { symbol?: string };
  };
  raw_balance?: number;
}

/**
 * Compute a rebalance plan.
 *
 * Accepts an optional `myWalletBalances` array: if provided, these are used
 * as the authoritative balances for MY wallet instead of fetching from Allium.
 * This lets the client pass an optimistically-updated local ledger so the
 * plan stays accurate even when Allium hasn't indexed recent swaps yet.
 */
export async function POST(req: NextRequest) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const { trackedWallets, myWalletBalances } = body as {
    trackedWallets: string[];
    myWalletBalances?: TokenInfo[];
  };

  if (!trackedWallets?.length) {
    return NextResponse.json({ error: "No tracked wallets" }, { status: 400 });
  }

  try {
    // 1. Fetch tracked wallet balances from Allium
    const trackedAddresses = trackedWallets.map((a: string) => ({ chain: "solana", address: a }));

    const alliumRes = await fetch(BALANCES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": ALLIUM_API_KEY,
      },
      body: JSON.stringify(trackedAddresses),
    });

    const alliumJson = await alliumRes.json();
    const items: BalanceItem[] = alliumJson.items ?? alliumJson.data ?? [];

    // 2. Parse Allium balances per tracked wallet
    function parseWallet(address: string): TokenInfo[] {
      const merged = new Map<string, TokenInfo>();
      for (const item of items) {
        if (item.address?.toLowerCase() !== address.toLowerCase()) continue;
        const price = item.token?.price ?? 0;
        const decimals = item.token?.decimals ?? 0;
        const rawBalance = Number(item.raw_balance ?? 0);
        let mint: string = item.token?.address ?? "";
        if (mint === "So11111111111111111111111111111111111111111") {
          mint = SOL_MINT;
        }
        const symbol = item.token?.info?.symbol ?? mint.slice(0, 6);
        const amount = rawBalance / Math.pow(10, decimals);
        const usdValue = amount * price;

        if (usdValue < 0.01) continue;

        const existing = merged.get(mint);
        if (existing) {
          existing.amount += amount;
          existing.usdValue += usdValue;
          if (price > 0) existing.price = price;
        } else {
          merged.set(mint, { mint, symbol, decimals, price, amount, usdValue });
        }
      }
      return Array.from(merged.values());
    }

    // 3. Get my wallet balances — use client override, or fetch from Jupiter + Allium prices
    let myTokens: TokenInfo[];

    if (myWalletBalances) {
      myTokens = myWalletBalances.filter((t) => t.usdValue >= 0.01);
    } else {
      // Fetch real-time holdings from Jupiter
      const jupRes = await fetch(`${JUPITER_HOLDINGS_URL}/${MY_WALLET}`, {
        headers: { "x-api-key": JUPITER_API_KEY },
      });
      const jupData = await jupRes.json();

      const holdingsList: { mint: string; amount: number; decimals: number }[] = [];

      // Native SOL
      if (jupData.uiAmount && jupData.uiAmount > 0) {
        holdingsList.push({ mint: SOL_MINT, amount: jupData.uiAmount, decimals: 9 });
      }

      // SPL tokens
      if (jupData.tokens) {
        for (const [mint, accounts] of Object.entries(jupData.tokens)) {
          let total = 0;
          let decimals = 0;
          for (const acc of accounts as { uiAmount: number; decimals: number; isFrozen?: boolean }[]) {
            if (acc.isFrozen) continue;
            total += acc.uiAmount;
            decimals = acc.decimals;
          }
          if (total > 0) {
            holdingsList.push({ mint, amount: total, decimals });
          }
        }
      }

      // Fetch prices + token info from Allium
      const tokenReqs = holdingsList.map((h) => ({ token_address: h.mint, chain: "solana" }));
      const tokenInfoMap = new Map<string, { price: number; symbol: string }>();

      if (tokenReqs.length > 0) {
        const tokensRes = await fetch(TOKENS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": ALLIUM_API_KEY,
          },
          body: JSON.stringify(tokenReqs),
        });
        if (tokensRes.ok) {
          const tokensData = await tokensRes.json();
          const tokenItems = Array.isArray(tokensData) ? tokensData : tokensData.items ?? [];
          for (const t of tokenItems) {
            const mint = t.address ?? "";
            tokenInfoMap.set(mint, {
              price: Number(t.price ?? 0),
              symbol: t.info?.symbol ?? mint.slice(0, 6),
            });
          }
        }
      }

      // Merge holdings + token info, subtract gas reserve from SOL
      const GAS_RESERVE_SOL = 0.05;
      myTokens = holdingsList
        .map((h) => {
          const info = tokenInfoMap.get(h.mint);
          const price = info?.price ?? 0;
          const symbol = info?.symbol ?? (h.mint === SOL_MINT ? "SOL" : h.mint.slice(0, 6));
          const amount = h.mint === SOL_MINT ? Math.max(0, h.amount - GAS_RESERVE_SOL) : h.amount;
          return {
            mint: h.mint,
            symbol,
            decimals: h.decimals,
            price,
            amount,
            usdValue: amount * price,
          };
        })
        .filter((t) => t.usdValue >= 0.01);
    }

    // 4. Compute tradable portfolio
    //    Client override: reserve already subtracted. Jupiter path: subtracted above.
    const myHoldings = new Map<string, TokenInfo>();
    let myTotalUsd = 0;
    for (const t of myTokens) {
      if (t.usdValue < 0.01) continue;
      myHoldings.set(t.mint, t);
      myTotalUsd += t.usdValue;
    }

    const fullPortfolioUsd = myTotalUsd;

    // 4. Compute equal-weight target allocation from tracked wallets
    const tokenPctSums = new Map<string, { pctSum: number; symbol: string; mint: string; price: number; decimals: number }>();
    let validWalletCount = 0;

    for (const addr of trackedWallets) {
      const tokens = parseWallet(addr);
      const walletTotal = tokens.reduce((s, t) => s + t.usdValue, 0);
      if (walletTotal <= 0) continue;
      validWalletCount++;

      const walletMerged = new Map<string, { symbol: string; mint: string; price: number; decimals: number; usdValue: number }>();
      for (const t of tokens) {
        const existing = walletMerged.get(t.mint);
        if (existing) {
          existing.usdValue += t.usdValue;
          if (t.price > 0) existing.price = t.price;
        } else {
          walletMerged.set(t.mint, { symbol: t.symbol, mint: t.mint, price: t.price, decimals: t.decimals, usdValue: t.usdValue });
        }
      }

      for (const [mint, data] of walletMerged) {
        const pct = (data.usdValue / walletTotal) * 100;
        const existing = tokenPctSums.get(mint);
        if (existing) {
          existing.pctSum += pct;
        } else {
          tokenPctSums.set(mint, { pctSum: pct, symbol: data.symbol, mint, price: data.price, decimals: data.decimals });
        }
      }
    }

    if (validWalletCount === 0) {
      return NextResponse.json({ error: "No valid tracked wallets with balances" }, { status: 400 });
    }

    // Target allocation: avgPct for each token
    const targetAllocation = Array.from(tokenPctSums.values()).map((t) => ({
      ...t,
      targetPct: t.pctSum / validWalletCount,
    }));

    // 5. Compute trades
    const trades: {
      action: "buy" | "sell";
      mint: string;
      symbol: string;
      currentPct: number;
      targetPct: number;
      diffPct: number;
      diffUsd: number;
      price: number;
      decimals: number;
    }[] = [];

    const allMints = new Set([
      ...myHoldings.keys(),
      ...targetAllocation.map((t) => t.mint),
    ]);

    for (const mint of allMints) {
      const myToken = myHoldings.get(mint);
      const currentUsd = myToken?.usdValue ?? 0;
      const currentPct = myTotalUsd > 0 ? (currentUsd / myTotalUsd) * 100 : 0;

      const target = targetAllocation.find((t) => t.mint === mint);
      const targetPct = target?.targetPct ?? 0;

      const diffPct = targetPct - currentPct;
      let diffUsd = (diffPct / 100) * myTotalUsd;

      // Cap sells to what we actually hold
      if (diffUsd < 0 && Math.abs(diffUsd) > currentUsd) {
        diffUsd = -currentUsd;
      }

      // Only include meaningful diffs
      if (Math.abs(diffUsd) < 0.5 || Math.abs(diffPct) < 0.5) continue;

      const symbol = myToken?.symbol ?? target?.symbol ?? mint.slice(0, 6);
      const price = myToken?.price ?? target?.price ?? 0;
      const decimals = myToken?.decimals ?? target?.decimals ?? 0;

      trades.push({
        action: diffUsd > 0 ? "buy" : "sell",
        mint, symbol, currentPct, targetPct, diffPct, diffUsd, price, decimals,
      });
    }

    // Disambiguate duplicate symbols
    const symbolCounts = new Map<string, number>();
    for (const t of trades) {
      symbolCounts.set(t.symbol, (symbolCounts.get(t.symbol) ?? 0) + 1);
    }
    for (const t of trades) {
      if ((symbolCounts.get(t.symbol) ?? 0) > 1) {
        t.symbol = `${t.symbol} (${t.mint.slice(0, 4)}…)`;
      }
    }

    // Sort: sells first, then buys
    trades.sort((a, b) => {
      if (a.action !== b.action) return a.action === "sell" ? -1 : 1;
      return Math.abs(b.diffUsd) - Math.abs(a.diffUsd);
    });

    // 6. Return plan + full myHoldings so the client can maintain
    //    an optimistic local ledger for subsequent requests.
    const myHoldingsArray = Array.from(myHoldings.values());

    return NextResponse.json({
      fullPortfolioUsd,
      myTotalUsd,
      tradablePct: myTotalUsd > 0 ? Math.round((myTotalUsd / fullPortfolioUsd) * 100) : 0,
      reservedUsd: 0,
      validWalletCount,
      targetAllocation: targetAllocation
        .sort((a, b) => b.targetPct - a.targetPct)
        .map((t) => ({ mint: t.mint, symbol: t.symbol, targetPct: t.targetPct })),
      trades,
      myHoldings: myHoldingsArray,
    });
  } catch (e) {
    console.error("Rebalance error:", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Rebalance failed" },
      { status: 500 }
    );
  }
}
