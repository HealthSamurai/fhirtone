/** fhirtone pieces: entry points, sources, runner, frameworks, servers, store and reporters, and how a run flows through them. */
export default async function (ctx: Context, d: types.wireframer.Scope): Promise<string> {
    const g = ctx.fns.diagramer.draw;
    const F = 13;
    type Tone = types.diagramer.draw.Piece["tone"];
    type P = types.diagramer.draw.Piece;
    const card = (label: string, note: string | undefined, tone: Tone, w: number, id: string) =>
        g.chip({ label, note, tone, font: F, outline: true, blackText: true, w, h: note ? 7 : 5, id });
    const frame = (title: string, tone: Tone, body: P, id: string) =>
        g.box({ title, tone, body, font: 13, pad: 3, titleAbove: true, blackText: true, borderless: true, id });
    const W = 30;

    // ── entry points
    const cli = card("CLI", "fhirtone run <suite…> --server …", "neutral", W, "cli");
    const uiRun = card("UI", "localhost:4790 · Run button", "neutral", W, "uiRun");
    const entry = frame("Start a run", "neutral", g.col({ items: [cli, uiRun], gap: 2 }), "entry");

    // ── sources
    const cfg = card("fhirtone.config.ts", "sources: [\".\", git URL…]", "green", W, "cfg");
    const suites = card("suites/<id>/suite.ts", "tests · fixtures · data", "green", W, "suites");
    const servers = card("servers/<id>/server.ts", "class extends FHIRServer", "green", W, "servers");
    const src = frame("Sources · sources.ts", "green", g.col({ items: [cfg, suites, servers], gap: 2 }), "src");

    // ── runner
    const disc = card("discover", "suites × servers → cells", "purple", W, "disc");
    const caps = card("caps", "CapabilityStatement → features", "purple", W, "caps");
    const fw = card("framework", "native · bun (legacy)", "purple", W, "fw");
    const runner = frame("Runner · run.ts", "purple", g.col({ items: [disc, caps, fw], gap: 2 }), "runner");

    // ── servers under test
    const fhir = g.drum({ label: "FHIR servers", note: "Aidbox · HAPI · Candle · MS · Medplum", tone: "blue", font: F, outline: true, blackText: true, w: W, id: "fhir" });

    // ── results
    const store = card("Store", "files · sqlite · postgres", "yellow", W, "store");
    const events = card("events.ndjson", "live progress", "yellow", W, "events");
    const results = frame("Results", "yellow", g.col({ items: [events, store], gap: 2 }), "results");

    // ── reporters
    const ui = card("UI", "matrix · test · every HTTP call", "red", W, "ui");
    const html = card("matrix.html", "static report", "red", W, "html");
    const reps = frame("Reporters", "red", g.col({ items: [ui, html], gap: 2 }), "reps");

    const top = g.row({ items: [entry, runner, fhir], gap: 14, align: "start" });
    const bottom = g.row({ items: [src, results, reps], gap: 14, align: "start" });
    const L = g.layout({
        root: g.col({ items: [top, bottom], gap: 10 }),
        hints: [g.under({ piece: results, anchor: runner }), g.under({ piece: src, anchor: entry }), g.under({ piece: reps, anchor: fhir })],
    });

    const wires = [
        g.link({ layout: L, from: { piece: entry, side: "e" }, to: { piece: disc, side: "w" }, label: "start" }),
        g.link({ layout: L, from: { piece: src, side: "e" }, to: { piece: fw, side: "w" }, label: "load" }),
        g.link({ layout: L, from: { piece: runner, side: "e" }, to: { piece: fhir, side: "w" }, label: "metadata · test(ctx)" }),
        g.link({ layout: L, from: { piece: runner, side: "s" }, to: { piece: results, side: "n" }, label: "cells · results" }),
        g.link({ layout: L, from: { piece: results, side: "e" }, to: { piece: reps, side: "w" }, label: "read" }),
    ];

    const problems = g.check({ layout: L, wires });
    const note = problems.length ? `<pre style="color:#da1e28;font-size:12px;white-space:pre-wrap">${problems.map(p => "• " + p).join("\n").replace(/</g, "&lt;")}</pre>` : "";
    return d.board({ title: "fhirtone — pieces of a run", body: g.render({ sheet: d.id, layout: L, wires, theme: "samurai" }) + note });
}
