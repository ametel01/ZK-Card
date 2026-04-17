import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error:
        "Proof generation requires a verified client wallet session. Use the wallet flow in the browser.",
    },
    { status: 410 },
  );
}
