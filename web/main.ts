#!/usr/bin/env bun
// fhirtone web UI: a hyper-procs app (one function per file under web/src, htmx + Tailwind).
//   bun web/main.ts                      → http://127.0.0.1:4791
//   FHIRTONE_WEB_PORT=4800 FHIRTONE_CONFIG=path/to/fhirtone.config.ts HYPER_PROCS=~/hyper-procs bun web/main.ts
// It only reads the store configured in fhirtone.config.ts; runs are written by `fhirtone run`.
import { homedir } from "node:os";
import { resolve } from "node:path";

process.env.USER_PLUGINS = "";                       // this app mounts no machine-wide plugins
process.env.PORT = process.env.FHIRTONE_WEB_PORT ?? "4791";
process.env.HYPER_HTTP_HOST ??= "127.0.0.1";
process.env.FHIRTONE_CONFIG ??= resolve(import.meta.dir, "../fhirtone.config.ts");
const procs = (process.env.HYPER_PROCS ?? "~/hyper-procs").replace(/^~/, homedir());
const { boot } = await import(resolve(procs, "src/$main.ts"));
await boot({ root: import.meta.dir });
