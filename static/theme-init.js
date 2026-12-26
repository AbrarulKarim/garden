// Runs before the page renders: mark that JavaScript is available (so the first paint already uses the
// interactive layout), apply a chosen theme so it never flashes the other one, and let ?palette=name
// preview another colour palette (remembered in this browser; ?palette=default forgets it).
document.documentElement.classList.add("js");
try {
  const t = localStorage.getItem("theme");
  if (t === "dark" || t === "light") document.documentElement.dataset.theme = t;
  const asked = new URLSearchParams(location.search).get("palette");
  if (asked !== null) {
    if (/^[a-z]+$/.test(asked) && asked !== "default") localStorage.setItem("palette", asked);
    else localStorage.removeItem("palette");
  }
  const p = localStorage.getItem("palette");
  if (p && /^[a-z]+$/.test(p)) document.documentElement.dataset.palette = p;
} catch { /* storage unavailable: follow the system setting and the site's palette */ }
