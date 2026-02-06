/**
 * Jupiter Ultra Swap — client-side helpers.
 *
 * Flow:
 *   1. getSwapOrder()  → unsigned transaction + requestId
 *   2. sign the transaction with the user's wallet
 *   3. executeSwap()   → submit signed tx, get signature
 *
 * ⚠️  DO NOT call executeSwap without explicit user confirmation.
 */

export interface SwapOrderParams {
  /** Input token mint address (e.g. SOL mint) */
  inputMint: string;
  /** Output token mint address */
  outputMint: string;
  /** Amount in native token units (lamports for SOL, raw for SPL) */
  amount: number;
  /** Taker wallet address */
  taker: string;
}

export interface SwapOrder {
  /** Base64-encoded unsigned VersionedTransaction */
  transaction: string;
  /** Request ID for the execute step */
  requestId: string;
  /** Quoted input amount */
  inAmount?: string;
  /** Quoted output amount */
  outAmount?: string;
  /** Swap type (e.g. "rfq", "amm") */
  swapType?: string;
  /** Slippage in basis points */
  slippageBps?: number;
  /** Base signature fee in lamports */
  signatureFeeLamports?: number;
  /** Priority fee in lamports */
  prioritizationFeeLamports?: number;
  /** Rent deposit in lamports (one-time for new token accounts) */
  rentFeeLamports?: number;
}

export interface SwapExecuteResult {
  status: string;
  signature?: string;
  error?: string;
}

/**
 * Step 1: Get an unsigned swap transaction from Jupiter Ultra.
 *
 * Returns the base64 transaction to be signed by the user's wallet,
 * plus a requestId needed for execution.
 */
export async function getSwapOrder(
  params: SwapOrderParams
): Promise<SwapOrder> {
  const res = await fetch("/api/swap/order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ?? `Order failed with status ${res.status}`);
  }

  return res.json();
}

/**
 * Step 2: Execute a signed swap transaction via Jupiter Ultra.
 *
 * @param signedTransaction - base64-encoded signed VersionedTransaction
 * @param requestId - from getSwapOrder response
 *
 * ⚠️  This submits the swap on-chain. Only call after user confirmation.
 */
export async function executeSwap(
  signedTransaction: string,
  requestId: string
): Promise<SwapExecuteResult> {
  const res = await fetch("/api/swap/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ signedTransaction, requestId }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ?? `Execute failed with status ${res.status}`);
  }

  return res.json();
}

// ── Common Solana token mints ──────────────────────────────

export const MINTS = {
  SOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
} as const;

// ── Helpers ────────────────────────────────────────────────

/** Convert SOL amount to lamports */
export function solToLamports(sol: number): number {
  return Math.round(sol * 1e9);
}

/** Convert SPL token amount to raw units */
export function toRawAmount(amount: number, decimals: number): number {
  return Math.round(amount * Math.pow(10, decimals));
}
