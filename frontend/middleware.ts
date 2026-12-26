import { NextRequest, NextResponse } from "next/server";

const PRIVATE_ROUTES = ["/dashboard", "/plan", "/interview", "/chat"];

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (!PRIVATE_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    return NextResponse.next();
  }

  if (request.cookies.has("pm_token")) {
    return NextResponse.next();
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/dashboard/:path*", "/plan/:path*", "/interview/:path*", "/chat/:path*"],
};
