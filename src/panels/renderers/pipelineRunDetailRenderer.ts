/**
 * Renderer for pipeline run detail panels.
 * Pure module — no `vscode` import, no wall-clock calls, deterministic output.
 */

import type {
  PipelineRunDetailFromApi,
  PipelineRunStatus,
  PipelineDetailFromApi,
  StepRunSummaryFromApi,
  StepRunStatus,
} from "../../api/types";
import type { EntityHeader, Section } from "../types";
import {
  classifyStep,
  buildNodeLabel,
} from "./pipelineDagShared";
import type { DagDescriptor } from "./pipelineDagShared";

/**
 * Terminal statuses — runs in these states will not change further.
 * Exported for use in DetailPanelController polling logic.
 */
export const TERMINAL_RUN_STATUSES: ReadonlySet<PipelineRunStatus> = new Set([
  "completed",
  "failed",
  "failed_timeout",
  "cancelled",
]);

function formatArgs(args: Record<string, unknown>): string {
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return "<unserializable>";
  }
}

/**
 * Format an ISO-8601 timestamp the same way applicationRenderer does:
 * `UTC 2026-05-29 20:24:47`. Returns the em-dash placeholder for
 * absent values so callers can pass nullable fields straight in.
 * Falls back to the original ISO string when the pattern doesn't
 * match — defensive, we don't want to drop data on a malformed wire
 * payload.
 */
function formatTs(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") {
    return "—";
  }
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso);
  return m ? `UTC ${m[1]} ${m[2]}` : iso;
}

/**
 * Build the EntityHeader for a pipeline run detail panel — same
 * pattern as Workload / OrgUnit / EmployeeRecord.
 *
 * Title is "<pipeline> · <run-id-short>". Fields are ordered so the
 * most operationally relevant data (status, current step, timestamps)
 * sits at the top; bookkeeping fields (content hash, ids) drop to the
 * bottom and use the value+copy display so the operator can grab the
 * UUID without selecting the text.
 */
/**
 * Pick the label for the terminal-timestamp slot based on run status.
 * Active runs and the empty placeholder still read "Finished"; a
 * cancelled run reads "Cancelled", a failed one "Failed". This is
 * a label-only change — the underlying `finished_at` timestamp is the
 * same field.
 */
function finishedLabel(status: PipelineRunStatus): string {
  switch (status) {
    case "cancelled":
    case "cancelling":
      return "Cancelled";
    case "failed":
    case "failed_timeout":
      return "Failed";
    default:
      return "Finished";
  }
}

export function buildPipelineRunEntityHeader(
  detail: PipelineRunDetailFromApi,
): EntityHeader {
  const fields: EntityHeader["fields"] = [
    { label: "Status",         value: detail.status,            display: "badge", tone: detail.status },
    { label: "Trigger",        value: detail.trigger_source,    display: "badge", tone: detail.trigger_source },
    { label: "Pipeline",       value: detail.pipeline_name,     subline: { value: `v${detail.pipeline_version}` }, copy: false },
    { label: "Run ID",         value: detail.id },
    { label: "Published",            value: formatTs(detail.created_at),  copy: detail.created_at  ?? false },
    { label: "Started",              value: formatTs(detail.started_at),  copy: detail.started_at  ?? false },
    { label: finishedLabel(detail.status), value: formatTs(detail.finished_at), copy: detail.finished_at ?? false },
  ];
  if (detail.error != null && detail.error !== "") {
    fields.push({ label: "Error", value: detail.error });
  }

  const shortId = detail.id.slice(0, 8);
  return {
    title: `${detail.pipeline_name} · ${shortId}`,
    fields,
  };
}

/**
 * Args block — single extraSection rendered below the entity header.
 * Hidden when args is empty so the panel doesn't waste space.
 */
export function buildPipelineRunArgsSection(
  detail: PipelineRunDetailFromApi,
): Section | undefined {
  const keys = Object.keys(detail.args);
  if (keys.length === 0) {
    return undefined;
  }
  return {
    title: "Entrypoint args",
    // Empty columns → webview skips the thead row, so the section
    // title doesn't read twice ("Entrypoint args" → "Entrypoint args"
    // → JSON).
    columns: [],
    rows: [
      {
        id: "args",
        cells: [{ kind: "json", value: formatArgs(detail.args) }],
      },
    ],
    meta: { placement: "aboveDag" },
  };
}

// ─── Run DAG builder ──────────────────────────────────────────────────────────

/**
 * Sentinel value placed in argsByStep for definition steps that have no
 * matching run-step (e.g. pending downstream steps in a new run).
 */
type PendingStepSentinel = {
  step_id: null;
  status: StepRunStatus;
  attempt: number;
  error: null;
  started_at: null;
  finished_at: null;
  /** Planned args from the pipeline definition for this step (YAML source).
   *  Shown when the user clicks an orphan node that has no step_run record. */
  definition_args: unknown;
};

type RunStepSummary = {
  step_id: string;
  status: StepRunStatus;
  attempt: number;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  /**
   * Resolved step args + handler result, lifted from `run.steps[]` so
   * the webview can render them inline on DAG-node click without a
   * second round-trip. Both are optional — older payloads or pre-
   * completion rows don't carry them.
   */
  args?: Record<string, unknown>;
  result?: Record<string, unknown> | null;
};

/**
 * Build a DagDescriptor for a pipeline run, overlaying per-step run statuses
 * onto the definition's topology.
 *
 * Algorithm:
 * 1. Build name→latestStepRun map from run.steps[] (latest attempt wins).
 * 2. Iterate definition.steps[] to emit nodes/edges.
 * 3. Each node gets `status` if there is a matching run step; otherwise omitted.
 * 4. argsByStep carries { step_id, status, attempt, error, started_at, finished_at }
 *    from the matching step_run (lazy args/result are fetched on tap).
 *    Definition-only steps get a pending sentinel.
 * 5. Run-only steps (drift) are skipped and reported as warnings.
 */
/**
 * Map a run-level terminal status onto orphan-step status so the DAG visually
 * reflects the run's outcome when individual step records are missing.
 * Returns undefined when the run is active or in a partial-failure state where
 * propagating run.status onto unknown steps would mislead.
 */
function inheritStatusFromRun(runStatus: PipelineRunStatus): StepRunStatus | undefined {
  switch (runStatus) {
    case "cancelled":
    case "cancelling":
      return "cancelled";
    default:
      return undefined;
  }
}

export function buildPipelineRunDag(
  run: PipelineRunDetailFromApi,
  definition: PipelineDetailFromApi,
): DagDescriptor {
  const defSteps = definition.steps as Record<string, unknown>[];

  if (defSteps.length === 0) {
    return { elements: [], argsByStep: {}, warnings: [] };
  }

  // Build name → latest StepRunSummaryFromApi map from run steps.
  // "Latest" = highest attempt integer; tie-break by position in array (last wins).
  const latestRunStep = new Map<string, StepRunSummaryFromApi>();
  for (const s of run.steps) {
    const existing = latestRunStep.get(s.step_name);
    if (existing === undefined || s.attempt > existing.attempt) {
      latestRunStep.set(s.step_name, s);
    }
  }

  // Detect drift: run-only steps (in run but not in definition)
  const defStepNames = new Set<string>();
  defSteps.forEach((step, i) => {
    const name = typeof step["name"] === "string" ? step["name"] : `step-${i}`;
    defStepNames.add(name);
  });

  const warnings: string[] = [];
  for (const runStep of run.steps) {
    if (!defStepNames.has(runStep.step_name)) {
      // Deduplicate: only warn once per drift step name
      if (!warnings.some((w) => w.includes(`'${runStep.step_name}'`))) {
        warnings.push(
          `step '${runStep.step_name}' present in run but not in current definition (content_hash drift)`,
        );
      }
    }
  }

  // Build name → index map for edge resolution
  const nameToIndex = new Map<string, number>();
  defSteps.forEach((step, i) => {
    const name = typeof step["name"] === "string" ? step["name"] : `step-${i}`;
    nameToIndex.set(name, i);
  });

  const elements: DagDescriptor["elements"] = [];
  const argsByStep: Record<string, PendingStepSentinel | RunStepSummary> = {};

  // Emit nodes
  defSteps.forEach((step, i) => {
    const name = typeof step["name"] === "string" ? step["name"] : `step-${i}`;
    const kind = classifyStep(step);
    const label = buildNodeLabel(step, kind);
    const matchedRun = latestRunStep.get(name);

    const nodeData: {
      id: string;
      name: string;
      label: string;
      kind: typeof kind;
      status?: StepRunStatus;
      /**
       * String-encoded flag — cytoscape attribute selectors only match
       * data primitives, not undefined/null. `'true'` when the step has
       * a real `step_run` record; `'false'` for sentinel orphans (def
       * step that never ran, e.g. downstream of an early cancel).
       */
      did_run?: "true" | "false";
    } = { id: `step_${i}`, name, label, kind };

    if (matchedRun !== undefined) {
      nodeData.status = matchedRun.status;
      nodeData.did_run = "true";
      argsByStep[name] = {
        step_id: matchedRun.id,
        status: matchedRun.status,
        attempt: matchedRun.attempt,
        error: matchedRun.error,
        started_at: matchedRun.started_at,
        finished_at: matchedRun.finished_at,
        args: matchedRun.args,
        result: matchedRun.result,
      };
    } else {
      // Definition-only step — propagate run-level status when the run is in a
      // terminal "did-not-execute" state so the whole DAG visually reflects the
      // run's outcome. For active or partial-failure runs we leave the node
      // status unset (baseline color) to avoid misrepresenting unknown state.
      const inheritedStatus = inheritStatusFromRun(run.status);
      if (inheritedStatus !== undefined) {
        nodeData.status = inheritedStatus;
      }
      nodeData.did_run = "false";
      argsByStep[name] = {
        step_id: null,
        status: inheritedStatus ?? "pending",
        attempt: 0,
        error: null,
        started_at: null,
        finished_at: null,
        definition_args: step["args"] ?? null,
      };
    }

    elements.push({ data: nodeData });
  });

  // Emit edges
  defSteps.forEach((step, targetIndex) => {
    const stepName = typeof step["name"] === "string" ? step["name"] : `step-${targetIndex}`;
    const requires = step["requires"];
    if (!Array.isArray(requires)) {
      return;
    }
    for (const req of requires) {
      if (typeof req !== "string") {
        continue;
      }
      const sourceIndex = nameToIndex.get(req);
      if (sourceIndex === undefined) {
        warnings.push(`step '${stepName}' requires unknown step '${req}'`);
        continue;
      }
      elements.push({
        data: {
          id: `edge_${sourceIndex}_${targetIndex}`,
          source: `step_${sourceIndex}`,
          target: `step_${targetIndex}`,
        },
      });
    }
  });

  return { elements, argsByStep, warnings };
}
