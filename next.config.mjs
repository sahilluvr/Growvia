/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Docker/Cloud Run build: self-contained server (node server.js). Vercel builds don't set this.
  ...(process.env.BUILD_STANDALONE ? { output: "standalone" } : {}),
  poweredByHeader: false,
  experimental: {
    // Prefetched app pages open instantly; keep them fresh (new leads etc.) by refetching after 30s.
    staleTimes: { dynamic: 0, static: 30 },
    // Fonts for the social image generator (read from disk at runtime).
    outputFileTracingIncludes: {
      "/**": ["./src/lib/social/fonts/*.ttf"],
      // ffmpeg ships only with the video converter function (keeps every other function small).
      "/api/media/standardize": ["./node_modules/@ffmpeg-installer/ffmpeg/**", "./node_modules/@ffmpeg-installer/linux-x64/**"],
    },
    serverComponentsExternalPackages: ["@ffmpeg-installer/ffmpeg"],
  },
  async redirects() {
    // Old address → new domain (pages only). /api stays on both so webhooks, form posts, tracking pixels and
    // OAuth callbacks registered on the old address keep working during the switch.
    const site = (process.env.SITE_URL || "").trim().replace(/\/$/, "");
    const target = site && !/^https?:\/\//.test(site) ? `https://${site}` : site;
    const old = (process.env.OLD_HOSTS || "growvia-three.vercel.app").split(",").map((h) => h.trim()).filter(Boolean);
    // Language-style guesses (e.g. /EN found by Google from an outside link) → the English homepage, not a 404.
    const lang = ["/en", "/EN", "/En", "/en-us", "/en-US", "/EN-US", "/en-gb", "/en-GB", "/en-in", "/en-IN"].flatMap((l) => [
      { source: l, destination: "/", permanent: true },
      { source: `${l}/:path*`, destination: "/:path*", permanent: true },
    ]);
    // www.usegrowvia.com → usegrowvia.com (one address for Google; Cloud Run serves both hosts).
    let www = [];
    try {
      const h = target ? new URL(target).hostname : "";
      if (h && !h.startsWith("www.")) www = [{ source: "/:path*", has: [{ type: "host", value: `www.${h}` }], destination: `${target}/:path*`, permanent: true }];
    } catch { /* bad SITE_URL */ }
    // Blog posts link to /pricing — the plans live on the home page.
    const pages = [{ source: "/pricing", destination: "/#pricing", permanent: true }];
    if (!target || old.some((h) => target.includes(h))) return [...www, ...pages, ...lang];
    return [...www, ...pages, ...lang, ...old.map((host) => ({ source: "/:path((?!api/).*)", has: [{ type: "host", value: host }], destination: `${target}/:path`, permanent: true }))];
  },
  async headers() {
    // Security headers (v083). Every page: HTTPS-only (HSTS), no MIME sniffing, a referrer policy, unused browser
    // features switched off, and a Content Security Policy that limits where scripts, frames and forms can go.
    // Script hosts: Cloudflare Turnstile (sign-up check), Razorpay checkout, Facebook SDK (WhatsApp sign-up).
    // 'unsafe-inline' stays because Next.js adds small inline scripts; the policy still blocks scripts from
    // any other site, plugins (<object>), <base> hijacking and http:// loads.
    const csp = (frame) => [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://checkout.razorpay.com https://*.razorpay.com https://connect.facebook.net",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "media-src 'self' data: blob: https:",
      "connect-src 'self' https: wss:",
      "frame-src 'self' https:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self' https:",
      ...(frame ? [`frame-ancestors ${frame}`] : []),
      "upgrade-insecure-requests",
    ].join("; ");
    const base = [
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
    ];
    // The app and sign-in pages can never be framed (clickjacking). Form embeds (/embed, /f) and booking pages
    // (/book) must load inside customers' websites, so they set no frame-ancestors. Everything else: same site only.
    const locked = ["/app/:path*", "/login", "/signup", "/forgot", "/reset", "/onboarding/:path*", "/invite/:path*", "/admin/:path*"]; // ":path*" also matches the bare path (/app)
    const embeddable = ["/embed/:path*", "/f/:path*", "/book/:path*"];
    return [
      { source: "/:path*", headers: base },
      // Pages that are neither locked nor embeddable (one rule each, so headers never clash).
      { source: "/((?!app$|app/|login$|signup$|forgot$|reset$|onboarding$|onboarding/|invite/|admin$|admin/|embed/|f/|book/|api/).*)", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }, { key: "Content-Security-Policy", value: csp("'self'") }] },
      ...locked.map((source) => ({ source, headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: csp("'none'") }] })),
      ...embeddable.map((source) => ({ source, headers: [{ key: "Content-Security-Policy", value: csp(null) }] })),
    ];
  },
};
export default nextConfig;
