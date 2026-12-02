import "server-only";

// Must match ingestion/embed.py: same model, same dimensions, input_type "query" for searches.
const URL = "https://api.voyageai.com/v1/embeddings";
export const EMBED_MODEL = "voyage-4";
export const EMBED_DIMS = 1024;

// Speed (owner, 2 Dec 2026: "lagss"): a search's embedding is ~0.5 s to Voyage in the US. The chat route
// starts it as soon as the question arrives (prefetchQueryEmbedding), while sign-in checks and history
// load, and the same text is embedded once per server instance for a while (chips such as "Give me an
// overview of the whole course." are asked many times a day, in every course).
const CACHE_MAX = 500;
const CACHE_MS = 60 * 60_000;
const cache = new Map<string, { at: number; vec: Promise<number[]> }>();

function cached(text: string): Promise<number[]> {
  const hit = cache.get(text);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    cache.delete(text); // most recently used last
    cache.set(text, hit);
    return hit.vec;
  }
  const vec = fetchQueryEmbedding(text);
  cache.set(text, { at: Date.now(), vec });
  vec.catch(() => cache.get(text)?.vec === vec && cache.delete(text)); // a failure is never reused
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return vec;
}

/** Starts embedding a question before it is needed; never throws. */
export function prefetchQueryEmbedding(text: string): void {
  const t = text.trim();
  if (t && t.length <= 500 && process.env.VOYAGE_API_KEY) cached(t).catch(() => {});
}

export async function embedQuery(text: string, signal?: AbortSignal): Promise<number[]> {
  const t = text.trim();
  if (!signal) return cached(t);
  // The shared fetch isn't tied to one request; a stopped answer just stops waiting for it.
  return Promise.race([
    cached(t),
    new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  ]);
}

async function fetchQueryEmbedding(text: string): Promise<number[]> {
  const key = process.env.VOYAGE_API_KEY;
  if (!key) throw new Error("VOYAGE_API_KEY is not set");
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ input: [text], model: EMBED_MODEL, input_type: "query", output_dimension: EMBED_DIMS }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status}`;
      } else if (!res.ok) {
        throw new Error(`Voyage HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      } else {
        const data = await res.json();
        const vec: number[] = data.data[0].embedding;
        if (vec.length !== EMBED_DIMS) throw new Error(`Voyage returned ${vec.length} dims`);
        return vec;
      }
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
    await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
  }
  throw new Error(`Voyage embeddings failed: ${lastError}`);
}

/** Embeddings for stored text (students' uploads): input_type "document", up to 64 texts per call. */
export async function embedDocuments(texts: string[]): Promise<number[][]> {
  const key = process.env.VOYAGE_API_KEY;
  if (!key) throw new Error("VOYAGE_API_KEY is not set");
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 64) {
    const batch = texts.slice(i, i + 64);
    let lastError = "";
    let done = false;
    for (let attempt = 0; attempt < 3 && !done; attempt++) {
      try {
        const res = await fetch(URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ input: batch, model: EMBED_MODEL, input_type: "document", output_dimension: EMBED_DIMS }),
          signal: AbortSignal.timeout(30_000),
        });
        if (res.status === 429 || res.status >= 500) lastError = `HTTP ${res.status}`;
        else if (!res.ok) throw new Error(`Voyage HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        else {
          const data = await res.json();
          for (const d of data.data as { embedding: number[] }[]) out.push(d.embedding);
          done = true;
        }
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
      if (!done) await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
    }
    if (!done) throw new Error(`Voyage embeddings failed: ${lastError}`);
  }
  return out;
}
