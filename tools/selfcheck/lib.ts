/**
 * Self-check core: findings, ranking, report, and a browser session that behaves like a person.
 * Everything goes through the real screens; only checks read the page's own output.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { chromium, type Browser, type BrowserContext, type Locator, type Page, type Request } from "playwright-core";

export const BASE = process.env.SELFCHECK_URL ?? "http://localhost:3100";
const CHROMIUM =
  process.env.CHROMIUM_PATH ??
  `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1148/chrome-mac/headless_shell`;

/** How bad each kind is. Agreed with the owner: privacy first, then wrong data, and looks rank with crashes. */
export const WEIGHT: Record<string, number> = {
  "role-leak": 10,
  "wrong-value": 6,
  "data-lost": 6,
  crash: 5,
  "layout-broken": 5,
  "unpolished": 4,
  "action-wrong-effect": 4,
  "role-blocked": 4,
  "stuck": 4,
  "bad-message": 3,
  accessibility: 3,
  "text-missing": 2,
  refused: 1,
  warning: 0.5,
};

export interface Finding { kind: string; signature: string; evidence: string }
export interface CaseSpec { persona: string; why: string; run: (t: Case) => Promise<void> }
export type Viewport = "phone" | "small" | "desktop";
const VIEWPORTS = {
  phone: { width: 390, height: 844 },
  small: { width: 360, height: 740 },
  desktop: { width: 1440, height: 900 },
};

export class Case {
  findings: Finding[] = [];
  evidence: string[] = [];
  sessions: Session[] = [];
  passed: string[] = [];
  constructor(readonly n: number, readonly spec: CaseSpec, readonly browser: Browser, readonly out: string, readonly runId: string, readonly seed: number) {}

  find(kind: string, signature: string, evidence: unknown) {
    if (!(kind in WEIGHT)) throw new Error(`unknown kind ${kind}`);
    this.findings.push({ kind, signature, evidence: String(evidence).replace(/\s+/g, " ").slice(0, 320) });
  }
  /** Records a finding unless `ok`. Returns ok so steps can branch. */
  expect(ok: unknown, kind: string, signature: string, evidence: unknown = "") {
    if (ok) this.passed.push(signature);
    else this.find(kind, signature, evidence);
    return Boolean(ok);
  }
  email(name: string) { return `${name}.${this.runId}.${this.n}@selfcheck.test`; }

  async session(who: string, viewport: Viewport = "phone"): Promise<Session> {
    const mobile = viewport !== "desktop";
    const context = await this.browser.newContext({
      viewport: VIEWPORTS[viewport], isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1,
      timezoneId: "Asia/Nicosia", locale: "en-GB", serviceWorkers: "block",
    });
    // Third-party tiles are not under test and must not be hammered.
    await context.route(/tile\.openstreetmap\.org/, (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: PIXEL }));
    // tsx compiles with keepNames, so code sent into the page calls a helper the page lacks.
    await context.addInitScript("globalThis.__name = (f) => f");
    const session = new Session(this, who, context, await context.newPage());
    this.sessions.push(session);
    return session;
  }
}
const PIXEL = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path fill="#e8e6df" stroke="#d5d2c8" d="M0 0h256v256H0z"/></svg>';

export interface PlaceInput { name: string; city?: string; category?: string; area?: string; min?: string; max?: string; tags?: string; note?: string; reason?: string; list?: string; maps?: string; cuisines?: string[]; address?: string }
export interface VisitInput { date?: string; rating?: number; spend?: string; people?: string; thoughts?: string; tags?: string; occasion?: string; again?: boolean; dishes?: { name: string; rating?: number; price?: string; comment?: string }[] }

export class Session {
  actions: { url: string; id: string; body: string; type: string }[] = [];
  quiet = false;
  constructor(readonly t: Case, readonly who: string, readonly context: BrowserContext, readonly page: Page) {
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => { if (!this.quiet) t.find("crash", `script error: ${generic(e.message)}`, `${who} on ${this.path()}: ${e.message}`); });
    page.on("response", (r) => {
      if (r.status() >= 500 && r.url().startsWith(BASE) && !this.quiet)
        t.find("crash", `${r.request().method()} ${generic(new URL(r.url()).pathname)} -> ${r.status()}`, `${who} on ${this.path()}`);
    });
    page.on("request", (r: Request) => {
      const id = r.headers()["next-action"];
      if (id && r.method() === "POST") this.actions.push({ url: r.url(), id, body: r.postData() ?? "", type: r.headers()["content-type"] ?? "" });
    });
  }
  path() { try { return new URL(this.page.url()).pathname; } catch { return "?"; } }

  async goto(path: string) {
    const response = await this.page.goto(BASE + path, { waitUntil: "domcontentloaded" });
    await this.settle();
    return response?.status() ?? 0;
  }
  async settle() {
    await this.page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => undefined);
    // A loading placeholder is not the page yet.
    const waited = await this.page.waitForFunction(() => !document.querySelector(".shimmer"), undefined, { timeout: 8000 }).then(() => true, () => false);
    if (!waited && !this.quiet) this.t.find("stuck", `still loading after 8 seconds on ${generic(this.path())}`, this.who);
    const text = await this.text();
    if (/Something went wrong/.test(text))
      this.t.find("crash", `error screen on ${generic(this.path())}`, `${this.who}: ${text.slice(text.indexOf("Something went wrong"), text.indexOf("Something went wrong") + 200)}`);
  }
  async text() { return (await this.page.locator("body").innerText().catch(() => "")) || ""; }
  async main() { return (await this.page.locator("main").first().innerText().catch(() => "")) || ""; }
  async shot(name: string, fullPage = true) {
    const file = `case-${String(this.t.n).padStart(2, "0")}-${this.who}-${name}.png`;
    await this.page.screenshot({ path: `${this.t.out}/${file}`, fullPage, animations: "disabled" }).catch(() => undefined);
    this.t.evidence.push(file);
  }

  async signUp(name: string, email: string, password = "selfcheck-pass-1") {
    await this.goto("/login");
    await this.page.getByRole("tab", { name: "Create account" }).click();
    const form = this.page.getByRole("tabpanel");
    await form.locator('[name="name"]').fill(name);
    await form.locator('[name="email"]').fill(email);
    await form.locator('[name="password"]').fill(password);
    await form.getByRole("button", { name: "Create account" }).click();
    await this.page.waitForURL(`${BASE}/`, { timeout: 15000 }).catch(() => undefined);
    await this.settle();
    return this.path() === "/";
  }
  async signIn(email: string, password = "selfcheck-pass-1") {
    await this.goto("/login");
    const form = this.page.getByRole("tabpanel");
    await form.locator('[name="email"]').fill(email);
    await form.locator('[name="password"]').fill(password);
    await form.getByRole("button", { name: "Sign in" }).click();
    await this.page.waitForURL(`${BASE}/`, { timeout: 6000 }).catch(() => undefined);
    await this.settle();
    return this.path() === "/";
  }

  dialog() { return this.page.getByRole("dialog"); }
  /** The control under a visible field label, found the way a person finds it. */
  field(label: string, scope: Locator = this.dialog()) {
    return scope.locator(`div:has(> label:text-is("${label}"))`).last().locator("input, select, textarea").first();
  }
  async openAdd() {
    await this.page.locator("header").getByRole("button", { name: /^Add/ }).click();
    await this.dialog().waitFor();
  }
  async search(text: string) {
    const box = this.dialog().getByPlaceholder(/Tocayo/);
    const answer = this.page.waitForResponse((r) => r.url().includes("/api/places/search") && r.url().includes(new URLSearchParams({ q: text.trim() }).toString()), { timeout: 8000 }).catch(() => null);
    await box.fill(text);
    const response = await answer;
    await this.page.waitForTimeout(80);
    return (response ? ((await response.json().catch(() => ({}))) as { results?: SearchHit[] }).results : undefined) ?? [];
  }
  async addManual(p: PlaceInput, submit = true): Promise<string | null> {
    await this.openAdd();
    await this.dialog().getByRole("button", { name: /Add the place manually/ }).click();
    await this.field("Name").fill(p.name);
    if (p.category) await this.field("Category").selectOption({ label: p.category });
    if (p.city !== undefined) await this.field("City").selectOption(p.city);
    if (p.area) await this.field("Area").fill(p.area);
    if (p.address) await this.field("Address").fill(p.address);
    if (p.maps) await this.field("Google Maps link").fill(p.maps);
    for (const cuisine of p.cuisines ?? []) await this.pickCuisine(cuisine);
    if (p.min !== undefined) await this.field("Expected spend from").fill(p.min);
    if (p.max !== undefined) await this.field("Expected spend to").fill(p.max);
    if (p.tags) await this.field("Personal tags").fill(p.tags);
    if (p.reason) await this.field("Why I saved it").fill(p.reason);
    if (p.note) await this.field("Note").fill(p.note);
    if (p.list) await this.field("List").selectOption({ label: p.list });
    if (!submit) return null;
    return this.savePlace();
  }
  async pickCuisine(name: string) {
    await this.dialog().getByPlaceholder(/Search cuisines/).fill(name);
    await this.dialog().getByRole("button", { name, exact: true }).last().click();
  }
  async savePlace(): Promise<string | null> {
    await this.dialog().getByRole("button", { name: /^Save (place|anyway)$/ }).click();
    await this.page.waitForURL(/\/places\/plc_/, { timeout: 7000 }).catch(() => undefined);
    await this.settle();
    return this.path().match(/^\/places\/(plc_[^/]+)$/)?.[1] ?? null;
  }
  async fillVisit(v: VisitInput) {
    const d = this.dialog();
    if (v.date) await this.field("Date").fill(v.date);
    if (v.occasion) await this.field("Occasion").selectOption({ label: v.occasion });
    if (v.people !== undefined) await this.field("People").fill(v.people);
    if (v.rating) await d.getByRole("button", { name: `${v.rating} star${v.rating === 1 ? "" : "s"}` }).first().click();
    if (v.spend !== undefined) await this.field("Spend per person").fill(v.spend);
    if (v.tags) await this.field("Tags").fill(v.tags);
    if (v.again === false) await d.getByRole("button", { name: "No", exact: true }).click();
    if (v.thoughts) await this.field("Thoughts").fill(v.thoughts);
    for (const [i, dish] of (v.dishes ?? []).entries()) {
      if (i > 0) await d.getByRole("button", { name: "Add another dish" }).click();
      const card = d.locator("div.rounded-2xl.border:has(> label:has-text('Standout highlight'))").nth(i);
      await card.locator("input").first().fill(dish.name);
      if (dish.price !== undefined) await this.field("Price", card).fill(dish.price);
      if (dish.rating) await card.getByRole("button", { name: `${dish.rating} star${dish.rating === 1 ? "" : "s"}` }).click();
      if (dish.comment) await card.getByPlaceholder(/Short comment/).fill(dish.comment);
    }
  }
  async openLog() {
    await this.page.getByRole("button", { name: /^Log (first|another) visit$/ }).first().click();
    await this.dialog().waitFor();
  }
  /** Saves the open visit form; resolves to the error shown, or null when it saved. */
  async saveVisit(): Promise<string | null> {
    await this.dialog().getByRole("button", { name: /^Save (visit|changes)$/ }).click();
    await Promise.race([
      this.dialog().waitFor({ state: "hidden", timeout: 8000 }),
      this.dialog().getByRole("alert").waitFor({ timeout: 8000 }),
    ]).catch(() => undefined);
    if (await this.dialog().isVisible()) {
      const alert = this.dialog().getByRole("alert").first(); await this.page.waitForTimeout(400);
      const box = await alert.boundingBox().catch(() => null); const height = this.page.viewportSize()?.height ?? 0;
      if (box && (box.y < 0 || box.y > height - 40)) this.t.find("bad-message", "a form error appears off screen", `y=${Math.round(box.y)} of ${height}`);
    }
    if (await this.dialog().isVisible())
      return (await this.dialog().getByRole("alert").first().innerText({ timeout: 500 }).catch(() => "")) || "(nothing shown)";
    await this.settle();
    await this.page.waitForTimeout(150);
    return null;
  }
  async logVisit(v: VisitInput) { await this.openLog(); await this.fillVisit(v); return this.saveVisit(); }

  /** Sends another person's exact server request from this person's browser: a true permission test. */
  async replay(action: { url: string; id: string; body: string; type: string }) {
    return this.page.evaluate(async (a) => {
      const r = await fetch(a.url, { method: "POST", headers: { "next-action": a.id, accept: "text/x-component", "content-type": a.type }, body: a.body, redirect: "manual" });
      return { status: r.status, text: (await r.text()).slice(0, 1500) };
    }, action);
  }
  async audit(where: string) { const { audit } = await import("./audit"); await audit(this, where); }
}
export interface SearchHit { name: string; city: string | null; category: string; cuisines: string[]; providerPlaceId: string; address: string | null }

/** Strip ids, numbers and quoted values so one defect has one signature. */
export function generic(s: string) {
  return s.replace(/plc_[\w-]+|vis_[\w-]+|circle_[\w-]+/g, ":id").replace(/["“'`][^"”'`]{1,80}["”'`]/g, "'…'").replace(/\d+/g, "#").slice(0, 110);
}

export async function runCases(all: CaseSpec[], opts: { only?: number[]; jobs: number; runs: string; seed: number }) {
  const health = await fetch(`${BASE}/api/health`).then((r) => r.json(), () => null) as { status?: string } | null;
  if (health?.status !== "ok") { console.error(`${BASE} is not healthy; not starting. Run tools/selfcheck/stack.sh up`); process.exit(1); }
  if (!/^http:\/\/localhost:(?!3000\b)\d+$/.test(BASE)) { console.error("Refusing: the self-check only runs against its own local copy, never the real app."); process.exit(1); }
  const runId = new Date().toISOString().slice(5, 19).replace(/\D/g, "");
  const out = `${opts.runs}/${runId}`;
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROMIUM, headless: true });
  const queue = all.map((spec, i) => ({ spec, n: i + 1 })).filter((c) => !opts.only || opts.only.includes(c.n));
  const results: Case[] = [];
  await Promise.all(Array.from({ length: opts.jobs }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const c = new Case(item.n, item.spec, browser, out, runId, opts.seed);
      try { await c.spec.run(c); }
      catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        c.find("stuck", `could not finish: ${generic(m.split("\n")[0])}`, m.slice(0, 300));
        for (const s of c.sessions) await s.shot("stuck");
      }
      for (const s of c.sessions) await s.context.close().catch(() => undefined);
      results.push(c);
      appendFileSync(`${out}/results.jsonl`, JSON.stringify({ case: c.n, persona: c.spec.persona, why: c.spec.why, passed: c.passed.length, findings: c.findings, evidence: c.evidence }) + "\n");
      console.log(`${String(c.n).padStart(2)} ${c.findings.length ? `✗ ${c.findings.length}` : "✓  "} ${c.passed.length} ok  ${c.spec.persona}: ${c.spec.why}`);
    }
  }));
  await browser.close();
  results.sort((a, b) => a.n - b.n);
  const ranked = report(results, out, runId, opts.seed);
  console.log(`\n${results.length} cases, ${results.reduce((n, c) => n + c.passed.length, 0)} checks passed, ${ranked.length} distinct weaknesses → ${out}/report.md`);
  for (const r of ranked) console.log(`${String(r.score).padStart(5)}  ${r.kind.padEnd(20)} ${r.signature}  [${r.cases.join(",")}]\n${" ".repeat(28)}${r.evidence.slice(0, 210)}`);
  return ranked;
}

function report(results: Case[], out: string, runId: string, seed: number) {
  const groups = new Map<string, { kind: string; signature: string; cases: Set<number>; evidence: string }>();
  for (const c of results) for (const f of c.findings) {
    const g = groups.get(`${f.kind}|${f.signature}`) ?? { kind: f.kind, signature: f.signature, cases: new Set<number>(), evidence: f.evidence };
    g.cases.add(c.n); groups.set(`${f.kind}|${f.signature}`, g);
  }
  const ranked = [...groups.values()].map((g) => ({ ...g, cases: [...g.cases], score: WEIGHT[g.kind] * g.cases.size })).sort((a, b) => b.score - a.score);
  const cell = (s: string) => s.replace(/\|/g, "/");
  writeFileSync(`${out}/report.md`, [
    `# Self-check ${runId}`, "", `${results.length} cases against ${BASE}, seed ${seed}.`, "",
    "| score | kind | what | cases | example |", "|---|---|---|---|---|",
    ...ranked.map((r) => `| ${r.score} | ${r.kind} | ${cell(r.signature)} | ${r.cases.join(", ")} | ${cell(r.evidence)} |`), "",
    "| # | persona | what | checks passed | findings | evidence |", "|---|---|---|---|---|---|",
    ...results.map((c) => `| ${c.n} | ${c.spec.persona} | ${c.spec.why} | ${c.passed.length} | ${c.findings.length} | ${c.evidence.join(" ")} |`), "",
  ].join("\n"));
  return ranked;
}
