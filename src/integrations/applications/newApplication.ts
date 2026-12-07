/** The backplane's rule for an application code. */
const CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** A code to offer for a name: "Microsoft AD" → "microsoft-ad". */
export function suggestCode(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|-+$/g, "")
    .slice(0, 64)
}

/** Why a code would be refused, or null when it is fine. */
export function codeProblem(code: string): string | null {
  if (CODE_RE.test(code)) return null
  return "Lower-case letters, digits, '-' and '_', starting with a letter or digit, up to 64."
}

/** Why a name would be refused, or null when it is fine. */
export function nameProblem(name: string): string | null {
  const n = name.trim()
  if (n.length === 0) return "A name is needed."
  if (n.length > 255) return "At most 255 characters."
  return null
}
