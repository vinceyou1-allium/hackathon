import { NextRequest, NextResponse } from "next/server";

const JUPITER_API_KEY = process.env.JUPITER_API_KEY!;
const HOLDINGS_URL = "https://api.jup.ag/ultra/v1/holdings";

const SOL_MINT = "So11111111111111111111111111111111111111112";

interface JupiterHolding {
  account?: string;
  amount: string;
  uiAmount: number;
  uiAmountString: string;
  decimals: number;
  isFrozen?: boolean;
}

interface JupiterResponse {
  // Native SOL fields at top level
  amount?: string;
  uiAmount?: number;
  uiAmountString?: string;
  // Token holdings keyed by mint
  tokens?: Record<string, JupiterHolding[]>;
  error?: string;
}

/**
 * GET /api/holdings?address=xxx
 *
 * Fetches real-time token holdings from Jupiter Ultra API.
 * Returns a normalised array of { mint, amount, decimals } items
 * compatible with the rest of the app.
 */
export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address");
  if (!address) {
    return NextResponse.json({ error: "Missing address param" }, { status: 400 });
  }

  try {
    const res = await fetch(`${HOLDINGS_URL}/${address}`, {
      headers: { "x-api-key": JUPITER_API_KEY },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return NextResponse.json(
        { error: err.error ?? `Jupiter holdings error: ${res.status}` },
        { status: res.status },
      );
    }

    const data: JupiterResponse = await res.json();

    const items: { mint: string; amount: number; decimals: number }[] = [];

    // Native SOL
    if (data.uiAmount && data.uiAmount > 0) {
      items.push({
        mint: SOL_MINT,
        amount: data.uiAmount,
        decimals: 9,
      });
    }

    // SPL tokens
    if (data.tokens) {
      for (const [mint, accounts] of Object.entries(data.tokens)) {
        let total = 0;
        let decimals = 0;
        for (const acc of accounts) {
          if (acc.isFrozen) continue;
          total += acc.uiAmount;
          decimals = acc.decimals;
        }
        if (total > 0) {
          items.push({ mint, amount: total, decimals });
        }
      }
    }

    return NextResponse.json({ items });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to fetch holdings" },
      { status: 500 },
    );
  }
}
