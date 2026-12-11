import { jwtVerify } from "jose";

// Must match services/platform (nagari.jwt.secret / NAGARI_JWT_SECRET).
const secret = new TextEncoder().encode(
  process.env.NAGARI_JWT_SECRET ?? "dev-only-secret-change-me-0123456789abcdef",
);

export const REQUIRE_AUTH = process.env.REQUIRE_AUTH === "true";

export interface PlatformClaims {
  sub: string;
  name?: string;
  guest?: boolean;
}

/** Verifies a token issued by the Spring Boot platform service. Throws if invalid. */
export async function verifyPlatformToken(token: string): Promise<PlatformClaims> {
  const { payload } = await jwtVerify(token, secret, { issuer: "nagari-platform" });
  if (!payload.sub) throw new Error("token has no subject");
  return payload as unknown as PlatformClaims;
}
