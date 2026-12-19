import { NextRequest, NextResponse } from "next/server";
import { isValidIanaTimeZone } from "@/lib/temporal";
import { searchCities } from "@/server/clients/nominatim";
import { getWeatherForecast } from "@/server/clients/open-meteo";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { getRepository } from "@/server/repositories";
import { CreateMemberSchema } from "@/server/schemas/api";
import { enrichTeamMembers } from "@/server/services/planner-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const repo = getRepository();
    const members = await repo.listMembers();
    const { enriched, degradedNotices } = await enrichTeamMembers(members);

    return NextResponse.json({
      storageMode: repo.mode,
      members: enriched,
      degradedNotices,
    });
  } catch (err) {
    return handleRouteError(err, "GET /api/members");
  }
}

export async function POST(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const body = await req.json();
    const input = CreateMemberSchema.parse(body);

    let city = input.city;
    let displayLocation = input.displayLocation;
    let country = input.country;
    let countryCode = input.countryCode;
    let regionCode = input.regionCode ?? null;
    let latitude = input.latitude;
    let longitude = input.longitude;
    let timezone = input.timezone;

    // If caller only supplied a city name (e.g. direct API usage), geocode via server-side Nominatim
    if (
      latitude === undefined ||
      longitude === undefined ||
      !countryCode ||
      !country
    ) {
      const geo = await searchCities(input.city, 1);
      const match = geo.results[0];
      if (!match) {
        return NextResponse.json(
          {
            error: `Could not geocode "${input.city}". Try adding the country name (e.g. "Austin, USA").`,
          },
          { status: 422 }
        );
      }
      city = match.city;
      displayLocation = match.displayLocation;
      country = match.country;
      countryCode = match.countryCode;
      regionCode = match.regionCode;
      latitude = match.latitude;
      longitude = match.longitude;
    }

    // Resolve authoritative IANA timezone from coordinates via Open-Meteo if not provided
    if (!timezone || !(await isValidIanaTimeZone(timezone))) {
      try {
        const forecast = await getWeatherForecast(latitude, longitude);
        if (await isValidIanaTimeZone(forecast.timezone)) {
          timezone = forecast.timezone;
        }
      } catch {
        // Fallback to UTC if Open-Meteo is momentarily unreachable
        timezone = "UTC";
      }
    }

    const repo = getRepository();
    const created = await repo.createMember({
      name: input.name,
      role: input.role,
      city,
      displayLocation: displayLocation ?? `${city}, ${country}`,
      country,
      countryCode: countryCode.toUpperCase(),
      regionCode,
      latitude,
      longitude,
      timezone: timezone ?? "UTC",
      workStartHour: input.workStartHour,
      workEndHour: input.workEndHour,
      avatarColor: input.avatarColor,
    });

    const { enriched } = await enrichTeamMembers([created]);

    return NextResponse.json(
      { member: enriched[0] ?? created },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err, "POST /api/members");
  }
}
