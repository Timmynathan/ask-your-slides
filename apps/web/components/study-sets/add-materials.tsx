"use client";

// "Add materials" (new version, 10 Dec 2026; owner's StudyFetch reference and mockup): the course, a drop zone
// ("Upload any files from class"), one button per kind of file, and the files being added with their status.
// PowerPoint, PDF, Word and photos work now; audio and video show "Soon" until speech-to-text is set up.
// Uploads go through upload-client.ts (the same checks as the course page).
import { Check, ChevronDown, FileText, Image as ImageIcon, Loader2, Mic, Video, X, AlertCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StudyFile } from "@/lib/study-sets/server";
import { DOC_TYPES, UPLOAD_ACCEPT } from "@/lib/uploads/documents";
import { uploadPicked } from "./upload-client";

export interface CourseOption {
  id: string;
  title: string;
}

type Adding = { key: string; name: string; fileId: string | null; stage: string; error: string | null };

const COVERS = ["bg-[#f5a46c]", "bg-[#8fb8f0]", "bg-[#9ad3a6]", "bg-[#c6a7f0]", "bg-[#f2cf63]", "bg-[#f19fb5]", "bg-[#7fcfd3]"];
const KINDS: { label: string; tag?: string; accept?: string; multiple?: boolean; icon?: "photo" | "audio" | "video"; soon?: boolean }[] = [
  { label: "PowerPoints", tag: "PPT", accept: `${DOC_TYPES.pptx},.pptx` },
  { label: "PDF documents", tag: "PDF", accept: `${DOC_TYPES.pdf},.pdf` },
  { label: "Word documents", tag: "DOC", accept: `${DOC_TYPES.docx},.docx` },
  { label: "Photos of notes", icon: "photo", accept: "image/*", multiple: true },
  { label: "Audio files", icon: "audio", soon: true },
  { label: "Video files", icon: "video", soon: true },
];
const POLL_MS = 3000;

export function AddMaterials({ courses, courseId: initialCourse, onClose, onAdded }: {
  courses: CourseOption[];
  courseId: string;
  onClose(): void;
  /** Something was uploaded to this course (the page loads its materials again). */
  onAdded(courseId: string): void;
}) {
  const [courseId, setCourseId] = useState(initialCourse);
  const [adding, setAdding] = useState<Adding[]>([]);
  const [files, setFiles] = useState<StudyFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [accept, setAccept] = useState({ value: UPLOAD_ACCEPT, multiple: true });
  const input = useRef<HTMLInputElement>(null);
  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  const cover = COVERS[Math.max(0, courses.findIndex((c) => c.id === courseId)) % COVERS.length];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The status of what was added here, until each is read.
  const refresh = useCallback(async () => {
    const r = await fetch(`/api/study-sets/${courseId}/files`, { cache: "no-store" }).catch(() => null);
    const b = await r?.json().catch(() => null);
    if (r?.ok && Array.isArray(b?.files)) setFiles(b.files);
  }, [courseId]);
  const statusOf = (id: string | null) => (id ? files.find((f) => f.id === id) : undefined);
  const working = adding.some((a) => !a.error && (!a.fileId || ["uploading", "reading"].includes(statusOf(a.fileId)?.status ?? "uploading")));
  useEffect(() => {
    if (!working) return;
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [working, refresh]);

  async function add(picked: File[]) {
    if (!picked.length || !course) return;
    const key = crypto.randomUUID();
    const name = picked.length > 1 ? `${picked.length} photos` : picked[0].name;
    const set = (patch: Partial<Adding>) => setAdding((list) => list.map((a) => (a.key === key ? { ...a, ...patch } : a)));
    setAdding((list) => [{ key, name, fileId: null, stage: "Starting…", error: null }, ...list]);
    try {
      const fileId = await uploadPicked(course.id, picked, (stage) => set({ stage }));
      set({ fileId, stage: "Reading…" });
      onAdded(course.id);
      refresh();
    } catch (e) {
      set({ error: e instanceof Error ? e.message : "Couldn't upload. Try again." });
    }
  }

  const pick = (k: (typeof KINDS)[number]) => {
    setAccept({ value: k.accept ?? UPLOAD_ACCEPT, multiple: !!k.multiple });
    // The input picks up the new accept list on the next frame.
    setTimeout(() => input.current?.click(), 0);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/40 px-3 py-8 sm:py-12" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Add materials" className="pop-in w-full max-w-[760px] rounded-[24px] bg-page p-5 shadow-2xl ring-1 ring-line sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-[24px] text-ink">Add materials</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink">
            <X size={19} aria-hidden />
          </button>
        </div>

        {/* The course */}
        <label className="mt-4 block text-[12.5px] text-muted" htmlFor="add-course">
          Course
        </label>
        <div className="relative mt-1.5">
          <span className={`pointer-events-none absolute left-3.5 top-1/2 h-7 w-5 -translate-y-1/2 rounded-[4px] ${cover}`} aria-hidden />
          <select
            id="add-course"
            value={courseId}
            onChange={(e) => {
              setCourseId(e.target.value);
              setFiles([]);
            }}
            className="h-12 w-full appearance-none rounded-2xl bg-card pl-12 pr-10 text-[15px] text-ink ring-1 ring-line outline-none focus:ring-2 focus:ring-pau-200"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        </div>

        {/* Drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void add(Array.from(e.dataTransfer.files));
          }}
          className={`mt-4 flex flex-col items-center rounded-[20px] border-2 border-dashed bg-card px-4 py-7 text-center transition ${dragging ? "border-brand bg-pau-50 dark:bg-white/5" : "border-line-strong"}`}
        >
          <FilesArt />
          <p className="mt-4 font-heading text-[22px] text-ink sm:text-[24px]">Upload any files from class</p>
          <p className="mt-1 text-[14.5px] text-muted">
            <button type="button" onClick={() => pick({ label: "any" })} className="font-semibold text-ink underline-offset-2 hover:underline">
              Click to upload
            </button>{" "}
            or drag and drop files
          </p>
          <div className="mt-5 grid w-full max-w-[580px] grid-cols-2 gap-2.5 sm:grid-cols-3">
            {KINDS.map((k) => (
              <button
                key={k.label}
                type="button"
                disabled={k.soon}
                onClick={() => pick(k)}
                title={k.soon ? "Coming soon" : undefined}
                className="relative flex h-11 items-center justify-center gap-2 rounded-xl bg-card text-[14px] text-ink ring-1 ring-line transition hover:ring-line-strong disabled:cursor-not-allowed disabled:opacity-55"
              >
                {k.tag ? (
                  <span className="rounded-[3px] border border-ink/70 px-1 text-[9.5px] font-semibold leading-[14px]">{k.tag}</span>
                ) : k.icon === "photo" ? (
                  <ImageIcon size={16} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
                ) : k.icon === "audio" ? (
                  <Mic size={16} absoluteStrokeWidth strokeWidth={1.5} className="text-[#8b6fd6]" aria-hidden />
                ) : (
                  <Video size={16} absoluteStrokeWidth strokeWidth={1.5} className="text-[#8b6fd6]" aria-hidden />
                )}
                {k.label}
                {k.soon && <span className="absolute -right-1 -top-2 rounded-full bg-sunken px-1.5 text-[10.5px] text-muted ring-1 ring-line">Soon</span>}
              </button>
            ))}
          </div>
          <p className="mt-4 text-[12.5px] text-muted">Up to 30 MB or 100 pages a file. Photos: up to 10 at a time, handwritten notes too.</p>
          <input ref={input} type="file" accept={accept.value} multiple={accept.multiple} hidden onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </div>

        {/* What's being added */}
        {adding.length > 0 && (
          <div className="mt-4 rounded-[18px] bg-card px-4 py-1.5 ring-1 ring-line">
            <p className="pb-1 pt-2 text-[12.5px] text-muted">Adding now</p>
            <ul className="divide-y divide-line">
              {adding.map((a) => {
                const f = statusOf(a.fileId);
                const ready = f?.status === "ready";
                const failed = !!a.error || f?.status === "failed";
                return (
                  <li key={a.key} className="flex items-center gap-3 py-2.5">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${ready ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : failed ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300" : "bg-sunken text-ink/70"}`}>
                      {ready ? <Check size={16} aria-hidden /> : failed ? <AlertCircle size={16} aria-hidden /> : f ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <FileText size={16} aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-ink">{f?.title ?? a.name}</span>
                      <span className={`block text-[12.5px] ${failed ? "text-rose-700 dark:text-rose-300" : ready ? "text-emerald-700 dark:text-emerald-300" : "text-muted"}`}>
                        {a.error ?? (f?.status === "failed" ? (f.error ?? "Couldn't read it.") : ready ? `Ready${f?.pages ? ` · ${f.pages} page${f.pages === 1 ? "" : "s"}` : ""}` : f?.status === "reading" ? "Reading your file… about a minute" : a.stage)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/** A small stack of files (PowerPoint, PDF, audio, video), drawn in line strokes like the app's icons. */
function FilesArt() {
  return (
    <svg width="210" height="104" viewBox="0 0 210 104" fill="none" aria-hidden="true" className="text-ink">
      <ellipse cx="105" cy="98" rx="80" ry="5" fill="currentColor" />
      <g transform="rotate(-10 52 52)">
        <rect x="26" y="20" width="52" height="66" rx="6" fill="var(--color-card, #fff)" stroke="currentColor" strokeWidth="2" />
        <text x="52" y="58" textAnchor="middle" fontSize="13" fontFamily="Georgia, serif" fill="currentColor">PPT</text>
      </g>
      <rect x="72" y="12" width="56" height="74" rx="6" fill="var(--color-card, #fff)" stroke="currentColor" strokeWidth="2" />
      <text x="100" y="54" textAnchor="middle" fontSize="14" fontFamily="Georgia, serif" fill="currentColor">PDF</text>
      <g transform="rotate(7 146 56)">
        <rect x="120" y="26" width="50" height="58" rx="6" fill="#f1eaff" stroke="#8b6fd6" strokeWidth="2" />
        <path d="M134 55v-8M140 60v-18M146 56v-10M152 62v-22M158 55v-8" stroke="#8b6fd6" strokeWidth="2.5" strokeLinecap="round" />
      </g>
      <g transform="rotate(12 176 60)">
        <rect x="156" y="30" width="44" height="54" rx="6" fill="#fff4cf" stroke="currentColor" strokeWidth="2" />
        <path d="M172 47v16l13-8z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
