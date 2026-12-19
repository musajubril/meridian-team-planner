import { NextRequest, NextResponse } from "next/server";
import { searchCities } from "@/server/clients/nominatim";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { GeocodeQuerySchema } from "@/server/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const parsed = GeocodeQuerySchema.parse({
      q: req.nextUrl.searchParams.get("q") ?? "",
      limit: req.nextUrl.searchParams.get("limit") ?? 5,
    });

    const data = await searchCities(parsed.q, parsed.limit);

    return NextResponse.json(data, {
      status: 200,
      headers: {
        "X-Meridian-Data-Freshness": data.freshness,
        "X-Meridian-TTL-Remaining": String(data.ttlRemainingSeconds),
      },
    });
  } catch (err) {
    return handleRouteError(err, "GET /api/geocode");
  }
}
