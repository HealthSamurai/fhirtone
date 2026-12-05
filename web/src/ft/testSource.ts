import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import ts from "typescript";

/**
 * Source of one test: the property, method or test(...) call that starts on its line in the case file, dedented.
 * @param opts.suite Suite id.
 * @param opts.file Test file, relative to the suite folder.
 * @param opts.line 1-based line of the test in the file.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; file: string; line?: number }): Promise<{ code: string; from: number } | null> {
    const dir = await ctx.fns.ft.suiteDir({ suite: opts.suite });
    if (!dir || !opts.line || normalize(opts.file).startsWith("..")) return null;
    let text: string;
    try { text = readFileSync(join(dir, opts.file), "utf8"); } catch { return null; }
    const sf = ts.createSourceFile(opts.file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const target = opts.line - 1;
    const lineOf = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line;
    let best: ts.Node | undefined;
    const visit = (n: ts.Node) => {
        const start = lineOf(n.getStart(sf));
        if (start === target && (ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n) || ts.isExpressionStatement(n) || ts.isCallExpression(n))
            && (!best || n.getWidth(sf) > best.getWidth(sf))) best = n;
        if (start <= target && lineOf(n.getEnd()) >= target) ts.forEachChild(n, visit);
    };
    visit(sf);
    if (!best) return null;
    const lines = text.slice(sf.getPositionOfLineAndCharacter(target, 0), best.getEnd()).replace(/,\s*$/, "").split("\n");
    const indent = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^\s*/)![0].length));
    return { code: lines.map(l => l.slice(indent)).join("\n"), from: opts.line };
}
