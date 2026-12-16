import { expect, test } from "bun:test";
import { quotesOf } from "./suite";
import { defineFns, defineSuite, type FHIRResponse, type TestCtx, type TestSuite } from "./sdk";

// The compiler checks all callbacks; the runner never needs a live FHIR server for this contract.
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
    "mode.simple": {
      title: "simple", fixtures: ["patient"],
      data: { label: "SIMPLE", weight: 2 },
      test: ctx => {
        ctx.test.data.label.toLowerCase();
        ctx.test.data.weight.toFixed();
        ctx.data.endpoint.toUpperCase();
        ctx.test.id.toUpperCase();
        ctx.test.features.includes("x");
        // @ts-expect-error ctx.test.data is the test's own data, without the suite's
        ctx.test.data.endpoint;
        // @ts-expect-error ctx.test is read-only
        ctx.test.title = "changed";
        // @ts-expect-error a test only receives the fixture keys it requested
        ctx.fixtures.other;
      },
    },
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
// @ts-expect-error test.after must name another declared test
 defineSuite({ title: "x", tests: { t: { title: "t", after: ["oops"], test() {} } } });
// @ts-expect-error unknown fixture in a test
defineSuite({ title: "x", fixtures: { a: {} }, tests: { t: { title: "t", fixtures: ["b"], test() {} } } });
// @ts-expect-error unknown fixture in setup dependencies
defineSuite({ title: "x", fixtures: { a: { fixtures: ["b"] } }, tests: {} });
// @ts-expect-error typo in a dependency on a dotted test id
defineSuite({ title: "x", tests: { "mode.simple": { title: "m", test() {} }, t: { title: "t", after: ["mode.typo"], test() {} } } });
// @ts-expect-error resources need a resourceType
defineSuite({ title: "x", fixtures: { a: { resources: { pt: { active: true } } } }, tests: {} });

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
  expect(Object.keys(native.tests)).toEqual(["mode.simple", "read", "noFixtures"]);
  expect(native.tests["mode.simple"].data?.weight).toBe(2);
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

test('defineFns: ctx.fns has the helpers with ctx bound, typed by their own parameters', () => {
  const suite = defineFns({
    twice: (_ctx: TestCtx, n: number) => n * 2,
    hello: async (_ctx: TestCtx, name: string) => `hi ${name}`,
  });
  const c = suite.defineCase({
    title: "fns",
    tests: {
      a: {
        title: "a", data: { n: 2 },
        test: async ctx => {
          ctx.fns.twice(ctx.test.data.n).toFixed();
          (await ctx.fns.hello("x")).toUpperCase();
          // @ts-expect-error twice takes a number
          ctx.fns.twice("2");
          // @ts-expect-error no helper named missing
          ctx.fns.missing();
        },
      },
    },
  });
  expect(c.fns).toBe(suite.fns);
});

test('quote: one string, an object with its own place, or a list of both', () => {
  expect(quotesOf("a")).toEqual([{ text: "a" }]);
  expect(quotesOf({ spec: "#run-2", text: "b" })).toEqual([{ text: "b", spec: "#run-2" }]);
  expect(quotesOf(["a", { text: "b" }])).toEqual([{ text: "a" }, { text: "b" }]);
  expect(quotesOf(undefined)).toEqual([]);
});
