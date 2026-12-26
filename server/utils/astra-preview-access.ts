import { createHash, timingSafeEqual } from "node:crypto";

export type PreviewDecision = "disabled" | "public-health" | "unconfigured" | "unauthorized" | "authorized";

/** An isolated preview gate is independent from and cannot grant app user identity. */
export function previewDecision(flag: string | undefined, secret: string | undefined, supplied: string | undefined, method: string, pathname: string): PreviewDecision {
  if (flag !== "1") return "disabled";
  if ((method === "GET" || method === "HEAD") && pathname === "/health") return "public-health";
  if (!secret || secret.length < 32 || secret.length > 1024) return "unconfigured";
  if (!supplied || supplied.length > 1024) return "unauthorized";
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(secret), digest(supplied)) ? "authorized" : "unauthorized";
}
