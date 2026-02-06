"use client";

import { useEffect, useState, useRef } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
} from "recharts";

interface ChartPoint {
  timestamp: string;
  value: number;
}

type ChartMode = "pnl" | "holdings";

const TIME_RANGES = [
  { label: "1D", days: 1, granularity: "5m" },
  { label: "7D", days: 7, granularity: "1h" },
  { label: "30D", days: 30, granularity: "1h" },
  { label: "ALL", days: 365, granularity: "1d" },
] as const;

interface Props {
  address: string;
  chain: string;
  label?: string;
  /** If set, refetch data on this interval (ms). */
  pollInterval?: number;
  /** Initial lookback window in days (default 30). */
  lookbackDays?: number;
  /** Initial data granularity (default "1h"). */
  granularity?: string;
}

export default function PnlChart({ address, chain, label, pollInterval, lookbackDays: initialDays = 30, granularity: initialGranularity = "1h" }: Props) {
  const [data, setData] = useState<ChartPoint[]>([]);
  const [mode, setMode] = useState<ChartMode | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isFirstRef = useRef(true);
  const [lookbackDays, setLookbackDays] = useState(initialDays);
  const [granularity, setGranularity] = useState(initialGranularity);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchData() {
      if (isFirstRef.current) setLoading(true);
      setError(null);

      const end = new Date();
      const start = new Date(end.getTime() - lookbackDays * 24 * 60 * 60 * 1000);

      try {
        // 1) Try PnL history first
        const pnlRes = await fetch("/api/pnl-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            addresses: [{ chain, address }],
            start_timestamp: start.toISOString(),
            end_timestamp: end.toISOString(),
            granularity,
          }),
          signal: controller.signal,
        });

        const pnlJson = await pnlRes.json();
        const pnlItems = pnlJson.items ?? pnlJson.data ?? [];

        // Check if PnL worked (no error message, has pnl array)
        const pnlWallet = Array.isArray(pnlItems)
          ? pnlItems.find(
              (d: { address?: string }) =>
                d.address?.toLowerCase() === address.toLowerCase()
            )
          : null;

        if (pnlWallet?.pnl?.length > 0) {
          // PnL succeeded — use it
          const parseAmt = (v: number | string | { amount: string | number }) =>
            typeof v === "object" && v !== null ? Number(v.amount) : Number(v);

          const parsed = pnlWallet.pnl
            .map(
              (p: {
                timestamp: string;
                unrealized_pnl: number | { amount: string };
                realized_pnl: number | { amount: string };
              }) => ({
                timestamp: p.timestamp,
                value: parseAmt(p.unrealized_pnl) + parseAmt(p.realized_pnl),
              })
            )
            .filter((p: ChartPoint) => !isNaN(p.value))
            .sort(
              (a: ChartPoint, b: ChartPoint) =>
                new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
            );

          if (parsed.length > 0) {
            setData(parsed);
            setMode("pnl");
          }
        } else {
          // PnL failed or "too big" — fall back to holdings history
          const holdingsRes = await fetch("/api/holdings-history", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              addresses: [{ chain, address }],
              start_timestamp: start.toISOString(),
              end_timestamp: end.toISOString(),
              granularity,
            }),
            signal: controller.signal,
          });

          const holdingsJson = await holdingsRes.json();
          const holdingsItems = holdingsJson.items ?? holdingsJson.data ?? [];

          if (Array.isArray(holdingsItems)) {
            const errItem = holdingsItems.find(
              (d: { address?: string; message?: string }) =>
                d.address?.toLowerCase() === address.toLowerCase() && d.message
            );
            if (errItem?.message) {
              setError(errItem.message);
            } else {
              const walletItems = holdingsItems.filter(
                (d: { address?: string; message?: string }) =>
                  d.address?.toLowerCase() === address.toLowerCase() && !d.message
              );
              const parsed = walletItems
                .map(
                  (h: {
                    timestamp: string;
                    amount: number | { amount: number; currency: string };
                  }) => ({
                    timestamp: h.timestamp,
                    value:
                      typeof h.amount === "object" && h.amount !== null
                        ? Number(h.amount.amount)
                        : Number(h.amount),
                  })
                )
                .filter((p: ChartPoint) => !isNaN(p.value))
                .sort(
                  (a: ChartPoint, b: ChartPoint) =>
                    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
                );
              if (parsed.length > 0) {
                setData(parsed);
                setMode("holdings");
              }
            }
          }
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError("Failed to fetch data");
        }
      } finally {
        setLoading(false);
        isFirstRef.current = false;
      }
    }

    fetchData();
    const interval = pollInterval ? setInterval(fetchData, pollInterval) : null;
    return () => {
      controller.abort();
      if (interval) clearInterval(interval);
    };
  }, [address, chain, pollInterval, lookbackDays, granularity]);

  const shortAddr = `${address.slice(0, 6)}...${address.slice(-4)}`;
  const displayLabel = label || shortAddr;

  const formatUsd = (val: number) => {
    const abs = Math.abs(val);
    const formatted =
      abs >= 1_000_000
        ? `$${(abs / 1_000_000).toFixed(2)}M`
        : abs >= 1_000
          ? `$${(abs / 1_000).toFixed(1)}K`
          : `$${abs.toFixed(2)}`;
    return val < 0 ? `-${formatted}` : formatted;
  };

  const latestVal = data.length > 0 ? data[data.length - 1].value : null;

  const firstVal = data.length > 0 ? data[0].value : null;
  const isPnl = mode === "pnl";
  const isPositive = isPnl
    ? latestVal != null && latestVal >= 0
    : latestVal != null && firstVal != null && latestVal >= firstVal;
  const changePct =
    !isPnl && latestVal != null && firstVal != null && firstVal !== 0
      ? ((latestVal - firstVal) / firstVal) * 100
      : null;

  const strokeColor = isPositive ? "#34d399" : "#f87171";

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h3 className="text-sm font-medium text-zinc-400">{displayLabel}</h3>
            <div className="flex gap-0.5">
              {TIME_RANGES.map((r) => (
                <button
                  key={r.label}
                  onClick={() => { setLookbackDays(r.days); setGranularity(r.granularity); isFirstRef.current = true; }}
                  className={`px-2 py-0.5 text-[10px] font-medium rounded transition ${
                    lookbackDays === r.days
                      ? "bg-zinc-700 text-zinc-200"
                      : "text-zinc-600 hover:text-zinc-400"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <p className="font-mono text-xs text-zinc-600">{shortAddr}</p>
            {mode && (
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                  isPnl
                    ? "bg-emerald-900/40 text-emerald-400"
                    : "bg-amber-900/40 text-amber-400"
                }`}
              >
                {isPnl ? "PnL" : "Holdings"}
              </span>
            )}
          </div>
        </div>
        {latestVal != null && (
          <div className="text-right">
            <p
              className={`text-lg font-semibold ${
                isPnl
                  ? isPositive ? "text-emerald-400" : "text-red-400"
                  : "text-zinc-200"
              }`}
            >
              {isPnl && latestVal >= 0 ? "+" : ""}
              {formatUsd(latestVal)}
            </p>
            {changePct != null && (
              <p
                className={`text-xs font-medium ${isPositive ? "text-emerald-400" : "text-red-400"}`}
              >
                {changePct >= 0 ? "+" : ""}
                {changePct.toFixed(1)}% ({lookbackDays}d)
              </p>
            )}
          </div>
        )}
      </div>

      {loading && (
        <div className="flex h-48 items-center justify-center text-zinc-600">
          Loading...
        </div>
      )}

      {error && (
        <div className="flex h-48 items-center justify-center text-red-500 text-sm">
          {error}
        </div>
      )}

      {!loading && !error && data.length === 0 && (
        <div className="flex h-48 items-center justify-center text-zinc-600 text-sm">
          No data available
        </div>
      )}

      {!loading && !error && data.length > 0 && (
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={data}>
            <defs>
              <linearGradient
                id={`grad-${address.slice(0, 8)}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={strokeColor} stopOpacity={0.3} />
                <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
            <XAxis
              dataKey="timestamp"
              tickFormatter={(t: string) =>
                new Date(t).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })
              }
              stroke="#52525b"
              fontSize={11}
            />
            <YAxis
              tickFormatter={(v: number) =>
                Math.abs(v) >= 1_000_000
                  ? `$${(v / 1_000_000).toFixed(1)}M`
                  : `$${(v / 1_000).toFixed(0)}k`
              }
              stroke="#52525b"
              fontSize={11}
              width={60}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "#18181b",
                border: "1px solid #3f3f46",
                borderRadius: "8px",
                fontSize: "12px",
              }}
              labelFormatter={(t) =>
                new Date(String(t)).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              }
              formatter={(value) => [
                formatUsd(Number(value)),
                isPnl ? "Total PnL" : "Portfolio Value",
              ]}
            />
            {isPnl && (
              <ReferenceLine y={0} stroke="#52525b" strokeDasharray="3 3" />
            )}
            <Area
              type="monotone"
              dataKey="value"
              stroke={strokeColor}
              strokeWidth={2}
              fill={`url(#grad-${address.slice(0, 8)})`}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
