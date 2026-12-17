/**
 * Pure logic for the trigger-run form.
 * No vscode import — safe to unit-test in plain Node.
 */

export type ParseArgsResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: string }

/**
 * Parse and validate a raw JSON string as workflow args.
 * Accepts only JSON objects (not arrays, null, primitives).
 */
export function parseArgsJson(text: string): ParseArgsResult {
  const trimmed = text.trim()
  if (trimmed === "") {
    return { ok: false, error: "Args must not be empty. Use {} for no args." }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch (e) {
    return { ok: false, error: String(e) }
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Args must be a JSON object, e.g. {} or {"key": "value"}.',
    }
  }

  return { ok: true, value: parsed as Record<string, unknown> }
}
