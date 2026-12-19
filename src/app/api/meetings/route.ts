import { NextRequest, NextResponse } from "next/server";
import { isValidIanaTimeZone } from "@/lib/temporal";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { getRepository } from "@/server/repositories";
import { CreateMeetingSchema } from "@/server/schemas/api";
import { analyzeMeetingConflicts } from "@/server/services/conflict-engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const repo = getRepository();
    const meetings = await repo.listMeetings();
    return NextResponse.json({ meetings });
  } catch (err) {
    return handleRouteError(err, "GET /api/meetings");
  }
}

export async function POST(req: NextRequest) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const body = await req.json();
    const input = CreateMeetingSchema.parse(body);

    if (!(await isValidIanaTimeZone(input.hostTimezone))) {
      return NextResponse.json(
        { error: `Invalid IANA timezone: "${input.hostTimezone}"` },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const allMembers = await repo.listMembers();
    const selectedMembers =
      input.attendeeIds && input.attendeeIds.length > 0
        ? allMembers.filter((m) => input.attendeeIds!.includes(m.id))
        : allMembers;

    if (selectedMembers.length === 0) {
      return NextResponse.json(
        { error: "At least one team member must be invited to schedule a meeting." },
        { status: 400 }
      );
    }

    const analysis = await analyzeMeetingConflicts({
      title: input.title,
      scheduledDate: input.scheduledDate,
      scheduledTime: input.scheduledTime,
      hostTimezone: input.hostTimezone,
      durationMinutes: input.durationMinutes,
      members: selectedMembers,
      includeAlternatives: false,
    });

    const created = await repo.createMeeting({
      title: input.title,
      notes: input.notes,
      scheduledDate: input.scheduledDate,
      scheduledTime: input.scheduledTime,
      hostTimezone: input.hostTimezone,
      startUtc: analysis.startUtc,
      durationMinutes: input.durationMinutes,
      attendeeIds: selectedMembers.map((m) => m.id),
      lastSeverity: analysis.overallSeverity,
    });

    return NextResponse.json(
      { meeting: created, analysis },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err, "POST /api/meetings");
  }
}
