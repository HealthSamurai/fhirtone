// `import … from "fhirtone"` resolves to this process's SDK — for the compiled binary, which has no node_modules.
import * as sdk from "./sdk";

export function registerSdk() {
  Bun.plugin({ name: "fhirtone-sdk", setup(b) { b.module("fhirtone", () => ({ exports: { ...sdk }, loader: "object" })); } });
}
