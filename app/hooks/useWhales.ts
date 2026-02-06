"use client";

import { useState, useCallback, useRef } from "react";

const QUERY_ID = process.env.NEXT_PUBLIC_ALLIUM_QUERY_WHALES!;

export interface Whale {
  address: string;
  tokens_held: number;
  total_usd_balance: number;
}

interface UseWhalesOptions {
  limit?: number;
  minTokenVolume?: number;
  minTradeCount?: number;
  minTokenBalance?: number;
}

export function useWhales(options: UseWhalesOptions = {}) {
  const {
    limit = 100,
    minTokenVolume = 10_000_000,
    minTradeCount = 10_000,
    minTokenBalance = 1_000,
  } = options;

  const [data, setData] = useState<Whale[]>([]);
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
    // Cancel any in-flight request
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
            limit: String(limit),
            min_token_volume: String(minTokenVolume),
            min_trade_count: String(minTradeCount),
            min_token_balance: String(minTokenBalance),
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
  }, [limit, minTokenVolume, minTradeCount, minTokenBalance]);

  return { data, loading, error, refetch: fetch_, cancel };
}
