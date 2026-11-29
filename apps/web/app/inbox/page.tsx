import type { Metadata } from "next";
import { InboxWorkspace } from "@/components/inbox/inbox-workspace";

export const metadata: Metadata = {
  title: "Inbox · Auditor",
  description: "Program inbox, projects, and security findings.",
};

export default function InboxPage() {
  return <InboxWorkspace />;
}
