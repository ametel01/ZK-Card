import { NextResponse } from "next/server";
import { getContractAddress } from "@/lib/contract";

export function GET() {
  const address = getContractAddress();
  if (!address) {
    return NextResponse.json({ status: "not-deployed" });
  }

  return NextResponse.json({ status: "ready", address });
}
