/**
 * The backplanes Studio knows and the one it talks to, from the setting
 * `aurelion.engineeringStudio.backplane`:
 *
 *     { "current_backplane": "lima",
 *       "backplanes": {
 *         "local": { "url": "http://localhost:8000" },
 *         "lima":  { "url": "https://backplane.aurelion.test",
 *                    "issuer": "https://glyph.aurelion.test" } } }
 *
 * `issuer` is where a person signs in to that backplane; a backplane
 * without one is called without a token.
 *
 * Every backplane is checked, not only the one in use: one that does not
 * fit is reported the day it is written, not the day it is switched to.
 * No `vscode` import here so the module stays testable without the
 * extension host.
 */

import { BackplaneSettingsError } from "./errors"

export const BACKPLANE_SETTING = "aurelion.engineeringStudio.backplane"

/** Same as the setting's default in package.json: the backplane on this machine. */
export const DEFAULT_BACKPLANES = {
  current_backplane: "local",
  backplanes: { local: { url: "http://localhost:8000" } },
}

export interface Backplane {
  name: string
  /** Without a trailing slash. */
  url: string
  /** Where a person signs in, without a trailing slash; absent: no sign-in. */
  issuer?: string
}

export interface Backplanes {
  current: Backplane
  all: Backplane[]
}

export function resolveBackplanes(raw: unknown): Backplanes {
  if (!isRecord(raw)) fail("must be an object with current_backplane and backplanes")
  const { current_backplane: currentName, backplanes } = raw
  if (!isRecord(backplanes) || Object.keys(backplanes).length === 0) {
    fail("backplanes: must name at least one backplane")
  }

  const all = Object.entries(backplanes).map(([name, value]): Backplane => {
    const url = isRecord(value) ? value.url : undefined
    if (typeof url !== "string" || !isHttpUrl(url.trim())) {
      fail(`backplanes.${name}.url: must be an http or https address`)
    }
    const issuer = isRecord(value) ? value.issuer : undefined
    if (issuer !== undefined && (typeof issuer !== "string" || !isHttpUrl(issuer.trim()))) {
      fail(`backplanes.${name}.issuer: must be an http or https address`)
    }
    const b: Backplane = { name, url: trimSlash(url) }
    if (typeof issuer === "string") b.issuer = trimSlash(issuer)
    return b
  })

  const current = all.find((b) => b.name === currentName)
  if (current === undefined) {
    fail(
      `current_backplane: '${String(currentName)}' is not among the backplanes: ${all.map((b) => b.name).join(", ")}`,
    )
  }
  return { current, all }
}

function trimSlash(s: string): string {
  return s.trim().replace(/\/+$/, "")
}

function fail(detail: string): never {
  throw new BackplaneSettingsError(`${BACKPLANE_SETTING}: ${detail}`)
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s)
    return u.protocol === "http:" || u.protocol === "https:"
  } catch {
    return false
  }
}
