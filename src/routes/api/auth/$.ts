import { createFileRoute } from "@tanstack/react-router";

const noStore = { "cache-control": "private, no-store" };
const present = (key: string) => Boolean(process.env[key]?.trim());

/** Mount the existing Better Auth handler only when explicitly enabled.
 * A database-backed deployment must never silently use preview credentials or
 * a process-local signing secret, because persisted sessions would break.
 */
async function handleAuthRequest(request: Request): Promise<Response> {
  if (process.env.VITE_AUTH_ENABLED?.trim() !== "true") {
    return new Response(null, { status: 404, headers: noStore });
  }
  if (present("DATABASE_URL") &&
      (!present("BETTER_AUTH_URL") || (process.env.BETTER_AUTH_SECRET?.trim().length ?? 0) < 32 ||
       !present("GROK_AUTH_CLIENT_ID") || !present("GROK_AUTH_CLIENT_SECRET"))) {
    return Response.json({ error: "AUTH_CONFIGURATION_REQUIRED" }, { status: 503, headers: noStore });
  }
  // Server-only import; do not include auth configuration in the client bundle.
  const { withServerAuth, authConfigured } = await import("@/lib/auth/server");
  if (!authConfigured || (typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers" && !present("DATABASE_URL"))) {
    return Response.json({ error: "AUTH_CONFIGURATION_REQUIRED" }, { status: 503, headers: noStore });
  }
  const response = await withServerAuth((instance) => instance.handler(request));
  // Preserve the framework's original response, including all Set-Cookie
  // headers. Better Auth never returns publicly cacheable session data.
  return response;
}
export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => handleAuthRequest(request),
      POST: ({ request }) => handleAuthRequest(request),
    },
  },
});
