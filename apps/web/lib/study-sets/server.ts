// Study sets on the server (new version, 10 Dec 2026). Everything is off unless the study_sets flag is on
// for this student (and on the live site flags are always off: lib/flags-shared.ts flagsKilled).
import "server-only";
import { isOn } from "@/lib/flags";
import { isOpenAccount } from "./rules";

export interface StudySet {
  id: string;
  title: string;
  school: string | null;
  created_at: string;
}

export const studySetsOn = (userId: string) => isOn("study_sets", userId);

/** Where a signed-in account that isn't PAU should start instead of the PAU programme picker, or null to
 *  keep today's flow (PAU accounts, or study sets off). */
export async function openAccountHome(user: { id: string; email?: string | null }): Promise<"/start" | null> {
  if (!isOpenAccount(user.email)) return null;
  return (await studySetsOn(user.id)) ? "/start" : null;
}

export const studyUploadsOn = (userId: string) => isOn("study_uploads", userId);

export interface StudyFile {
  id: string;
  title: string;
  kind: "pdf" | "docx" | "pptx" | "photos";
  status: "uploading" | "reading" | "ready" | "failed";
  error: string | null;
  pages: number | null;
  reused: boolean;
  reading_started_at: string | null;
  created_at: string;
  topic_id: string | null;
}

export const STUDY_FILE_COLUMNS = "id, title, kind, status, error, pages, reused, reading_started_at, created_at, topic_id";

export interface StudyTopic {
  id: string;
  title: string;
}

export const studyChatOn = (userId: string) => isOn("study_chat", userId);

export const studyToolsOn = (userId: string) => isOn("study_tools", userId);
