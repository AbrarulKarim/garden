// Live Markdown styling for the scratchpad: turns Markdown text into HTML, one <div> per line.
// The Markdown characters stay in the output (wrapped in .md-mark, hidden by CSS except on the line being
// edited), so the text of the HTML is always exactly the input; the editor relies on that to map the caret.
// Everything from the user is escaped; only the tags created here are HTML. No DOM: unit-tested in Node.

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
const mark = (s) => (s ? `<span class="md-mark">${esc(s)}</span>` : "");

function noteLink(text, target) {
  const name = target.split("#")[0].trim();
  return `<span class="md-link" data-target="${esc(name)}">${esc(text)}</span>`;
}
const extLink = (text, href) => `<span class="md-ext" data-href="${esc(href)}">${esc(text)}</span>`;

const INLINE = new RegExp([
  "(`[^`\\n]+`)",                                   // 1 code
  "(\\[\\[[^\\[\\]\\n]+\\]\\])",                      // 2 [[wikilink]] / [[target|alias]]
  "(\\[[^\\[\\]\\n]+\\]\\([^()\\s]+\\))",             // 3 [text](url)
  "(\\*\\*[^*\\n]+\\*\\*)",                          // 4 **bold**
  "(==[^=\\n]+==)",                                  // 5 ==highlight==
  "((?<![\\w*])\\*[^*\\s](?:[^*\\n]*[^*\\s])?\\*(?![\\w*]))", // 6 *italic*
  "((?<![\\w_])_[^_\\s](?:[^_\\n]*[^_\\s])?_(?![\\w_]))",     // 7 _italic_
  "(https?:\\/\\/[^\\s<>()\\[\\]]*[^\\s<>()\\[\\].,;:!?'\"])", // 8 bare URL
].join("|"), "g");

export function renderInline(src) {
  let out = "", last = 0, m;
  INLINE.lastIndex = 0;
  while ((m = INLINE.exec(src))) {
    const t = m[0];
    out += esc(src.slice(last, m.index));
    if (m[1]) {
      out += `<code class="md-code">${mark("`")}${esc(t.slice(1, -1))}${mark("`")}</code>`;
    } else if (m[2]) {
      const inner = t.slice(2, -2);
      const bar = inner.indexOf("|");
      out += mark("[[") + (bar === -1 ? noteLink(inner, inner)
        : mark(inner.slice(0, bar + 1)) + noteLink(inner.slice(bar + 1), inner.slice(0, bar))) + mark("]]");
    } else if (m[3]) {
      const split = t.indexOf("](");
      const href = t.slice(split + 2, -1);
      out += mark("[") + extLink(t.slice(1, split), href) + mark(`](${href})`);
    } else if (m[4]) {
      out += mark("**") + `<strong>${esc(t.slice(2, -2))}</strong>` + mark("**");
    } else if (m[5]) {
      out += mark("==") + `<mark>${esc(t.slice(2, -2))}</mark>` + mark("==");
    } else if (m[6] || m[7]) {
      out += mark(t[0]) + `<em>${esc(t.slice(1, -1))}</em>` + mark(t[0]);
    } else {
      out += extLink(t, t);
    }
    last = INLINE.lastIndex;
  }
  return out + esc(src.slice(last));
}

/** Markdown text -> HTML, one <div class="md-line ..."> per line (empty lines get a <br>). */
export function renderLines(text) {
  let fence = false;
  return String(text).split("\n").map((line) => {
    let cls = "md-line", body, m;
    if (/^\s*(```|~~~)/.test(line)) {
      cls += " md-fence";
      body = mark(line);
      fence = !fence;
    } else if (fence) {
      cls += " md-codeblock";
      body = esc(line);
    } else if ((m = /^(#{1,6})(\s+)(.*)$/.exec(line))) {
      cls += ` md-h md-h${m[1].length}`;
      body = mark(m[1] + m[2]) + renderInline(m[3]);
    } else if ((m = /^(\s*(?:>\s?)+)(.*)$/.exec(line))) {
      cls += " md-quote";
      if (/^(—|--|–)\s/.test(m[2])) cls += " md-cite";
      body = mark(m[1]) + renderInline(m[2]);
    } else if ((m = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?(.*)$/.exec(line))) {
      cls += " md-li";
      if (m[4] && /x/i.test(m[4])) cls += " md-done";
      const kind = /\d/.test(m[2]) ? "ol" : "ul";
      const task = m[4] ? `<span class="md-task${/x/i.test(m[4]) ? " checked" : ""}">${esc(m[4])}</span>` : "";
      body = esc(m[1]) + `<span class="md-bullet ${kind}">${esc(m[2])}</span>` + esc(m[3]) + task + renderInline(m[5]);
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      cls += " md-hr";
      body = mark(line);
    } else {
      body = renderInline(line);
    }
    return `<div class="${cls}">${body || "<br>"}</div>`;
  }).join("");
}

/** What Enter should insert after `before` (the current line up to the caret): continue lists and quotes. */
export function continuation(lineBefore) {
  const li = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?/.exec(lineBefore);
  if (li) {
    if (lineBefore === li[0]) return { endList: true };
    const bullet = li[3] ? `${Number(li[3]) + 1}${li[4]}` : li[2];
    return { insert: `\n${li[1]}${bullet}${li[5]}${li[6] ? "[ ] " : ""}` };
  }
  const q = /^(\s*(?:>\s?)+)/.exec(lineBefore);
  if (q) {
    if (lineBefore === q[0]) return { endList: true };
    if (/^(—|--|–)\s/.test(lineBefore.slice(q[0].length))) return { insert: "\n" };   // after "> — source" the quote is over
    return { insert: `\n${q[1].endsWith(" ") ? q[1] : q[1] + " "}` };
  }
  return { insert: "\n" };
}
