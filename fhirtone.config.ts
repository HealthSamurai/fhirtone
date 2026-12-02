// Default run config of the monorepo: suites/ and servers/ of this repo.
// Each server is started by fhirtone, or taken as already running from <ID>_URL / its own env (see servers/<id>/README.md).
export default {
  sources: ["."],
  out: ".fhirtone/reports",
  store: ["sqlite:.fhirtone/results.db", "files"],
};
