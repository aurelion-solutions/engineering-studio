/**
 * Shared types for the unified panel system.
 * No `vscode` import — unit-testable via `node --test`.
 */
import type { PipelineStatusKey } from "../integrations/pipelines/pipelineStatusDefs"

export type PanelContentKind =
  | "application"
  | "inventory"
  | "events"
  | "logs"
  | "accessAnalysis"
  | "llmModel"
  | "llmModelsList"
  | "pipelineRuns"
  | "pipelineRunDetail"
  | "pipelineStepDetail"
  | "pipelineDefinitions"
  | "pipelineDefinitionDetail"
  | "cartridge"
  | "workers"

export type PanelRowAction = {
  verb: "cancel" | "retry"
  label: string
}

export type PanelRow = {
  id: string
  cells: PanelCell[]
  meta?: Record<string, string>
  actions?: PanelRowAction[]
}

export type PanelCell = {
  kind: "text" | "badge" | "level" | "ts" | "kv" | "status" | "json" | "tags"
  value: string
  extra?: string
  /**
   * For `kind: "tags"` only. The webview renders one chip per entry.
   * The `value` field is kept as a comma-joined fallback for clients
   * that don't know about the tags kind yet.
   */
  values?: string[]
}

export type Section = {
  title: string
  columns: string[]
  rows: PanelRow[]
  meta?: {
    clickable?: "1"
    routingKey?: string
    placement?: "aboveDag"
    /**
     * Pagination state. When present, webview renders Prev/Next
     * controls below the table and posts `pageChange` messages
     * (carrying the section's routingKey + a {-1|+1} delta) back
     * to the controller.
     */
    page?: number // 0-based
    pageSize?: number
    hasMore?: boolean
    /** When "1", the webview wraps the section in <details> so it
     *  can be expanded/collapsed by the user. */
    collapsible?: "1"
    /** When "1" (only meaningful with collapsible), the section starts
     *  collapsed; otherwise it opens by default. */
    collapsedByDefault?: "1"
    /** JSON-encoded string[] rendered as chips next to the section
     *  title. Used by the Workers overview to show per-process tags. */
    chipsJson?: string
  }
}

/**
 * The connection block form of an Application panel: each field its
 * connector announces, with the text its input starts with (a secret's
 * is always empty: it is never shown, only said to be set).
 */
export type AppTargetForm = {
  appId: string
  kind: string
  /** Why the block cannot be edited; there are no fields then. */
  problem?: string
  /** A connector of the system can install the agent on its machine. */
  canInstall: boolean
  fields: Array<{
    name: string
    type: "string" | "integer" | "boolean" | "list"
    secret: boolean
    required: boolean
    set: boolean
    text: string
    checked: boolean
  }>
}

export type EditableFieldDef = {
  rowId: string
  inputKind: "text" | "boolean" | "tags"
  currentValue: string
  /**
   * For `inputKind: "tags"` only. The webview seeds the chip editor
   * from this array. `currentValue` is the comma-joined fallback.
   */
  currentValues?: string[]
}

export type EditConfig = {
  appId: string
  fields: EditableFieldDef[]
}

/**
 * Header block for the Application detail panel — lifts the identity
 * fields (name, code) and the is_active toggle out of the kv table.
 * The webview renders these above the body; the existing save flow
 * picks the inputs up by field id, so they participate in dirty
 * detection without any extra plumbing.
 */
export type AppHeader = {
  appId: string
  name: string
  code: string
  isActive: boolean
}

/**
 * Read-only header for entity detail panels (Person, Workload, …).
 * Renders a large title plus N labelled fields, each with a
 * copy-to-clipboard button. Replaces the generic kv table when present.
 *
 * A field may have a `subline` for the "name on top, UUID below" pattern
 * (Workload owner / application). When `subline` is present, the copy
 * button moves to the subline (since the human-readable name on top is
 * rarely worth copying).
 */
export type EntityHeaderField = {
  label: string
  value: string
  subline?: { value: string }
  /**
   * How the value is rendered.
   *   - "value" (default): monospace value + copy button
   *   - "badge":           bright pill, no copy button. `tone` keys the colour
   *                        (e.g. "employment" / "workload" / "customer" / "active" / "locked").
   *   - "toggle":          a checkbox switch; `value` must be "true" | "false".
   *                        Flipping the switch posts `{ type: "entity-action",
   *                        actionId, value: "true" | "false" }` to the extension.
   */
  display?: "value" | "badge" | "toggle"
  tone?: string
  actionId?: string
  /**
   * Override the copy-button behaviour for "value" display.
   *   - `false`: hide the copy button entirely (e.g. Pipeline name,
   *     Current step — nothing worth copying).
   *   - string:  copy this verbatim instead of the rendered `value`
   *     (e.g. raw ISO-8601 timestamp behind a "UTC 2026-…" display).
   *   - undefined (default): copy `value` as shown.
   */
  copy?: string | false
  /** Toggle-specific. When set, the field label is hidden and the
   *  switch label becomes `onLabel` / `offLabel`. `onTone`/`offTone`
   *  are CSS hooks for colour ("danger" → red, "muted" → grey). */
  onLabel?: string
  offLabel?: string
  onTone?: string
  offTone?: string
}

export type EntityHeader = {
  title: string
  fields: EntityHeaderField[]
}

/**
 * Custom body layout for the Application detail panel — replaces the
 * generic kv table. Tags get a chip editor on the left; created /
 * updated stamps live on the right. The kv table is hidden when this
 * payload is present.
 */
export type AppBody = {
  tags: {
    rowId: string
    values: string[]
  }
  dates: {
    createdAt: string
    updatedAt: string
  }
}

export type PanelOpenArgs =
  | { kind: "application"; ctxKey: string; appId: string; appName: string }
  | { kind: "inventory"; ctxKey: string; categoryKey: string; label: string }
  | {
      kind: "events"
      ctxKey: string
      domain: "inventory" | "capabilities" | "platform"
    }
  | {
      kind: "logs"
      ctxKey: string
      minLevel: "debug" | "info" | "warning" | "error"
    }
  | {
      kind: "accessAnalysis"
      ctxKey: string
      categoryKey: string
      label: string
    }
  | {
      kind: "itemDetail"
      ctxKey: string
      parentKind: "inventory" | "accessAnalysis"
      categoryKey: string
      itemId: string
      label: string
      item: Record<string, unknown>
    }
  | { kind: "llmModel"; ctxKey: string; modelId: string; label: string }
  | { kind: "llmModelsList"; ctxKey: string }
  | {
      kind: "pipelineRuns"
      ctxKey: string
      statusKey: PipelineStatusKey
      label: string
    }
  | {
      kind: "pipelineRunDetail"
      ctxKey: string
      runId: string
      pipelineName: string
      status?: import("../api/types").PipelineRunStatus
    }
  | {
      kind: "pipelineStepDetail"
      ctxKey: string
      runId: string
      stepName: string
      pipelineName: string
    }
  | { kind: "pipelineDefinitions"; ctxKey: string }
  | { kind: "pipelineDefinitionDetail"; ctxKey: string; name: string }
  | { kind: "cartridge"; ctxKey: string; cartridgeId: string; label: string }
  | { kind: "workers"; ctxKey: string }

export interface PanelRenderer<TData = unknown> {
  kind: PanelContentKind
  title(ctx: PanelOpenArgs): string
  columns(): string[]
  buildRows(data: TData): PanelRow[]
  refreshSeconds: number | null
}
