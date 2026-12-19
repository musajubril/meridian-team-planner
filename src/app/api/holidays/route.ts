import { NextRequest, NextResponse } from "next/server";
import { getPublicHolidays } from "@/server/clients/nager-date";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { HolidaysQuerySchema } from "@/server/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const parsed = HolidaysQuerySchema.parse({
      countryCode: req.nextUrl.searchParams.get("countryCode") ?? "",
      year:
        req.nextUrl.searchParams.get("year") ?? String(new Date().getUTCFullYear()),
    });

    const data = await getPublicHolidays(parsed.countryCode, parsed.year);

    return NextResponse.json(data, {
      status: 200,
      headers: {
        "X-Meridian-Data-Freshness": data.freshness,
        "X-Meridian-TTL-Remaining": String(data.ttlRemainingSeconds),
      },
    });
  } catch (err) {
    return handleRouteError(err, "GET /api/holidays");
  }
}
