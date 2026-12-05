# subscriptions-backport — Subscriptions R5 Backport IG for FHIR R4

Checks [hl7.fhir.uv.subscriptions-backport 1.1.0](https://hl7.org/fhir/uv/subscriptions-backport/STU1.1/) on a
FHIR R4 server: a rest-hook Subscription to a topic, the handshake, event notifications with each payload content,
`$status` and `$events`.

Each test opens its own endpoint with `ctx.receiver()` and gives it to the server as `channel.endpoint`; what the
server sends there is recorded next to the test's own HTTP calls.

FHIR R4 has no standard way to create a SubscriptionTopic, so the server adapter makes one:
`subscriptionTopic({ resource })` (see [servers/aidbox](../../servers/aidbox/server.ts)). Servers whose adapter has no
such method report the tests as unsupported.

    fhirtone run subscriptions-backport --server aidbox

The server must reach this machine: a server in Docker uses `host.docker.internal`; for a server elsewhere set
`FHIRTONE_RECEIVER_URL` to a tunnel to the receiver port (`FHIRTONE_RECEIVER_PORT`).
