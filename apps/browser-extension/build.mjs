import { context, build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const isWatch = process.argv.includes("--watch");
const configuredOrigins = process.env.CINEROOM_APP_ORIGINS ?? process.env.CINEROOM_APP_ORIGIN ?? "";
const publicOrigins = [...new Set([
  "https://cineroom-uttam.vercel.app",
  "https://cineroom-api.uttamchaudhary020.workers.dev",
  ...configuredOrigins.split(",").map((value) => value.trim()).filter(Boolean).map((value) => new URL(value).origin),
])];
if (publicOrigins.some((origin) => !origin.startsWith("https://"))) {
  throw new Error("CineRoom app origins must use HTTPS");
}
mkdirSync("dist", { recursive: true });
cpSync("public", "dist", { recursive: true });
const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
const matches = publicOrigins.map((origin) => `${origin}/*`);
manifest.host_permissions.push(...matches);
manifest.content_scripts[0].matches.push(...matches);
writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2) + "\n");

const buildOptions = {
  entryPoints: {
    background: "src/background/serviceWorker.ts",
    "cineroom-bridge": "src/bridge/cineroomBridge.ts",
    "player-content": "src/content/playerContent.ts",
    popup: "src/permissions/popup.ts",
  },
  bundle: true,
  outdir: "dist",
  format: "esm",
  target: "chrome120",
  define: { CINEROOM_PUBLIC_ORIGINS: JSON.stringify(publicOrigins) },
  sourcemap: true,
};

if (isWatch) {
  const ctx = await context(buildOptions);
  await ctx.watch();
  console.log("[extension] watching for changes...");
} else {
  await build(buildOptions);
  console.log("[extension] built to dist/");
}
