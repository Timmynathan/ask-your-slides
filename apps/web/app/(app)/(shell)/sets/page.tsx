import { redirect } from "next/navigation";

// The courses home moved to /dashboard (owner, 10 Dec 2026): old /sets links go there.
export default function OldSetsHome() {
  redirect("/dashboard");
}
