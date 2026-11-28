import { context, build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const isWatch = process.argv.includes("--watch");
const configuredOrigin = process.env.CINEROOM_APP_ORIGIN;
const publicOrigin = configuredOrigin ? new URL(configuredOrigin).origin : null;
if (publicOrigin && !publicOrigin.startsWith("https://")) {
  throw new Error("CINEROOM_APP_ORIGIN must be an HTTPS origin");
}
mkdirSync("dist", { recursive: true });
cpSync("public", "dist", { recursive: true });
if (publicOrigin) {
  const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
  const match = `${publicOrigin}/*`;
  manifest.host_permissions.push(match);
  manifest.content_scripts[0].matches.push(match);
  writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
}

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
  define: { CINEROOM_PUBLIC_ORIGIN: JSON.stringify(publicOrigin) },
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
