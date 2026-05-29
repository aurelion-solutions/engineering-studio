/**
 * Renderer for the cartridge detail panel.
 * Pure module — no `vscode` import. Tested via `node --test`.
 */

import type {
  CartridgeDetailFromApi,
  CartridgeFileItemFromApi,
} from "../../api/types";
import type { EntityHeader, Section } from "../types";

export function buildCartridgeEntityHeader(
  detail: CartridgeDetailFromApi,
): EntityHeader {
  return {
    title: detail.id,
    fields: [
      { label: "Root",     value: detail.root },
      { label: "Pipelines", value: String(detail.pipeline_count), copy: false },
      { label: "Policies",  value: String(detail.policy_count),   copy: false },
    ],
  };
}

export function pipelinesSectionColumns(): string[] {
  return ["File", "Path"];
}

/**
 * Strip `.yaml` / `.yml`. Used as a fallback when no `source_path → name`
 * mapping is supplied — e.g. for cartridges where the file basename
 * already matches the registry key (popular/smoke.echo.yaml → smoke.echo).
 * For namespaced cartridges (journey/joiner.yaml → journey.joiner) the
 * caller must pass `nameByPath`; the registry key carries a prefix that
 * isn't deducible from the filename alone.
 */
function fileToPipelineName(file: string): string {
  return file.replace(/\.ya?ml$/i, "");
}

export function buildPipelinesSection(
  files: CartridgeFileItemFromApi[],
  /**
   * Optional `source_path → registry name` lookup. When provided each
   * row id becomes the registry name; otherwise we fall back to
   * `fileToPipelineName(file)`.
   */
  nameByPath?: ReadonlyMap<string, string>,
): Section {
  if (files.length === 0) {
    return {
      title: "Pipelines",
      columns: pipelinesSectionColumns(),
      rows: [
        {
          id: "no-pipelines",
          cells: [
            { kind: "text", value: "No pipelines" },
            { kind: "text", value: "" },
          ],
        },
      ],
    };
  }
  return {
    title: "Pipelines",
    columns: pipelinesSectionColumns(),
    rows: files.map((f) => ({
      // id is the pipeline name (registry key) — the controller routes
      // a click on this row straight to `pipelineDefinitionDetail`.
      id: nameByPath?.get(f.path) ?? fileToPipelineName(f.file),
      cells: [
        { kind: "text" as const, value: f.file },
        { kind: "text" as const, value: f.path },
      ],
    })),
    meta: { clickable: "1", routingKey: "cartridgePipeline" },
  };
}

export function buildPoliciesSection(
  files: CartridgeFileItemFromApi[],
): Section {
  if (files.length === 0) {
    return {
      title: "Policies",
      columns: pipelinesSectionColumns(),
      rows: [
        {
          id: "no-policies",
          cells: [
            { kind: "text", value: "No policies" },
            { kind: "text", value: "" },
          ],
        },
      ],
    };
  }
  return {
    title: "Policies",
    columns: pipelinesSectionColumns(),
    rows: files.map((f) => ({
      id: `policy:${f.file}`,
      cells: [
        { kind: "text" as const, value: f.file },
        { kind: "text" as const, value: f.path },
      ],
    })),
  };
}
