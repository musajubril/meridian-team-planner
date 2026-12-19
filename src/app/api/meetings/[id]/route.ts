import { NextRequest, NextResponse } from "next/server";
import { checkInboundRateLimit, handleRouteError } from "@/server/http-utils";
import { getRepository } from "@/server/repositories";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = checkInboundRateLimit(req);
  if (limited) return limited;

  try {
    const { id } = await context.params;
    const repo = getRepository();
    const deleted = await repo.deleteMeeting(id);
    if (!deleted) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleRouteError(err, "DELETE /api/meetings/[id]");
  }
}
