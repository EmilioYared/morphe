import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";
import { wgslTurbopackRule } from "@vgpu/wgsl/next";

/**
 * `next dev` builds into `.next`; a production build (`npm run app`) into `.next-prod`, so the
 * two never write each other's files and both can run at once. `KE_DIST_DIR` overrides either,
 * for a measurement beside them.
 */
export default function config(phase) {
  /** @type {import('next').NextConfig} */
  return {
    // The lib is plain TypeScript shared with `scripts/`, which Node runs
    // directly by stripping types -- so the imports carry `.ts` extensions.
    typescript: { ignoreBuildErrors: false },
    devIndicators: false,
    distDir: process.env.KE_DIST_DIR || (phase === PHASE_DEVELOPMENT_SERVER ? ".next" : ".next-prod"),
    // Shaders (`.wgsl`) are prepared for vgpu at build time, under Turbopack and under webpack;
    // unminified, since minifying dropped a vertex input the prism meshes supply.
    // A change's copy served for preview (lib/change.ts `startPreview`) borrows node_modules from
    // the checkout beside it; Turbopack takes that only when its root holds both.
    turbopack: { rules: { "*.wgsl": wgslTurbopackRule() }, ...(process.env.KE_TURBO_ROOT ? { root: process.env.KE_TURBO_ROOT } : {}) },
    webpack(config) {
      config.module ??= {};
      config.module.rules ??= [];
      config.module.rules.push({ test: /\.wgsl$/, loader: "@vgpu/wgsl/loader-webpack" });
      return config;
    },
  };
}
