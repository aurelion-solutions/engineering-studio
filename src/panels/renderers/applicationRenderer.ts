/**
 * Renderer for application detail panels.
 * Pure buildRows/title/columns — no vscode dep.
 */

import type {
  ApplicationFromApi,
  ApplicationTargetFromApi,
  ConnectorInstanceFromApi,
} from "../../api/types"
import { initialText } from "../../integrations/applications/targetForm"
import type {
  AppBody,
  AppHeader,
  AppTargetForm,
  EditConfig,
  PanelOpenArgs,
  PanelRow,
  Section,
} from "../types"

export type ApplicationDetailData = {
  app: ApplicationFromApi
  connectors: ConnectorInstanceFromApi[]
}

export function applicationTitle(ctx: PanelOpenArgs): string {
  if (ctx.kind !== "application") {
    return "Application"
  }
  return `Application: ${ctx.appName}`
}

export function applicationColumns(): string[] {
  return ["Field", "Value"]
}

function formatTs(iso: string): string {
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso)
  return m ? `UTC ${m[1]} ${m[2]}` : iso
}

/**
 * Application panels use a custom layout (header + body); the kv table
 * is hidden, so no row payload is needed here.
 */
export function buildApplicationRows(_data: ApplicationDetailData): PanelRow[] {
  return []
}

/**
 * Body payload: tag chip editor on the left, created/updated stamps
 * on the right. The tag rowId stays `kv-required_tags` so the existing
 * save flow picks it up by field id.
 */
export function buildApplicationBody(app: ApplicationFromApi): AppBody {
  return {
    tags: {
      rowId: "kv-required_tags",
      values: app.required_connector_tags,
    },
    dates: {
      createdAt: formatTs(app.created_at),
      updatedAt: formatTs(app.updated_at),
    },
  }
}

/**
 * Builds the header block shown above the kv table for an Application
 * panel. Name and is_active are editable from here (the webview wires
 * the inputs up to the existing save flow via field ids); code is a
 * read-only label.
 */
export function buildApplicationHeader(app: ApplicationFromApi): AppHeader {
  return {
    appId: app.id,
    name: app.name,
    code: app.code,
    isActive: app.is_active,
  }
}

export function buildConnectorSection(connectors: ConnectorInstanceFromApi[]): Section {
  const columns = ["Status", "Instance ID", "Tags", "Last Seen", "Created"]
  if (connectors.length === 0) {
    return {
      title: "Connectors",
      columns,
      rows: [
        {
          id: "no-connectors",
          cells: [
            { kind: "text", value: "—" },
            { kind: "text", value: "No connectors found" },
            { kind: "text", value: "" },
            { kind: "text", value: "" },
            { kind: "text", value: "" },
          ],
        },
      ],
    }
  }
  return {
    title: "Connectors",
    columns,
    rows: connectors.map((c) => ({
      id: `connector-${c.id}`,
      cells: [
        { kind: "status" as const, value: c.is_online ? "Online" : "Offline" },
        { kind: "text" as const, value: c.instance_id },
        { kind: "text" as const, value: c.tags.join(", ") || "—" },
        {
          kind: "ts" as const,
          value: c.last_seen_at === null ? "never" : formatTs(c.last_seen_at),
        },
        { kind: "ts" as const, value: formatTs(c.created_at) },
      ],
    })),
  }
}

/**
 * The connection block form: each field its connector announces, an
 * open one with its value as text, a secret one empty and said to be
 * set or not. A string in place of the block is why it cannot be read.
 */
export function buildTargetForm(
  appId: string,
  target: ApplicationTargetFromApi | string,
  canInstall = false,
): AppTargetForm {
  if (typeof target === "string") {
    return { appId, kind: "", problem: target, fields: [], canInstall: false }
  }
  return {
    appId,
    kind: target.kind,
    canInstall,
    fields: target.fields.map((f) => ({
      name: f.name,
      type: f.type,
      secret: f.secret,
      required: f.required,
      set: f.set,
      text: f.secret ? "" : initialText(f),
      checked: f.type === "boolean" && f.value === true,
    })),
  }
}

export function buildEditConfig(app: ApplicationFromApi): EditConfig {
  // name + is_active no longer live in the table — they are rendered
  // by the header (see buildApplicationHeader). The header inputs reuse
  // the same field ids (kv-name / kv-is_active) so the save handler in
  // the webview finds them with one .edit-input query.
  return {
    appId: app.id,
    fields: [
      {
        rowId: "kv-required_tags",
        inputKind: "tags",
        currentValue: app.required_connector_tags.join(", "),
        currentValues: app.required_connector_tags,
      },
    ],
  }
}

export const applicationRenderer = {
  kind: "application" as const,
  title: applicationTitle,
  columns: applicationColumns,
  buildRows: buildApplicationRows,
  refreshSeconds: null as null,
}
