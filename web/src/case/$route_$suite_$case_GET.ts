/** GET /case/:suite/:case?open=<test id> — the old case page: 302 to the home page with the suite and the case open (and the test, if any). */
export default async function (_ctx: Context, session: Session | null, opts: { params: { suite: string; case: string } }) {
    const test = session?.url?.searchParams.get("open");
    const to = `/?open=${encodeURIComponent(opts.params.suite)}&cases=${encodeURIComponent(opts.params.case)}${test ? "&test=" + encodeURIComponent(test) : ""}`;
    return new Response(null, { status: 302, headers: { location: to } });
}
