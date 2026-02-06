import { NextRequest, NextResponse } from "next/server";

const JUPITER_API_KEY = process.env.JUPITER_API_KEY!;
const BASE_URL = "https://api.jup.ag/ultra/v1/execute";

export async function POST(req: NextRequest) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { signedTransaction, requestId } = body;

  if (!signedTransaction || !requestId) {
    return NextResponse.json(
      { error: "Missing required fields: signedTransaction, requestId" },
      { status: 400 }
    );
  }

  const res = await fetch(BASE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": JUPITER_API_KEY,
    },
    body: JSON.stringify({ signedTransaction, requestId }),
  });

  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
