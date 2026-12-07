import sharp from "sharp";
import { describe, expect, it } from "vitest";
const { cleanPage } = await import("@/lib/past/clean-pages");

// Shared past papers' page photos (owner, 7 Dec 2026): only the printed paper is kept, cropped, handwriting removed.
async function photo() {
  const W = 800, H = 1000;
  const px = Buffer.alloc(W * H * 3, 235); // a sheet of paper, slightly grey
  const rect = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.fill(v, (y * W + x) * 3, (y * W + x) * 3 + 3);
  };
  for (let line = 0; line < 5; line++) for (let c = 0; c < 20; c++) rect(200 + c * 20, 300 + line * 30, 212 + c * 20, 314 + line * 30, 20); // "print"
  rect(0, 0, 800, 120, 40); // the bed above the sheet
  rect(200, 448, 500, 470, 20); // handwriting under the print, inside its block
  return sharp(px, { raw: { width: W, height: H, channels: 3 } }).jpeg().toBuffer();
}
const dark = async (webp: Buffer) => {
  const { data } = await sharp(webp).greyscale().raw().toBuffer({ resolveWithObject: true });
  return data.reduce((n, v) => n + (v < 128 ? 1 : 0), 0) / data.length;
};

describe("cleanPage", () => {
  it("needs printed blocks", async () => {
    expect(await cleanPage(await photo(), { blocks: [], writing: [], personal: [] })).toBeNull();
  });
  it("crops to the print and drops the bed and the handwriting", async () => {
    const block: [number, number, number, number] = [0.24, 0.29, 0.75, 0.48];
    const kept = await cleanPage(await photo(), { blocks: [block], writing: [], personal: [] });
    const cleaned = await cleanPage(await photo(), { blocks: [block], writing: [[0.25, 0.448, 0.625, 0.47]], personal: [] });
    const meta = await sharp(cleaned!).metadata();
    expect(meta.width! / meta.height!).toBeGreaterThan(1.5); // the print's shape, not the photo's 0.8
    expect(await dark(cleaned!)).toBeLessThan(await dark(kept!)); // the handwriting block is gone
    expect(await dark(cleaned!)).toBeGreaterThan(0.05); // the print stays
  });
});
