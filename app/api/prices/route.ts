import { NextRequest, NextResponse } from "next/server";

const ALLIUM_API_KEY = process.env.ALLIUM_API_KEY!;
const TOKENS_URL = "https://api.allium.so/api/v1/developer/tokens/chain-address";

/**
 * In-memory token info cache.
 * Key: "chain:address", Value: { symbol, name, price, decimals, cachedAt }
 * Prices refresh after 60s, symbol/name are effectively permanent.
 */
const cache = new Map<
  string,
  { symbol: string; name: string; price: number; decimals: number; cachedAt: number }
>();
const PRICE_TTL_MS = 60_000;

/**
 * POST /api/prices
 * Body: [{ token_address: "...", chain: "solana" }, ...]
 *   or: { tokens: [{ token_address: "...", chain: "solana" }, ...] }
 *
 * Returns token info + prices from Allium's tokens API, with caching.
 */
export async function POST(req: NextRequest) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const tokens = (Array.isArray(body) ? body : body.tokens ?? []) as {
    token_address: string;
    chain: string;
  }[];
  if (!tokens.length) {
    return NextResponse.json({ error: "No tokens" }, { status: 400 });
  }

  const now = Date.now();
  const results: {
    address: string;
    chain: string;
    symbol: string;
    name: string;
    price: number;
    decimals: number;
  }[] = [];

  // Split into cached (still fresh) and uncached
  const uncached: { token_address: string; chain: string }[] = [];

  for (const t of tokens) {
    const key = `${t.chain}:${t.token_address}`;
    const hit = cache.get(key);
    if (hit && now - hit.cachedAt < PRICE_TTL_MS) {
      results.push({
        address: t.token_address,
        chain: t.chain,
        symbol: hit.symbol,
        name: hit.name,
        price: hit.price,
        decimals: hit.decimals,
      });
    } else {
      uncached.push(t);
    }
  }

  // Fetch uncached from Allium (batch, up to 200 per request)
  if (uncached.length > 0) {
    try {
      const res = await fetch(TOKENS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": ALLIUM_API_KEY,
        },
        body: JSON.stringify(uncached),
      });

      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data) ? data : data.items ?? [];

        for (const item of items) {
          const address = item.address ?? "";
          const chain = item.chain ?? "solana";
          const symbol = item.info?.symbol ?? address.slice(0, 6);
          const name = item.info?.name ?? "";
          const price = item.price ?? 0;
          const decimals = item.decimals ?? 0;

          // Cache it
          cache.set(`${chain}:${address}`, {
            symbol,
            name,
            price,
            decimals,
            cachedAt: now,
          });

          results.push({ address, chain, symbol, name, price, decimals });
        }
      }
    } catch {
      // If Allium fails, return what we have from cache
    }
  }

  return NextResponse.json({ items: results });
}
