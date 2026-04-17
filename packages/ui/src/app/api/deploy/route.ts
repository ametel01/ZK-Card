import { NextResponse } from "next/server";
import { getContractAddress, setContractAddress } from "@/lib/contract";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));

    if (body.existingAddress) {
      const address = setContractAddress(body.existingAddress);
      return NextResponse.json({ contractAddress: address });
    }

    const existing = getContractAddress();
    if (existing) {
      return NextResponse.json({ contractAddress: existing });
    }

    return NextResponse.json(
      {
        error:
          "Deploy with a connected Aztec wallet first, then register the contract address.",
      },
      { status: 400 },
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
