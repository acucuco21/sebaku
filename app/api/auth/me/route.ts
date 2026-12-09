import { NextResponse } from "next/server";
import {
  clearAuthCookies,
  getSellerSession,
  setAuthCookies,
} from "@/lib/auth";

export async function GET() {
  try {
    const session = await getSellerSession();
    if (!session) {
      const response = NextResponse.json({ authenticated: false, user: null });
      clearAuthCookies(response);
      return response;
    }

    const response = NextResponse.json({
      authenticated: true,
      user: session.user,
    });
    if (session.refreshedTokens) {
      setAuthCookies(response, session.refreshedTokens);
    }
    return response;
  } catch (error) {
    console.error("GET /api/auth/me error:", error);
    return NextResponse.json({ authenticated: false, user: null });
  }
}
