// A run: suites and servers come from repos listed in the registry (../../registry).
// Extra local repos can be added in `sources` (e.g. a suite you are writing right now).
export default {
  registry: "../../registry",
  sources: [],
  out: ".fhirtone/reports",
  // where results are kept: "files" (the out folder), "sqlite:<file>", "postgres://…", or a list to write to several
  store: ["sqlite:.fhirtone/results.db", "files"],
};
