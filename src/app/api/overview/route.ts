import { NextRequest, NextResponse } from "next/server";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { getWorkspaceOverview } from "@/server/services/planner-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const overview = await getWorkspaceOverview();
    return NextResponse.json(overview, { status: 200 });
  } catch (err) {
    return handleRouteError(err, "GET /api/overview");
  }
}
