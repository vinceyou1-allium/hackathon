/**
 * Gas reserve constant.
 *
 * This SOL amount is always excluded from the tradeable portfolio so
 * rebalancing never swaps away gas money.  0.05 SOL is enough for
 * ~10 swap transactions at typical priority fees.
 */
export const GAS_RESERVE_SOL = 0.05;
