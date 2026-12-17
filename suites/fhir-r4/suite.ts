// The suite object of FHIR R4: the SDK's REST helpers on ctx.fns — get, post, put, patch, delete and their
// match* forms — so every test shows its request as it goes over the wire; plus two helpers of the transaction
// case for looking up and removing what a test wrote under its own identifier.
import { defineFns, rest, type Resource, type TestCtx } from "fhirtone";

/** Every resource of `type` with this identifier ("system|value"), all pages, search mode "match" only. */
const find = (ctx: TestCtx, type: string, identifier: string): Promise<Resource[]> =>
  ctx.server.resources.search(type, { identifier });

/** Delete what carries exactly this identifier ("system|value") — also when a broken server committed a write
 *  without a usable Location. Checks the identifier itself: never trusts the server to have applied the filter. */
async function clean(ctx: TestCtx, type: string, identifier: string) {
  const [system, value] = identifier.split("|");
  for (const r of await find(ctx, type, identifier)) {
    const ids = (r as { identifier?: { system?: string; value?: string }[] }).identifier;
    if (r.id && Array.isArray(ids) && ids.some(i => i?.system === system && i?.value === value))
      await ctx.server.resources.delete(type, r.id);
  }
}

/** The id in an entry.response.location of this type: "Patient/123/_history/1" or an absolute URL → "123". */
function idOf(location: unknown, type: string): string {
  const m =
    typeof location === "string" &&
    location.match(
      new RegExp(`(?:^|/)${type}/([A-Za-z0-9.-]{1,64})(?:/_history/[A-Za-z0-9.-]+)?/?$`),
    );
  if (!m)
    throw Error(
      `Expected a ${type} identity in entry.response.location, got ${JSON.stringify(location)}`,
    );
  return m[1];
}

export const suite = defineFns({ ...rest, find, clean }, { idOf });
