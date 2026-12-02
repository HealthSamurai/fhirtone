import { expect, test } from "bun:test";
import { cases, defineSuite, type FHIRResponse, type TestCtx, type TestSuite } from "./sdk";

// The compiler checks all callbacks; the runner never needs a live FHIR server for this contract.
const rows = cases("mode", [{ id: "simple", weight: 2 }, { id: "advanced", weight: 3 }], {
  title: row => row.id,
  fixtures: ["patient"],
  data: row => ({ label: row.id.toUpperCase() }),
  test: row => ctx => {
    ctx.data.label.toLowerCase();
    ctx.data.row.weight.toFixed();
    ctx.expect(row.weight).toBe(ctx.data.row.weight);
    // @ts-expect-error a cases callback only receives the fixture keys it requested
    ctx.fixtures.other;
  },
});
const native = defineSuite({
  title: "type contracts",
  data: { endpoint: "/Patient", limit: 3 },
  fixtures: {
    patient: { resources: { pt: { resourceType: "Patient", name: [{ family: "Ada" }] } } },
    derived: {
      fixtures: ["patient"], resources: { seed: { resourceType: "Example", scores: [1, 2] } },
      setup: async ctx => {
        ctx.fixtures.patient.pt.name[0].family.toUpperCase();
        ctx.data.endpoint.toUpperCase();
        ctx.resources.seed.id.toUpperCase();
        ctx.resources.seed.meta?.versionId?.toUpperCase();
        // @ts-expect-error no resource named "other" was created in this fixture
        ctx.resources.other;
        // @ts-expect-error only explicitly listed fixtures are available to setup
        ctx.fixtures.untouched;
        return { total: ctx.resources.seed.scores.reduce((a, b) => a + b, 0) };
      },
    },
    untouched: { resources: { pt: { resourceType: "Patient", active: true } }, setup: async () => {} },
  },
  tests: {
    ...rows,
    read: {
      title: "read", fixtures: ["derived", "patient", "untouched"], after: ["mode.simple"],
      data: { limit: "overridden" },
      test: ctx => {
        ctx.fixtures.derived.total.toFixed();
        ctx.fixtures.patient.pt.name[0].family.toUpperCase();
        // @ts-expect-error a fixture's resources are keyed by this declaration, not arbitrary strings
        ctx.fixtures.patient.other;
        ctx.fixtures.untouched.pt.active.valueOf(); // a void setup falls back to created resources
        ctx.data.limit.toUpperCase();
        ctx.data.endpoint.toUpperCase();
        // @ts-expect-error a setup result replaces, rather than augments, its created resources
        ctx.fixtures.derived.seed;
        // @ts-expect-error inferred value is a number, not any
        ctx.fixtures.derived.total.toUpperCase();
        // @ts-expect-error local data overrides the suite value
        ctx.data.limit.toFixed();
        // @ts-expect-error not declared by either the suite or the test
        ctx.data.missing;
      },
    },
    noFixtures: {
      title: "isolated", after: ["read"], test: ctx => {
        ctx.data.limit.toFixed();
        // @ts-expect-error even a valid suite fixture must be requested first
        ctx.fixtures.patient;
      },
    },
  },
});

// Negative calls kept on a single line so overload diagnostics stay attached to the directive.
// @ts-expect-error no fixtures declared in the suite
 defineSuite({ title: "x", tests: { t: { title: "t", fixtures: ["oops"], test() {} } } });
// @ts-expect-error test.after must name another declared test even with no cases spread
 defineSuite({ title: "x", tests: { t: { title: "t", after: ["oops"], test() {} } } });
// @ts-expect-error unknown fixture in a test
defineSuite({ title: "x", fixtures: { a: {} }, tests: { t: { title: "t", fixtures: ["b"], test() {} } } });
// @ts-expect-error unknown fixture in setup dependencies
defineSuite({ title: "x", fixtures: { a: { fixtures: ["b"] } }, tests: {} });
// @ts-expect-error typo in a dependency on a generated test id
defineSuite({ title: "x", fixtures: { patient: {} }, tests: { ...rows, t: { title: "t", after: ["mode.typo"], test() {} } } });
// @ts-expect-error cases declaring a missing fixture cannot be spread into this suite
defineSuite({ title: "x", fixtures: { unrelated: {} }, tests: { ...rows } });
// @ts-expect-error resources need a resourceType
defineSuite({ title: "x", fixtures: { a: { resources: { pt: { active: true } } } }, tests: {} });
// @ts-expect-error the helper retains literal row ids
rows["mode.unseen"];

const standalone = {
  title: "standalone", tests: { smoke: { title: "smoke", test: ctx => ctx.match(ctx.data, {}) } },
} satisfies TestSuite;
const explicit = {
  title: "manual context", fixtures: { token: { setup: () => 1 } }, data: { count: 2 }, tests: {
    smoke: { title: "smoke", fixtures: ["token"], test: ctx => ctx.data.count + ctx.fixtures.token },
  },
} satisfies TestSuite<{ token: number }, { count: number }, "smoke">;

async function checkIo(ctx: TestCtx, r: FHIRResponse<{ count: number }>, path: string) {
  ctx.ok(r).count.toFixed();
  // @ts-expect-error ok infers the body from the response, not the consumer
  ctx.ok(r).other;
  (await ctx.file("input.csv")).trim();
  (await ctx.file("input.ndjson")).map(x => ctx.match(x, {}));
  // @ts-expect-error a dynamic path may hold arbitrary JSON
  (await ctx.file(path)).trim();
  // @ts-expect-error JSON files do not claim a schema
  (await ctx.file("schema.json")).foo;
  const res = await ctx.server.fetch("metadata");
  // @ts-expect-error the native runner exposes parsed JSON, not always a stream
  res.body.getReader();
  // @ts-expect-error parsed JSON is unknown without validation
  (await res.json()).resourceType;
}
void checkIo;

test("definition helpers retain plain native suite objects and legacy metadata", () => {
  expect(explicit.tests.smoke.title).toBe(standalone.tests.smoke.title);
  expect(Object.keys(native.tests)).toEqual(["mode.simple", "mode.advanced", "read", "noFixtures"]);
  expect(rows["mode.simple"].data.row.weight).toBe(2);
  const metadata = { title: "legacy", framework: "bun", tests: ["a.test.ts"], revision: 1 };
  expect(defineSuite(metadata)).toBe(metadata);
  expect(defineSuite(metadata).revision).toBe(1);
});

// Adapter calls carry caller-defined shapes, never a schema chosen from the URL.
async function serverContracts(ctx: TestCtx) {
  const seed = ctx.gen.resource('LocalExample', { rank: 2, tags: ['a'] });
  seed.tags[0].toUpperCase();
  const created = await ctx.server.create(seed);
  // @ts-expect-error a response can have no JSON body
  created.body.rank;
  ctx.ok(created).rank.toFixed();
  const plain = ctx.ok(await ctx.server.read('Patient', 'x'));
  // @ts-expect-error native resource fields are not implicitly typed FHIR fields
  plain.name.map(String);
  const raw = await ctx.server.request('GET', 'custom');
  // @ts-expect-error custom response JSON is unknown unless specified
  raw.body.ok;
  const matches = await ctx.server.resources.search<typeof seed>('LocalExample');
  matches[0].rank.toFixed();
  const bundle = ctx.gen.transaction([seed]);
  await ctx.server.resources.transaction(bundle);
}
void serverContracts;
