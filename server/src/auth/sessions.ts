// Who is signed in is carried by a signed token in a cookie the page's own
// scripts cannot read. The token names the account and nothing else; the
// account is looked up again on every request.

import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "sa_session";
export const SESSION_DAYS = 7;

const key = (secret: string) => new TextEncoder().encode(secret);

export async function issueSession(userId: string, secret: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(key(secret));
}

/** The account a token names, or null if the token is missing, altered or expired. */
export async function readSession(token: string | undefined, secret: string): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}
