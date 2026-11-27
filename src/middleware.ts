import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

export default withAuth(
  function middleware(req) {
    // Em rotas de API, responde 401 em JSON em vez de redirecionar para /login.
    if (req.nextUrl.pathname.startsWith("/api") && !req.nextauth.token) {
      return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    }
    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ req, token }) => (req.nextUrl.pathname.startsWith("/api") ? true : !!token),
    },
    pages: { signIn: "/login" },
  },
);

// /api/auth (NextAuth) e /api/cron (protegida por CRON_SECRET) ficam de fora.
export const config = {
  matcher: ["/dashboard/:path*", "/api/((?!auth|cron).*)"],
};
