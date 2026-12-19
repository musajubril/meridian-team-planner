import { MeridianWorkspace } from "@/components/MeridianWorkspace";
import { getWorkspaceOverview } from "@/server/services/planner-service";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialOverview = await getWorkspaceOverview();
  return <MeridianWorkspace initialOverview={initialOverview} />;
}
