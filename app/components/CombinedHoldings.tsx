"use client";

import { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
} from "recharts";

interface WalletHolding {
  address: string;
  totalUsd: number;
  tokens: { symbol: string; mint: string; amount: number; usdValue: number }[];
}

interface Props {
  wallets: string[];
  chain: string;
}

const SOL_MINT_ALLIUM = "So11111111111111111111111111111111111111111";
const SOL_MINT = "So11111111111111111111111111111111111111112";

const COLORS = [
  "#34d399", "#60a5fa", "#f59e0b", "#a78bfa",
  "#fb7185", "#2dd4bf", "#818cf8", "#f472b6",
];

export default function CombinedHoldings({ wallets, chain }: Props) {
  const [holdings, setHoldings] = useState<WalletHolding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wallets.length === 0) {
      setHoldings([]);
      setLoading(false);
      return;
    }

    let isFirst = true;
    async function fetchBalances() {
      if (isFirst) setLoading(true);
      setError(null);

      try {
        const res = await fetch("/api/balances", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            wallets.map((address) => ({ chain, address }))
          ),
        });

        const json = await res.json();
        const items = json.items ?? json.data ?? [];
        if (!Array.isArray(items)) return;

        // Group by wallet
        const byWallet = new Map<string, WalletHolding>();
        for (const item of items) {
          const addr = item.address as string;
          if (!byWallet.has(addr)) {
            byWallet.set(addr, { address: addr, totalUsd: 0, tokens: [] });
          }
          const wallet = byWallet.get(addr)!;

          const price = item.token?.price ?? 0;
          const decimals = item.token?.decimals ?? 0;
          const rawBalance = Number(item.raw_balance ?? 0);
          let mint: string = item.token?.address ?? "";
          if (mint === SOL_MINT_ALLIUM) mint = SOL_MINT;
          const symbol = item.token?.info?.symbol ?? mint.slice(0, 6) ?? "???";

          const amount = rawBalance / Math.pow(10, decimals);
          const usdValue = amount * price;
          if (usdValue > 0.01) {
            wallet.tokens.push({ symbol, mint, amount, usdValue });
            wallet.totalUsd += usdValue;
          }
        }

        // Sort each wallet's tokens by value
        for (const wallet of byWallet.values()) {
          wallet.tokens.sort((a, b) => b.usdValue - a.usdValue);
        }

        setHoldings(
          Array.from(byWallet.values()).sort((a, b) => b.totalUsd - a.totalUsd)
        );
      } catch {
        setError("Failed to fetch balances");
      } finally {
        setLoading(false);
        isFirst = false;
      }
    }

    fetchBalances();
    const interval = setInterval(fetchBalances, 5000); // 5 seconds
    return () => clearInterval(interval);
  }, [wallets, chain]);
  const shortAddr = (a: string) => `${a.slice(0, 4)}..${a.slice(-3)}`;

  const formatUsd = (val: number) =>
    val >= 1_000_000
      ? `$${(val / 1_000_000).toFixed(2)}M`
      : val >= 1_000
        ? `$${(val / 1_000).toFixed(1)}K`
        : `$${val.toFixed(2)}`;

  const formatAmount = (val: number) =>
    val >= 1_000_000
      ? `${(val / 1_000_000).toFixed(2)}M`
      : val >= 1_000
        ? `${(val / 1_000).toFixed(1)}K`
        : val >= 1
          ? val.toFixed(2)
          : val.toPrecision(3);

  const avgUsdPerWallet =
    holdings.length > 0
      ? holdings.reduce((sum, w) => sum + w.totalUsd, 0) / holdings.length
      : 0;

  // Equal-weight allocation: for each wallet, merge duplicate mints first,
  // compute token % of that wallet's total, then average across wallets.
  // Merging by mint (not symbol) avoids conflating different tokens
  // that happen to share a ticker (e.g. wrapped SOL vs native SOL).
  const tokenPctSums = new Map<string, { pctSum: number; usdSum: number; amountSum: number; symbol: string }>();
  const tokenWalletCount = new Map<string, Set<string>>();
  for (const w of holdings) {
    if (w.totalUsd <= 0) continue;
    // Merge duplicate mints within this wallet
    const merged = new Map<string, { usdValue: number; amount: number; symbol: string }>();
    for (const t of w.tokens) {
      const existing = merged.get(t.mint);
      if (existing) {
        existing.usdValue += t.usdValue;
        existing.amount += t.amount;
      } else {
        merged.set(t.mint, { usdValue: t.usdValue, amount: t.amount, symbol: t.symbol });
      }
    }
    for (const [mint, { usdValue, amount, symbol }] of merged) {
      const pct = (usdValue / w.totalUsd) * 100;
      const existing = tokenPctSums.get(mint);
      if (existing) {
        existing.pctSum += pct;
        existing.usdSum += usdValue;
        existing.amountSum += amount;
      } else {
        tokenPctSums.set(mint, { pctSum: pct, usdSum: usdValue, amountSum: amount, symbol });
      }
      if (!tokenWalletCount.has(mint)) tokenWalletCount.set(mint, new Set());
      tokenWalletCount.get(mint)!.add(w.address);
    }
  }
  const n = holdings.filter((w) => w.totalUsd > 0).length;
  const topTokens = Array.from(tokenPctSums.entries())
    .map(([mint, { pctSum, usdSum, amountSum, symbol }]) => ({
      mint,
      symbol,
      avgPct: n > 0 ? pctSum / n : 0,
      avgUsd: n > 0 ? usdSum / n : 0,
      avgAmount: n > 0 ? amountSum / n : 0,
      walletCount: tokenWalletCount.get(mint)?.size ?? 0,
    }))
    .sort((a, b) => b.avgPct - a.avgPct)
    .slice(0, 10);
  const uniqueTokenCount = tokenPctSums.size;

  if (loading) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <div className="flex h-64 items-center justify-center text-zinc-600">
          Loading balances...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <div className="flex h-64 items-center justify-center text-red-500 text-sm">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-xs text-zinc-500 mb-1">Avg Holdings / Wallet</p>
          <p className="text-2xl font-bold text-zinc-100">{formatUsd(avgUsdPerWallet)}</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-xs text-zinc-500 mb-1">Wallets Tracked</p>
          <p className="text-2xl font-bold text-zinc-100">{holdings.length}</p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-xs text-zinc-500 mb-1">Unique Tokens</p>
          <p className="text-2xl font-bold text-zinc-100">{uniqueTokenCount}</p>
        </div>
      </div>

      {/* Holdings per wallet bar chart */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <h3 className="text-sm font-semibold text-zinc-300 mb-4">
          Holdings by Wallet
        </h3>
        {holdings.length > 0 ? (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={holdings} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false} />
              <XAxis
                type="number"
                tickFormatter={(v: number) => formatUsd(v)}
                stroke="#52525b"
                fontSize={11}
              />
              <YAxis
                type="category"
                dataKey="address"
                tickFormatter={shortAddr}
                stroke="#52525b"
                fontSize={11}
                width={70}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#18181b",
                  border: "1px solid #3f3f46",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
                labelFormatter={(label) => shortAddr(String(label))}
                formatter={(value) => [formatUsd(Number(value)), "Total"]}
              />
              <Bar dataKey="totalUsd" radius={[0, 4, 4, 0]}>
                {holdings.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} fillOpacity={0.8} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-48 items-center justify-center text-zinc-600 text-sm">
            No balance data
          </div>
        )}
      </div>

      {/* Top tokens — equal-weight average allocation */}
      {topTokens.length > 0 && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <h3 className="text-sm font-semibold text-zinc-300 mb-1">
            Average Token Allocation
          </h3>
          <p className="text-xs text-zinc-600 mb-4">
            Each wallet weighted equally — averaged % of portfolio
          </p>
          <div className="space-y-2">
            {topTokens.map((t, i) => (
              <div key={t.mint} className="flex items-center gap-3">
                <span className="text-xs text-zinc-600 w-5 text-right">{i + 1}</span>
                <span className="text-xs font-medium text-zinc-300 w-20 truncate">
                  {t.symbol}
                </span>
                <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(t.avgPct, 100)}%`,
                      backgroundColor: COLORS[i % COLORS.length],
                      opacity: 0.8,
                    }}
                  />
                </div>
                <span className="text-[10px] font-mono text-zinc-600 w-24 text-right">
                  ~{formatAmount(t.avgAmount)} {t.symbol}
                </span>
                <span className="text-xs text-zinc-400 w-14 text-right">
                  {formatUsd(t.avgUsd)}
                </span>
                <span className="text-xs text-zinc-400 w-14 text-right">
                  {t.avgPct.toFixed(1)}%
                </span>
                <span className="text-xs text-zinc-600 w-16 text-right">
                  {t.walletCount}/{n} wallets
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
