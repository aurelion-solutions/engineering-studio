/**
 * Renderer for the cartridge detail panel.
 * Pure module — no `vscode` import. Tested via `node --test`.
 */

import type {
  CartridgeDetailFromApi,
  CartridgeFileItemFromApi,
  WorkflowFromApi,
} from "../../api/types"
import type { EntityHeader, Section } from "../types"

export function buildCartridgeEntityHeader(detail: CartridgeDetailFromApi): EntityHeader {
  return {
    title: detail.id,
    fields: [
      { label: "Root", value: detail.root },
      { label: "Workflows", value: String(detail.workflow_count), copy: false },
      { label: "Policies", value: String(detail.policy_count), copy: false },
    ],
  }
}

/** The workflows of the cartridge; a row's id is the workflow's name. */
export function buildCartridgeWorkflowsSection(workflows: WorkflowFromApi[]): Section {
  const columns = ["Name", "File", "Problem"]
  if (workflows.length === 0) {
    return {
      title: "Workflows",
      columns,
      rows: [{ id: "no-workflows", cells: [{ kind: "text", value: "No workflows" }] }],
    }
  }
  return {
    title: "Workflows",
    columns,
    rows: workflows.map((w) => ({
      id: w.name,
      cells: [
        { kind: "text", value: w.name },
        { kind: "text", value: w.file },
        { kind: "text", value: w.problem },
      ],
    })),
    meta: { clickable: "1", routingKey: "cartridgeWorkflow" },
  }
}

export function buildPoliciesSection(files: CartridgeFileItemFromApi[]): Section {
  if (files.length === 0) {
    return {
      title: "Policies",
      columns: ["File", "Path"],
      rows: [
        {
          id: "no-policies",
          cells: [
            { kind: "text", value: "No policies" },
            { kind: "text", value: "" },
          ],
        },
      ],
    }
  }
  return {
    title: "Policies",
    columns: ["File", "Path"],
    rows: files.map((f) => ({
      id: `policy:${f.file}`,
      cells: [
        { kind: "text" as const, value: f.file },
        { kind: "text" as const, value: f.path },
      ],
    })),
  }
}
