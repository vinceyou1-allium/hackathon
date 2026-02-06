import { NextRequest, NextResponse } from "next/server";
import { setTrackedWallets, setUserPrompt } from "@/app/lib/agent-state";

export async function POST(req: NextRequest) {
  const body = await req.json();
  if (body.wallets !== undefined) setTrackedWallets(body.wallets ?? []);
  if (body.userPrompt !== undefined) setUserPrompt(body.userPrompt || null);
  return NextResponse.json({ ok: true });
}
