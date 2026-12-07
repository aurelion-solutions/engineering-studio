import type { ConnectorPackageFromApi, ConnectorTaskFromApi } from "../../api/types"

/** How an agent install went, as far as the task says yet. */
export type InstallOutcome = {
  /** The connector has answered. */
  done: boolean
  ok: boolean
  /** One sentence for a person. */
  message: string
  /** Each step the connector took, "✓ …" or "✗ …", a failed one with its output. */
  steps: string[]
}

type Step = { what: string; ok: boolean; output?: string }

function isStep(v: unknown): v is Step {
  if (typeof v !== "object" || v === null) return false
  const s = v as Record<string, unknown>
  return typeof s.what === "string" && typeof s.ok === "boolean"
}

function stepsOf(task: ConnectorTaskFromApi): Step[] {
  for (const r of task.results ?? []) {
    const report = r.report as { steps?: unknown } | null
    if (report && Array.isArray(report.steps)) return report.steps.filter(isStep)
  }
  return []
}

/** Reads an install task: whether it ended, how, and the steps taken. */
export function installOutcome(task: ConnectorTaskFromApi): InstallOutcome {
  const steps = stepsOf(task).map((s) =>
    s.ok ? `✓ ${s.what}` : `✗ ${s.what}${s.output ? ` — ${s.output}` : ""}`,
  )
  if (task.finished_at === null) {
    return { done: false, ok: false, message: `Waiting for ${task.connector}…`, steps }
  }
  if (task.status === "ok") {
    return { done: true, ok: true, message: `Agent installed on ${task.target_name}.`, steps }
  }
  const why = task.error?.message ?? `The task ended ${task.status}.`
  return {
    done: true,
    ok: false,
    message: `Agent not installed on ${task.target_name}: ${why}`,
    steps,
  }
}

/** What a package row says beside its name: the machine it is for and its size. */
export function packageDescription(p: ConnectorPackageFromApi): string {
  const size =
    p.size >= 1 << 20 ? `${(p.size / (1 << 20)).toFixed(1)} MB` : `${Math.ceil(p.size / 1024)} KB`
  if (p.format === null) return `not an agent package · ${size}`
  return `${p.format} · ${p.arch} · ${p.version} · ${size}`
}
