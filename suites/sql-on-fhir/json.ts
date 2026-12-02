// Decode only the pieces this suite reads. Values of arbitrary FHIR fields and SQL columns stay unknown.
export type Row = Record<string, unknown>;

function isObject(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function object(value: unknown): Row {
  if (!isObject(value)) throw new Error("Expected a JSON object");
  return value;
}

export function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Expected a JSON array");
  return value;
}

export function string(value: unknown): string {
  if (typeof value !== "string") throw new Error("Expected a string");
  return value;
}

export const rows = (value: unknown) => list(value).map(object);
export const ids = (value: unknown) => rows(value).map(r => string(r.id)).sort();
export const json = (text: string): unknown => JSON.parse(text);
export const ndjson = (text: string) => text.split("\n").filter(line => line.trim()).map(json);
