import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Todas las páginas internas dependen de la sesión y del espacio activo: se
  // renderizan en cada solicitud y no se cachean entre usuarios ni espacios.
  cacheComponents: false,
  partialPrefetching: false,
  poweredByHeader: false,
  experimental: {
    // Fotos del directorio: hasta 5 MB más el sobrecosto del formulario multipart.
    serverActions: { bodySizeLimit: "6mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
