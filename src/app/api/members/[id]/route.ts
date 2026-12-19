import { NextRequest, NextResponse } from "next/server";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { getRepository } from "@/server/repositories";
import { UpdateMemberSchema } from "@/server/schemas/api";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const { id } = await context.params;
    const body = await req.json();
    const input = UpdateMemberSchema.parse(body);

    const repo = getRepository();
    const existing = await repo.getMemberById(id);
    if (!existing) {
      return NextResponse.json({ error: "Team member not found" }, { status: 404 });
    }

    const nextStart = input.workStartHour ?? existing.workStartHour;
    const nextEnd = input.workEndHour ?? existing.workEndHour;
    if (nextEnd <= nextStart) {
      return NextResponse.json(
        { error: "Work end hour must be later than work start hour" },
        { status: 400 }
      );
    }

    const updated = await repo.updateMember(id, input);
    return NextResponse.json({ member: updated });
  } catch (err) {
    return handleRouteError(err, "PATCH /api/members/[id]");
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const { id } = await context.params;
    const repo = getRepository();
    const deleted = await repo.deleteMember(id);
    if (!deleted) {
      return NextResponse.json({ error: "Team member not found" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleRouteError(err, "DELETE /api/members/[id]");
  }
}
