import { after, NextResponse } from "next/server";
import { z } from "zod";
import { admitChatTurn } from "@/lib/plans/gate";
import { readyFiles } from "@/lib/study-sets/set-files";
import { makeStudyTool, STALE_GENERATING_MS, TOOL_KINDS, type ToolKind } from "@/lib/study-sets/tools";
import { studyToolsOn } from "@/lib/study-sets/server";
import { latestTools } from "@/lib/study-sets/tool-status";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;

// Study tools for one set (new version, 10 Dec 2026; flag study_tools, 404 without it).
// GET → {outputs}: the latest notes, flashcards and quiz (the page polls while one is being made).
// POST {kind} → {id}: make one from the set's ready files, in the background. Counts as one message of the
//   daily limit (admitChatTurn, kind "study"). One of each kind at a time.

type Params = { params: Promise<{ id: string }> };
const COLUMNS = "id, kind, status, content, error, created_at, started_at, topic_id";

async function context(params: Params["params"]) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
  if (!(await studyToolsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return { error: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  const { data: set } = await supabase.from("study_sets").select("id, title").eq("id", id).maybeSingle();
  if (!set) return { error: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  return { supabase, user: auth.user, set };
}

export async function GET(request: Request, { params }: Params) {
  const c = await context(params);
  if ("error" in c) return c.error;
  // ?topic=<id>: that topic's tools; none: the whole course's.
  const topic = new URL(request.url).searchParams.get("topic");
  let q = c.supabase.from("study_outputs").select(COLUMNS).eq("set_id", c.set.id);
  q = topic && z.uuid().safeParse(topic).success ? q.eq("topic_id", topic) : q.is("topic_id", null);
  const { data } = await q.order("created_at", { ascending: false }).limit(30);
  const latest = latestTools(data ?? [], TOOL_KINDS);
  return NextResponse.json({ outputs: latest }, { headers: { "Cache-Control": "no-store" } });
}

const Body = z.object({ kind: z.enum(TOOL_KINDS as [ToolKind, ...ToolKind[]]), topic_id: z.uuid().nullable().optional() }).strict();

export async function POST(request: Request, { params }: Params) {
  const c = await context(params);
  if ("error" in c) return c.error;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Pick notes, flashcards or a quiz." }, { status: 400 });
  const { kind } = parsed.data;
  // One topic's materials (RLS: the topic must be the student's, in this course), or the whole course's.
  let topicId: string | null = null;
  if (parsed.data.topic_id) {
    const { data: topic } = await c.supabase.from("study_topics").select("id").eq("id", parsed.data.topic_id).eq("set_id", c.set.id).maybeSingle();
    if (!topic) return NextResponse.json({ error: "Not found." }, { status: 404 });
    topicId = topic.id;
  }
  const files = (await readyFiles(c.supabase, c.set.id)).filter((f) => !topicId || f.topic_id === topicId);
  if (!files.length) return NextResponse.json({ error: "Add a file first: these are made from your files." }, { status: 409 });

  // Already being made (and not cut off): say so instead of making a second one.
  const { data: running } = await c.supabase.from("study_outputs").select("id, started_at").eq("set_id", c.set.id).eq("kind", kind).eq("status", "generating")[topicId ? "eq" : "is"]("topic_id", topicId as string).order("started_at", { ascending: false }).limit(1).maybeSingle();
  if (running && Date.now() - new Date(running.started_at).getTime() < STALE_GENERATING_MS) return NextResponse.json({ id: running.id, status: "generating" });

  const db = adminClient();
  const gate = await admitChatTurn(db, { userId: c.user.id, courseId: null, premium: false, message: kind, kind: "study" });
  if (!gate.ok) return NextResponse.json(gate.refusal.body, { status: gate.refusal.status });

  const { data: row, error } = await db
    .from("study_outputs")
    .insert({ set_id: c.set.id, user_id: c.user.id, kind, topic_id: topicId, source_hashes: files.map((f) => f.content_hash) })
    .select("id")
    .single();
  if (error || !row) {
    await gate.turn.refund();
    return NextResponse.json({ error: "Couldn't start. Try again." }, { status: 500 });
  }
  after(async () => {
    await makeStudyTool(db, row.id, kind, c.set, files);
    // A failed one isn't charged.
    const { data: done } = await db.from("study_outputs").select("status").eq("id", row.id).single();
    if (done?.status === "failed") await gate.turn.refund();
  });
  return NextResponse.json({ id: row.id, status: "generating", remaining: gate.turn.remaining }, { status: 202 });
}
