import type { ConnectorInstanceFromApi } from "../../api/types"

export type ConnectorIconColorId = "charts.green" | "disabledForeground"

export function connectorIconColor(input: { is_online: boolean }): ConnectorIconColorId {
  return input.is_online ? "charts.green" : "disabledForeground"
}

/** The dim text right of the name: kind, then tags. */
export function connectorDescription(c: ConnectorInstanceFromApi): string {
  const parts = [c.kind || "unknown kind"]
  if (c.tags.length > 0) parts.push(c.tags.join(", "))
  return parts.join(" · ")
}

export function lastSeenText(iso: string | null): string {
  if (iso === null) return "never"
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso)
  return m ? `UTC ${m[1]} ${m[2]}` : iso
}

export function connectorTooltip(c: ConnectorInstanceFromApi): string {
  return [
    c.instance_id,
    `${c.is_online ? "Online" : "Offline"} · last seen ${lastSeenText(c.last_seen_at)}`,
    `Kind: ${c.kind || "—"}`,
    `Software: ${c.software || "—"}`,
    `Tags: ${c.tags.join(", ") || "—"}`,
    `Operations: ${c.operations.join(", ") || "—"}`,
  ].join("\n")
}

/**
 * Turns what the user typed into a tag list: comma-separated, trimmed,
 * empty pieces and repeats dropped. An empty input means no tags.
 */
export function parseTags(input: string): string[] {
  const seen = new Set<string>()
  for (const piece of input.split(",")) {
    const tag = piece.trim()
    if (tag.length > 0) seen.add(tag)
  }
  return [...seen]
}
