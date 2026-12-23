import { NextResponse } from "next/server";
import { buildAuditLogsCsv } from "@/lib/admin/action-labels";
import { handleApiError } from "@/lib/data";
import { exportAdminAuditLogs, listAdminAuditLogs } from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);

    const filterOptions = {
      action: searchParams.get("action"),
      targetType: searchParams.get("targetType"),
      q: searchParams.get("q"),
      fromDate: searchParams.get("fromDate"),
      toDate: searchParams.get("toDate"),
    };

    const format = searchParams.get("format");
    if (format === "csv" || format === "json") {
      const items = await exportAdminAuditLogs(admin.adminClient, filterOptions);
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === "csv") {
        const csv = buildAuditLogsCsv(items);
        return new NextResponse(csv, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="audit-logs-${stamp}.csv"`,
            "Cache-Control": "no-store, private",
          },
        });
      }
      return new NextResponse(JSON.stringify(items, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="audit-logs-${stamp}.json"`,
          "Cache-Control": "no-store, private",
        },
      });
    }

    const page = await listAdminAuditLogs(admin.adminClient, {
      ...filterOptions,
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 25, 50),
    });

    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}
