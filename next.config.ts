import type { NextConfig } from "next";

/* ============================================================
   Dual-target build configuration
   ------------------------------------------------------------
   • Default  → output: "standalone"  (Node server build, used by
     `bun run build` + `bun run start` for server hosting / sandbox).
   • NEXT_STATIC_EXPORT=1 → output: "export"  (pure static site in
     ./out, used by `bun run build:static` for GitHub Pages, which
     can ONLY serve static files).

   NEXT_PUBLIC_BASE_PATH (optional, inlined at build time):
     • Custom domain at the root (e.g. https://www.myfund.com) → leave unset.
     • Project page URL (https://<user>.github.io/<repo>/) → set it to
       "/<repo>" (repo Variables in GitHub → Settings → Secrets and
       variables → Actions → Variables).
   ============================================================ */

const isStaticExport = process.env.NEXT_STATIC_EXPORT === "1";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.trim();

const nextConfig: NextConfig = {
  output: isStaticExport ? "export" : "standalone",
  // Directory-style output (`/finance/index.html`) so GitHub Pages
  // resolves every route without server-side rewrites.
  trailingSlash: true,
  // Static hosting has no image optimizer server.
  images: { unoptimized: true },
  ...(basePath ? { basePath } : {}),
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
