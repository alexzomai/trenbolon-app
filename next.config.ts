import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Emits .next/standalone with a minimal server.js, which is what the
  // Dockerfile copies into the runtime stage.
  output: "standalone",
  // Extra hosts allowed to load dev resources and hot reload, e.g. when the
  // dev server is shared through a tunnel. Comma-separated, set in .env.local.
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
}

export default nextConfig
