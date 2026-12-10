// Citation keys for a study set's pages (new version, 10 Dec 2026): "F2-14" = file 2, page 14. They fit the
// existing [[s:KEY]] citation marker, so the stream's citation check (lib/agent/citations.ts) and the answer
// view (components/study/answer.tsx) work unchanged. Pure, so it is tested directly.

export const fileKey = (n: number) => `F${n}`;
export const pageKey = (n: number, page: number) => `F${n}-${page}`;

/** "F2-14" → {n: 2, page: 14}; anything else → null. */
export function parsePageKey(key: string): { n: number; page: number } | null {
  const m = /^F(\d{1,3})-(\d{1,4})$/i.exec(key.trim());
  return m ? { n: Number(m[1]), page: Number(m[2]) } : null;
}

/** A page that shows a picture worth looking at, going by its read text ("[Diagram: …]", "[Chart …]"):
 *  the page itself is sent to the model with the question (logos and decoration don't count). */
export const PICTURE_ON_PAGE = /\[(diagram|chart|graph|figure|flow ?chart|illustration|drawing|sketch|plot|map|table image|photo of|picture of|screenshot)\b[^\]]{10,}\]/i;
