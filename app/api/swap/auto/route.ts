import { NextRequest, NextResponse } from "next/server";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";

const JUPITER_API_KEY = process.env.JUPITER_API_KEY!;
const WALLET_PRIVATE_KEY = process.env.WALLET_PRIVATE_KEY!;
const ORDER_URL = "https://api.jup.ag/ultra/v1/order";
const EXECUTE_URL = "https://api.jup.ag/ultra/v1/execute";

const keypair = Keypair.fromSecretKey(bs58.decode(WALLET_PRIVATE_KEY));
const TAKER = keypair.publicKey.toBase58();

export async function POST(req: NextRequest) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { inputMint, outputMint, amount, maxSlippageBps, maxPriorityFeeLamports } = body;

  if (!inputMint || !outputMint || !amount) {
    return NextResponse.json(
      { error: "Missing required fields: inputMint, outputMint, amount" },
      { status: 400 }
    );
  }

  // Default guardrails
  const slippageCap = maxSlippageBps ?? 50;
  const priorityCap = maxPriorityFeeLamports ?? 100_000;

  try {
    // 1. Get order
    const params = new URLSearchParams({
      inputMint,
      outputMint,
      amount: String(amount),
      taker: TAKER,
    });

    const orderRes = await fetch(`${ORDER_URL}?${params}`, {
      headers: { "x-api-key": JUPITER_API_KEY },
    });

    const order = await orderRes.json();
    if (!orderRes.ok || !order.transaction) {
      console.error(`Jupiter order error: ${inputMint} → ${outputMint} amount=${amount}`, JSON.stringify(order));
      return NextResponse.json(
        { error: order.error ?? "Failed to get swap order", order },
        { status: orderRes.status }
      );
    }

    // 2. Guardrail checks
    if (order.slippageBps != null && order.slippageBps > slippageCap) {
      return NextResponse.json(
        {
          error: `Slippage too high: ${order.slippageBps} bps exceeds cap of ${slippageCap} bps`,
          slippageBps: order.slippageBps,
          maxSlippageBps: slippageCap,
        },
        { status: 422 }
      );
    }

    if (
      order.prioritizationFeeLamports != null &&
      order.prioritizationFeeLamports > priorityCap
    ) {
      return NextResponse.json(
        {
          error: `Priority fee too high: ${(order.prioritizationFeeLamports / 1e9).toFixed(6)} SOL exceeds cap of ${(priorityCap / 1e9).toFixed(6)} SOL`,
          prioritizationFeeLamports: order.prioritizationFeeLamports,
          maxPriorityFeeLamports: priorityCap,
        },
        { status: 422 }
      );
    }

    // 3. Sign transaction
    const txBuf = Buffer.from(order.transaction, "base64");
    const transaction = VersionedTransaction.deserialize(txBuf);
    transaction.sign([keypair]);
    const signedBase64 = Buffer.from(transaction.serialize()).toString("base64");

    // 3. Execute
    const execRes = await fetch(EXECUTE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": JUPITER_API_KEY,
      },
      body: JSON.stringify({
        signedTransaction: signedBase64,
        requestId: order.requestId,
      }),
    });

    const execResult = await execRes.json();

    return NextResponse.json({
      status: execResult.status,
      signature: execResult.signature,
      error: execResult.error,
      // Actual on-chain fill amounts (from execute)
      inputAmountResult: execResult.inputAmountResult,
      outputAmountResult: execResult.outputAmountResult,
      // Quote info (from order, pre-execution estimates)
      inAmount: order.inAmount,
      outAmount: order.outAmount,
      inputMint,
      outputMint,
      swapType: order.swapType,
      slippageBps: order.slippageBps,
      signatureFeeLamports: order.signatureFeeLamports,
      prioritizationFeeLamports: order.prioritizationFeeLamports,
      rentFeeLamports: order.rentFeeLamports,
    });
  } catch (e) {
    console.error("Auto swap error:", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Swap failed" },
      { status: 500 }
    );
  }
}
