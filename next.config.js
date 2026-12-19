/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,

  // Dev only. Next normally keeps just the last 5 pages compiled and drops a page unused for 60 s, so going back to it
  // shows "Compiling..." again. Keep every compiled page for the session instead (scripts/dev.mjs compiles them all).
  onDemandEntries: { maxInactiveAge: 8 * 60 * 60 * 1000, pagesBufferLength: 200 },

  webpack(config) {
    // jsPDF lazy-loads html2canvas, canvg (which pulls in core-js) and DOMPurify only for doc.html() and SVG drawing.
    // The app's PDFs (reports, production confirmations) use neither, so skip compiling those packages:
    // hundreds of modules fewer on every page that can make a PDF, in dev and in the production build.
    config.resolve.alias = { ...config.resolve.alias, html2canvas: false, canvg: false, dompurify: false };
    return config;
  },

  // Security headers at the edge, in addition to backend helmet()
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
