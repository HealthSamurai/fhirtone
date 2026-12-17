/** GET /cell/:suite/:server — the old cell page: 302 to the home page with the suite open. */
export default async function (_ctx: Context, _session: Session | null, opts: { params: { suite: string; server: string } }) {
    return new Response(null, { status: 302, headers: { location: `/?open=${encodeURIComponent(opts.params.suite)}` } });
}
