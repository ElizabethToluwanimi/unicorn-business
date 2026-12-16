import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every signed-in page shows live financial records, so nothing is cached between requests.
  cacheComponents: false,
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  serverExternalPackages: ["exceljs", "@react-pdf/renderer"],
  outputFileTracingIncludes: { "/api/**": ["./src/assets/*.ttf"] },
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  async headers() {
    const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const dev = process.env.NODE_ENV !== "production";
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' blob: data: ${supabase}`,
      "font-src 'self' data:",
      `connect-src 'self' ${supabase}${dev ? " ws:" : ""}`,
      "frame-src 'self' blob:",
      "object-src 'self' blob:",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ];
  },
};
export default nextConfig;
