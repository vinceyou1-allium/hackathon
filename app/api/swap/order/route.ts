import { NextRequest, NextResponse } from "next/server";

const JUPITER_API_KEY = process.env.JUPITER_API_KEY!;
const BASE_URL = "https://api.jup.ag/ultra/v1/order";

export async function POST(req: NextRequest) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { inputMint, outputMint, amount, taker } = body;

  if (!inputMint || !outputMint || !amount || !taker) {
    return NextResponse.json(
      { error: "Missing required fields: inputMint, outputMint, amount, taker" },
      { status: 400 }
    );
  }

  const params = new URLSearchParams({
    inputMint,
    outputMint,
    amount: String(amount),
    taker,
  });

  const res = await fetch(`${BASE_URL}?${params}`, {
    headers: { "x-api-key": JUPITER_API_KEY },
  });
  const data = await res.json();
  console.log("Jupiter swap order response:", res.status, JSON.stringify(data).slice(0, 500));
  return NextResponse.json(data, { status: res.status });
}
