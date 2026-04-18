import { NextResponse } from "next/server";
import { getContractAddress, setContractAddress } from "@/lib/contract";

function readExistingAddress(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("existingAddress" in body)) {
    return null;
  }

  const { existingAddress } = body;
  return typeof existingAddress === "string" && existingAddress.length > 0 ? existingAddress : null;
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => ({}));
    const existingAddress = readExistingAddress(body);

    if (existingAddress) {
      const address = setContractAddress(existingAddress);
      return NextResponse.json({ contractAddress: address });
    }

    const existing = getContractAddress();
    if (existing) {
      return NextResponse.json({ contractAddress: existing });
    }

    return NextResponse.json(
      {
        error: "Deploy with a connected Aztec wallet first, then register the contract address.",
      },
      { status: 400 },
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
