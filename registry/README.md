# fhirtone registry

A git repo where test suites and servers are registered. One small JSON file per entry;
registering = opening a pull request that adds a file.

```
suites/<id>.json    a suite package (lives in some git repo, under fhirtone/suites/<id>/)
servers/<id>.json   a server definition (lives in some git repo, under fhirtone/servers/<id>/)
```

Use it from a run:

```ts
// fhirtone.config.ts
export default { registry: "git+https://github.com/<org>/fhirtone-registry#main" };
```

```
fhirtone ls                                   # what is registered
fhirtone run fhir-r4 --server aidbox,hapi
```

The registry only says where things are. Code stays in its own repo; the run pins the exact commit
of every suite and server and records it in `run.json`.

Rules: the file name is the id; `repo` must contain `fhirtone/suites/<id>/` (or `servers/<id>/`);
a suite folder contains `package.json` with a `fhirtone` key and a `cases/` directory;
`ref` is a branch, tag or sha; `owner` is who answers for it. See `schema/`.
