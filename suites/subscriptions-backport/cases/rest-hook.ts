import { defineCase, type TestCtx } from "fhirtone";

// Subscriptions R5 Backport IG, STU 1.1, on FHIR R4: rest-hook Subscriptions to a topic that fires on Patient create.
const ig = "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/";
const BP = "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/";
const needs = ["interaction:Subscription.create", "subscriptionTopic"];
type Content = "empty" | "id-only" | "full-resource";
type Param = { name?: string; part?: Param[]; valueReference?: { reference?: string }; [value: string]: unknown };
type Entry = { fullUrl?: string; resource?: { resourceType?: string; id?: string; parameter?: Param[] } };

/** Create a Backport Subscription on the topic with notifications to endpoint; its id. Not 2xx → the test is an error. */
async function subscribe(ctx: TestCtx, topic: string, endpoint: string, o: { content?: Content; header?: string[] } = {}) {
  const sub = ctx.ok(await ctx.server.create({
    resourceType: "Subscription", meta: { profile: [BP + "backport-subscription"] },
    status: "requested", reason: "fhirtone subscriptions-backport", criteria: topic,
    channel: {
      type: "rest-hook", endpoint, payload: "application/fhir+json", ...(o.header ? { header: o.header } : {}),
      _payload: { extension: [{ url: BP + "backport-payload-content", valueCode: o.content ?? "id-only" }] },
    },
  }));
  return String(sub.id);
}

/** The SubscriptionStatus (Parameters, first entry of a notification or $status bundle) as plain fields. */
function statusOf(bundle: unknown) {
  const ps = ((bundle as { entry?: Entry[] } | null)?.entry?.[0]?.resource?.parameter) ?? [];
  const value = (p?: Param) => p && Object.entries(p).find(([k]) => k.startsWith("value"))?.[1];
  const one = (name: string) => value(ps.find(p => p.name === name));
  return {
    type: one("type"), status: one("status"), events: String(one("events-since-subscription-start") ?? ""),
    subscription: (one("subscription") as { reference?: string } | undefined)?.reference,
    focus: ps.filter(p => p.name === "notification-event").flatMap(e => (e.part ?? []).filter(q => q.name === "focus").map(q => q.valueReference?.reference)),
  };
}
const entries = (bundle: unknown) => (bundle as { entry?: Entry[] } | null)?.entry ?? [];
const isEvent = (x: { body: unknown }) => statusOf(x.body).type === "event-notification";
/** A new Patient: the event the topic fires on. */
const patient = async (ctx: TestCtx) => ctx.ok(await ctx.server.create(ctx.gen.patient()));

export default defineCase({
  title: "rest-hook: handshake, event notifications, payload content, $status and $events",
  fixtures: {
    topic: {
      title: "a SubscriptionTopic that fires on Patient create, made by the server adapter",
      features: ["subscriptionTopic"],
      setup: async ctx => ({ url: await ctx.server.subscriptionTopic!({ resource: "Patient" }) }),
    },
  },
  tests: {
    requested: {
      title: "[rest-hook] a new rest-hook Subscription starts with status requested",
      spec: ig + "channels.html#rest-hook", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const r = await ctx.server.create({
          resourceType: "Subscription", meta: { profile: [BP + "backport-subscription"] }, status: "requested",
          reason: "fhirtone", criteria: ctx.fixtures.topic.url, channel: { type: "rest-hook", endpoint: hook.url, payload: "application/fhir+json" },
        });
        try { ctx.match(r, { status: 201, body: { status: "requested" } }); }
        finally { if (r.body?.id) await ctx.server.delete("Subscription", r.body.id); }
      },
    },

    handshake: {
      title: "[rest-hook] the server sends a handshake: a history Bundle with a SubscriptionStatus of type handshake",
      spec: ig + "channels.html#rest-hook", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url);
        try {
          const n = await hook.next();
          ctx.match(n, { method: "POST", body: { resourceType: "Bundle", type: "history" } });
          ctx.match(statusOf(n.body), { type: "handshake", subscription: `#Subscription/${id}$` });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    active: {
      title: "[rest-hook] after an accepted handshake the Subscription becomes active",
      spec: ig + "channels.html#rest-hook", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url);
        try {
          await hook.next();
          await ctx.eventually(async () => ctx.match(await ctx.server.read("Subscription", id), { status: 200, body: { status: "active" } }), { timeoutMs: 15_000 });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    "handshake-error": {
      title: "[rest-hook] a failed handshake sets the Subscription status to error",
      spec: ig + "channels.html#rest-hook", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver({ status: 500 });   // the endpoint refuses the handshake
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url);
        try {
          await hook.next();
          await ctx.eventually(async () => ctx.match(await ctx.server.read("Subscription", id), { status: 200, body: { status: "error" } }), { timeoutMs: 15_000 });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    header: {
      title: "[rest-hook] each channel.header value is sent as an HTTP header",
      spec: ig + "channels.html#rest-hook", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const value = ctx.gen.uid("h-");
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url, { header: [`X-Fhirtone: ${value}`] });
        try { ctx.match(await hook.next(), { headers: { "x-fhirtone": value } }); }
        finally { await ctx.server.delete("Subscription", id); }
      },
    },

    "content-type": {
      title: "[rest-hook] the content-type of a notification is channel.payload",
      spec: ig + "channels.html#rest-hook", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url);
        try { ctx.match(await hook.next(), { headers: { "content-type": /^application\/fhir\+json/ } }); }
        finally { await ctx.server.delete("Subscription", id); }
      },
    },

    "event-notification": {
      title: "[the-history-bundle-type] an event comes as a history Bundle that starts with a SubscriptionStatus of type event-notification",
      spec: ig + "notifications.html#the-history-bundle-type", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url);
        try {
          await hook.next();
          await patient(ctx);
          const n = await hook.wait(isEvent);
          ctx.match(n.body, { resourceType: "Bundle", type: "history" });
          ctx.match(statusOf(n.body), { status: "active", events: "1", subscription: `#Subscription/${id}$` });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    "full-resource": {
      title: "[full-resource] the notification carries the resource that triggered it",
      spec: ig + "payloads.html#full-resource", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url, { content: "full-resource" });
        try {
          await hook.next();
          const pt = await patient(ctx);
          const n = await hook.wait(isEvent);
          ctx.match(n.body, { entry: { $contains: { resource: { resourceType: "Patient", id: pt.id } } } });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    "id-only": {
      title: "[id-only] the notification names the resource in notificationEvent.focus and does not carry it",
      spec: ig + "payloads.html#id-only", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url, { content: "id-only" });
        try {
          await hook.next();
          const pt = await patient(ctx);
          const n = await hook.wait(isEvent);
          ctx.match(statusOf(n.body), { focus: [`#Patient/${pt.id}$`] });
          ctx.expect(entries(n.body).slice(1).filter(e => e.resource).map(e => e.fullUrl)).toEqual([]);
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    empty: {
      title: "[empty] the notification has no focus and no entry besides the SubscriptionStatus",
      spec: ig + "payloads.html#empty", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url, { content: "empty" });
        try {
          await hook.next();
          await patient(ctx);
          const n = await hook.wait(isEvent);
          ctx.match(statusOf(n.body), { focus: { $length: 0 } });
          ctx.match(n.body, { entry: { $length: 1 } });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    "status-operation": {
      title: "[backport-subscription-status] $status returns a searchset Bundle with a SubscriptionStatus of type query-status",
      spec: ig + "OperationDefinition-backport-subscription-status.html", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url);
        try {
          await hook.next();
          const r = await ctx.server.request("GET", `Subscription/${id}/$status`);
          ctx.match(r, { status: 200, body: { resourceType: "Bundle", type: "searchset" } });
          ctx.match(statusOf(r.body), { type: "query-status", subscription: `#Subscription/${id}$` });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },

    "events-operation": {
      title: "[backport-subscription-events] $events returns a history Bundle with the events so far",
      spec: ig + "OperationDefinition-backport-subscription-events.html", features: needs, fixtures: ["topic"],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = await subscribe(ctx, ctx.fixtures.topic.url, hook.url);
        try {
          await hook.next();
          const pt = await patient(ctx);
          await hook.wait(isEvent);
          const r = await ctx.server.request("GET", `Subscription/${id}/$events`);
          if (r.status === 404 || r.status === 501) ctx.unsupported(`$events (a MAY) answered ${r.status}`);
          ctx.match(r, { status: 200, body: { resourceType: "Bundle", type: "history" } });
          ctx.match(statusOf(r.body), { type: "query-event", focus: [`#Patient/${pt.id}$`] });
        } finally { await ctx.server.delete("Subscription", id); }
      },
    },
  },
});
