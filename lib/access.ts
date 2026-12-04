import { createRemoteJWKSet, jwtVerify } from "jose";

const issuer = process.env.CF_ACCESS_ISSUER?.replace(/\/$/, "");
const audience = process.env.CF_ACCESS_AUDIENCE;
const jwks = issuer && /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)
  ? createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer), { timeoutDuration: 4000 })
  : null;

export const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function accessIdentity(token: string | null) {
  if (!token || !issuer || !audience || !jwks) return null;
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "sub", "email"],
    });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    if (!validEmail.test(email) || !payload.sub || payload.type !== "app") return null;
    return { email, subject: payload.sub };
  } catch {
    return null;
  }
}
