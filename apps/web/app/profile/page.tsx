import type { Metadata } from "next";
import { ProfileInfo } from "@/components/profile/profile-info";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return <ProfileInfo />;
}
