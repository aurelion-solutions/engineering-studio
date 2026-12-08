/**
 * Errors the platform client throws, and the one place that turns any
 * of them into a short sentence for a person.
 *
 * The full error (status, raw body, stack) belongs in the
 * "Aurelion · Extension" log; tree messages, toasts and panels show
 * only what `describeFailure` returns. No `vscode` import here so the
 * module stays testable without the extension host.
 */

const SEE_LOG = "Details are in the Aurelion · Extension log."

/**
 * The network layer could not reach the backplane at all — connection
 * refused, DNS failure, TLS handshake error.
 *
 * HTTP 4xx/5xx responses are NOT this error: those are
 * `BackplaneHttpError`. Consumers that raise a global "unreachable"
 * badge must check the type, or a single missing route would mislabel
 * the whole backplane as down.
 */
export class BackplaneUnreachableError extends Error {
  override readonly cause: unknown
  constructor(cause: unknown) {
    super("Backplane unreachable")
    this.name = "BackplaneUnreachableError"
    this.cause = cause
  }
}

/**
 * The backplane answered with a non-2xx status. `message` keeps the
 * full technical text for the log, in the client's
 * `<what> (<status>): <body>` shape.
 */
export class BackplaneHttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "BackplaneHttpError"
    this.status = status
  }
}

/**
 * The setting `aurelion.engineeringStudio.backplane` does not say which
 * backplane to talk to; `message` names the field and what is wrong.
 */
export class BackplaneSettingsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BackplaneSettingsError"
  }
}

/** A short, human sentence for any failure; never the raw backend text. */
export function describeFailure(e: unknown): string {
  if (e instanceof BackplaneSettingsError) {
    return e.message
  }
  if (e instanceof BackplaneUnreachableError) {
    return "Couldn't reach the backplane."
  }
  if (e instanceof BackplaneHttpError) {
    if (e.status >= 500) {
      return `The backplane failed to handle the request. ${SEE_LOG}`
    }
    if (e.status === 404) {
      return "Not found on the backplane — it may have been removed."
    }
    return backendDetail(e) ?? `The backplane rejected the request. ${SEE_LOG}`
  }
  return `Something went wrong. ${SEE_LOG}`
}

/**
 * The `detail` string of a 4xx body (`{"detail": "..."}`), which the
 * backplane writes for the caller — e.g. "application code already
 * exists". Anything else (raw JSON, HTML, stack text) is not shown.
 */
function backendDetail(e: BackplaneHttpError): string | undefined {
  const marker = `(${e.status}): `
  const at = e.message.indexOf(marker)
  if (at < 0) return undefined
  const body = e.message.slice(at + marker.length).trim()
  try {
    const parsed = JSON.parse(body) as { detail?: unknown }
    return typeof parsed.detail === "string" && parsed.detail ? parsed.detail : undefined
  } catch {
    // Plain text: the client already extracted `detail` (failureDetail);
    // keep it only if it reads like a sentence, not a dump.
    return body && body.length <= 200 && !/[{}<>\n]/.test(body) ? body : undefined
  }
}
