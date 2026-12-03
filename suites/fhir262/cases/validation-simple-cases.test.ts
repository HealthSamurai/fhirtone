import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { connection } from "../../../lib/fhir262";


describe("minimal resource (Patient)", () => {
  it("is valid", async () => {
    const res = await connection.rest.operation("Patient", "$validate", {
      resourceType: "Patient",
      id: "example",
    });
    expect(res).toBeValid();
  });
});

describe("primitive value at a complex element (Patient.name)", () => {
  let res: { status: number; body: unknown };
  beforeAll(async () => {
    res = await connection.rest.operation("Patient", "$validate", {
      resourceType: "Patient",
      name: "John",
    });
  });
  it("is invalid", () => {
    expect(res).toBeInvalid();
  });
  it("issue points at Patient.name", () => {
    expect(res).toHaveIssueWithExpression("Patient.name");
  });
});

describe("valid code at a bound element (Patient.gender)", () => {
  it("is valid", async () => {
    const res = await connection.rest.operation("Patient", "$validate", {
      resourceType: "Patient",
      gender: "male",
    });
    expect(res).toBeValid();
  });
});

describe("invalid code at a bound element (Patient.gender)", () => {
  let res: { status: number; body: unknown };
  beforeAll(async () => {
    res = await connection.rest.operation("Patient", "$validate", {
      resourceType: "Patient",
      gender: "mmale",
    });
  });
  it("is invalid", () => {
    expect(res).toBeInvalid();
  });
  it("issue points at Patient.gender", () => {
    expect(res).toHaveIssueWithExpression("Patient.gender");
  });
});
