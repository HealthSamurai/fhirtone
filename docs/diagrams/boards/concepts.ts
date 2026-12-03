/** fhirtone concepts for the README: each spec or IG ships a suite of test cases; a run plays every suite against every server through TypeScript adapter classes; the results are a suite × server matrix. Hand-written SVG. */
export default async function (_ctx: Context, d: types.wireframer.Scope): Promise<string> {
    const box = (id: string, x: number, y: number, w: number, h: number, fill: string, stroke: string, title: string, line = "", opts: { dashed?: boolean; size?: number; mono?: boolean } = {}) => `
  <g data-widget-id="concept.${id}">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2"${opts.dashed ? ' stroke-dasharray="7 5"' : ""}/>
    <text x="${x + w / 2}" y="${y + (line ? h / 2 - 2 : h / 2 + 7)}" text-anchor="middle" class="${opts.mono ? "tm" : "t"}" style="font-size:${opts.size ?? 22}px">${title}</text>
    ${line ? `<text x="${x + w / 2}" y="${y + h / 2 + 20}" text-anchor="middle" class="s">${line}</text>` : ""}
  </g>`;
    // inheritance: children hang on a bus, one hollow-triangle arrow up to the parent
    const extendsTo = (parentX: number, parentBottom: number, busY: number, childXs: number[], childTop: number) => `
  <path class="i" d="M${Math.min(...childXs)},${busY} H${Math.max(...childXs)} ${childXs.map(x => `M${x},${busY} V${childTop}`).join(" ")} M${parentX},${busY} V${parentBottom + 14}"/>
  <polygon points="${parentX},${parentBottom} ${parentX - 9},${parentBottom + 15} ${parentX + 9},${parentBottom + 15}" fill="#fff" stroke="#0f62fe" stroke-width="2"/>`;

    // left: specs / IGs, each with its suite, each suite made of cases
    const igs: { id: string; ig: string; cases: string[]; yours?: boolean; outside?: boolean }[] = [
        { id: "fhir-r4", ig: "FHIR Core R4", cases: ["crud", "search", "transaction"], outside: true },
        { id: "sql-on-fhir", ig: "SQL on FHIR v2", cases: ["api", "engine"] },
        { id: "my-ig", ig: "your IG", cases: ["case", "case", "…"], yours: true },
    ];
    const igH = 170, igY = (i: number) => 20 + i * (igH + 24);
    const suiteMid = (i: number) => igY(i) + 36 + 59;
    // the last suite shows that a case is plain TypeScript
    const codeLines = [
        ["// cases/patient.ts", "#6f6f6f"],
        ["test: async ctx => {", "#161616"],
        ["  let r = await ctx.server.read(pt)", "#161616"],
        ["  ctx.match(r, { status: 200 }) }", "#161616"],
    ];
    const codeCase = (sy: number) => `
    <rect x="48" y="${sy + 40}" width="264" height="70" rx="6" fill="#fff" stroke="#24a148" stroke-width="1.5"/>
    ${codeLines.map(([t, c], k) => `<text x="58" y="${sy + 56 + k * 15}" class="c" style="font-size:11.5px;fill:${c};white-space:pre" xml:space="preserve">${t}</text>`).join("")}`;
    const igBlock = (g: typeof igs[number], i: number) => {
        const y = igY(i), sy = y + 36;
        const chipW = 82, gap = 8, chipX0 = 48;
        return `
  <g data-widget-id="concept.ig-${g.id}">${g.outside ? `
    <text x="36" y="${y + 24}" class="k">OUTSIDE ANY IG · OWN NPM PACKAGE</text>` : `
    <rect x="20" y="${y}" width="320" height="${igH}" rx="14" fill="#f4f4f4" stroke="#8d8d8d" stroke-width="1.5"${g.yours ? ' stroke-dasharray="7 5"' : ""}/>
    <text x="36" y="${y + 24}" class="k">INSIDE IG · ${g.ig.toUpperCase()}</text>`}
    <rect x="36" y="${sy}" width="288" height="118" rx="10" fill="#defbe6" stroke="#24a148" stroke-width="2"${g.yours ? ' stroke-dasharray="7 5"' : ""}/>
    <text x="52" y="${sy + 30}" class="s">suite</text>
    <text x="94" y="${sy + 30}" class="tm" style="font-size:20px">${g.id}</text>
    ${g.yours ? codeCase(sy) : `<text x="52" y="${sy + 58}" class="s">cases</text>
    ${(() => { let x = chipX0; return g.cases.map(c => { const w = Math.max(chipW * 0.7, c.length * 9 + 22); const out = `<rect x="${x}" y="${sy + 70}" width="${w}" height="32" rx="6" fill="#fff" stroke="#24a148" stroke-width="1.5"/>
    <text x="${x + w / 2}" y="${sy + 91}" text-anchor="middle" class="c">${c}</text>`; x += w + gap; return out; }).join(""); })()}`}
  </g>`;
    };

    // center: results matrix above the run
    // three columns: suites | run | results; below, one column per server: adapter → docker
    const servers = ["aidbox", "hapi", "candle"];
    const colW = 320, colL = [20, 420, 820], colX = colL.map(x => x + colW / 2);
    const cells = [["p", "p", "f"], ["p", "f", "p"], ["p", "p", "p"]];
    const runW = colW, runH = 100, runMid = suiteMid(1), runY = runMid - runH / 2, runX = colL[1];
    const rowL = 112, cw = 56, ch = 34, resW = colW, resH = 250;
    const mx = colL[2] + 20, my = runMid - resH / 2;
    const matrix = `
  <g data-widget-id="concept.results">
    <rect x="${mx - 20}" y="${my}" width="${resW}" height="${resH}" rx="14" fill="#fcf4d6" stroke="#b28600" stroke-width="2"/>
    <text x="${mx}" y="${my + 34}" class="t" style="font-size:22px">Results</text>
    <text x="${mx + 98}" y="${my + 34}" class="s">suite × server</text>
    ${servers.map((s, j) => `<text x="${mx + rowL + j * cw + cw / 2}" y="${my + 70}" text-anchor="middle" class="c">${s}</text>`).join("")}
    ${igs.map((g, i) => `<text x="${mx}" y="${my + 100 + i * (ch + 6)}" class="c">${g.id}</text>
    ${cells[i].map((v, j) => `<rect x="${mx + rowL + j * cw + 4}" y="${my + 79 + i * (ch + 6)}" width="${cw - 8}" height="${ch}" rx="5" fill="${v === "p" ? "#a7f0ba" : "#ffd7d9"}" stroke="${v === "p" ? "#24a148" : "#da1e28"}" stroke-width="1"/>
    <text x="${mx + rowL + j * cw + cw / 2}" y="${my + 101 + i * (ch + 6)}" text-anchor="middle" class="c" style="fill:${v === "p" ? "#0e6027" : "#a2191f"}">${v === "p" ? "✓" : "✗"}</text>`).join("")}`).join("")}
    <text x="${mx}" y="${my + 232}" class="s">each cell: cases + HTTP evidence</text>
  </g>`;

    // bottom band: base class, adapters, and each real server opened up as its docker setup
    const bandY = igY(2) + igH + 40;            // section label
    const baseY = bandY, baseH = 80;
    const busY = baseY + baseH + 34, adY = busY + 26, adH = 56;
    const dkY = adY + adH + 44, dkW = colW, dkH = 200;
    const inner = (id: string, cx: number, y: number, title: string, line: string) => `
    <rect x="${cx - 80}" y="${y}" width="160" height="56" rx="8" fill="#fff" stroke="#8d8d8d" stroke-width="1.5"/>
    <text x="${cx}" y="${y + 24}" text-anchor="middle" class="t" style="font-size:17px">${title}</text>
    <text x="${cx}" y="${y + 44}" text-anchor="middle" class="s">${line}</text>`;
    const docker: [string, string, string, string][] = [
        ["Aidbox", ":8080/fhir", "Postgres", "storage"],
        ["HAPI FHIR", ":8080/fhir", "Postgres", "storage"],
        ["Candle", ":5826/fhir/r4", "in memory", "storage"],
    ];
    const dockerBox = (i: number) => {
        const cx = colX[i], [a, al, b, bl] = docker[i];
        return `
  <g data-widget-id="concept.real-${servers[i]}">
    <rect x="${cx - dkW / 2}" y="${dkY}" width="${dkW}" height="${dkH}" rx="10" fill="#f4f4f4" stroke="#8d8d8d" stroke-width="2" stroke-dasharray="7 5"/>
    <text x="${cx - dkW / 2 + 12}" y="${dkY + 22}" class="k">DOCKER</text>
    ${inner(servers[i], cx, dkY + 34, a, al)}
    <path class="w" d="M${cx},${dkY + 90} V${dkY + 120}" marker-end="url(#ar)"/>
    ${inner(servers[i] + "-db", cx, dkY + 124, b, bl)}
  </g>`;
    };
    const H = dkY + dkH + 20;
    const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1160 ${H}" width="1160" height="${H}" font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif">
  <defs>
    <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#525252"/>
    </marker>
    <style>
      .t  { font-weight: 700; fill: #161616 }
      .tm { font-weight: 600; fill: #161616; font-family: ui-monospace, 'SF Mono', Menlo, monospace }
      .c  { font-size: 14px; fill: #161616; font-family: ui-monospace, 'SF Mono', Menlo, monospace }
      .s  { font-size: 14px; fill: #525252 }
      .k  { font-size: 13px; font-weight: 700; letter-spacing: .08em; fill: #6f6f6f }
      .w  { stroke: #525252; stroke-width: 2; fill: none }
      .i  { stroke: #0f62fe; stroke-width: 2; fill: none }
      .wl { font-size: 14px; fill: #525252 }
    </style>
  </defs>

  ${igs.map(igBlock).join("")}

  ${matrix}
  ${box("run", runX, runY, runW, runH, "#f6f2ff", "#8a3ffc", "Run", "every suite × every server", { size: 26 })}
  <path class="w" d="M${runX + runW},${runMid} H${mx - 24}" marker-end="url(#ar)"/>
  ${igs.map((_, i) => `<path class="w" d="M324,${suiteMid(i)} C${runX - 30},${suiteMid(i)} ${runX - 30},${runMid} ${runX - 4},${runMid}" marker-end="url(#ar)"/>`).join("")}

  <!-- adapters: TypeScript classes, one level; under each, its real server -->
  <text x="${colL[1] - 24}" y="${baseY + baseH / 2 + 5}" text-anchor="end" class="k" style="fill:#0f62fe">ADAPTERS · TYPESCRIPT CLASSES</text>
  <path class="w" d="M${colX[1]},${runY + runH} V${baseY - 4}" marker-end="url(#ar)"/>
  ${box("base", colL[1], baseY, colW, baseH, "#edf5ff", "#0f62fe", "FHIRServer.ts", "base adapter class", { mono: true, size: 21 })}
  ${extendsTo(colX[1], baseY + baseH, busY, colX, adY)}
  ${servers.map((id, i) => box("srv-" + id, colX[i] - 80, adY, 160, adH, "#fff", "#0f62fe", id + ".ts", "", { mono: true, size: 17 })).join("")}
  ${servers.map((_, i) => `<path class="w" d="M${colX[i]},${adY + adH} V${dkY - 4}" marker-end="url(#ar)"/>
  <text x="${colX[i] + 10}" y="${adY + adH + 26}" class="wl">HTTP</text>${dockerBox(i)}`).join("")}
</svg>`;
    return d.board({ title: "fhirtone — concepts (README)", body: `<div style="padding:16px;background:#fff">${svg}</div>` });
}
