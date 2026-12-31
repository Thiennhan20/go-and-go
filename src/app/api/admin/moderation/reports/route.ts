import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  type AdminReportStatusFilter,
  listAdminContentReports,
  reviewAdminContentReport,
} from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { MAX_REPORT_DETAILS_LENGTH } from "@/lib/domain/reports";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const reviewSchema = z.object({
  reportId: z.string().uuid(),
  action: z.enum(["dismiss", "resolve", "resolve_and_delete"]),
  resolutionNote: z.string().max(MAX_REPORT_DETAILS_LENGTH).nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");
    const status: AdminReportStatusFilter =
      statusParam === "resolved" || statusParam === "dismissed" || statusParam === "all"
        ? statusParam
        : "open";
    const targetParam = searchParams.get("targetType");
    const targetType =
      targetParam === "photo" || targetParam === "comment" ? targetParam : "all";

    const page = await listAdminContentReports(admin.adminClient, {
      status,
      targetType,
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 24, 48),
    });
    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "report-review",
      maxHits: 60,
      windowMs: 5 * 60_000,
    });
    const body = reviewSchema.parse(await req.json());
    const result = await reviewAdminContentReport(admin.adminClient, admin, body, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

