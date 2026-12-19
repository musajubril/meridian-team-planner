import { NextRequest, NextResponse } from "next/server";
import { getWeatherForecast } from "@/server/clients/open-meteo";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { WeatherQuerySchema } from "@/server/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const parsed = WeatherQuerySchema.parse({
      lat: req.nextUrl.searchParams.get("lat"),
      lon: req.nextUrl.searchParams.get("lon"),
    });

    const data = await getWeatherForecast(parsed.lat, parsed.lon);

    return NextResponse.json(data, {
      status: 200,
      headers: {
        "X-Meridian-Data-Freshness": data.freshness,
        "X-Meridian-TTL-Remaining": String(data.ttlRemainingSeconds),
      },
    });
  } catch (err) {
    return handleRouteError(err, "GET /api/weather");
  }
}
