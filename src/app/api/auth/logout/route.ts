import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";
import { apiError } from "@/server/api";

export async function POST() {
  try {
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
