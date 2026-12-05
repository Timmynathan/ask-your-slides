import { LogoMark } from "@/components/brand/logo";

// The gift banner (owner, 5 Dec 2026: "that gradient effect", after Spotify's Premium gift email): soft
// colour blobs that drift slowly, with a film grain on top and the brand in the middle. The one place
// the app uses a gradient (owner's call). The blobs stay still with "reduce motion" on (globals.css).
const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

export function GiftBlobs() {
  return (
    <>
      <span aria-hidden className="gift-blob gift-blob-a" />
      <span aria-hidden className="gift-blob gift-blob-b" />
      <span aria-hidden className="gift-blob gift-blob-c" />
      <span aria-hidden className="gift-blob gift-blob-d" />
      <span aria-hidden className="gift-blob gift-blob-e" />
      <span aria-hidden className="pointer-events-none absolute inset-0 opacity-40 mix-blend-overlay" style={{ backgroundImage: GRAIN }} />
    </>
  );
}

export function GiftBanner({ height = 112, label = true }: { height?: number; label?: boolean }) {
  return (
    <div className="gift-gradient relative overflow-hidden" style={{ height }}>
      <GiftBlobs />
      {label && (
        <div className="relative flex h-full items-center justify-center gap-2.5 text-[#0b0b1f]">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-[#0b0b1f] text-white">
            <LogoMark size={20} light />
          </span>
          <span className="text-[21px] font-bold tracking-tight">
            AskYourSlides<span className="font-heading font-semibold italic"> Finals</span>
          </span>
        </div>
      )}
    </div>
  );
}

/** The thin strip of the same gradient at the bottom of a card. */
export function GiftStrip() {
  return (
    <div className="gift-gradient relative h-3 overflow-hidden">
      <GiftBlobs />
    </div>
  );
}

/** The card's dark body and button colours, the same in light and dark mode (like the email). */
export const GIFT_BODY = "bg-[#0b0d1f] text-white";
export const GIFT_BUTTON =
  "flex h-12 w-full items-center justify-center rounded-full bg-[#a9a4ff] text-[14.5px] font-bold uppercase tracking-[0.06em] text-[#16124d] transition hover:bg-[#bcb8ff] active:scale-[0.98]";
