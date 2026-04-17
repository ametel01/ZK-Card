import { loadContractArtifact } from "@aztec/aztec.js/abi";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import { Contract } from "@aztec/aztec.js/contracts";
import type { Wallet } from "@aztec/aztec.js/wallet";
import ZKCardArtifactJson from "../../../contracts/target/zk_card-ZKCard.json";

export const ZKCardArtifact = loadContractArtifact(
  ZKCardArtifactJson as unknown as Parameters<typeof loadContractArtifact>[0],
);

export interface CardNoteData {
  cardNumberHash: string;
  bankId: string;
  expiryYear: number;
  expiryMonth: number;
  creditLimit: number;
  /** Display label set by the bank at issuance, stored client-side. */
  label?: string;
}

interface RawCard {
  card_number_hash: bigint | string | number;
  bank_id: bigint | string | number;
  expiry_year: bigint | number;
  expiry_month: bigint | number;
  credit_limit: bigint | string | number;
}

export function parseCard(raw: RawCard): CardNoteData {
  return {
    cardNumberHash:
      "0x" + BigInt(raw.card_number_hash).toString(16).padStart(64, "0"),
    bankId: "0x" + BigInt(raw.bank_id).toString(16).padStart(64, "0"),
    expiryYear: Number(raw.expiry_year),
    expiryMonth: Number(raw.expiry_month),
    creditLimit: Number(BigInt(raw.credit_limit)) / 100,
  };
}

export async function deployZKCard(
  wallet: Wallet,
  admin: AztecAddress,
): Promise<Contract> {
  const { contract } = await Contract.deploy(wallet, ZKCardArtifact, [
    admin,
  ]).send({ from: admin });
  return contract;
}

export async function getZKCardContract(
  wallet: Wallet,
  address: string,
): Promise<Contract> {
  const addr = AztecAddress.fromString(address);
  const { instance } = await wallet.getContractMetadata(addr);

  if (!instance) {
    throw new Error(`No ZKCard contract metadata found at ${address}.`);
  }

  await wallet.registerContract(instance, ZKCardArtifact);
  return Contract.at(addr, ZKCardArtifact, wallet);
}
