import { build } from "vite";
import { resolve } from "node:path";
const outDir = resolve(process.argv[2] ?? "dist-phone");
if (
  ![
    resolve("dist-phone"),
    resolve("../vox-android/app/build/generated/blueprintAssets"),
  ].includes(outDir)
)
  throw Error("Expected the phone build output directory");
await build({
  root: resolve("phone"),
  base: "./",
  configFile: resolve("vite.config.ts"),
  build: {
    outDir,
    emptyOutDir: true,
    target: "chrome110",
    assetsInlineLimit: 0,
  },
});
