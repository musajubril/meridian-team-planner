import { NextRequest, NextResponse } from "next/server";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { getSystemHealth } from "@/server/services/planner-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const health = await getSystemHealth();
    return NextResponse.json(health, { status: 200 });
  } catch (err) {
    return handleRouteError(err, "GET /api/health");
  }
}
