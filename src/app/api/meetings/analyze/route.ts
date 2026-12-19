import { NextRequest, NextResponse } from "next/server";
import { isValidIanaTimeZone } from "@/lib/temporal";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { getRepository } from "@/server/repositories";
import { AnalyzeMeetingSchema } from "@/server/schemas/api";
import { analyzeMeetingConflicts } from "@/server/services/conflict-engine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const body = await req.json();
    const input = AnalyzeMeetingSchema.parse(body);

    if (!(await isValidIanaTimeZone(input.hostTimezone))) {
      return NextResponse.json(
        { error: `Invalid IANA timezone: "${input.hostTimezone}"` },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const allMembers = await repo.listMembers();
    const targetMembers =
      input.attendeeIds && input.attendeeIds.length > 0
        ? allMembers.filter((m) => input.attendeeIds!.includes(m.id))
        : allMembers;

    const analysis = await analyzeMeetingConflicts({
      title: input.title,
      scheduledDate: input.scheduledDate,
      scheduledTime: input.scheduledTime,
      hostTimezone: input.hostTimezone,
      durationMinutes: input.durationMinutes,
      members: targetMembers,
      includeAlternatives: input.includeAlternatives,
    });

    return NextResponse.json({ analysis }, { status: 200 });
  } catch (err) {
    return handleRouteError(err, "POST /api/meetings/analyze");
  }
}
