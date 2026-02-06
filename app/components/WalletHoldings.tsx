"use client";

import { useEffect, useState } from "react";

interface TokenBalance {
  symbol: string;
  amount: number;
  usdValue: number;
}

interface Props {
  address: string;
  chain: string;
}

export default function WalletHoldings({ address, chain }: Props) {
  const [tokens, setTokens] = useState<TokenBalance[]>([]);
  const [totalUsd, setTotalUsd] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isFirst = true;
    async function fetchBalances() {
      if (isFirst) setLoading(true);
      setError(null);

      try {
        const res = await fetch("/api/balances", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify([{ chain, address }]),
        });

        const json = await res.json();
        const items = json.items ?? json.data ?? [];
        if (!Array.isArray(items)) return;

        const merged = new Map<string, { amount: number; usdValue: number }>();
        for (const item of items) {
          if (item.address?.toLowerCase() !== address.toLowerCase()) continue;
          const price = item.token?.price ?? 0;
          const decimals = item.token?.decimals ?? 0;
          const rawBalance = Number(item.raw_balance ?? 0);
          const symbol =
            item.token?.info?.symbol ??
            item.token?.address?.slice(0, 6) ??
            "???";
          const amount = rawBalance / Math.pow(10, decimals);
          const usdValue = amount * price;
          if (usdValue > 0.01) {
            const existing = merged.get(symbol);
            if (existing) {
              existing.amount += amount;
              existing.usdValue += usdValue;
            } else {
              merged.set(symbol, { amount, usdValue });
            }
          }
        }

        const sorted = Array.from(merged.entries())
          .map(([symbol, { amount, usdValue }]) => ({ symbol, amount, usdValue }))
          .sort((a, b) => b.usdValue - a.usdValue);

        setTokens(sorted);
        setTotalUsd(sorted.reduce((s, t) => s + t.usdValue, 0));
      } catch {
        setError("Failed to fetch balances");
      } finally {
        setLoading(false);
        isFirst = false;
      }
    }

    fetchBalances();
  }, [address, chain]);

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

  const shortAddr = `${address.slice(0, 6)}...${address.slice(-4)}`;

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-medium text-zinc-400">Holdings</h3>
          <p className="font-mono text-xs text-zinc-600">{shortAddr}</p>
        </div>
        {!loading && !error && (
          <p className="text-lg font-bold text-zinc-100">{formatUsd(totalUsd)}</p>
        )}
      </div>

      {loading && (
        <div className="flex h-20 items-center justify-center text-zinc-600 text-sm">
          Loading...
        </div>
      )}

      {error && (
        <div className="flex h-20 items-center justify-center text-red-500 text-sm">
          {error}
        </div>
      )}

      {!loading && !error && tokens.length === 0 && (
        <div className="flex h-20 items-center justify-center text-zinc-600 text-sm">
          No holdings
        </div>
      )}

      {!loading && !error && tokens.length > 0 && (
        <div className="space-y-1.5 max-h-48 overflow-y-auto">
          {tokens.map((t) => {
            const pct = totalUsd > 0 ? (t.usdValue / totalUsd) * 100 : 0;
            return (
              <div key={t.symbol} className="flex items-center gap-3">
                <span className="text-xs font-medium text-zinc-300 w-20 truncate">
                  {t.symbol}
                </span>
                <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-blue-500"
                    style={{ width: `${Math.min(pct, 100)}%`, opacity: 0.7 }}
                  />
                </div>
                <span className="text-[10px] font-mono text-zinc-600 w-24 text-right">
                  {formatAmount(t.amount)} {t.symbol}
                </span>
                <span className="text-xs text-zinc-400 w-16 text-right">
                  {formatUsd(t.usdValue)}
                </span>
                <span className="text-xs text-zinc-600 w-12 text-right">
                  {pct.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
