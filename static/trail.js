// Trail logic as small pure functions (no DOM), so it can be unit-tested with `node --test`.
//
// State: { current: slug | null, trail: [slug, ...] }   trail[0] is the most recent note.
// Rules: the current note is never in the trail, a note never appears twice, at most `cap` entries.

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

export function isSlug(value) {
  return typeof value === "string" && value.length <= 200 && SLUG.test(value);
}

/** Clean up any list of slugs: drop invalid ones, duplicates and the current note, cap the length. */
export function normalize(trail, current, cap) {
  const out = [];
  const max = Math.max(0, cap);
  for (const slug of trail || []) {
    if (out.length >= max) break;
    if (!isSlug(slug) || slug === current || out.includes(slug)) continue;
    out.push(slug);
  }
  return out;
}

/**
 * Open `target` from `state`. The note being left goes to the top of the trail; if `target` was in the
 * trail it is taken out of it (so re-opening a history entry and following a link behave the same).
 */
export function open(state, target, cap) {
  if (!isSlug(target)) return state;
  if (target === state.current) return { current: target, trail: normalize(state.trail, target, cap) };
  const trail = state.current ? [state.current, ...state.trail] : [...state.trail];
  return { current: target, trail: normalize(trail, target, cap) };
}

/** Bring back the trail entry at `index` (0 = most recent). */
export function restore(state, index, cap) {
  const target = state.trail[index];
  return target === undefined ? state : open(state, target, cap);
}

/** "a,b,c" (from the URL) -> ["a", "b", "c"], cleaned up. */
export function parse(param, current, cap) {
  if (!param) return [];
  const parts = String(param).split(",").map((s) => {
    try { return decodeURIComponent(s.trim()); } catch { return ""; }
  });
  return normalize(parts, current, cap);
}

/** ["a", "b"] -> "a,b" (slugs are URL-safe, so no escaping is needed). */
export function format(trail) {
  return trail.filter(isSlug).join(",");
}

/** The address for a state: the note's own URL plus ?trail=..., keeping any #anchor. */
export function href(noteUrl, trail, hash = "") {
  const query = trail.length ? `?trail=${format(trail)}` : "";
  return `${noteUrl}${query}${hash || ""}`;
}
