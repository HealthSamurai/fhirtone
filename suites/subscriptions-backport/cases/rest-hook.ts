// Subscriptions R5 Backport IG, STU 1.1, on FHIR R4: rest-hook Subscriptions to a topic that fires on Patient create.
// Each test is written out as it goes over the wire — ctx.fns.post({ path: "Subscription", body: {…} }) with the whole resource
// inline, the notifications as the receiver got them — and checks each answer with one ctx.match.
// Tests follow the IG pages: channels.html (rest-hook), notifications.html, payloads.html, then $status and $events.
// ctx.fns.statusOf(bundle) reads the SubscriptionStatus of a Bundle as { type, status, events, subscription, focus }
// (suite.ts). Every test deletes its Subscription in finally.
import { suite } from "../suite";

export default suite.defineCase({
  title: "rest-hook: handshake, event notifications, payload content, $status and $events",
  spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/channels.html",
  quote:
    "When a Subscription is created for a REST Hook channel type, the server SHALL set initial status to requested , pending verification of the nominated endpoint URL.",

  fixtures: {
    topic: {
      title: "a SubscriptionTopic that fires on Patient create, made by the server adapter",
      features: ["subscriptionTopic"],
      setup: async ctx => ({ url: await ctx.server.subscriptionTopic!({ resource: "Patient" }) }),
    },
  },

  tests: {
    // ---- channels.html#rest-hook: REST Hook
    "content-type": {
      title: "[rest-hook] the content-type of a notification is channel.payload",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/channels.html#rest-hook",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote:
        "To convey an event notification, the server POSTs a Bundle to the client’s nominated endpoint URL per the format requests in the Subscription: The content-type of the POST SHALL match the MIME type on the Subscription ( Subscription.channel.payload ).",
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          ctx.match(await hook.next(), { headers: { "content-type": /^application\/fhir\+json/ } });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },
    header: {
      title: "[rest-hook] each channel.header value is sent as an HTTP header",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/channels.html#rest-hook",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote: "Each Subscription.channel.header value SHALL be conveyed as an HTTP request header.",
      async test(ctx) {
        const hook = await ctx.receiver();
        const value = ctx.gen.uid("h-");
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                header: [`X-Fhirtone: ${value}`],
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          ctx.match(await hook.next(), { headers: { "x-fhirtone": value } });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },
    requested: {
      title: "[rest-hook] a new rest-hook Subscription starts with status requested",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/channels.html#rest-hook",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote:
        "When a Subscription is created for a REST Hook channel type, the server SHALL set initial status to requested , pending verification of the nominated endpoint URL.",
      async test(ctx) {
        const hook = await ctx.receiver();
        const r = await ctx.fns.post({
          path: "Subscription",
          body: {
            resourceType: "Subscription",
            meta: {
              profile: [
                "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
              ],
            },
            status: "requested",
            reason: "fhirtone",
            criteria: ctx.fixtures.topic.url,
            channel: { type: "rest-hook", endpoint: hook.url, payload: "application/fhir+json" },
          },
        });
        try {
          ctx.match(r, { status: 201, body: { status: "requested" } });
        } finally {
          if (r.body?.id) await ctx.fns.delete({ path: `Subscription/${r.body.id}` });
        }
      },
    },
    handshake: {
      title:
        "[rest-hook] the server sends a handshake: a history Bundle with a SubscriptionStatus of type handshake",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/channels.html#rest-hook",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote: [
        "Server performs an HTTP POST to the requested endpoint with a handshake notification.",
        {
          text: "For FHIR R4, notifications are instead based on a history Bundle , and a SubscriptionStatus resource is used to convey related meta-information (e.g., which subscription the notification is for).",
          spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/notifications.html#the-history-bundle-type",
        },
      ],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          const n = await hook.next();
          ctx.match(n, { method: "POST", body: { resourceType: "Bundle", type: "history" } });
          ctx.match(ctx.fns.statusOf(n.body), {
            type: "handshake",
            subscription: `#Subscription/${id}$`,
          });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },
    active: {
      title: "[rest-hook] after an accepted handshake the Subscription becomes active",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/channels.html#rest-hook",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote:
        "After a successful handshake notification has been sent and accepted, the server SHALL update the status to active .",
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          await ctx.eventually(
            async () =>
              ctx.match(await ctx.fns.get({ path: `Subscription/${id}` }), {
                status: 200,
                body: { status: "active" },
              }),
            { timeoutMs: 15_000 },
          );
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },
    "handshake-error": {
      title: "[rest-hook] a failed handshake sets the Subscription status to error",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/channels.html#rest-hook",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote:
        "Any errors in the initial handshake SHALL result in the status being changed to error .",
      async test(ctx) {
        const hook = await ctx.receiver({ status: 500 }); // the endpoint refuses the handshake;
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          await ctx.eventually(
            async () =>
              ctx.match(await ctx.fns.get({ path: `Subscription/${id}` }), {
                status: 200,
                body: { status: "error" },
              }),
            { timeoutMs: 15_000 },
          );
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },

    // ---- notifications.html#the-history-bundle-type: The history bundle type
    "event-notification": {
      title:
        "[the-history-bundle-type] an event comes as a history Bundle that starts with a SubscriptionStatus of type event-notification",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/notifications.html#the-history-bundle-type",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote: [
        "For FHIR R4, notifications are instead based on a history Bundle , and a SubscriptionStatus resource is used to convey related meta-information (e.g., which subscription the notification is for).",
        "Additionally, the first entry of the bundle SHALL be the SubscriptionStatus information, encoded as either a Parameters resource using the Backport SubscriptionStatus Profile in FHIR R4 or a SubscriptionStatus resource in FHIR R4B.",
      ],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          ctx.ok(
            await ctx.fns.post({
              path: "Patient",
              body: {
                resourceType: "Patient",
                name: [{ family: "BackportEvent" }],
              },
            }),
          );
          const n = await hook.wait(ctx.fns.isEvent);
          ctx.match(n.body, { resourceType: "Bundle", type: "history" });
          ctx.match(ctx.fns.statusOf(n.body), {
            status: "active",
            events: "1",
            subscription: `#Subscription/${id}$`,
          });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },

    // ---- payloads.html: Payload Types — empty, id-only, full-resource
    empty: {
      title: "[empty] the notification has no focus and no entry besides the SubscriptionStatus",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/payloads.html#empty",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote: [
        "When populating the SubscriptionStatus.notificationEvent structure for a notification with an empty payload, a server SHALL NOT include references to resources (e.g., SubscriptionStatus.notificationEvent.focus and SubscriptionStatus.notificationEvent.additionalContext SHALL NOT be present).",
        "When the content type is empty , notification bundles SHALL not contain Bundle.entry elements other than the SubscriptionStatus for the notification.",
      ],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "empty",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          ctx.ok(
            await ctx.fns.post({
              path: "Patient",
              body: {
                resourceType: "Patient",
                name: [{ family: "BackportEvent" }],
              },
            }),
          );
          const n = await hook.wait(ctx.fns.isEvent);
          ctx.match(ctx.fns.statusOf(n.body), { focus: { $length: 0 } });
          ctx.match(n.body, { entry: { $length: 1 } });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },
    "id-only": {
      title:
        "[id-only] the notification names the resource in notificationEvent.focus and does not carry it",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/payloads.html#id-only",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote: [
        "When the content type is id-only , notification bundles SHALL include references to the appropriate focus resources in the SubscriptionStatus.notificationEvent.focus element.",
        "With the content type of id-only , the resources involved in triggering the notification are only available through other channels (e.g., REST API), but notifications include URLs which can be used to access those resources.",
      ],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          const pt = ctx.ok(
            await ctx.fns.post({
              path: "Patient",
              body: {
                resourceType: "Patient",
                name: [{ family: "BackportEvent" }],
              },
            }),
          );
          const n = await hook.wait(ctx.fns.isEvent);
          ctx.match(ctx.fns.statusOf(n.body), { focus: [`#Patient/${pt.id}$`] });
          ctx
            .expect(
              ctx.fns
                .after(n.body)
                .filter(e => e.resource)
                .map(e => e.fullUrl),
            )
            .toEqual([]);
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },
    "full-resource": {
      title: "[full-resource] the notification carries the resource that triggered it",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/payloads.html#full-resource",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote:
        "With the content type of full-resource , the resources involved in triggering the notification are included in the notification bundle.",
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "full-resource",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          const pt = ctx.ok(
            await ctx.fns.post({
              path: "Patient",
              body: {
                resourceType: "Patient",
                name: [{ family: "BackportEvent" }],
              },
            }),
          );
          const n = await hook.wait(ctx.fns.isEvent);
          ctx.match(n.body, {
            entry: { $contains: { resource: { resourceType: "Patient", id: pt.id } } },
          });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },

    // ---- OperationDefinition-backport-subscription-status.html: $status
    "status-operation": {
      title:
        "[backport-subscription-status] $status returns a searchset Bundle with a SubscriptionStatus of type query-status",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/OperationDefinition-backport-subscription-status.html",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote: [
        "This operation is used to return the current status information about one or more topic-based Subscriptions in R4.",
        "The operation returns a bundle containing one or more subscription status resources, one per Subscription being queried.",
      ],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          const r = await ctx.fns.matchGet(
            { path: `Subscription/${id}/$status` },
            { status: 200, body: { resourceType: "Bundle", type: "searchset" } },
          );
          ctx.match(ctx.fns.statusOf(r.body), {
            type: "query-status",
            subscription: `#Subscription/${id}$`,
          });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },

    // ---- OperationDefinition-backport-subscription-events.html: $events
    "events-operation": {
      title:
        "[backport-subscription-events] $events returns a history Bundle with the events so far",
      spec: "https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/OperationDefinition-backport-subscription-events.html",
      features: ["interaction:Subscription.create", "subscriptionTopic"],
      fixtures: ["topic"],
      quote: [
        "This operation is used to search for and return notifications that have been previously triggered by a topic-based Subscription in R4.",
        "The operation returns a valid notification bundle, with the first entry being the subscription status information resource.",
        'The bundle type is "history".',
      ],
      async test(ctx) {
        const hook = await ctx.receiver();
        const id = ctx.ok(
          await ctx.fns.post({
            path: "Subscription",
            body: {
              resourceType: "Subscription",
              meta: {
                profile: [
                  "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-subscription",
                ],
              },
              status: "requested",
              reason: "fhirtone subscriptions-backport",
              criteria: ctx.fixtures.topic.url,
              channel: {
                type: "rest-hook",
                endpoint: hook.url,
                payload: "application/fhir+json",
                _payload: {
                  extension: [
                    {
                      url: "http://hl7.org/fhir/uv/subscriptions-backport/StructureDefinition/backport-payload-content",
                      valueCode: "id-only",
                    },
                  ],
                },
              },
            },
          }),
        ).id;
        try {
          await hook.next();
          const pt = ctx.ok(
            await ctx.fns.post({
              path: "Patient",
              body: {
                resourceType: "Patient",
                name: [{ family: "BackportEvent" }],
              },
            }),
          );
          await hook.wait(ctx.fns.isEvent);
          const r = await ctx.fns.get({ path: `Subscription/${id}/$events` });
          if (r.status === 404 || r.status === 501)
            ctx.unsupported(`$events (a MAY) answered ${r.status}`);
          ctx.match(r, { status: 200, body: { resourceType: "Bundle", type: "history" } });
          ctx.match(ctx.fns.statusOf(r.body), {
            type: "query-event",
            focus: [`#Patient/${pt.id}$`],
          });
        } finally {
          await ctx.fns.delete({ path: `Subscription/${id}` });
        }
      },
    },
  },
});
