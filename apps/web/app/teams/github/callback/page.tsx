import type { Metadata } from "next";
import { Suspense } from "react";
import { GitHubCallback } from "@/components/journeys/github-callback";

export const metadata: Metadata = { title: "Connecting GitHub", robots: { index: false } };

export default function GitHubCallbackPage() {
  return <Suspense fallback={null}><GitHubCallback /></Suspense>;
}
