import { defineSuite, type TestCtx } from "fhirtone";

const http = "https://hl7.org/fhir/R4/http.html#";
const tx = ["interaction:transaction"];
const cc = [...tx, "caps:Patient.conditionalCreate", "search:Patient.identifier"];
const system = "https://example.org/fhirtone/transaction";
const key = () => ({ system, value: crypto.randomUUID() });
const query = (k: ReturnType<typeof key>) => new URLSearchParams({ identifier: `${k.system}|${k.value}` }).toString();
const urn = () => `urn:uuid:${crypto.randomUUID()}`;
const get = (url: string) => ({ request: { method: "GET", url } });
const post = (resource: { resourceType: string }, extra = {}) => ({ resource, fullUrl: urn(), request: { method: "POST", url: resource.resourceType, ...extra } });
const put = (id: string, active: boolean, extra = {}) => ({ resource: { resourceType: "Patient", id, active }, request: { method: "PUT", url: `Patient/${id}`, ...extra } });
const patient = (identifier = key(), active = true) => ({ resourceType: "Patient", identifier: [identifier], active });
const send = (ctx: TestCtx, entry: object[], type: "transaction" | "batch" = "transaction") => ctx.server[type]({ resourceType: "Bundle", type, ...(entry.length ? { entry } : {}) });
type Reply = Awaited<ReturnType<typeof send>>;

// Status is an HTTP code optionally followed by a reason phrase. Never require response.resource on writes.
function entries(ctx: TestCtx, r: Reply, codes: number[], type = "transaction") {
  ctx.match(r, { status: 200, body: { resourceType: "Bundle", type: `${type}-response` } });
  const list = r.body?.entry ?? [];
  ctx.expect(list.length).toBe(codes.length);
  codes.forEach((code, i) => ctx.match(list[i], { response: { status: new RegExp(`^${code}(?:\\s|$)`) } }));
  return list;
}
function identity(location: unknown, type: string) {
  const m = typeof location === "string" && location.match(new RegExp(`(?:^|/)${type}/([A-Za-z0-9.-]{1,64})(?:/_history/[A-Za-z0-9.-]+)?/?$`));
  if (!m) throw Error(`Expected a ${type} identity in entry.response.location, got ${JSON.stringify(location)}`);
  return m[1];
}
function rejected(ctx: TestCtx, r: Reply) {
  ctx.match(r, { status: (s: number) => s >= 400 && s < 600, body: { resourceType: "OperationOutcome", issue: (v: unknown) => Array.isArray(v) && v.length > 0 } });
}
async function seed(ctx: TestCtx, k = key()) {
  const { id } = await ctx.server.resources.create(patient(k));
  if (!id) throw Error("No id on setup Patient");
  return id;
}
const matches = (ctx: TestCtx, k: ReturnType<typeof key>, type = "Patient") => ctx.server.resources.search(type, { identifier: `${k.system}|${k.value}` });
// Also clean up when a broken server commits a write but does not return a usable 201 Location.
// Delete only exact test-owned identifiers; never trust a search server to have applied its filter.
async function clean(ctx: TestCtx, k: ReturnType<typeof key>, type = "Patient") {
  for (const r of await matches(ctx, k, type)) {
    if (r.id && Array.isArray(r.identifier) && r.identifier.some(i => i?.system === k.system && i?.value === k.value)) await ctx.server.resources.delete(type, r.id);
  }
}
const read = (ctx: TestCtx, id: string) => ctx.server.read("Patient", id);
const gone = (ctx: TestCtx, status: number) => ctx.expect([404, 410]).toContain(status);
// Relative or absolute, but not a different resource, search URL, or unresolved URN.
const patientRef = (id: string) => new RegExp(`(?:^|/)Patient/${id.replaceAll(".", "\\.")}$`);

export default defineSuite({
  title: "FHIR R4 transaction and batch processing",
  version: "1.0.0",
  spec: { canonical: "https://hl7.org/fhir/R4/http.html", version: "4.0.1" },
  fixtures: {
    // Some R4 servers implement batch without listing it (e.g. HAPI 8.8). Probe only if
    // undeclared. An advertised interaction that returns malformed results must still fail.
    batch: { resources: {}, setup: async (ctx: TestCtx) => {
      const cs = ctx.ok(await ctx.server.capabilities());
      if (Array.isArray(cs.rest) && cs.rest.some(r => r.mode === "server" && r.interaction?.some((i: { code?: string }) => i.code === "batch"))) return;
      const probe = await send(ctx, [get(`Patient/${crypto.randomUUID()}`)], "batch");
      if (probe.body?.type !== "batch-response") ctx.unsupported(`batch not advertised and read-only batch probe returned HTTP ${probe.status} without a batch-response`);
    } },
  },
  tests: {
    empty: {
      title: "[3.1.0.11.2] Empty transaction succeeds", spec: http + "trules", features: tx,
      async test(ctx) { entries(ctx, await send(ctx, []), []); },
    },
    "created-metadata": {
      title: "[3.1.0.11.3] Created entry identifies the stored resource and version", spec: http + "transaction-response", features: tx,
      async test(ctx) {
        const k = key();
        try {
          const [e] = entries(ctx, await send(ctx, [post(patient(k))]), [201]);
          const id = identity(e.response?.location, "Patient");
          const r = await read(ctx, id);
          ctx.match(r, { status: 200, body: { id, identifier: [k] } });
          const version = r.body?.meta?.versionId;
          if (version) ctx.match(e.response, { etag: { $enum: [`W/"${version}"`, `"${version}"`] } });
        } finally { await clean(ctx, k); }
      },
    },
    "forward-reference": {
      title: "[3.1.0.11.2] Forward URN is rewritten; existing reference is preserved", spec: http + "trules", features: tx,
      async test(ctx) {
        const existing = await seed(ctx), pk = key(), ok = key(), p = post(patient(pk));
        const obs = ctx.gen.observation({ identifier: [ok], subject: p.fullUrl, performer: [{ reference: `Patient/${existing}` }] });
        try {
          const [o, target] = entries(ctx, await send(ctx, [post(obs), p]), [201, 201]);
          const r = await ctx.server.read("Observation", identity(o.response?.location, "Observation"));
          ctx.match(r, { status: 200, body: { identifier: [ok], subject: { reference: patientRef(identity(target.response?.location, "Patient")) }, performer: [{ reference: `Patient/${existing}` }] } });
        } finally { await clean(ctx, ok, "Observation"); await clean(ctx, pk); }
      },
    },
    "read-after-update": {
      title: "[3.1.0.11.2] GET listed first sees the PUT result", spec: http + "trules", features: tx,
      async test(ctx) {
        const id = await seed(ctx);
        const [result] = entries(ctx, await send(ctx, [get(`Patient/${id}`), put(id, false)]), [200, 200]);
        ctx.match(result.resource, { resourceType: "Patient", id, active: false });
      },
    },
    "delete-before-create": {
      title: "[3.1.0.11.2] DELETE precedes conditional POST even when listed last", spec: http + "trules", features: cc,
      async test(ctx) {
        const k = key(), old = await seed(ctx, k);
        try {
          const r = await send(ctx, [post(patient(k, false), { ifNoneExist: query(k) }), { request: { method: "DELETE", url: `Patient/${old}` } }]);
          ctx.match(r, { status: 200, body: { type: "transaction-response", entry: [{ response: { status: /^201\b/ } }, { response: { status: /^2\d\d\b/ } }] } });
          gone(ctx, (await read(ctx, old)).status);
          const rows = await matches(ctx, k); ctx.expect(rows.length).toBe(1); ctx.match(rows[0], { active: false });
        } finally { await clean(ctx, k); }
      },
    },
    "create-before-update": {
      title: "[3.1.0.11.2] Conditional PUT cannot update the identity just created by POST", spec: http + "trules", features: [...tx, "caps:Patient.conditionalUpdate", "search:Patient.identifier"],
      async test(ctx) {
        const k = key();
        try {
          // PUT first would create a second Patient. In the mandated order it resolves to
          // the POST's identity, so R4 requires rejection and neither write may persist.
          const update = { fullUrl: urn(), resource: patient(k, false), request: { method: "PUT", url: `Patient?${query(k)}` } };
          const r = await send(ctx, [update, post(patient(k))]);
          const rows = await matches(ctx, k);
          ctx.match({ transactionHttp: r.status, patientsAfter: rows.length }, { transactionHttp: (s: number) => s >= 400 && s < 600, patientsAfter: 0 });
          rejected(ctx, r);
        } finally { await clean(ctx, k); }
      },
    },
    rollback: {
      title: "[3.1.0.11.2] Failed read rolls back a valid update", spec: http + "trules", features: tx,
      async test(ctx) {
        const id = await seed(ctx);
        const r = await send(ctx, [put(id, false), get(`Patient/${crypto.randomUUID()}`)]);
        const after = await read(ctx, id);
        ctx.match({ transactionHttp: r.status, storedActive: after.body?.active, readHttp: after.status }, { transactionHttp: (s: number) => s >= 400 && s < 600, storedActive: true, readHttp: 200 });
        rejected(ctx, r);
      },
    },
    "overlapping-writes": {
      title: "[3.1.0.11.2] Two writes to the same identity fail atomically", spec: http + "trules", features: tx,
      async test(ctx) {
        const id = await seed(ctx);
        const r = await send(ctx, [put(id, false), put(id, false)]);
        const after = await read(ctx, id);
        ctx.match({ transactionHttp: r.status, storedActive: after.body?.active, readHttp: after.status }, { transactionHttp: (s: number) => s >= 400 && s < 600, storedActive: true, readHttp: 200 });
        rejected(ctx, r);
      },
    },
    "invalid-entry": {
      title: "[3.1.0.11] Transaction entry requires request", spec: "https://hl7.org/fhir/R4/bundle.html#invs", features: tx,
      async test(ctx) {
        const k = key();
        try {
          const r = await send(ctx, [{ fullUrl: urn(), resource: patient(k) }]);
          ctx.expect(await matches(ctx, k)).toHaveLength(0); rejected(ctx, r);
        } finally { await clean(ctx, k); }
      },
    },
    "conditional-create": {
      title: "[3.1.0.8.1] ifNoneExist creates once, then preserves the original", spec: http + "ccreate", features: cc,
      async test(ctx) {
        const k = key(), req = { ifNoneExist: query(k) };
        try {
          const [created] = entries(ctx, await send(ctx, [post(patient(k), req)]), [201]);
          entries(ctx, await send(ctx, [post(patient(k, false), req)]), [200]);
          const rows = await matches(ctx, k);
          ctx.expect(rows.length).toBe(1); ctx.match(rows[0], { id: identity(created.response?.location, "Patient"), active: true });
        } finally { await clean(ctx, k); }
      },
    },
    "ambiguous-create": {
      title: "[3.1.0.8.1] Ambiguous ifNoneExist rejects the transaction", spec: http + "ccreate", features: cc,
      async test(ctx) {
        const k = key(), a = await seed(ctx, k), b = await seed(ctx, k);
        try {
          const r = await send(ctx, [post(patient(k, false), { ifNoneExist: query(k) })]);
          const rows = await matches(ctx, k); ctx.expect(rows.map(p => p.id).sort()).toEqual([a,b].sort());
          for (const p of rows) ctx.match(p, { active: true }); rejected(ctx, r);
        } finally { await clean(ctx, k); }
      },
    },
    "conditional-update": {
      title: "[3.1.0.4.3] Conditional PUT creates then updates one identity", spec: http + "cond-update", features: [...tx, "caps:Patient.conditionalUpdate", "search:Patient.identifier"],
      async test(ctx) {
        const k = key(), request = { method: "PUT", url: `Patient?${query(k)}` };
        try {
          const [created] = entries(ctx, await send(ctx, [{ fullUrl: urn(), request, resource: patient(k) }]), [201]);
          entries(ctx, await send(ctx, [{ fullUrl: urn(), request, resource: patient(k, false) }]), [200]);
          const rows = await matches(ctx, k); ctx.expect(rows.length).toBe(1);
          ctx.match(rows[0], { id: identity(created.response?.location, "Patient"), active: false });
        } finally { await clean(ctx, k); }
      },
    },
    "conditional-delete": {
      title: "[3.1.0.7.1] Conditional DELETE removes only the match", spec: http + "3.1.0.7.1", features: [...tx, "caps:Patient.conditionalDelete", "search:Patient.identifier"],
      async test(ctx) {
        const k = key(), target = await seed(ctx, k), control = await seed(ctx);
        const r = await send(ctx, [{ request: { method: "DELETE", url: `Patient?${query(k)}` } }]);
        ctx.match(r, { status: 200, body: { type: "transaction-response", entry: [{ response: { status: /^2\d\d\b/ } }] } });
        gone(ctx, (await read(ctx, target)).status); ctx.match(await read(ctx, control), { status: 200, body: { id: control } });
      },
    },
    "stale-if-match": {
      title: "[3.1.0.5] Stale request.ifMatch cannot overwrite the current version", spec: http + "concurrency", features: [...tx, "caps:Patient.versioning=versioned-update"],
      async test(ctx) {
        const id = await seed(ctx), before = ctx.ok(await read(ctx, id)).meta?.versionId;
        await ctx.server.resources.update({ resourceType: "Patient", id, active: false });
        const after = ctx.ok(await read(ctx, id)).meta?.versionId;
        if (!before || !after || before === after) throw Error("Version-aware setup requires two distinct Patient versions");
        const r = await send(ctx, [put(id, true, { ifMatch: `W/"${before}"` })]);
        ctx.match(await read(ctx, id), { status: 200, body: { active: false, meta: { versionId: after } } }); rejected(ctx, r);
      },
    },
    "conditional-reference": {
      title: "[3.1.0.11.2] Search reference resolves to its one Patient", spec: http + "trules", features: [...tx, "search:Patient.identifier"],
      async test(ctx) {
        const k = key(), id = await seed(ctx, k), ok = key();
        try {
          const obs = ctx.gen.observation({ identifier: [ok], subject: `Patient?${query(k)}` });
          const [entry] = entries(ctx, await send(ctx, [post(obs)]), [201]);
          const r = await ctx.server.read("Observation", identity(entry.response?.location, "Observation"));
          ctx.match(r, { status: 200, body: { subject: { reference: patientRef(id) } } });
        } finally { await clean(ctx, ok, "Observation"); }
      },
    },
    "missing-reference-match": {
      title: "[3.1.0.11.2] Unmatched search reference rejects the transaction", spec: http + "trules", features: [...tx, "search:Patient.identifier"],
      async test(ctx) {
        const ok = key(), obs = ctx.gen.observation({ identifier: [ok], subject: `Patient?${query(key())}` });
        try {
          const r = await send(ctx, [post(obs)]); ctx.expect(await matches(ctx, ok, "Observation")).toHaveLength(0); rejected(ctx, r);
        } finally { await clean(ctx, ok, "Observation"); }
      },
    },
    "batch-reads": {
      title: "[3.1.0.11.1] Independent batch reads preserve entry order", spec: http + "brules", fixtures: ["batch"],
      async test(ctx) {
        const a = await seed(ctx), b = await seed(ctx);
        const es = entries(ctx, await send(ctx, [get(`Patient/${b}`), get(`Patient/${a}`)], "batch"), [200,200], "batch");
        ctx.match(es, [{ resource: { resourceType: "Patient", id: b } }, { resource: { resourceType: "Patient", id: a } }]);
      },
    },
    "batch-mixed": {
      title: "[3.1.0.11.1] A 404 in a batch neither rolls back nor skips independent creates", spec: http + "brules", fixtures: ["batch"],
      async test(ctx) {
        const a = key(), b = key();
        try {
          const es = entries(ctx, await send(ctx, [post(patient(a)), get(`Patient/${crypto.randomUUID()}`), post(patient(b))], "batch"), [201,404,201], "batch");
          for (const [e,k] of [[es[0],a],[es[2],b]] as const) ctx.match(await read(ctx, identity(e.response?.location, "Patient")), { status: 200, body: { identifier: [k] } });
        } finally { await clean(ctx, a); await clean(ctx, b); }
      },
    },
  },
});
