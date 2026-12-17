// The server answers GET [base]/metadata with a CapabilityStatement (R4 http.html#capabilities).
import { suite } from "../suite";

export default suite.defineCase({
  title: "Server answers /metadata",
  spec: "https://hl7.org/fhir/R4/http.html#capabilities",
  quote:
    "The capabilities interaction retrieves the information about a server's capabilities - which portions of this specification it supports.",
  tests: {
    // ---- 3.1.0.10 capabilities
    metadata: {
      title: "server returns a CapabilityStatement",
      spec: "https://hl7.org/fhir/R4/http.html#capabilities",
      quote:
        "Applications SHALL return a resource that describes the functionality of the server end-point.",
      readOnly: true, // no side effects: the runner checks it
      test: async ctx => {
        await ctx.fns.matchGet(
          { path: "metadata" },
          {
            status: 200,
            headers: { "content-type": /fhir\+json/ },
            body: { resourceType: "CapabilityStatement" },
          },
        );
      },
    },
  },
});
