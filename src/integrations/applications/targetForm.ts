/**
 * A system's connection block, field by field, as its connector
 * describes it: what a person typed turned into the value the backplane
 * keeps, and a field shown back. No vscode dependency.
 */

import type { ApplicationTargetBlock, ApplicationTargetFromApi } from "../../api/types"

export type TargetFieldView = ApplicationTargetFromApi["fields"][number]

export type OpenValue = string | number | boolean | string[]

/** `undefined` value: the field is left out, i.e. cleared. */
export type Parsed = { ok: true; value: OpenValue | undefined } | { ok: false; error: string }

/**
 * Parses what was typed for an open field of type string, integer or
 * list (a boolean is picked, not typed). Empty clears the field unless
 * it is required.
 */
export function parseOpenInput(field: TargetFieldView, text: string): Parsed {
  const trimmed = text.trim()
  if (trimmed === "") {
    return field.required
      ? { ok: false, error: `${field.name} is required` }
      : { ok: true, value: undefined }
  }
  switch (field.type) {
    case "integer":
      return /^-?\d+$/.test(trimmed)
        ? { ok: true, value: Number(trimmed) }
        : { ok: false, error: `${field.name} must be a whole number` }
    case "list": {
      const items = trimmed
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s !== "")
      return { ok: true, value: items }
    }
    default:
      return { ok: true, value: trimmed }
  }
}

/** What an input box starts with for an open field. */
export function initialText(field: TargetFieldView): string {
  if (!field.set || field.value === undefined) return ""
  return Array.isArray(field.value) ? field.value.join(", ") : String(field.value)
}

/**
 * What the panel form sends for one field: the text typed, the box
 * ticked for a boolean, and for a secret whether it is to be cleared.
 */
export type FieldInput = { text?: string; checked?: boolean; clear?: boolean }

export type BuiltBlock =
  | { ok: true; block: ApplicationTargetBlock }
  | { ok: false; errors: Record<string, string> }

/**
 * Turns the whole form into the block the backplane takes. An open
 * field left empty is left out (cleared); a secret left empty is left
 * out (kept), and one marked to clear is sent as null. Every field's
 * problem is reported at once.
 */
export function buildTargetBlock(
  fields: TargetFieldView[],
  inputs: Record<string, FieldInput>,
): BuiltBlock {
  const block: ApplicationTargetBlock = {}
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const input = inputs[field.name] ?? {}
    if (field.secret) {
      const text = input.text ?? ""
      if (input.clear === true && text === "") {
        if (field.required) errors[field.name] = `${field.name} is required`
        else block[field.name] = null
      } else if (text !== "") {
        block[field.name] = text
      } else if (field.required && !field.set) {
        errors[field.name] = `${field.name} is required`
      }
      continue
    }
    if (field.type === "boolean") {
      if (input.checked === true) block[field.name] = true
      else if (field.required) block[field.name] = false
      continue
    }
    const parsed = parseOpenInput(field, input.text ?? "")
    if (!parsed.ok) errors[field.name] = parsed.error
    else if (parsed.value !== undefined) block[field.name] = parsed.value
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, block }
}
