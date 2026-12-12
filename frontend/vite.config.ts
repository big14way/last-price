import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Runs api/faucet.ts inside the dev server, the way Vercel runs it in production. */
function devApi(): Plugin {
  return {
    name: "dev-api",
    configureServer(server) {
      server.middlewares.use("/api/faucet", async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const raw = Buffer.concat(chunks).toString();
        const mod = await server.ssrLoadModule("/api/faucet.ts");
        const shim = {
          status(code: number) {
            res.statusCode = code;
            return shim;
          },
          json(body: unknown) {
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify(body));
          },
        };
        await mod.default({ method: req.method, headers: req.headers, body: raw }, shim);
      });
    },
  };
}

// Cross-origin isolation lets the FHE library encrypt on several threads.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    plugins: [react(), devApi()],
    server: { port: 5183, headers: isolation },
    preview: { port: 5183, headers: isolation },
    build: { target: "es2022" },
  };
});
