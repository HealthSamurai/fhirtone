/** fhirtone core idea: a suite (data) and a server (class) meet in the runner; each test gets one ctx; results form a tests × servers matrix. */
export default async function (ctx: Context, d: types.wireframer.Scope): Promise<string> {
    const g = ctx.fns.diagramer.draw;
    const F = 14;
    type Tone = types.diagramer.draw.Piece["tone"];
    type P = types.diagramer.draw.Piece;
    const card = (label: string, note: string | undefined, tone: Tone, w: number, id: string) =>
        g.chip({ label, note, tone, font: F, outline: true, blackText: true, w, h: note ? 7 : 5, id });
    const frame = (title: string, tone: Tone, body: P, id: string) =>
        g.box({ title, tone, body, font: 13, pad: 3, titleAbove: true, blackText: true, borderless: true, id });

    // ── suite: plain data, written by the suite author
    const tests = card("cases/<id>.ts", "id → { title, features, test(ctx) }", "green", 34, "tests");
    const fixtures = card("fixtures", "data loaded into the server", "green", 34, "fixtures");
    const data = card("data", "plain values, never sent", "green", 34, "data");
    const suite = frame("Suite · package.json", "green", g.col({ items: [tests, fixtures, data], gap: 2 }), "suite");

    // ── runner: the only place they meet
    const ctxCard = card("ctx", "server · match · fixtures · data", "purple", 34, "ctx");
    const step = card("for each test", "features → fixtures → test(ctx)", "neutral", 34, "step");
    const runner = frame("Runner", "purple", g.col({ items: [ctxCard, step], gap: 2 }), "runner");

    // ── server: a class, written by the server author
    const cls = card("class extends FHIRServer", "start · fetch (URL, auth)", "blue", 34, "class");
    const fhir = g.drum({ label: "FHIR server", note: "Aidbox · HAPI · …", tone: "blue", font: F, outline: true, blackText: true, w: 34, id: "fhir" });
    const server = frame("Server · server.ts", "blue", g.col({ items: [cls, fhir], gap: g.gap({ label: "HTTP" }) }), "server");

    // ── result
    const matrix = card("Matrix: suites × servers", "pass · fail · unsupported · error + every HTTP call", "yellow", 60, "matrix");

    const top = g.row({ items: [suite, runner, server], gap: g.gap({ label: "ctx.server" }), align: "start" });
    const L = g.layout({ root: g.col({ items: [top, matrix], gap: g.gap({ label: "results" }) }), hints: [g.under({ piece: matrix, anchor: runner })] });

    const wires = [
        g.link({ layout: L, from: tests, to: { piece: step, side: "w" }, label: "reads" }),
        g.link({ layout: L, from: { piece: ctxCard, side: "e" }, to: { piece: cls, side: "w" }, label: "ctx.server" }),
        g.link({ layout: L, from: cls, to: fhir, label: "HTTP" }),
        g.link({ layout: L, from: runner, to: matrix, label: "results" }),
    ];

    const problems = g.check({ layout: L, wires });
    const note = problems.length ? `<pre style="color:#da1e28;font-size:12px;white-space:pre-wrap">${problems.map(p => "• " + p).join("\n").replace(/</g, "&lt;")}</pre>` : "";
    return d.board({ title: "fhirtone — core idea", body: g.render({ sheet: d.id, layout: L, wires, theme: "samurai" }) + note });
}
