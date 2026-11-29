import type { Metadata } from "next";
import { ProfileShell } from "@/components/profile/profile-shell";
import { FindingsTable } from "@/components/profile/findings-table";

export const metadata: Metadata = { title: "Findings" };
export default function FindingsPage() {
  return (
    <ProfileShell active="findings">
      <FindingsTable />
    </ProfileShell>
  );
}
