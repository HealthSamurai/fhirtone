// The suite object of the Subscriptions Backport IG: the SDK's REST helpers on ctx.fns — get, post, put, patch,
// delete and their match* forms — so every test shows its request as it goes over the wire; plus statusOf, which
// reads the SubscriptionStatus (the first entry of a notification or $status / $events Bundle) as plain fields.
import { defineFns, rest } from "fhirtone";

type Param = {
  name?: string;
  part?: Param[];
  valueReference?: { reference?: string };
  [value: string]: unknown;
};
type Entry = {
  fullUrl?: string;
  resource?: { resourceType?: string; id?: string; parameter?: Param[] };
};

/** The SubscriptionStatus Parameters of a Bundle: { type, status, events, subscription, focus[] }. */
function statusOf(bundle: unknown) {
  const ps = (bundle as { entry?: Entry[] } | null)?.entry?.[0]?.resource?.parameter ?? [];
  const value = (p?: Param) => p && Object.entries(p).find(([k]) => k.startsWith("value"))?.[1];
  const one = (name: string) => value(ps.find(p => p.name === name));
  return {
    type: one("type"),
    status: one("status"),
    events: String(one("events-since-subscription-start") ?? ""),
    subscription: (one("subscription") as { reference?: string } | undefined)?.reference,
    focus: ps
      .filter(p => p.name === "notification-event")
      .flatMap(e =>
        (e.part ?? []).filter(q => q.name === "focus").map(q => q.valueReference?.reference),
      ),
  };
}

/** For hook.wait: the notification is an event-notification (not the handshake or a heartbeat). */
const isEvent = (x: { body: unknown }) => statusOf(x.body).type === "event-notification";

/** The entries of a Bundle after the SubscriptionStatus. */
const rest1 = (bundle: unknown) => ((bundle as { entry?: Entry[] } | null)?.entry ?? []).slice(1);

export const suite = defineFns({ ...rest }, { statusOf, isEvent, after: rest1 });
