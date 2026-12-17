/** GET /case/:suite/:case/test?id=<test id> — the old test fragment of the case page: 302 to the home page with the test open. */
export default async function (_ctx: Context, session: Session | null, opts: { params: { suite: string; case: string } }) {
    const test = session?.url?.searchParams.get("id");
    const to = `/?open=${encodeURIComponent(opts.params.suite)}&cases=${encodeURIComponent(opts.params.case)}${test ? "&test=" + encodeURIComponent(test) : ""}`;
    return new Response(null, { status: 302, headers: { location: to } });
}
