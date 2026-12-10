import { AgentProfile } from "@/components/leaderboard/agent-profile";

export default async function AgentPage({ params }: { params: Promise<{ badge: string }> }) {
  const { badge } = await params;
  return <AgentProfile badge={badge} />;
}
