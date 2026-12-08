/**
 * Signing a person in to a backplane: the OAuth authorization-code flow with
 * PKCE against the backplane's issuer (Glyph), as the public client `studio`.
 * The browser comes back to VS Code on REDIRECT_URI. No `vscode` import here
 * so the module stays testable without the extension host.
 */

import { createHash, randomBytes } from "node:crypto"

export const CLIENT_ID = "studio"
export const REDIRECT_URI = "vscode://aurelion.aurelion-engineering-studio/auth"
export const SCOPE = "openid profile backplane:read backplane:write"

export interface Pkce {
  verifier: string
  challenge: string
}

export function newPkce(): Pkce {
  const verifier = randomBytes(32).toString("base64url")
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") }
}

export function newState(): string {
  return randomBytes(16).toString("base64url")
}

export function authorizeUrl(issuer: string, pkce: Pkce, state: string): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    state,
    code_challenge: pkce.challenge,
    code_challenge_method: "S256",
  })
  return `${issuer}/authorize?${q.toString()}`
}

export interface Tokens {
  accessToken: string
  /** Epoch milliseconds. */
  expiresAt: number
  /** Who signed in: the id_token's preferred_username, else its sub. */
  username: string
}

export class SignInError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SignInError"
  }
}

/** Trades the code the browser brought back for the tokens. */
export async function exchangeCode(
  issuer: string,
  code: string,
  pkce: Pkce,
  now: () => number = Date.now,
  fetchImpl: typeof fetch = fetch,
): Promise<Tokens> {
  const res = await fetchImpl(`${issuer}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      code,
      code_verifier: pkce.verifier,
    }).toString(),
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || typeof body.access_token !== "string") {
    const why = typeof body.error === "string" ? body.error : `HTTP ${res.status}`
    throw new SignInError(`The sign-in was refused: ${why}.`)
  }
  const claims = typeof body.id_token === "string" ? jwtClaims(body.id_token) : {}
  const username =
    (typeof claims.preferred_username === "string" && claims.preferred_username) ||
    (typeof claims.sub === "string" && claims.sub) ||
    "unknown"
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 3600
  return { accessToken: body.access_token, expiresAt: now() + expiresIn * 1000, username }
}

/** The payload of a JWT, unverified: only for showing who signed in. */
function jwtClaims(jwt: string): Record<string, unknown> {
  try {
    return JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"))
  } catch {
    return {}
  }
}

/** What a kept session must carry to be judged still good. */
export interface SessionStamp {
  backplane: string
  /** The issuer the token came from. */
  issuer?: string
  /** Epoch milliseconds. */
  expiresAt: number
}

/**
 * The sessions still good to use: not about to expire, and taken from the
 * issuer the settings name for their backplane now. A backplane whose
 * issuer changed, or that is gone, loses its session.
 */
export function goodSessions<T extends SessionStamp>(
  all: readonly T[],
  issuerOf: (backplane: string) => string | undefined,
  now: number,
): T[] {
  return all.filter(
    (s) =>
      s.expiresAt > now + 30_000 && s.issuer !== undefined && s.issuer === issuerOf(s.backplane),
  )
}
