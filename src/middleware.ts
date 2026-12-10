import { publicOrigin } from "@/lib/server/origin";
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

import { SUPABASE_URL as URL_, SUPABASE_KEY as KEY, setupMissing } from "@/lib/config";

const PROTECTED = ["/app", "/onboarding"];
const AUTH_PAGES = ["/login", "/signup"];

export async function middleware(req: NextRequest) {
  const p0 = req.nextUrl.pathname;
  if (setupMissing && (PROTECTED.some((x) => p0 === x || p0.startsWith(x + "/")) || ["/login", "/signup", "/forgot", "/reset"].includes(p0))) {
    return NextResponse.redirect(new URL("/setup", publicOrigin(req)));
  }
  // Tell pages which address was asked for (used to come back after fixing the project cookie).
  req.headers.set("x-gv-path", `${req.nextUrl.pathname}${req.nextUrl.search}`.slice(0, 500));
  let res = NextResponse.next({ request: req });
  let signedIn = false;

  if (URL_ && KEY) {
    const sb = createServerClient(URL_, KEY, {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(list: { name: string; value: string; options: CookieOptions }[]) {
          list.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    });
    // Reads the session from the cookie (no network call) and refreshes it only when it has expired.
    // This only decides where to send the visitor — every page and action re-verifies the user on the
    // server, and the database enforces row-level security.
    try {
      const { data } = await sb.auth.getSession();
      signedIn = Boolean(data.session);
    } catch {
      signedIn = false; // Supabase unreachable — treat as signed out rather than crashing every page.
    }
  }

  const p = req.nextUrl.pathname;
  const redirectTo = (to: string) => {
    const r = NextResponse.redirect(new URL(to, publicOrigin(req)));
    res.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };

  // Scale and Agency are no longer sold to new customers (v087): old pricing links go to the agency contact form.
  const askedPlan = req.nextUrl.searchParams.get("plan") ?? "";
  if ((p === "/signup" || p === "/login") && (askedPlan === "scale" || askedPlan === "agency")) return redirectTo("/contact?topic=agency");

  if (!signedIn && PROTECTED.some((x) => p === x || p.startsWith(x + "/"))) {
    return redirectTo(`/login?next=${encodeURIComponent(p + (req.nextUrl.search.length < 300 ? req.nextUrl.search : ""))}`);
  }
  if (signedIn && AUTH_PAGES.includes(p)) {
    // Already signed in: go where the link wanted (e.g. an invitation), not always the dashboard.
    const next = req.nextUrl.searchParams.get("next") ?? "";
    // Typed a website on the home page while signed in: analyse it without asking again.
    const site = req.nextUrl.searchParams.get("website") ?? "";
    if (site && !next) return redirectTo(`/app/start?website=${encodeURIComponent(site.slice(0, 200))}`);
    // Picked a plan on the pricing page while already signed in: straight to checkout.
    const plan = req.nextUrl.searchParams.get("plan") ?? "";
    if (["pro", "growth", "sentinel"].includes(plan)) return redirectTo(`/app/billing?plan=${plan}&interval=${req.nextUrl.searchParams.get("interval") === "year" ? "year" : "month"}#upgrade`);
    return redirectTo(next.startsWith("/") && !next.startsWith("//") ? next : "/app");
  }
  return res;
}

export const config = {
  // Only routes that depend on sign-in state. The landing page and public lead forms skip middleware
  // entirely, so they are served straight from Vercel's CDN.
  matcher: ["/app/:path*", "/onboarding", "/login", "/signup", "/forgot", "/reset"],
};
