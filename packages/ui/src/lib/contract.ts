/**
 * contract.ts — server-side contract address registry.
 *
 * Account-owned Aztec operations run through the browser wallet. The server
 * keeps only a hot-reload-friendly address pointer for the local demo UI.
 */

import { AztecAddress } from "@aztec/aztec.js/addresses";
import type { CardNoteData } from "@/lib/zkcard";

// Persist across hot reloads using global (standard Next.js dev pattern).
const g = global as typeof global & {
  _zkContractAddress: string | undefined;
};

export function getContractAddress(): string | null {
  return g._zkContractAddress ?? null;
}

export function setContractAddress(address: string): string {
  const normalized = AztecAddress.fromString(address).toString();
  g._zkContractAddress = normalized;
  return normalized;
}

export function clearContractCache(): void {
  g._zkContractAddress = undefined;
}

// ─── Shared type ─────────────────────────────────────────────────────────────
export type { CardNoteData };
