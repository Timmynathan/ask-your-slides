// Browser calls for study sets (new version, 10 Dec 2026).

export async function createStudySet(body: { title: string; school?: string; display_name?: string; study_partner?: string }): Promise<{ id: string } | { error: string; limit?: boolean }> {
  const r = await fetch("/api/study-sets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const b = await r?.json().catch(() => null);
  if (r?.ok && b?.id) return { id: b.id };
  return { error: b?.error ?? "Couldn't save. Check your connection and try again.", limit: !!b?.limit };
}

export async function deleteStudySet(id: string): Promise<string | null> {
  const r = await fetch(`/api/study-sets/${id}`, { method: "DELETE" }).catch(() => null);
  if (r?.ok) return null;
  const b = await r?.json().catch(() => null);
  return b?.error ?? "Couldn't delete. Try again.";
}
