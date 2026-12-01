# Examples (design sketches, not runnable yet)

How tests and servers look under the "server interface as code + base URL" model.

```
fhirtone/
  sdk.d.ts                       # what `import ... from "fhirtone"` gives (types only)
  servers/
    aidbox/server.ts             # REST via base URL + admin (load, tenant, installPackage)
    aidbox/sql-on-fhir.ts        # module-specific admin: storeDefinition
    hapi/server.ts               # REST via base URL + admin (load, reset)
    sof-js/server.ts             # in-process lib: start() → loopback base URL
    sof-js/sql-on-fhir.ts        # storeDefinition by writing to its definitions dir
  fhir-search/                   # module: core FHIR search
    module.ts
    fixtures/patients.ts
    search.test.ts
  sql-on-fhir/                   # module: SQL on FHIR
    module.ts
    admin.ts                     # module admin interface (what servers may implement)
    client.ts                    # request builders over server.callPOST (same for all servers)
    views.test.ts                # 144 shared JSON cases via a loop
    sql-run.test.ts
    sql-export.test.ts           # async protocol
```

Expected matrix: see `matrix.md`.
