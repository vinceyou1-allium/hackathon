import { NextRequest, NextResponse } from "next/server";

const ALLIUM_API_KEY = process.env.ALLIUM_API_KEY!;
const BASE_URL =
  "https://api.allium.so/api/v1/developer/wallet/holdings/history";

export async function POST(req: NextRequest) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const res = await fetch(BASE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": ALLIUM_API_KEY,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
