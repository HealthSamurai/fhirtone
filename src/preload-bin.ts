// Preload for the compiled binary: resolve "fhirtone" to the bundled SDK, then the normal preload.
import { registerSdk } from "./sdk-module";
registerSdk();
await import("./preload");
