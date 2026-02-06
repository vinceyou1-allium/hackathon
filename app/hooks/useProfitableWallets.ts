"use client";

import { useState, useCallback, useRef } from "react";

const QUERY_ID = process.env.NEXT_PUBLIC_ALLIUM_QUERY_PROFITABLE_WALLETS!;

export interface ProfitableWallet {
  address: string;
  distinct_tokens: number;
  total_sales: number;
  winning_tokens: number;
  token_win_rate_pct: number;
  realized_pnl_usd: number;
  unrealized_pnl_usd: number;
  total_pnl_usd: number;
  profit_factor: number;
  median_pos_size_usd: number;
  avg_trades_per_token: number;
  median_hold_min: number;
}

export interface ProfitableWalletsFilters {
  lookbackDays?: number;
  minCostBasis?: number;
  maxCostBasis?: number;
  minTokens?: number;
  maxTokens?: number;
  minSales?: number;
  maxSales?: number;
  minTotalPnl?: number;
  maxAvgSalesPerToken?: number;
  minHoldMinutes?: number;
  minWinRate?: number;
  minProfitFactor?: number;
}

export function useProfitableWallets(filters: ProfitableWalletsFilters = {}) {
  const {
    lookbackDays = 30,
    minCostBasis = 50,
    maxCostBasis = 500_000,
    minTokens = 5,
    maxTokens = 80,
    minSales = 3,
    maxSales = 400,
    minTotalPnl = 500,
    maxAvgSalesPerToken = 15,
    minHoldMinutes = 10,
    minWinRate = 50,
    minProfitFactor = 2,
  } = filters;

  const [data, setData] = useState<ProfitableWallet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setLoading(false);
    }
  }, []);

  const fetch_ = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/explorer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          queryId: QUERY_ID,
          parameters: {
            lookback_days: String(lookbackDays),
            min_cost_basis: String(minCostBasis),
            max_cost_basis: String(maxCostBasis),
            min_tokens: String(minTokens),
            max_tokens: String(maxTokens),
            min_sales: String(minSales),
            max_sales: String(maxSales),
            min_total_pnl: String(minTotalPnl),
            max_avg_sales_per_token: String(maxAvgSalesPerToken),
            min_hold_minutes: String(minHoldMinutes),
            min_win_rate: String(minWinRate),
            min_profit_factor: String(minProfitFactor),
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) throw new Error(await res.text());

      const json = await res.json();
      setData(json.data ?? json);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
        abortRef.current = null;
      }
    }
  }, [lookbackDays, minCostBasis, maxCostBasis, minTokens, maxTokens, minSales, maxSales, minTotalPnl, maxAvgSalesPerToken, minHoldMinutes, minWinRate, minProfitFactor]);

  return { data, loading, error, refetch: fetch_, cancel };
}
