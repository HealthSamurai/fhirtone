// A run: suites and servers come from four separate repos, found through the registry repo.
// Extra local repos can be added in `sources` (e.g. a suite you are writing right now).
export default {
  registry: "git+file:///Users/niquola/fhirtone-registry#main",
  sources: [],
  out: ".fhirtone/reports",
};
