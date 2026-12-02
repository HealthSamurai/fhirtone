// Capability statements come from servers or files. Inspect only the JSON fields a feature needs.
export type JsonObject = Record<string, unknown>;

export const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);
export const objects = (value: unknown): JsonObject[] => Array.isArray(value) ? value.filter(isObject) : [];
export const string = (value: unknown): string | undefined => typeof value === "string" ? value : undefined;
export const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((s): s is string => typeof s === "string") : [];
export const serverRests = (cs: unknown) => objects(isObject(cs) ? cs.rest : undefined).filter(r => (r.mode ?? "server") === "server");
