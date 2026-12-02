// Minimal reader for bun test's JUnit XML: nested <testsuite> = file / describe, <testcase> = test.
export interface JCase { file: string; path: string[]; title: string; line?: number; ms: number; status: "pass" | "fail" | "skip"; message?: string }

const unesc = (s: string) => s.replace(/&#10;/g, "\n").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (tag: string, name: string) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? unesc(m[1]) : undefined; };

export function parseJUnit(xml: string, rootDir = ""): JCase[] {
  const out: JCase[] = [];
  const stack: string[] = [];            // testsuite names; [0] = file
  let cur: JCase | null = null;
  const re = /<(\/?)(testsuites|testsuite|testcase|failure|error|skipped)\b([^>]*?)(\/?)>|<\/(failure|error)>/g;
  let m: RegExpExecArray | null;
  let failStart = -1;
  while ((m = re.exec(xml))) {
    const [, close, tag, attrs, selfClose] = m;
    if (m[5]) { if (cur && failStart >= 0) cur.message = unesc(xml.slice(failStart, m.index)).trim() || cur.message; failStart = -1; continue; }
    if (close && (tag === "failure" || tag === "error")) { if (cur && failStart >= 0) cur.message = unesc(xml.slice(failStart, m.index)).trim() || cur.message; failStart = -1; continue; }
    if (tag === "testsuite") { if (close) stack.pop(); else if (!selfClose) stack.push(attr(attrs, "name") ?? ""); continue; }
    if (tag === "testcase") {
      if (close) { if (cur) out.push(cur); cur = null; continue; }
      const file = (attr(attrs, "file") ?? stack[0] ?? "").replace(rootDir ? rootDir.replace(/\/?$/, "/") : "", "");
      const c: JCase = { file, path: stack.slice(1), title: attr(attrs, "name") ?? "", line: Number(attr(attrs, "line")) || undefined, ms: Math.round(Number(attr(attrs, "time") ?? 0) * 1000), status: "pass" };
      if (selfClose) out.push(c); else cur = c;
      continue;
    }
    if (!cur) continue;
    if (tag === "skipped") cur.status = "skip";
    if (tag === "failure" || tag === "error") {
      cur.status = "fail";
      cur.message = attr(attrs, "message");
      if (!selfClose) failStart = m.index + m[0].length;
    }
  }
  return out;
}

/** Requirement anchors in a title: "[exp-6]" (a requirement id) or "[3.1.0.8]" (a section number of the spec page). */
export const anchorsOf = (title: string) => [...title.matchAll(/\[([a-z][\w.-]*-[\w.-]+|\d+(?:\.\d+)+)\]/gi)].map(m => m[1]);
