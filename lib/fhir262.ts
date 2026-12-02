// Compatibility layer for tests ported from fhir262 (https://github.com/HealthSamurai/fhir262, Apache-2.0).
//
// fhir262 tests talk to a server through `connection.rest.read/create/…`, which returns { status, body }.
// Here the same calls go over real HTTP through fhirtone's `server`, so every request is recorded and
// shown on the test page. The custom matchers of fhir262 (toBeValid, toBeInvalid, toHaveStatus,
// toHaveIssueWithExpression) are registered with bun's expect.
import { expect, setDefaultTimeout } from "bun:test";
import { server } from "fhirtone";

// fhir262 ran jest with a 10-minute timeout; bulk fixtures (intervals) need more than bun's 5 s.
setDefaultTimeout(120_000);

export interface Response { status: number; body: unknown }

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const r = await server.call(method, path, body);
  let parsed: unknown = r.body;
  try { parsed = r.body.length > 0 ? JSON.parse(r.body) : null; } catch {}
  return { status: r.status, body: parsed };
}

export const connection = {
  rest: {
    operation: (resourceType: string, operation: string, params?: unknown) => request("POST", `/${resourceType}/${operation}`, params),
    systemOperation: (operation: string, params?: unknown) => request("POST", `/${operation}`, params),
    read: (resourceType: string, id: string) => request("GET", `/${resourceType}/${id}`),
    create: (resourceType: string, resource: unknown) => request("POST", `/${resourceType}`, resource),
    update: (resourceType: string, id: string, resource: unknown) => request("PUT", `/${resourceType}/${id}`, resource),
    delete: (resourceType: string, id: string) => request("DELETE", `/${resourceType}/${id}`),
    search: (resourceType: string, query?: string) => request("GET", `/${resourceType}${query ? `?${query}` : ""}`),
  },
};

type Severity = "fatal" | "error" | "warning" | "information";
interface Issue { severity: Severity; code?: string; diagnostics?: string; expression?: string[] }

const isErrorIssue = (i: Issue) => i.severity === "error" || i.severity === "fatal";
function issuesOf(res: unknown): Issue[] {
  const body = (res as Response | undefined)?.body as { resourceType?: string; issue?: Issue[] } | undefined;
  if (!body || body.resourceType !== "OperationOutcome") return [];
  return body.issue ?? [];
}
const show = (x: unknown) => JSON.stringify(x, null, 2);

function response(value: unknown): Partial<Response> {
  if (!value || typeof value !== "object") return {};
  return { status: "status" in value && typeof value.status === "number" ? value.status : undefined, body: "body" in value ? value.body : undefined };
}

expect.extend({
  toBeValid(received: unknown) {
    const status = response(received).status;
    const failures = issuesOf(received).filter(isErrorIssue);
    const pass = typeof status === "number" && status >= 200 && status < 300 && failures.length === 0;
    return {
      pass,
      message: () => `Expected: status in [200, 300) and no issues with severity error or fatal\nReceived: status ${status}, issues ${show(failures)}`,
    };
  },
  toBeInvalid(received: unknown) {
    const issues = issuesOf(received);
    return {
      pass: issues.some(isErrorIssue),
      message: () => `Expected: at least one issue with severity error or fatal\nReceived: status ${response(received).status}, issues ${show(issues)}`,
    };
  },
  toHaveStatus(received: unknown, expected: number) {
    return {
      pass: response(received).status === expected,
      message: () => `Expected: ${expected}\nReceived: ${response(received).status}\nbody:\n${show(response(received).body)}`,
    };
  },
  toHaveIssueWithExpression(received: unknown, expression: string) {
    const expressions = issuesOf(received).flatMap(i => i.expression ?? []);
    return {
      pass: expressions.includes(expression),
      message: () => `Expected: an issue with expression ${expression}\nReceived: expressions ${show(expressions)}\nstatus ${response(received).status}`,
    };
  },
});

declare module "bun:test" {
  interface Matchers<T> {
    toBeValid(): T;
    toBeInvalid(): T;
    toHaveStatus(expected: number): T;
    toHaveIssueWithExpression(expression: string): T;
  }
}
