"""Ingestion CLI: data/<institution>/catalog.yaml → Supabase (PRD §9).

  uv run ingest.py --course CSC420 --dry-run   # validate + plan, no API calls, no writes
  uv run ingest.py --course CSC420             # ingest one course (every programme with that code)
  uv run ingest.py --course computer-science/INS401   # one programme's INS401
  uv run ingest.py                             # every course in the catalog
  uv run ingest.py --remove-course computer-science/CSC420   # delete a course, its rows and images
  uv run ingest.py --new-only                  # weekly sync: only materials not in the database yet

Each course loads its course.yaml, the manifest of its current session and past_papers.yaml
(validated and listed; not ingested yet).

Per material (identity = manifest lms_cmid):
  new / file changed   → convert, render, extract, vision, embed, upload, replace rows
  metadata changed     → (topic, kind, title) re-chunk and re-embed only; no render, no vision
  unchanged            → skipped
  gone from manifest   → deleted (rows + images); kind: skipped is never ingested
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import code_extract
import docx_extract
import embed
import filetype
import notebook_extract
import pdf_extract
import pptx_extract
import vision
from chunks import build_chunk, image_path, looks_garbled, sanitize, slide_key, unit
import batch
from config import DATA, MATH_VISION_MODEL, PIPELINE_VERSION, VISION_MODEL, VISION_USD_PER_MTOK
from manifest import Course, ManifestError, Material, load, programmes, title_from_filename
from store import SlideRow, Store

MIN_TEXT_CHARS = 40  # PRD §9.2: shorter than this is probably a scanned slide


@dataclass
class Stats:
    materials: dict[str, int] = field(default_factory=lambda: {"new": 0, "changed": 0, "metadata": 0, "unchanged": 0, "removed": 0})
    pages: int = 0
    vision_calls: int = 0
    vision_cached: int = 0
    embed_chars: int = 0  # dry run: text that would be embedded (cost estimate)
    math_calls: int = 0  # dry run: paid vision calls with the maths prompt (calculation courses)
    vision_usd: float = 0.0  # real run: vision cost at each call's model price
    transcribed: int = 0
    refusals: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    image_bytes: int = 0


@dataclass
class PagePlan:
    number: int
    title: str | None
    body: str
    notes: str | None
    png: bytes
    reason: str | None  # why it needs extra work (None = text layer is enough)
    mode: str  # 'describe' (Claude vision) | 'transcribe' (local OCR)
    pdf: Path


def file_sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def where_prefix(course: Course, m: Material) -> str:
    """How a page's vision prompt names where it is from (part of the vision cache key)."""
    title = m.title_override or title_from_filename(m.file.stem)
    return f"{unit(m.kind, m.file_type == 'pptx')}s from \"{title}\" ({m.kind}), course {course.code} {course.title}"


def twin_index(courses: list[Course]) -> dict[str, list[str]]:
    """file hash → the vision `where` of every material with that exact file, across the catalog.
    The same file in several courses (IOH-ETHICS in Accounting and Film; CS slides reused by Software
    Engineering) is described once: later copies reuse the cached description."""
    out: dict[str, list[str]] = {}
    for c in courses:
        for m in c.materials:
            if m.file_type not in TEXT_TYPES:
                out.setdefault(file_sha(m.file), []).append(where_prefix(c, m))
    return out


def content_hash(m: Material, math: bool = False) -> str:
    """Changes when the file, its order, the pipeline or the course's maths mode changes. Turning on
    calculation_heavy re-processes the course so formula pages get the maths transcription (other
    pages come from the vision cache)."""
    h = hashlib.sha256(f"v{PIPELINE_VERSION}|order {m.order}|{'math|' if math else ''}".encode())
    h.update(m.file.read_bytes())
    return h.hexdigest()


def plan_pages(m: Material) -> tuple[list[PagePlan], str]:
    """Render and extract every page; decide which pages need vision or OCR. No API calls."""
    pdf_path = pdf_extract.to_pdf(m.file)
    pdf_pages = pdf_extract.read_pdf(pdf_path)
    is_pptx = m.file_type == "pptx"
    pptx_slides = pptx_extract.extract(m.file) if is_pptx else None
    if pptx_slides is not None and len(pptx_slides) != len(pdf_pages):
        print(f"    ! {m.file.name}: {len(pptx_slides)} visible slides but {len(pdf_pages)} PDF pages; using PDF text only")
        pptx_slides = None

    pdf_template = pdf_extract.repeated_images(pdf_pages)
    pptx_template = pptx_extract.repeated_images(pptx_slides) if pptx_slides else set()
    bodies = [s.body for s in pptx_slides] if pptx_slides else [p.text for p in pdf_pages]
    # If most pages have a broken text layer, the file's encoding is broken: trust no page of it.
    untrusted_file = sum(looks_garbled(b) for b in bodies) > len(bodies) / 2
    plans: list[PagePlan] = []
    for i, page in enumerate(pdf_pages):
        if pptx_slides:
            s = pptx_slides[i]
            title, body, notes = s.title or page.title, s.body, s.notes
            reason = pptx_extract.visual_reason(s, pptx_template)
        else:
            title, body, notes = page.title, page.text, None
            reason = pdf_extract.visual_reason(page, pdf_template)
        mode = "describe"
        if looks_garbled(body) or (untrusted_file and body.strip()):
            mode, reason = "transcribe", "garbled text layer"
        elif len(body) < MIN_TEXT_CHARS and m.kind not in ("slides",) and not pptx_slides:
            # A near-empty PDF page in notes/readings is usually a scan. Slides are often just a title.
            mode, reason = "transcribe", "no text layer"
        elif len(body) < MIN_TEXT_CHARS:
            reason = reason or "little text"
        plans.append(PagePlan(page.number, title, body, notes, page.png, reason, mode, pdf_path))
    return plans, unit(m.kind, is_pptx)


@dataclass
class TextUnit:
    """A chunk of a Word, notebook or code file: no vision; cited by its label."""
    number: int
    title: str | None
    label: str
    body: str
    path: str | None  # full heading path (Word), for the chunk text
    view: dict | None  # what the viewer shows when there is no page image
    page: int | None  # Word: the rendered PDF page the section starts on
    png: bytes | None = None


def plan_text_units(m: Material) -> tuple[list[TextUnit], str]:
    """Word → sections (+ the rendered page each starts on); notebook → cell groups; code → parts."""
    if m.file_type == "docx":
        secs = docx_extract.sections(m.file)
        pages = pdf_extract.read_pdf(pdf_extract.to_pdf(m.file))  # LibreOffice render, for the viewer
        starts = docx_extract.page_of_sections(secs, [p.text for p in pages])
        units, seen = [], set()
        for s, page in zip(secs, starts):
            png = pages[page - 1].png if page not in seen else None
            seen.add(page)
            units.append(TextUnit(s.number, s.title, s.label, s.body, s.path, None, page, png))
        return units, unit(m.kind, False, "docx")
    if m.file_type == "ipynb":
        return [TextUnit(c.number, c.title, c.label, c.body, None, c.view, None) for c in notebook_extract.chunks(m.file)], \
            unit(m.kind, False, "ipynb")
    lang = filetype.language(m.file)
    return [TextUnit(c.number, c.title, c.label, c.body, None, c.view, None)
            for c in code_extract.chunks(m.file, lang)], unit(m.kind, False, "code")


TEXT_TYPES = {"docx", "ipynb", "code"}


def enrich(plans: list[PagePlan], where: str, twins: list[str], stats: Stats, workers: int,
           use_vision: bool, math: bool = False) -> dict[int, tuple[str | None, str | None]]:
    """Returns {page number: (visual_description, transcription)}.

    transcribe → local OCR (Tesseract): verbatim, free, offline. Not Claude: a word-for-word copy of
                 a published reading is exactly what the model declines to produce.
    describe   → Claude vision: diagrams, charts, images, equations.
    """
    out: dict[int, tuple[str | None, str | None]] = {}
    ocr_todo = [p for p in plans if p.mode == "transcribe"]
    # Sequential: MuPDF's OCR (Leptonica) refuses to run on two threads at once.
    for p in ocr_todo:
        stats.transcribed += 1
        out[p.number] = (None, pdf_extract.ocr_page(p.pdf, p.number))
    if not use_vision:
        return out

    describe_todo = [p for p in plans if p.mode == "describe" and p.reason]

    def one(p: PagePlan):
        return p, vision.describe(p.png, f"{where}, page {p.number}", p.body, [f"{w}, page {p.number}" for w in twins],
                                  math=math, model=MATH_VISION_MODEL if math else None)

    with ThreadPoolExecutor(workers) as pool:
        for p, r in pool.map(one, describe_todo):
            stats.vision_calls += 1
            stats.vision_cached += r.cached
            stats.input_tokens += r.input_tokens
            stats.output_tokens += r.output_tokens
            pin, pout = batch.price(MATH_VISION_MODEL if math else VISION_MODEL)
            stats.vision_usd += (r.input_tokens * pin + r.output_tokens * pout) / 1e6
            if r.refused:
                stats.refusals += 1
                print(f"    ! page {p.number}: vision declined ({r.note}); kept its extracted text")
            out[p.number] = (r.text, None)
    return out


def relocate_legacy_images(store: Store, course_id: str) -> int:
    """Images stored before the catalog live under the course code (CSC420/02/1.png), which repeats
    across programmes. Move them under the course id once; a no-op afterwards."""
    rows = store.legacy_images(course_id)
    moves = [(str(r["id"]), r["image_path"], f"{course_id}/{r['image_path'].split('/', 1)[1]}") for r in rows]
    if moves:
        store.move_images(moves)
    return len(moves)


def notify_new_slides(store: Store, course: Course) -> None:
    """New materials in a course: queue the "new slides" email for its students (owner, 24 Nov 2026).
    The app's hourly job sends it within the limits (2 a week per student, 90 a day, unsubscribes)."""
    course_id = store.course_id(course)
    if not course_id:
        return
    try:
        row = store.db.execute("select public.enqueue_course_email(%s, 'newslides') as n", (course_id,)).fetchone()
        print(f"  queued the new-slides email for {row['n']} student(s)")
    except Exception as e:  # before the email migration is pushed, or a DB hiccup: never stop ingestion
        print(f"  (new-slides email not queued: {type(e).__name__}: {str(e)[:120]})")


def ingest_course(store: Store, course: Course, args, stats: Stats) -> None:
    print(f"\n{course.key} — {course.title}, {course.session}  ({len(course.topics)} topics, {len(course.materials)} materials, "
          f"{len(course.skipped)} skipped, {len(course.past_papers)} past papers)")
    dry = args.dry_run
    if dry:
        course_id, session_id = store.course_id(course), None
    else:
        course_id, session_id = store.upsert_course(course)
        moved = relocate_legacy_images(store, course_id)
        if moved:
            print(f"  moved {moved} slide images under the course id")
    topic_ids = {} if dry else store.sync_topics(course_id, course.topics)
    existing = store.existing_materials(course_id)

    # Removals first, so a new material can take over a freed material_order.
    wanted = {m.cmid for m in course.materials}
    for cmid, row in existing.items():
        if cmid not in wanted:
            print(f"  - remove   {row['source_file']}")
            stats.materials["removed"] += 1
            if not dry:
                store.delete_material(str(row["id"]))
                store.delete_images(store.list_images(f"{course_id}/{row['material_order']:02d}/"))

    for m in course.materials:
        title = m.title_override or title_from_filename(m.file.stem)
        if m.file_type == "code" and not m.title_override:
            title += m.file.suffix  # "PlayerMovement.cs": chips read "PlayerMovement.cs · lines 12–48"
        topic_label = m.topic or "(course-level)"
        chash = content_hash(m, course.calculation_heavy)
        ex = existing.get(m.cmid)
        label = f"{m.order:02d} {m.kind:9} {title[:48]:48} → {topic_label}"
        if m.review:
            label += "   [review]"

        # --new-only (29 Nov 2026): a weekly sync adds files; materials already in the database are left as
        # they are even if their hash moved (e.g. calculation_heavy turned on), so the run costs only the new files.
        if ex and args.new_only and not args.force:
            stats.materials["unchanged"] += 1
            continue
        if ex and ex["content_hash"] == chash and not args.force:
            if dry:
                print(f"  = same     {label}")
                stats.materials["unchanged"] += 1
                continue
            topic_id = topic_ids.get(m.topic) if m.topic else None
            rows = store.slides_for(str(ex["id"]))
            rechunked = []
            for r in rows:
                chunk = build_chunk(
                    course_code=course.code, course_title=course.title, topic=m.topic, kind=m.kind,
                    material_title=title, unit_name=unit(m.kind, m.file_type == "pptx", m.file_type),
                    number=r["slide_number"], total=len(rows), title=r["title"], body=r["body_text"],
                    visual=r["visual_description"], notes=r["speaker_notes"], label=r["label"],
                    student_work=m.source == "student",
                )
                if chunk != r["chunk_text"]:
                    rechunked.append((str(r["id"]), chunk))
            meta_changed = (
                str(ex["topic_id"]) if ex["topic_id"] else None) != topic_id or ex["kind"] != m.kind or ex["title"] != title \
                or ex["source_file"] != m.rel_file or ex["lms_section"] != m.section \
                or str(ex["course_session_id"]) != session_id or ex["source"] != m.source
            if rechunked or meta_changed:
                vectors = embed.embed_documents([c for _, c in rechunked]) if rechunked else []
                store.update_material_meta(str(ex["id"]), session_id, topic_id, m, title,
                                           [(sid, c, v) for (sid, c), v in zip(rechunked, vectors)])
                print(f"  ~ metadata {label}  ({len(rechunked)} chunks re-embedded)")
                stats.materials["metadata"] += 1
            else:
                print(f"  = same     {label}")
                stats.materials["unchanged"] += 1
            continue

        t0 = time.time()
        if m.file_type != m.file.suffix.lower().lstrip(".") and filetype.expected_from_extension(m.file) not in (m.file_type, None):
            print(f"    ! {m.file.name} is really a {filetype.SUPPORTED[m.file_type]} file; read as one")
        if m.file_type in TEXT_TYPES:
            ingest_text_material(store, course, m, title, label, ex, chash, course_id, session_id, topic_ids, args, stats)
            continue
        plans, unit_name = plan_pages(m)
        stats.pages += len(plans)
        stats.image_bytes += sum(len(p.png) for p in plans)
        n_vision = sum(1 for p in plans if p.reason and p.mode == "describe")
        n_transcribe = sum(1 for p in plans if p.mode == "transcribe")
        status = "changed" if ex else "new"
        stats.materials[status] += 1
        summary = f"{len(plans)} {unit_name}s, vision {n_vision}" + (f", OCR {n_transcribe}" if n_transcribe else "")
        where = where_prefix(course, m)
        twins = [w for w in args.twins.get(file_sha(m.file), []) if w != where]
        if dry:
            math = course.calculation_heavy
            cached = sum(1 for p in plans if p.reason and p.mode == "describe"
                         and vision.cached_path(p.png, f"{where}, page {p.number}", p.body, [f"{w}, page {p.number}" for w in twins],
                                                math, MATH_VISION_MODEL if math else vision.VISION_MODEL))
            if math:
                stats.math_calls += n_vision - cached
            if cached:
                summary += f" ({cached} already described)"
            print(f"  + {status:8} {label}  [{summary}]")
            stats.vision_calls += n_vision
            stats.vision_cached += cached
            stats.transcribed += n_transcribe
            stats.embed_chars += sum(len(p.body) + 300 for p in plans)
            continue

        results = enrich(plans, where, twins, stats, args.workers, use_vision=not args.no_vision, math=course.calculation_heavy)
        slides: list[SlideRow] = []
        for p in plans:
            visual, transcript = results.get(p.number, (None, None))
            visual, transcript = sanitize(visual), sanitize(transcript)
            p.title, p.notes = sanitize(p.title), sanitize(p.notes)
            body = sanitize(transcript if transcript else p.body) or ""
            chunk = build_chunk(
                course_code=course.code, course_title=course.title, topic=m.topic, kind=m.kind,
                material_title=title, unit_name=unit_name, number=p.number, total=len(plans),
                title=p.title, body=body, visual=visual, notes=p.notes, student_work=m.source == "student",
            )
            slides.append(SlideRow(
                number=p.number, slide_key=slide_key(course.code, m.order, p.number), title=p.title,
                body_text=body or None, visual_description=visual, speaker_notes=p.notes, chunk_text=chunk,
                embedding=None, image_path=image_path(course_id, m.order, p.number), png=p.png,
            ))
        for s, v in zip(slides, embed.embed_documents([s.chunk_text for s in slides])):
            s.embedding = v
        store.upload_images(slides)
        topic_id = topic_ids.get(m.topic) if m.topic else None
        if ex and str(ex["course_session_id"]) != session_id:
            store.delete_material(str(ex["id"]))  # same LMS id carried into a new session: replace, don't collide
        store.replace_material(course_id, session_id, topic_id, m, title, chash, slides)
        # Clean up images the new version no longer has (fewer pages, or a changed material order).
        keep = {s.image_path for s in slides}
        stale = [p for p in store.list_images(f"{course_id}/{m.order:02d}/") if p not in keep]
        if ex and ex["material_order"] != m.order:
            stale += store.list_images(f"{course_id}/{ex['material_order']:02d}/")
        if stale:
            store.delete_images(stale)
        print(f"  + {status:8} {label}  [{summary}]  {time.time() - t0:.0f}s")


def ingest_text_material(store: Store, course: Course, m: Material, title: str, label: str, ex: dict | None, chash: str,
                         course_id: str | None, session_id: str | None, topic_ids: dict, args, stats: Stats) -> None:
    """Word / notebook / code: chunk, embed, store. Word pages are rendered for the viewer; no vision."""
    t0 = time.time()
    units, unit_name = plan_text_units(m)
    status = "changed" if ex else "new"
    stats.materials[status] += 1
    summary = f"{len(units)} {unit_name}s"
    if args.dry_run:
        print(f"  + {status:8} {label}  [{summary}]")
        stats.embed_chars += sum(len(u.body) + 300 for u in units)
        stats.pages += len(units)
        return
    rows: list[SlideRow] = []
    for u in units:
        body = sanitize(u.body) or ""
        chunk = build_chunk(
            course_code=course.code, course_title=course.title, topic=m.topic, kind=m.kind, material_title=title,
            unit_name=unit_name, number=u.number, total=len(units), title=sanitize(u.title), body=body, visual=None, notes=None,
            label=u.path or u.label, student_work=m.source == "student",
        )
        rows.append(SlideRow(
            number=u.number, slide_key=slide_key(course.code, m.order, u.number), title=sanitize(u.title), body_text=body or None,
            visual_description=None, speaker_notes=None, chunk_text=chunk, embedding=None,
            image_path=image_path(course_id, m.order, u.page) if u.page else None, png=u.png, label=u.label, view=u.view,
        ))
    for r, v in zip(rows, embed.embed_documents([r.chunk_text for r in rows])):
        r.embedding = v
    store.upload_images(rows)
    topic_id = topic_ids.get(m.topic) if m.topic else None
    if ex and str(ex["course_session_id"]) != session_id:
        store.delete_material(str(ex["id"]))
    store.replace_material(course_id, session_id, topic_id, m, title, chash, rows)
    keep = {r.image_path for r in rows if r.image_path}
    stale = [p for p in store.list_images(f"{course_id}/{m.order:02d}/") if p not in keep]
    if ex and ex["material_order"] != m.order:
        stale += store.list_images(f"{course_id}/{ex['material_order']:02d}/")
    if stale:
        store.delete_images(stale)
    stats.pages += len(units)
    print(f"  + {status:8} {label}  [{summary}]  {time.time() - t0:.0f}s")


# Cost estimate (dry run). A 1280px page image is ~1,250 tokens; with the prompt and the page's text
# a vision call averages ~2,000 input and ~120 output tokens. Voyage: ~4 characters per token.
EST_VISION_IN, EST_VISION_OUT = 2_000, 120
VOYAGE_USD_PER_MTOK = 0.06


EST_MATH_OUT = 450  # the maths prompt transcribes every line of working


def math_usd(calls: int) -> float:
    pin, pout = batch.price(MATH_VISION_MODEL)
    return calls * (EST_VISION_IN * pin + EST_MATH_OUT * pout) / 1e6


def print_estimate(stats: Stats) -> None:
    paid = stats.vision_calls - stats.vision_cached - stats.math_calls
    vin, vout = paid * EST_VISION_IN, paid * EST_VISION_OUT
    vusd = vin / 1e6 * VISION_USD_PER_MTOK[0] + vout / 1e6 * VISION_USD_PER_MTOK[1]
    musd = math_usd(stats.math_calls)
    print(f"  estimate: {MATH_VISION_MODEL} {stats.math_calls} maths transcriptions (calculation courses) ≈ ${musd:.2f}")
    etok = stats.embed_chars // 4
    eusd = etok / 1e6 * VOYAGE_USD_PER_MTOK
    print(f"            {VISION_MODEL} {paid} paid vision calls ≈ {vin / 1e6:.2f}M in / {vout / 1e6:.2f}M out tokens ≈ ${vusd:.2f}")
    print(f"            voyage-4 ≈ {etok / 1e6:.2f}M tokens ≈ ${eusd:.2f} (an upper bound: unchanged chunks are reused)")
    print(f"            total ≈ ${vusd + musd + eusd:.2f}")


def print_report(rows: list[tuple], dry: bool) -> None:
    """Per course: materials, chunks, vision calls (paid / reused from cache) and cost."""
    if not rows:
        return
    head = "new/changed chunks" if dry else "chunks in DB"
    print(f"\nPer course ({'estimate' if dry else 'this run'}; materials = {'in manifest' if dry else 'in DB'}):")
    print(f"  {'course':52} {'materials':>9} {head:>18} {'vision paid':>11} {'reused':>7} {'cost':>8}")
    for key, mats, chunks, paid, reused, usd in rows:
        print(f"  {key:52} {mats:>9} {chunks:>18} {paid:>11} {reused:>7} {'$' + format(usd, '.3f'):>8}")
    print(f"  {'total':52} {sum(r[1] for r in rows):>9} {sum(r[2] for r in rows):>18} {sum(r[3] for r in rows):>11} "
          f"{sum(r[4] for r in rows):>7} {'$' + format(sum(r[5] for r in rows), '.2f'):>8}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--course", action="append", help="CODE, programme/CODE or institution/programme/CODE (repeatable); default: all")
    ap.add_argument("--dry-run", action="store_true", help="validate and plan; no API calls, no writes")
    ap.add_argument("--force", action="store_true", help="re-process materials even if unchanged (vision stays cached)")
    ap.add_argument("--new-only", action="store_true", help="only materials not in the database yet (existing ones are left as they are)")
    ap.add_argument("--no-vision", action="store_true", help="skip vision calls (text only)")
    ap.add_argument("--remove-course", metavar="COURSE", help="delete a course (programme/CODE if the code is in several programmes) with all its rows and images")
    ap.add_argument("--workers", type=int, default=4, help="parallel vision calls (4 stays under 500K input tokens/min)")
    args = ap.parse_args()

    try:
        courses = load(DATA)
    except ManifestError as e:
        print(f"Data problems (nothing was changed):\n{e}", file=sys.stderr)
        return 1

    store = Store()
    try:
        if args.remove_course:
            rows = store.find_courses(args.remove_course)
            if len(rows) > 1:
                names = ", ".join(f"{r['programme']}/{r['code']}" for r in rows)
                print(f"{args.remove_course} is in several programmes ({names}); name one, e.g. {rows[0]['programme']}/{rows[0]['code']}",
                      file=sys.stderr)
                return 1
            if not rows:
                print(f"{args.remove_course}: was not in the database")
                return 0
            cid = str(rows[0]["id"])
            images = sorted(set(store.list_course_images(cid)) | set(store.slide_image_paths(cid)))
            store.delete_course(cid)
            store.delete_images(images)
            print(f"{rows[0]['institution']}/{rows[0]['programme']}/{rows[0]['code']}: deleted; {len(images)} images removed")
            return 0

        selected = courses
        if args.course:
            unknown = [s for s in args.course if not any(c.matches(s) for c in courses)]
            if unknown:
                print(f"Not in the catalog: {', '.join(unknown)}", file=sys.stderr)
                return 1
            selected = [c for c in courses if any(c.matches(s) for s in args.course)]

        reviews = [(c.key, m) for c in selected for m in c.materials if m.review]
        if reviews:
            print(f"{len(reviews)} manifest rows are marked review (ingested as written — check them):")
            for code, m in reviews:
                print(f"  {code} {m.order:02d} {m.file.name}: {m.review}")

        if not args.dry_run:
            store.upsert_programmes(programmes(DATA))
        args.twins = twin_index(courses)
        stats = Stats()
        t0 = time.time()
        report: list[tuple] = []
        failed: list[str] = []
        for course in selected:
            before = (stats.pages, stats.vision_calls, stats.vision_cached, stats.vision_usd, stats.output_tokens,
                      embed.tokens_used, stats.embed_chars)
            new_before = stats.materials["new"]
            try:
                ingest_course(store, course, args, stats)
                if not args.dry_run and stats.materials["new"] > new_before:
                    notify_new_slides(store, course)
            except Exception as e:  # one unreadable file must not stop a 300-course run
                failed.append(f"{course.key}: {type(e).__name__}: {str(e)[:160]}")
                print(f"  ! FAILED {course.key}: {type(e).__name__}: {str(e)[:160]} (skipped; fix and re-run this course)")
                continue
            d = [a - b for a, b in zip((stats.pages, stats.vision_calls, stats.vision_cached, stats.vision_usd,
                                        stats.output_tokens, embed.tokens_used, stats.embed_chars), before)]
            if args.dry_run:
                paid = d[1] - d[2]
                vision_part = math_usd(paid) if course.calculation_heavy else \
                    paid * (EST_VISION_IN * VISION_USD_PER_MTOK[0] + EST_VISION_OUT * VISION_USD_PER_MTOK[1]) / 1e6
                usd = vision_part + d[6] / 4 / 1e6 * VOYAGE_USD_PER_MTOK
                report.append((course.key, len(course.materials), d[0], paid, d[2], usd))
            else:
                n_mat, n_chunks = store.course_counts(course)
                paid = d[1] - d[2]
                usd = d[3] + d[5] / 1e6 * VOYAGE_USD_PER_MTOK
                report.append((course.key, n_mat, n_chunks, paid, d[2], usd))
        print_report(report, args.dry_run)

        print("\n" + ("Plan (dry run — nothing written)" if args.dry_run else "Done") + f" in {time.time() - t0:.0f}s")
        print("  materials: " + ", ".join(f"{k} {v}" for k, v in stats.materials.items()))
        if stats.pages:
            print(f"  pages processed: {stats.pages}  (images {stats.image_bytes / 1e6:.1f} MB, avg {stats.image_bytes / stats.pages / 1024:.0f} KB)")
        print(f"  OCR: {stats.transcribed} pages   vision: {stats.vision_calls} calls"
              + (f", {stats.vision_cached} already described (free)" if args.dry_run
                 else f", {stats.vision_cached} from cache, {stats.refusals} refused"))
        if failed:
            print(f"\n  {len(failed)} course(s) FAILED and are not in the totals above:")
            for f in failed:
                print(f"    - {f}")
        if args.dry_run:
            print_estimate(stats)
        if not args.dry_run:
            usd = stats.vision_usd
            print(f"  {VISION_MODEL}: {stats.input_tokens} in / {stats.output_tokens} out tokens ≈ ${usd:.3f}")
            print(f"  voyage-4: {embed.tokens_used} tokens, {embed.reused} chunks reused from cache")
        return 0
    finally:
        store.close()


if __name__ == "__main__":
    sys.exit(main())
