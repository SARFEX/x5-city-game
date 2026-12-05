import { defineConfig } from "vite";
import { mapWorkbench } from "./tools/map-workbench/server.ts";

export default defineConfig({
  plugins: [mapWorkbench()],
  server: {
    watch: {
      ignored: ["**/art/map-overrides/**", "**/.city-map-work/**"],
    },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/art/map-overrides/**",
        "**/.city-map-work/**",
      ],
    },
  },
});
