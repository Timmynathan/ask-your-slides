// A study file's page itself, for the model to look at (new version, 10 Dec 2026): diagrams, charts and
// handwriting lose detail in the read text. PDFs: that one page cut out as its own PDF (Claude sees the page
// as it looks); photos: the photo. Word/PowerPoint pages can't be drawn on the server (Vercel), so they
// rely on the read text, which describes their pictures. A PDF page is about 1,500 input tokens.
import "server-only";
import { PDFDocument } from "pdf-lib";
import type { adminClient } from "@/lib/supabase/admin";
import { UPLOADS_BUCKET } from "./files";
import type { SetFile } from "./retrieval";

type Db = ReturnType<typeof adminClient>;

export const MAX_PAGE_IMAGES = 3;

export interface PageImage {
  key: string;
  mediaType: string;
  data: string; // base64
}

/** The pages (by key) that can be shown, one download per file. Failures leave a page out. */
export async function pageImages(db: Db, pages: { key: string; file: SetFile; page: number }[]): Promise<PageImage[]> {
  const wanted = pages.filter((p) => p.file.kind === "pdf" || p.file.kind === "photos").slice(0, MAX_PAGE_IMAGES);
  const byFile = new Map<string, typeof wanted>();
  for (const p of wanted) byFile.set(p.file.id, [...(byFile.get(p.file.id) ?? []), p]);
  const out: PageImage[] = [];
  await Promise.all(
    [...byFile.values()].map(async (list) => {
      const file = list[0].file;
      try {
        if (file.kind === "photos") {
          for (const p of list) {
            const path = file.paths[p.page - 1];
            if (!path) continue;
            const { data } = await db.storage.from(UPLOADS_BUCKET).download(path);
            if (!data) continue;
            out.push({ key: p.key, mediaType: data.type || "image/jpeg", data: Buffer.from(await data.arrayBuffer()).toString("base64") });
          }
          return;
        }
        const { data } = await db.storage.from(UPLOADS_BUCKET).download(file.paths[0]);
        if (!data) return;
        const doc = await PDFDocument.load(new Uint8Array(await data.arrayBuffer()), { ignoreEncryption: true });
        for (const p of list) {
          if (p.page < 1 || p.page > doc.getPageCount()) continue;
          const one = await PDFDocument.create();
          const [copied] = await one.copyPages(doc, [p.page - 1]);
          one.addPage(copied);
          out.push({ key: p.key, mediaType: "application/pdf", data: Buffer.from(await one.save()).toString("base64") });
        }
      } catch (e) {
        console.error("study page image failed", file.id, e instanceof Error ? e.message : e);
      }
    }),
  );
  // Keep the order asked for.
  return wanted.flatMap((p) => out.filter((o) => o.key === p.key));
}
