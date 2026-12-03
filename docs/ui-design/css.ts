// Builds the procs UI kit stylesheet (Tailwind v4 + hyper-procs app.css) for this design and prints it to stdout.
// Run by Wireframer with cwd = ~/hyper-procs and `--source <design folder>` appended.
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const source = process.argv[process.argv.indexOf("--source") + 1];
const procs = process.cwd();
const dir = join(procs, ".runtime-tw");
Bun.spawnSync(["mkdir", "-p", dir]);
const input = join(dir, "fhirtone-design.in.css");
const output = join(mkdtempSync(join(tmpdir(), "fhirtone-css-")), "out.css");
writeFileSync(input, `@import "tailwindcss";\n@plugin "@tailwindcss/typography";\n@source ${JSON.stringify(join(procs, "src/procs/ui"))};\n@source ${JSON.stringify(source)};\n@import ${JSON.stringify(join(procs, "src/procs/styles/$style_app.css"))};\n`);
const p = Bun.spawnSync(["bunx", "--bun", "@tailwindcss/cli", "-i", input, "-o", output, "--minify"], { cwd: procs, stderr: "pipe" });
if (p.exitCode !== 0) { process.stderr.write(p.stderr); process.exit(1); }
process.stdout.write(readFileSync(output, "utf8"));
