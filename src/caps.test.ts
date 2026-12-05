import { expect, test } from "bun:test";
import { alternatives, checkFeature, FeatureError, parseCaps, parseFeature, unmet } from "./caps";

const cs = {
  resourceType: "CapabilityStatement",
  instantiates: ["http://hl7.org/fhir/us/core/CapabilityStatement/us-core-server|6.1.0"],
  rest: [
    { mode: "client", interaction: [{ code: "batch" }], resource: [{ type: "Group", interaction: [{ code: "read" }] }] },
    {
      mode: "server",
      interaction: [{ code: "transaction" }],
      operation: [{ name: "$export", definition: "http://hl7.org/fhir/uv/bulkdata/OperationDefinition/export|2.0.0" }],
      resource: [{
        type: "Patient",
        profile: "http://hl7.org/fhir/StructureDefinition/Patient",
        supportedProfile: ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-patient|6.1.0"],
        interaction: [{ code: "read" }, { code: "create" }],
        searchParam: [{ name: "family", definition: "http://hl7.org/fhir/SearchParameter/individual-family|4.0.1" }],
        operation: [{ name: "validate", definition: "http://hl7.org/fhir/OperationDefinition/Resource-validate" }],
        versioning: "versioned-update",
        conditionalCreate: true,
        updateCreate: false,
        extension: [{ url: "http://hl7.org/fhir/uv/application-feature/StructureDefinition/feature",
          extension: [{ url: "definition", valueCanonical: "http://example.org/FeatureDefinition/x" }, { url: "value", valueBoolean: true }] }],
      }],
    },
  ],
};
const caps = parseCaps(cs);
const a = (f: string) => checkFeature(f, caps).answer;

test("parse", () => {
  expect(parseFeature("caps:Patient.versioning=versioned-update")).toMatchObject({ kind: "caps", type: "Patient", ref: "versioning", value: "versioned-update" });
  expect(parseFeature("search:Patient.http://x.org/SearchParameter/a")).toMatchObject({ type: "Patient", ref: "http://x.org/SearchParameter/a" });
  expect(parseFeature("instantiates:http://x.org/CapabilityStatement/a")).toMatchObject({ type: undefined, ref: "http://x.org/CapabilityStatement/a" });
});

test("metadata parser narrows unknown JSON, keeping valid declarations", () => {
  const caps = parseCaps({ fhirVersion: 4, rest: [null, { interaction: {}, operation: [1, { name: "$export" }],
    resource: [{ type: "Patient", interaction: [null, { code: 5 }, { code: "read" }] }], searchParam: [{ name: "_id" }] }] });
  expect(caps.fhirVersion).toBeUndefined();
  expect(caps.operations).toEqual(["export"]);
  expect(caps.interactions.Patient).toEqual(["read"]);
  expect(caps.searchParams.Patient).toEqual(["_id"]);
  expect(checkFeature("interaction:Patient.read", caps).answer).toBe("yes");
  expect(checkFeature("interaction:Patient.read", parseCaps(null)).answer).toBe("no");
});

test("interaction", () => {
  expect(a("interaction:Patient.create")).toBe("yes");
  expect(a("interaction:Patient.patch")).toBe("no");
  expect(a("interaction:transaction")).toBe("yes");
  expect(a("interaction:batch")).toBe("no");               // only declared in mode=client
  expect(a("interaction:Group.read")).toBe("no");
  expect(() => checkFeature("interaction:Patient.creat", caps)).toThrow(FeatureError);
});

test("search", () => {
  expect(a("search:Patient.family")).toBe("yes");
  expect(a("search:Patient.http://hl7.org/fhir/SearchParameter/individual-family")).toBe("yes");
  expect(a("search:Patient.given")).toBe("no");
  expect(a("search:Patient._count")).toBe("undeclared");
});

test("op: system or type level, with or without $", () => {
  expect(a("op:$export")).toBe("yes");
  expect(a("op:Patient.$export")).toBe("yes");
  expect(a("op:Patient.$validate")).toBe("yes");
  expect(a("op:validate")).toBe("yes");
  expect(a("op:http://hl7.org/fhir/uv/bulkdata/OperationDefinition/export")).toBe("yes");
  expect(a("op:Patient.$everything")).toBe("no");
});

test("profile, instantiates, feature", () => {
  expect(a("profile:Patient.http://hl7.org/fhir/us/core/StructureDefinition/us-core-patient")).toBe("yes");
  expect(a("profile:Patient.http://example.org/x")).toBe("no");
  expect(a("instantiates:http://hl7.org/fhir/us/core/CapabilityStatement/us-core-server")).toBe("yes");
  expect(a("feature:http://example.org/FeatureDefinition/x=true")).toBe("yes");
  expect(a("feature:http://example.org/FeatureDefinition/x=false")).toBe("no");
  expect(a("feature:http://example.org/FeatureDefinition/y")).toBe("undeclared");
});

test("caps flags: three answers, typos are errors", () => {
  expect(a("caps:Patient.conditionalCreate")).toBe("yes");
  expect(a("caps:Patient.updateCreate")).toBe("no");            // declared false
  expect(a("caps:Patient.conditionalUpdate")).toBe("undeclared"); // absent
  expect(a("caps:Patient.versioning=versioned-update")).toBe("yes");
  expect(a("caps:Patient.versioning=versioned")).toBe("no");
  expect(() => checkFeature("caps:Patient.updateCreat", caps)).toThrow(FeatureError);
  expect(() => checkFeature("caps:Patient.versioning=yes", caps)).toThrow(FeatureError);
  expect(() => checkFeature("nope:Patient.read", caps)).toThrow(FeatureError);
});

test("unmet keeps the old API", () => {
  expect(unmet("interaction:Patient.patch", caps, {})).toContain("no patch on Patient");
  expect(unmet("caps:Patient.conditionalUpdate", caps, {})).toBeNull();
  expect(unmet("restart", caps, {}, {}, { restart() {} })).toBeNull();
  expect(unmet("admin.load", caps, {})).toBe("server has no admin.load");
});

test("a need with alternatives is met by any one of them", () => {
  const caps = parseCaps({ resourceType: "CapabilityStatement", rest: [{ mode: "server", operation: [{ name: "sql-run", definition: "x" }] }] });
  expect(unmet("op:sql-run or viewRun", caps, {})).toBeNull();
  expect(unmet("op:sql-export or viewRun", caps, {}, {}, { viewRun() {} })).toBeNull();
  expect(unmet("op:sql-export or viewRun", caps, {}, {}, {})).toBe("CapabilityStatement: no operation sql-export; server has no viewRun");
  expect(alternatives("op:a or  b")).toEqual(["op:a", "b"]);
});
