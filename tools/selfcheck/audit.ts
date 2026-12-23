import { generic, type Session } from "./lib";

/** What a person would notice about any screen: overflow, cut or faint text, tiny buttons, unnamed controls, leaked junk. */
export async function audit(s: Session, where: string) {
  const mobile = (s.page.viewportSize()?.width ?? 0) < 700;
  const found = await s.page.evaluate((isMobile) => {
    const issues: { kind: string; signature: string; evidence: string }[] = [];
    const add = (kind: string, signature: string, evidence: string) => issues.push({ kind, signature, evidence });
    const root = document.querySelector('[role="dialog"]') ?? document.body;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect(); const c = getComputedStyle(el);
      if (!el.checkVisibility()) return false;
      return r.width > 1 && r.height > 1 && c.visibility !== "hidden" && c.display !== "none" && Number(c.opacity) > 0.05 && !el.closest('[aria-hidden="true"], .sr-only, .leaflet-container');
    };
    const name = (el: Element) => `<${el.tagName.toLowerCase()}> "${(el.textContent ?? "").trim().slice(0, 40)}" .${String((el as HTMLElement).className?.toString?.() ?? "").slice(0, 60)}`;
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) {
      const wide = [...document.querySelectorAll("main *, header *, footer *")].filter((e) => visible(e) && e.getBoundingClientRect().right > vw + 1 && !e.closest(".overflow-x-auto"))[0];
      add("layout-broken", "page scrolls sideways", `${document.documentElement.scrollWidth}px wide in ${vw}px; ${wide ? name(wide) : "?"}`);
    }
    if (root !== document.body && root.scrollWidth > root.clientWidth + 1) add("layout-broken", "dialog scrolls sideways", `${root.scrollWidth} > ${root.clientWidth}`);

    // Text that spills out of the box that holds it.
    for (const el of root.querySelectorAll("p, span, h1, h2, h3, li, dd, button, a, td")) {
      if (!visible(el) || el.children.length > 3 || !el.textContent?.trim()) continue;
      const c = getComputedStyle(el);
      if (c.overflowX === "visible" && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && c.display !== "inline") {
        add("layout-broken", "text spills out of its box", name(el)); break;
      }
    }
    // Colour contrast, WCAG AA, on plain backgrounds.
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    const rgba = (css: string) => { g.clearRect(0, 0, 1, 1); g.fillStyle = css; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = (c: number[]) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
    const mix = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
    const worst = new Map<string, { ratio: number; ev: string }>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement; if (!el || !node.textContent?.trim() || !visible(el) || el.closest(":disabled, option, script, style")) continue;
      const layers: number[][] = []; let skip = false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = getComputedStyle(e); if (c.backgroundImage !== "none" && e !== document.body && e !== document.documentElement) { skip = true; break; }
        if (c.position === "absolute" && e.parentElement?.querySelector("img")) { skip = true; break; }
        const b = rgba(c.backgroundColor); if (b[3] > 0) layers.push(b); if (b[3] > 0.99) break;
      }
      if (skip) continue;
      let bg = [255, 255, 255, 1]; for (const l of layers.reverse()) bg = mix(l, bg);
      const c = getComputedStyle(el); const fg = mix(rgba(c.color), bg);
      const [a, b] = [lum(fg), lum(bg)]; const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const size = parseFloat(c.fontSize); const large = size >= 24 || (size >= 18.6 && Number(c.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5) - 0.05) {
        const key = `${c.color} on ${bg.slice(0, 3).map(Math.round).join(",")}`;
        if (!worst.has(key)) worst.set(key, { ratio, ev: `${ratio.toFixed(2)}:1 ${name(el)}` });
      }
    }
    for (const [key, w] of worst) add("accessibility", `faint text: ${key.replace(/[\d.]+/g, (m) => String(Math.round(Number(m) * 100) / 100))}`, w.ev);

    for (const el of root.querySelectorAll("button, a[href], input, select, textarea, [role=switch], [role=slider]")) {
      if (!visible(el)) continue;
      const i = el as HTMLInputElement;
      const label = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title") || (i.labels?.length ? "l" : "") || (/^(BUTTON|A)$/.test(el.tagName) ? el.textContent?.trim() : "");
      if (!label && i.type !== "hidden") add("accessibility", `control has no name (${el.tagName.toLowerCase()})`, name(el) + ` placeholder=${i.placeholder ?? ""}`);
      if (el.tagName === "BUTTON" && el.textContent?.trim() && el.scrollHeight > el.clientHeight + 6) add("layout-broken", "button is squashed", `${el.clientHeight}px high ${name(el)}`);
      if (isMobile && !el.closest("p, footer") && !el.closest("label")) {
        const r = el.getBoundingClientRect();
        if (r.height < 24 || r.width < 24) add("unpolished", "tap target under 24px", `${Math.round(r.width)}x${Math.round(r.height)} ${name(el)}`);
      }
      if (isMobile && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !/checkbox|radio|range|file/.test(i.type) && parseFloat(getComputedStyle(el).fontSize) < 16)
        add("unpolished", "phone zooms in when a field is tapped (text under 16px)", name(el) + getComputedStyle(el).fontSize);
    }
    for (const img of document.images) if (visible(img) && img.complete && img.naturalWidth === 0) add("layout-broken", "broken image", img.src);
    const text = (root as HTMLElement).innerText;
    const junk = text.match(/\b(undefined|NaN|Invalid Date|\[object Object\]|null)\b|expected \w+, received|-€|€-/);
    if (junk) add("wrong-value", `junk shown on screen: ${junk[0]}`, text.slice(Math.max(0, (junk.index ?? 0) - 60), (junk.index ?? 0) + 80));
    return issues;
  }, mobile);
  const seen = new Set<string>();
  for (const f of found) {
    const key = f.kind + f.signature; if (seen.has(key)) continue; seen.add(key);
    s.t.find(f.kind, f.signature, `${where} (${s.page.viewportSize()?.width}px): ${f.evidence}`);
  }
  if (!found.length) s.t.passed.push(`audit ${generic(where)}`);
}
