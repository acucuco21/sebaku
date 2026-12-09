import { cookies } from "next/headers";
import type { NextResponse } from "next/server";

export const ACCESS_TOKEN_COOKIE = "sebaku_access_token";
export const REFRESH_TOKEN_COOKIE = "sebaku_refresh_token";

export interface SellerUser {
  id: string;
  email: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface SellerSession {
  user: SellerUser;
  accessToken: string;
  refreshedTokens?: AuthTokens;
}

interface SupabaseAuthUserResponse {
  id?: string;
  email?: string;
}

interface SupabaseTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: SupabaseAuthUserResponse;
}

function getSupabaseAuthConfig(): { url: string; apiKey: string } {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const apiKey = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !apiKey) {
    throw new Error(
      "SUPABASE_URL 또는 SUPABASE_PUBLISHABLE_KEY 환경 변수가 설정되지 않았습니다."
    );
  }

  return { url, apiKey };
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<{ user: SellerUser; tokens: AuthTokens } | null> {
  const { url, apiKey } = getSupabaseAuthConfig();

  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
    cache: "no-store",
  });

  if (response.status >= 400 && response.status < 500) {
    return null;
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(
      `Supabase 로그인 요청 실패 (${response.status}): ${errorText || response.statusText}`
    );
  }

  const data = (await response.json()) as SupabaseTokenResponse;
  if (!data.access_token || !data.refresh_token || !data.user?.id) {
    return null;
  }

  return {
    user: {
      id: data.user.id,
      email: data.user.email ?? email,
    },
    tokens: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: Number(data.expires_in) || 3600,
    },
  };
}

export async function fetchAuthUser(
  accessToken: string
): Promise<SellerUser | null> {
  const { url, apiKey } = getSupabaseAuthConfig();

  const response = await fetch(`${url}/auth/v1/user`, {
    method: "GET",
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    return null;
  }

  const data = (await response.json()) as SupabaseAuthUserResponse;
  if (!data.id) {
    return null;
  }

  return {
    id: data.id,
    email: data.email ?? "",
  };
}

export async function refreshAuthSession(
  refreshToken: string
): Promise<{ user: SellerUser; tokens: AuthTokens } | null> {
  const { url, apiKey } = getSupabaseAuthConfig();

  const response = await fetch(
    `${url}/auth/v1/token?grant_type=refresh_token`,
    {
      method: "POST",
      headers: {
        apikey: apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    return null;
  }

  const data = (await response.json()) as SupabaseTokenResponse;
  if (!data.access_token || !data.refresh_token || !data.user?.id) {
    return null;
  }

  return {
    user: {
      id: data.user.id,
      email: data.user.email ?? "",
    },
    tokens: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: Number(data.expires_in) || 3600,
    },
  };
}

export async function signOutSupabase(accessToken: string): Promise<void> {
  try {
    const { url, apiKey } = getSupabaseAuthConfig();
    await fetch(`${url}/auth/v1/logout`, {
      method: "POST",
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
    });
  } catch {
    // Ignore logout failures since cookies are cleared locally.
  }
}

export function setAuthCookies(
  response: NextResponse,
  tokens: AuthTokens
): void {
  const isProduction = process.env.NODE_ENV === "production";

  response.cookies.set(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isProduction,
    maxAge: Math.max(60, Math.floor(tokens.expiresIn)),
  });

  response.cookies.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isProduction,
    maxAge: 60 * 60 * 24 * 7,
  });
}

export function clearAuthCookies(response: NextResponse): void {
  const isProduction = process.env.NODE_ENV === "production";
  const baseOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isProduction,
    maxAge: 0,
  };

  response.cookies.set(ACCESS_TOKEN_COOKIE, "", baseOptions);
  response.cookies.set(REFRESH_TOKEN_COOKIE, "", baseOptions);
}

export async function getSellerSession(): Promise<SellerSession | null> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;

  if (accessToken) {
    const user = await fetchAuthUser(accessToken);
    if (user) {
      return { user, accessToken };
    }
  }

  if (refreshToken) {
    const refreshed = await refreshAuthSession(refreshToken);
    if (refreshed) {
      return {
        user: refreshed.user,
        accessToken: refreshed.tokens.accessToken,
        refreshedTokens: refreshed.tokens,
      };
    }
  }

  return null;
}
