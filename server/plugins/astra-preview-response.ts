import type { NitroApp } from "nitro/types";
import { previewDecision } from "../utils/astra-preview-access";

// Nitro's node-server preset invokes this outer fetch after plugin setup.
// A cloned-data preview requires its own access check before any app route is
// evaluated. This check grants no account identity and is disabled by default.
export default function astraPreviewResponse(app: NitroApp): void {
  const dispatch = app.fetch.bind(app);
  app.fetch = async (request) => {
    const decision = previewDecision(process.env.ASTRA_PREVIEW_NO_INDEX, process.env.ASTRA_PREVIEW_KEY,
      request.headers.get("x-astra-preview-key") ?? undefined, request.method, new URL(request.url).pathname);
    if (decision === "disabled") return dispatch(request);
    const response = decision === "authorized" || decision === "public-health"
      ? await dispatch(request)
      : Response.json({ ok: false, status: "preview-unavailable" }, { status: decision === "unconfigured" ? 503 : 401 });
    const headers = new Headers(response.headers);
    headers.set("x-robots-tag", "noindex, nofollow");
    headers.set("cache-control", "private, no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };
}
