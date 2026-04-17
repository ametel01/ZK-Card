import { NextResponse } from "next/server";

const WALLET_REQUIRED = {
  error:
    "Card issuance and reads require a verified client wallet session. Use the wallet flow in the browser.",
};

export async function GET() {
  return NextResponse.json(WALLET_REQUIRED, { status: 410 });
}

export async function POST() {
  return NextResponse.json(WALLET_REQUIRED, { status: 410 });
}
