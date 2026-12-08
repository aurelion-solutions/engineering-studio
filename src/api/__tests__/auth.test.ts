import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { describe, it } from "node:test"
import {
  authorizeUrl,
  exchangeCode,
  goodSessions,
  newPkce,
  REDIRECT_URI,
  SignInError,
} from "../auth"

const issuer = "https://glyph.aurelion.test"

function jwt(payload: object): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url")
  return `${part({ alg: "RS256" })}.${part(payload)}.sig`
}

describe("signing in to a backplane", () => {
  it("sends the S256 challenge of the verifier it later proves", () => {
    const pkce = newPkce()
    const url = new URL(authorizeUrl(issuer, pkce, "st"))
    const expected = createHash("sha256").update(pkce.verifier).digest("base64url")
    assert.equal(url.origin + url.pathname, `${issuer}/authorize`)
    assert.equal(url.searchParams.get("code_challenge"), expected)
    assert.equal(url.searchParams.get("code_challenge_method"), "S256")
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT_URI)
    assert.equal(url.searchParams.get("state"), "st")
    assert.match(url.searchParams.get("scope") ?? "", /backplane:write/)
  })

  it("trades the code with the verifier and names who signed in", async () => {
    const pkce = newPkce()
    let sent = new URLSearchParams()
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      sent = new URLSearchParams(String(init.body))
      return new Response(
        JSON.stringify({
          access_token: "at",
          expires_in: 600,
          id_token: jwt({ sub: "u-1", preferred_username: "michael" }),
        }),
        { status: 200 },
      )
    }) as typeof fetch
    const tokens = await exchangeCode(issuer, "the-code", pkce, () => 1_000, fakeFetch)
    assert.equal(sent.get("code"), "the-code")
    assert.equal(sent.get("code_verifier"), pkce.verifier)
    assert.equal(sent.get("client_id"), "studio")
    assert.deepEqual(tokens, { accessToken: "at", expiresAt: 601_000, username: "michael" })
  })

  it("says why when the issuer refuses the code", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })) as typeof fetch
    await assert.rejects(
      exchangeCode(issuer, "stale", newPkce(), Date.now, fakeFetch),
      (e: unknown) => e instanceof SignInError && /invalid_grant/.test(e.message),
    )
  })
})

describe("the sessions Studio keeps", () => {
  const now = 1_000_000
  const lima = "https://glyph.aurelion.test"
  const issuers: Record<string, string> = { lima, local: "http://localhost:3004" }
  const issuerOf = (name: string) => issuers[name]

  it("keeps one per backplane while its token lasts and its issuer is the one in the settings", () => {
    const kept = [
      { backplane: "lima", issuer: lima, expiresAt: now + 3_600_000 },
      { backplane: "local", issuer: "http://localhost:3004", expiresAt: now + 3_600_000 },
    ]
    assert.deepEqual(goodSessions(kept, issuerOf, now), kept)
  })

  it("drops a session whose backplane now names another issuer", () => {
    const moved = {
      backplane: "lima",
      issuer: "https://glyph.old.test",
      expiresAt: now + 3_600_000,
    }
    assert.deepEqual(goodSessions([moved], issuerOf, now), [])
  })

  it("drops a session whose token is about to expire, or whose backplane is gone", () => {
    const expiring = { backplane: "lima", issuer: lima, expiresAt: now + 10_000 }
    const orphan = { backplane: "prod", issuer: lima, expiresAt: now + 3_600_000 }
    assert.deepEqual(goodSessions([expiring, orphan], issuerOf, now), [])
  })
})
