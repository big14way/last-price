// Copies Zama's relayer SDK (one script and two WASM files) into public/, so the site serves it itself.
// Serving it from our own origin keeps the page cross-origin isolated, which lets encryption use threads.
import { cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const bundle = join(dirname(require.resolve("@zama-fhe/relayer-sdk/package.json")), "bundle");
mkdirSync("public", { recursive: true });
cpSync(join(bundle, "relayer-sdk-js.umd.cjs"), "public/relayer-sdk.js");
for (const f of ["tfhe_bg.wasm", "kms_lib_bg.wasm", "workerHelpers.js"]) cpSync(join(bundle, f), join("public", f));
console.log("copied Zama relayer SDK into public/");
