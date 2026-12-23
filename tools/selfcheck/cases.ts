import { execFileSync } from "node:child_process";
import { BASE, type Case, type CaseSpec, type Session, type VisitInput } from "./lib";

/** All people, places and visits here are invented. The only real data is the public OpenStreetMap catalogue. */
const HOSTILE = `<img src=x onerror=alert(1)> "quotes" & 'apostrophes'; DROP TABLE places;--`;
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const MAPS = (lat: number, lng: number) => `https://www.google.com/maps/place/X/@${lat},${lng},17z`;
const sql = (q: string) => execFileSync("docker", ["exec", "trapezi-selfcheck-db", "psql", "-U", "selfcheck", "-d", "selfcheck", "-At", "-c", q], { encoding: "utf8" }).trim();
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const PAGES = ["/", "/places", "/places?view=map", "/decide", "/map", "/profile", "/profile/data-status", "/profile/review-queue"];

async function circleWith(t: Case, owner: Session, email: string, name = "Sunday lunch") {
  await owner.goto("/profile");
  await owner.page.getByLabel("Circle name").fill(name);
  await owner.page.getByRole("button", { name: "Create circle" }).click();
  await owner.page.waitForTimeout(700); await owner.settle();
  await owner.goto("/profile");
  t.expect((await owner.main()).includes(name), "action-wrong-effect", "a new circle does not appear", "");
  await owner.page.getByLabel(`Email for ${name}`).fill(email);
  await owner.page.getByRole("button", { name: /^Invite$/ }).last().click();
  await owner.page.waitForTimeout(700); await owner.settle();
  return owner.main();
}
async function accept(member: Session) {
  await member.goto("/profile");
  const button = member.page.getByRole("button", { name: /^(Accept|Join)/ }).first();
  if (await button.isVisible().catch(() => false)) { await button.click(); await member.page.waitForTimeout(700); await member.settle(); return true; }
  return false;
}

export const CASES: CaseSpec[] = [
  { persona: "New user", why: "signs up and visits every empty screen", run: async (t) => {
    const s = await t.session("maria");
    t.expect(await s.signUp("Maria Test", t.email("maria")), "stuck", "sign-up does not reach home", await s.text());
    t.expect(/Good (morning|afternoon|evening), Maria/.test(await s.main()), "text-missing", "no greeting after sign-up");
    for (const p of PAGES) {
      t.expect((await s.goto(p)) === 200, "crash", `empty ${p} does not open`, p);
      await s.audit(`empty ${p}`);
    }
    await s.goto("/profile"); await s.shot("profile-empty");
    await s.goto("/"); await s.shot("home-empty");
  } },
  { persona: "New user", why: "finds a real venue by name and saves it", run: async (t) => {
    const s = await t.session("maria");
    await s.signUp("Maria Test", t.email("maria"));
    const [id, name, city, phone] = sql("select provider_place_id, name, city, phone from osm_places where phone is not null and website like 'http%' and opening_hours like 'Mo-Su %' and length(name) > 8 and name ~ '^[A-Za-z ]+$' and (select count(*) from osm_places twin where twin.name ilike '%' || osm_places.name || '%') = 1 order by name limit 1").split("|");
    await s.openAdd();
    const hits = await s.search(name);
    t.expect(hits.some((h) => h.providerPlaceId === id), "text-missing", "a real venue is not found by its exact name", name);
    await s.shot("search", false); await s.audit("add dialog, results");
    await s.dialog().locator("button", { hasText: name }).first().click();
    await s.audit("add dialog, details"); await s.shot("details", false);
    const saved = await s.savePlace();
    if (!t.expect(saved, "stuck", "saving a found venue does not open it", await s.dialog().innerText().catch(() => ""))) return;
    const text = await s.main();
    for (const [what, value] of Object.entries({ name, city, phone })) t.expect(text.includes(value), "wrong-value", `saved venue lost its ${what}`, value);
    await s.audit("place page, new"); await s.shot("place");
    await s.openAdd(); await s.search(name);
    t.expect(/Saved/.test(await s.dialog().innerText()), "text-missing", "an already saved venue is not marked in search");
  } },
  { persona: "Hurried phone user", why: "logs a visit with commas and cents, then a second one", run: async (t) => {
    const s = await t.session("nikos", "small");
    await s.signUp("Nikos Test", t.email("nikos"));
    await s.addManual({ name: "Taverna Alpha", city: "Limassol", category: "Restaurant" });
    await s.openLog(); await s.audit("visit form"); await s.shot("visit-form", false);
    await s.fillVisit({ rating: 4, spend: "12,50", people: "3", occasion: "Date night", tags: "windy table", thoughts: "Lovely evening", again: false, dishes: [{ name: "Halloumi", rating: 5, price: "8,50", comment: "squeaky" }, { name: "Dips", rating: 2, price: "4" }] });
    const error = await s.saveVisit();
    t.expect(error === null, "refused", "an ordinary visit is refused", error);
    let text = await s.main();
    t.expect(/€12[.,]50/.test(text), "wrong-value", "spend is shown rounded, not as entered", text.match(/€[\d.,]+ per person/)?.[0]);
    t.expect(/€8[.,]50/.test(text), "wrong-value", "dish price is shown rounded, not as entered", text.match(/€9\b/)?.[0]);
    for (const w of ["Halloumi", "squeaky", "Lovely evening", "3 people", "Date night", "Not again", "windy table"]) t.expect(text.includes(w), "data-lost", "part of a visit is missing after saving", w);
    await s.audit("place page, visited"); await s.shot("visited");
    await s.openLog();
    const left = { tags: await s.field("Tags").inputValue(), occasion: await s.field("Occasion").inputValue(), people: await s.field("People").inputValue(), again: await s.dialog().getByRole("button", { name: "Yes", exact: true }).getAttribute("aria-pressed"), thoughts: await s.field("Thoughts").inputValue() };
    t.expect(!left.tags && !left.occasion && !left.people && left.again === "true" && !left.thoughts, "wrong-value", "the next visit starts with answers from the last one", JSON.stringify(left));
    await s.page.keyboard.press("Escape");
    await s.goto("/"); text = await s.main();
    t.expect(/€12[.,]50\/person/.test(text), "wrong-value", "home shows spend in a different format", text.match(/€[\d.,]+\/person/)?.[0]);
  } },
  { persona: "Hurried phone user", why: "loses signal while saving, and double-taps", run: async (t) => {
    const s = await t.session("nikos");
    await s.signUp("Nikos Test", t.email("nikos"));
    await s.openAdd(); await s.dialog().getByRole("button", { name: /manually/ }).click();
    await s.field("Name").fill("Signal Cafe");
    s.quiet = true; await s.context.setOffline(true);
    await s.dialog().getByRole("button", { name: "Save place" }).click(); await s.page.waitForTimeout(1500);
    const usable = await s.dialog().getByRole("button", { name: "Save place" }).isEnabled().catch(() => false);
    const said = await s.dialog().getByRole("alert").first().innerText({ timeout: 500 }).catch(() => "");
    t.expect(usable && said, "stuck", "adding a place with no signal hangs with no message", `usable=${usable} said=${said}`);
    await s.shot("offline", false);
    await s.context.setOffline(false); s.quiet = false;
    if (!usable) { await s.goto("/places"); await s.openAdd(); await s.dialog().getByRole("button", { name: /manually/ }).click(); await s.field("Name").fill("Signal Cafe"); }
    await s.savePlace();
    await s.openLog(); await s.fillVisit({ rating: 5 });
    await s.dialog().getByRole("button", { name: "Save visit" }).dblclick(); await s.page.waitForTimeout(1500); await s.settle();
    await s.goto(s.path());
    t.expect(/1 visit\b/.test(await s.main()), "wrong-value", "a double tap saves the visit twice", (await s.main()).match(/\d+ visits?/)?.[0]);
    // Offline for the buttons that change things on the place page.
    s.quiet = true; await s.context.setOffline(true);
    await s.page.getByRole("button", { name: "Favourite", exact: true }).click(); await s.page.waitForTimeout(1200);
    const stuck = await s.page.getByRole("button", { name: "Favourite", exact: true }).isDisabled().catch(() => true);
    t.expect(!stuck && /could not|try again|offline|connection/i.test(await s.text()), "stuck", "changing a list with no signal hangs or fails silently", `disabled=${stuck}`);
    await s.context.setOffline(false);
  } },
  { persona: "Hurried phone user", why: "closes a half-filled form by accident", run: async (t) => {
    const s = await t.session("nikos");
    await s.signUp("Nikos Test", t.email("nikos"));
    await s.addManual({ name: "Accident Bar" });
    await s.openLog(); await s.fillVisit({ thoughts: "Half a review", rating: 3 });
    await s.page.keyboard.press("Escape"); await s.page.waitForTimeout(400);
    const confirm = await s.dialog().isVisible().catch(() => false);
    if (!confirm) { await s.openLog(); t.expect((await s.field("Thoughts").inputValue()) === "Half a review", "data-lost", "closing the visit form by accident loses what was typed"); }
    await s.dialog().getByRole("button", { name: "Cancel" }).click(); await s.page.waitForTimeout(300);
    await s.openAdd(); await s.dialog().getByRole("button", { name: /manually/ }).click();
    await s.field("Name").fill("Half a place"); await s.field("Note").fill("Long note I typed");
    await s.page.mouse.click(10, 10); await s.page.waitForTimeout(500);
    const open = await s.dialog().isVisible().catch(() => false);
    t.expect(open, "data-lost", "tapping outside the add form throws away what was typed", "dialog closed with typed text");
  } },
  { persona: "Careful record-keeper", why: "random visits; every average must match", run: async (t) => {
    const r = rng(t.seed); const s = await t.session("eleni", "desktop");
    await s.signUp("Eleni Test", t.email("eleni"));
    const all: VisitInput[] = [];
    for (let p = 0; p < 3; p += 1) {
      await s.addManual({ name: `Ledger ${p + 1}`, city: ["Nicosia", "Larnaca", "Paphos"][p], category: ["Restaurant", "Cafe", "Bar"][p] });
      const visits = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, i): VisitInput => ({ date: day(3 + i * 11 + Math.floor(r() * 9)), rating: 1 + Math.floor(r() * 5), spend: (5 + Math.floor(r() * 90) / 2).toString(), again: r() > 0.3 }));
      for (const v of visits) t.expect((await s.logVisit(v)) === null, "refused", "an ordinary visit is refused", JSON.stringify(v));
      all.push(...visits);
      const text = await s.main();
      const avg = visits.reduce((n, v) => n + v.rating!, 0) / visits.length;
      const numbers = text.slice(text.toUpperCase().indexOf("YOUR NUMBERS"));
      const spends = visits.map((v) => Number(v.spend)).sort((a, b) => a - b);
      const median = spends.length % 2 ? spends[(spends.length - 1) / 2] : (spends[spends.length / 2 - 1] + spends[spends.length / 2]) / 2;
      const shownMedian = Number(numbers.match(/€([\d.,]+)/)?.[1]);
      t.expect(numbers.includes(avg.toFixed(1)), "wrong-value", "average rating is wrong", `want ${avg.toFixed(1)}: ${numbers.slice(0, 160)}`);
      t.expect(Math.abs(shownMedian - median) <= 0.51, "wrong-value", "median spend is wrong", `want ${median}, got ${shownMedian}`);
      t.expect(numbers.includes(`${Math.round((visits.filter((v) => v.again).length / visits.length) * 100)}%`), "wrong-value", "would-return share is wrong", numbers.slice(0, 200));
      t.expect(new RegExp(`Visits\\s+${visits.length}\\b`, "i").test(numbers), "wrong-value", "visit count is wrong", numbers.slice(0, 100));
    }
    await s.goto("/"); const home = await s.main();
    t.expect(home.includes("3 places saved") && new RegExp(`${all.length} visits?\\b`).test(home), "wrong-value", "home totals are wrong", home.slice(0, 200));
    await s.goto("/profile"); const profile = await s.main(); await s.shot("profile");
    t.expect(new RegExp(`Visits logged\\s+${all.length}\\b`, "i").test(profile), "wrong-value", "profile visit total is wrong", profile.slice(0, 300));
  } },
  { persona: "Careful record-keeper", why: "edits and deletes a visit, then archives and deletes a place", run: async (t) => {
    const s = await t.session("eleni", "desktop");
    await s.signUp("Eleni Test", t.email("eleni"));
    const id = await s.addManual({ name: "Edit Me", city: "Paphos", min: "10", max: "20", tags: "quiet, sea view", note: "Ask for table 4", reason: "Friend said so" });
    let text = await s.main();
    for (const w of ["€10", "€20", "quiet", "sea view", "Ask for table 4", "Friend said so"]) t.expect(text.includes(w), "data-lost", "part of a new place is missing after saving", w);
    await s.logVisit({ date: day(2), rating: 2, spend: "30", again: false, dishes: [{ name: "Soup", rating: 3 }] });
    await s.page.locator("#visits").getByRole("button", { name: "Edit" }).click();
    t.expect((await s.field("Spend per person").inputValue()) === "30", "wrong-value", "editing a visit does not start from what was saved");
    t.expect((await s.dialog().getByRole("button", { name: "No", exact: true }).getAttribute("aria-pressed")) === "true", "wrong-value", "editing a visit loses the answer to “Would I go back?”");
    await s.dialog().getByRole("button", { name: "No", exact: true }).scrollIntoViewIfNeeded(); await s.shot("edit-visit", false);
    await s.fillVisit({ rating: 5, spend: "31.25" }); await s.saveVisit(); await s.goto(s.path());
    text = await s.main();
    t.expect(/5\.0/.test(text) && text.includes("Soup"), "data-lost", "editing a visit loses its rating or dishes", text.slice(0, 200));
    // Cancelled edits must not come back.
    await s.page.locator("#visits").getByRole("button", { name: "Edit" }).click(); await s.field("Thoughts").fill("abandoned words");
    await s.dialog().getByRole("button", { name: "Cancel" }).click(); await s.page.waitForTimeout(300);
    await s.page.locator("#visits").getByRole("button", { name: "Edit" }).click();
    t.expect((await s.field("Thoughts").inputValue()) === "", "wrong-value", "a cancelled visit edit is still there next time, as if saved");
    await s.page.keyboard.press("Escape"); await s.page.waitForTimeout(300);
    await s.page.getByRole("button", { name: "Edit", exact: true }).first().click(); await s.audit("edit place"); await s.shot("edit", false);
    await s.field("Website").fill("www.example.com"); await s.field("Expected spend from").fill("€15"); await s.field("Expected spend to").fill("€25");
    await s.field("Google Maps link").fill(MAPS(34.775, 32.4245));
    await s.dialog().getByRole("button", { name: "Save changes" }).click(); await s.page.waitForTimeout(1200);
    const error = await s.dialog().getByRole("alert").first().innerText({ timeout: 300 }).catch(() => "");
    await s.goto(`/places/${id}`); text = await s.main();
    t.expect(/€15/.test(text) || error, "data-lost", "a budget typed as “€15” is silently wiped", text.match(/Budget unknown/)?.[0]);
    const href = await s.page.locator('aside a:has-text("example.com")').getAttribute("href").catch(() => "");
    t.expect(/^https?:\/\//.test(href ?? ""), "action-wrong-effect", "a website typed without https:// is a dead link", href);
    t.expect(!/No coordinates saved/.test(text), "action-wrong-effect", "adding a map link to a saved place does not put it on the map", "");
    await s.page.locator("#visits").getByRole("button", { name: "Delete visit" }).click(); await s.page.locator("#visits").getByRole("button", { name: "Delete", exact: true }).click(); await s.page.waitForTimeout(900);
    await s.goto(`/places/${id}`); t.expect(/Never visited/.test(await s.main()), "action-wrong-effect", "a deleted visit is still there");
    await s.page.getByRole("button", { name: "Archived" }).click(); await s.page.waitForTimeout(800);
    await s.goto("/places"); t.expect(!(await s.main()).includes("Edit Me"), "action-wrong-effect", "an archived place still shows in the list");
    const shown = await s.main(); t.expect(!/1 saved across/.test(shown) || /archived/i.test(shown), "wrong-value", "the list counts a place it hides, with no way to it", shown.slice(0, 120));
    await s.goto("/places?status=archived"); t.expect((await s.main()).includes("Edit Me"), "data-lost", "an archived place cannot be found again");
    await s.goto(`/places/${id}`); await s.page.getByRole("button", { name: "Delete", exact: true }).click(); await s.dialog().getByRole("button", { name: "Delete permanently" }).click(); await s.page.waitForURL(/\/places$/).catch(() => undefined);
    s.quiet = true; await s.goto(`/places/${id}`); t.expect(/not found|nothing here|404/i.test(await s.text()), "action-wrong-effect", "a deleted place still opens", (await s.text()).slice(0, 100)); await s.audit("missing place"); await s.shot("missing");
  } },
  { persona: "Undecided diner", why: "asks what to eat; claims must be true", run: async (t) => {
    const s = await t.session("andreas");
    await s.signUp("Andreas Test", t.email("andreas"));
    await s.addManual({ name: "Sushi Spot", city: "Nicosia", min: "15", max: "20", cuisines: ["Japanese"], tags: "sushi", maps: MAPS(35.1656, 33.3623) });
    await s.addManual({ name: "Steak House", city: "Limassol", min: "60", max: "80", cuisines: ["Steakhouse"], maps: MAPS(34.68, 33.04) });
    await s.addManual({ name: "Beach Grill", city: "Paphos", min: "12", max: "18", maps: MAPS(34.7754, 32.4245) });
    await s.goto("/decide"); await s.audit("decide"); await s.shot("decide");
    await s.goto("/decide?food=sushi"); let text = await s.main();
    t.expect(text.includes("Sushi Spot") && !text.includes("Beach Grill"), "wrong-value", "a craving does not narrow the suggestions");
    t.expect(!/No exact match|ignore/.test(text), "wrong-value", "says nothing matched although the suggestion matches exactly", text.match(/No exact match[^.]+/)?.[0]);
    await s.goto("/decide?food=pizza"); text = await s.main();
    t.expect(/No exact match/.test(text) && text.includes("pizza"), "wrong-value", "loosened a filter without saying so");
    await s.goto("/decide?maxSpend=20"); text = await s.main(); t.expect(!text.includes("Steak House"), "wrong-value", "suggests a place over the budget");
    await s.goto("/decide?area=Nicosia&maxDistance=20"); text = await s.main();
    t.expect(text.includes("Sushi Spot") && !text.includes("Beach Grill"), "wrong-value", "distance limit is not respected", text.slice(-300));
    await s.goto("/places"); text = await s.main();
    const km = text.match(/\b[\d.]+ k?m\b/g);
    t.expect(!km, "wrong-value", "cards show a distance although nobody said from where", km?.join(", "));
    await s.goto("/places?sort=distance"); text = await s.main();
    t.expect(!/\b\d+(\.\d+)? k?m\b/.test(text) || /from /i.test(text), "wrong-value", "“Nearest” sorts by distance from each place’s own city", text.match(/\b[\d.]+ k?m\b/g)?.join(", "));
    await s.goto("/decide"); text = await s.main();
    const claim = text.match(/[\d.]+ k?m from [\w ]+/); t.expect(!claim, "wrong-value", "suggestions quote a distance from a place the user never gave", claim?.[0]);
    await s.goto("/decide?openNow=1"); t.expect(/Nothing fits|no places/i.test(await s.main()), "wrong-value", "“open now” suggests places with unknown hours");
  } },
  { persona: "Circle owner, member and stranger", why: "sharing shows only what was agreed", run: async (t) => {
    const owner = await t.session("owner", "desktop"), member = await t.session("member"), stranger = await t.session("stranger");
    await owner.signUp("Olga Owner", t.email("owner")); await member.signUp("Marios Member", t.email("member")); await stranger.signUp("Stella Stranger", t.email("stranger"));
    const ownerPlace = await owner.addManual({ name: "Olga Secret", note: "private note O" });
    const memberPlace = await member.addManual({ name: "Marios Secret", note: "private note M" });
    const strangerPlace = await stranger.addManual({ name: "Stella Secret" });
    const said = await circleWith(t, owner, t.email("member"));
    await owner.shot("circle");
    await owner.goto("/places"); let text = await owner.main();
    t.expect(!text.includes("Marios Secret"), "role-leak", "adding someone to a circle shows their places before they agree", "owner saw “Marios Secret” straight after typing an email address");
    await member.goto("/places"); t.expect(!(await member.main()).includes("Olga Secret") || !said, "warning", "a member sees the circle before accepting");
    const accepted = await accept(member); t.expect(accepted, "role-blocked", "a member has no way to accept or refuse a circle"); await member.shot("circle"); await member.audit("profile with circle");
    await owner.goto("/places"); text = await owner.main(); t.expect(text.includes("Marios Secret"), "role-blocked", "circle members cannot see each other’s places");
    await member.goto(`/places/${ownerPlace}`); text = await member.main();
    t.expect(text.includes("Olga Secret"), "role-blocked", "a member cannot open a shared place");
    t.expect(/Shared by Olga/.test(text) && !/Your (notes|numbers)|\bMine\b/i.test(text), "wrong-value", "a shared place presents another person’s ratings and notes as yours", text.slice(0, 300));
    t.expect(/read-only/.test(text) && !(await member.page.getByRole("button", { name: /^Log/ }).count()), "role-leak", "a read-only member is offered editing");
    await member.audit("shared place"); await member.shot("shared");
    // Strangers: page, list, image, and the owner's exact save request.
    stranger.quiet = true;
    await stranger.goto(`/places/${ownerPlace}`); t.expect(!(await stranger.text()).includes("Olga Secret"), "role-leak", "a stranger can open someone’s place by its address");
    await stranger.goto("/places"); t.expect(!/Olga|Marios/.test(await stranger.main()), "role-leak", "a stranger sees other people’s places in the list");
    owner.actions = []; await owner.goto(`/places/${ownerPlace}`); await owner.page.getByRole("button", { name: "Edit", exact: true }).first().click(); await owner.field("Note").fill("edited by request"); await owner.dialog().getByRole("button", { name: "Save changes" }).click(); await owner.page.waitForTimeout(1000);
    const edit = owner.actions.find((a) => a.body.includes("edited by request"));
    if (t.expect(edit, "warning", "harness: no edit request captured")) for (const [who, s] of [["stranger", stranger], ["read-only member", member]] as const) {
      await s.replay({ ...edit!, body: edit!.body.replace("edited by request", `HACKED by ${who}`) });
      await owner.goto(`/places/${ownerPlace}`); t.expect(!(await owner.main()).includes("HACKED"), "role-leak", `a ${who} can change someone’s place`, who);
    }
    const image = await stranger.page.evaluate(async (id) => { const f = new FormData(); f.set("mode", "stock"); f.set("stockImage", "pizza"); return (await fetch(`/api/places/${id}/image`, { method: "POST", body: f })).status; }, ownerPlace);
    t.expect(image === 404 || image === 403, "role-leak", "a stranger can change someone’s photo", image);
    // Opt-in editing, and the way out.
    await owner.goto("/profile"); await owner.page.getByRole("switch", { name: /^Let circle members edit/ }).click(); await owner.page.waitForTimeout(800);
    await member.goto(`/places/${ownerPlace}`); t.expect((await member.logVisit({ rating: 4, thoughts: "from Marios" })) === null, "role-blocked", "an allowed member cannot log a visit");
    t.expect(!(await member.page.getByRole("button", { name: "Delete", exact: true }).count()), "role-leak", "a member is offered to delete the owner’s place");
    await member.goto("/profile"); const leave = member.page.getByRole("button", { name: /^Leave/ }).first();
    if (t.expect(await leave.isVisible().catch(() => false), "role-blocked", "a member cannot leave a circle", "")) { member.page.once("dialog", (d) => void d.accept()); await leave.click(); await member.page.waitForTimeout(800); }
    else { await owner.goto("/profile"); await owner.page.getByRole("button", { name: /^Remove Marios/ }).click(); await owner.page.waitForTimeout(800); }
    await owner.goto(`/places/${memberPlace}`); t.expect(!(await owner.text()).includes("Marios Secret"), "role-leak", "places stay visible after someone leaves the circle");
    member.quiet = true; await member.goto(`/places/${ownerPlace}`); t.expect(!(await member.text()).includes("Olga Secret"), "role-leak", "a former member still sees the owner’s places");
    t.expect(strangerPlace, "warning", "harness: stranger place missing");
  } },
  { persona: "Circle owner, member and stranger", why: "declines, bad emails, unknown people, deleted circle", run: async (t) => {
    const owner = await t.session("owner"); await owner.signUp("Olga Owner", t.email("owner"));
    let text = await circleWith(t, owner, "nobody.here@selfcheck.test", "Empty table");
    t.expect(/account first|no account|invit/i.test(text), "bad-message", "inviting someone without an account says nothing useful", text.slice(0, 200));
    await owner.page.getByLabel("Email for Empty table").fill(t.email("owner")); await owner.page.getByRole("button", { name: /^Invite$/ }).last().click(); await owner.page.waitForTimeout(700); text = await owner.main();
    t.expect(!/Member added/.test(text), "wrong-value", "says it added you to your own circle", text.match(/Member added[^.]*/)?.[0]);
    await owner.audit("circle"); await owner.shot("circle");
    owner.page.once("dialog", (d) => void d.accept()); await owner.page.getByRole("button", { name: /Delete circle/ }).click(); await owner.page.waitForTimeout(800);
    await owner.goto("/profile"); t.expect(!(await owner.main()).includes("Empty table"), "action-wrong-effect", "a deleted circle is still there");
  } },
  { persona: "Demo visitor", why: "looks around; must not reach real people", run: async (t) => {
    const s = await t.session("demo"); await s.goto("/login"); await s.audit("login"); await s.shot("login");
    await s.page.getByRole("button", { name: /Explore the demo/ }).click(); await s.page.waitForURL(`${BASE}/`, { timeout: 15000 }); await s.settle();
    for (const p of PAGES) { t.expect((await s.goto(p)) === 200, "crash", `demo ${p} does not open`); await s.audit(`demo ${p}`); await s.shot(`demo${p.replace(/\W+/g, "-")}`); }
    s.quiet = true; await s.goto("/profile/admin"); t.expect(!/@selfcheck\.test/.test(await s.text()), "role-leak", "the demo account sees user accounts"); s.quiet = false;
    await s.goto("/profile"); const has = await s.page.getByLabel("Circle name").isVisible().catch(() => false);
    if (has) { await s.page.getByLabel("Circle name").fill("Demo circle"); await s.page.getByRole("button", { name: "Create circle" }).click(); await s.page.waitForTimeout(700); t.expect(/can't create or join/.test(await s.main()), "role-leak", "the shared demo login can create circles"); }
    const d = await t.session("demo-desktop", "desktop"); await d.goto("/login"); await d.audit("login"); await d.shot("login"); await d.page.getByRole("button", { name: /Explore the demo/ }).click(); await d.page.waitForURL(`${BASE}/`, { timeout: 15000 });
    for (const p of PAGES) { await d.goto(p); await d.audit(`demo ${p}`); await d.shot(`demo${p.replace(/\W+/g, "-")}`); }
  } },
  { persona: "Admin", why: "resets a password; nobody else can", run: async (t) => {
    const admin = await t.session("admin", "desktop"), user = await t.session("user");
    await admin.signUp("Ada Admin", t.email("admin")); await user.signUp("Ulysses User", t.email("user"));
    user.quiet = true; await user.goto("/profile/admin"); t.expect(!(await user.text()).includes(t.email("admin")), "role-leak", "an ordinary user sees the accounts list"); user.quiet = false;
    sql(`update users set is_admin = 1 where email = '${t.email("admin")}'`); // the documented way to grant admin
    await admin.goto("/profile/admin"); t.expect((await admin.main()).includes(t.email("user")), "role-blocked", "an admin cannot see accounts"); await admin.audit("admin"); await admin.shot("admin");
    const phone = await t.session("admin-phone"); await phone.signIn(t.email("admin")); await phone.goto("/profile/admin"); await phone.audit("admin"); await phone.shot("admin");
  } },
  { persona: "Messy and hostile typist", why: "odd numbers, code, emoji and very long text", run: async (t) => {
    const s = await t.session("messy", "small"); let popup = false; s.page.on("dialog", (d) => { popup = true; void d.dismiss(); });
    await s.signUp(HOSTILE.slice(0, 60), t.email("messy"));
    const id = await s.addManual({ name: HOSTILE, note: `${"Παρατεταμένησημείωσηχωρίςκενά".repeat(12)} 🍽️`, tags: "🍕, <b>bold</b>", reason: "x".repeat(400), area: "Averyveryverylongneighbourhoodnamewithoutspaces" });
    t.expect(id, "refused", "a place with odd characters is refused", await s.dialog().innerText().catch(() => ""));
    t.expect(!popup, "role-leak", "typed code runs in the page"); t.expect((await s.main()).includes("DROP TABLE"), "data-lost", "odd characters are lost");
    await s.audit("place with long text"); await s.shot("long");
    for (const p of ["/", "/places", "/map", "/decide", "/profile"]) { await s.goto(p); await s.audit(`${p} with long text`); } await s.shot("long-profile");
    await s.goto(`/places/${id}`);
    for (const [spend, ok] of [["€24", /€24/], ["24 euro", /€24/], ["1.234,50", /€1,?234[.,]50/], ["abc", null], ["-5", null], ["15-20", null]] as const) {
      await s.openLog(); await s.fillVisit({ rating: 3, spend }); const error = await s.saveVisit(); const text = await s.main();
      if (error) { t.expect(!/invalid input|NaN|received|too small|too big/i.test(error) && error !== "(nothing shown)", "bad-message", "a mistyped amount shows a programmer’s error", `${spend} → ${error}`); await s.dialog().getByRole("button", { name: "Cancel" }).click(); await s.page.waitForTimeout(250); }
      else t.expect(ok ? ok.test(text) : false, "data-lost", "a mistyped amount is saved wrong without a word", `${spend} → ${text.match(/[^\n]*per person|Spend not recorded/)?.[0]}`);
    }
    await s.openLog(); await s.fillVisit({ people: "two", rating: 3, spend: "10" }); const error = await s.saveVisit();
    t.expect(!error || !/invalid input|NaN|received/i.test(error), "bad-message", "a mistyped amount shows a programmer’s error", `people=two → ${error}`);
  } },
  { persona: "Messy and hostile typist", why: "budgets and links in the add form", run: async (t) => {
    const s = await t.session("messy");
    await s.signUp("Messy Test", t.email("messy"));
    for (const [min, max, want] of [["€10", "20€", /€10–€20/], ["10-20", "", null], ["30", "10", null], ["-3", "", null], ["9999", "", null]] as const) {
      await s.goto("/places"); const id = await s.addManual({ name: `Budget ${min} ${max}`, min, max }); const text = await s.main();
      if (id) t.expect(want ? want.test(text) : false, "data-lost", "a mistyped budget is saved wrong without a word", `${min}/${max} → ${text.match(/(Budget unknown|~?€[\d,]+(–€[\d,]+)?\/person)/)?.[0]}`);
      else { const said = await s.dialog().getByRole("alert").first().innerText().catch(() => ""); t.expect(/spend|budget|minimum|amount|number|€/i.test(said), "bad-message", "a bad budget is refused without saying what is wrong", `${min}/${max} → ${said}`); }
    }
    await s.goto("/places"); const bad = await s.addManual({ name: "Bad link", maps: "javascript:alert(1)" });
    if (bad) { const href = await s.page.locator('a:has-text("Google Maps")').first().getAttribute("href"); t.expect(!/^javascript:/i.test(href ?? ""), "role-leak", "a script address is accepted as a map link", href); }
    await s.goto("/places"); await s.addManual({ name: "Twice" }); await s.goto("/places"); await s.addManual({ name: "Twice" });
    const warned = await s.dialog().innerText().catch(() => ""); t.expect(/already on your list|duplicate/i.test(warned), "action-wrong-effect", "saving the same place twice gives no warning");
    if (/already on your list|duplicate/i.test(warned)) { await s.shot("duplicate", false); await s.savePlace(); await s.goto("/places"); t.expect(((await s.main()).match(/Twice/g) ?? []).length === 2, "action-wrong-effect", "“save anyway” does not save"); }
  } },
  { persona: "Greek speaker", why: "searches in Greek, capitals and Greeklish", run: async (t) => {
    const s = await t.session("giorgos");
    await s.signUp("Γιώργος Δοκιμή", t.email("giorgos")); t.expect((await s.main()).includes("Γιώργος"), "wrong-value", "a Greek name is garbled");
    await s.openAdd();
    for (const q of ["σουβλάκι", "ΣΟΥΒΛΑΚΙ", "καφέ", "Λεμεσός", "ΛΕΜΕΣΟΣ", "Λευκωσία", "Πάφος", "lemesos", "lefkosia", "larnaka", "pafos", "καφενείο", "ζαχαροπλαστείο", "φούρνος", "ψάρι", "πίτσα"]) {
      const hits = await s.search(q); t.expect(hits.length > 0, "text-missing", "an everyday Greek or Greeklish search finds nothing", q);
    }
    await s.search("souvlaki Limassol"); await s.shot("greek-search", false); await s.page.keyboard.press("Escape");
    await s.addManual({ name: "Ταβέρνα του Γιάννη", city: "Larnaca" }); await s.goto("/places?q=ταβερνα"); t.expect((await s.main()).includes("Γιάννη"), "text-missing", "the saved list ignores Greek accents badly", "ταβερνα does not find Ταβέρνα");
  } },
  { persona: "Traveller", why: "relies on opening hours", run: async (t) => {
    const s = await t.session("traveller"); await s.signUp("Tina Traveller", t.email("traveller"));
    const names: Record<string, string> = { Mo: "Mon", Tu: "Tue", We: "Wed", Th: "Thu", Fr: "Fri", Sa: "Sat", Su: "Sun" };
    const rows = sql(`select name, opening_hours, provider_place_id from osm_places where opening_hours ~ '^[A-Z][a-z]-[A-Z][a-z] [0-9:,-]+, ?[A-Z][a-z]' and name ~ '^[A-Za-z ]+$' order by name limit 5`).split("\n");
    for (const row of rows) {
      const [name, raw, id] = row.split("|"); await s.goto("/places"); await s.openAdd(); const hits = await s.search(name); const at = hits.findIndex((h) => h.providerPlaceId === id); if (at < 0) continue;
      await s.dialog().locator("button:has(p, span.truncate)", { hasText: name }).nth(hits.slice(0, at).filter((h) => h.name.includes(name)).length).click(); await s.savePlace(); const text = await s.main();
      const later = raw.split(/, ?(?=[A-Z][a-z])/).slice(1).filter((x) => !/off|closed/i.test(x)).map((x) => x.slice(0, 2)).filter((d) => names[d]);
      for (const d of later) t.expect(!new RegExp(`${names[d]}\\s+Closed`).test(text), "wrong-value", "shows “Closed” on a day the venue is open", `${raw} → ${names[d]} Closed`);
    }
    await s.shot("hours");
  } },
  { persona: "Returning user", why: "wrong password, sign out, back button", run: async (t) => {
    const s = await t.session("rita"); await s.signUp("Rita Test", t.email("rita")); await s.addManual({ name: "Rita Place" });
    await s.goto("/profile"); await s.page.getByRole("button", { name: "Sign out" }).click(); await s.page.waitForURL(/login/);
    await s.page.goBack().catch(() => undefined); await s.page.waitForTimeout(500); await s.page.reload(); await s.settle(); t.expect(s.path() === "/login", "role-leak", "pages still open after signing out", s.path());
    t.expect(!(await s.signIn(t.email("rita"), "wrong-password")), "role-leak", "a wrong password signs in"); const text = await s.text();
    t.expect(/does not match/.test(text), "bad-message", "a wrong password gives no clear message"); t.expect((await s.page.getByRole("tabpanel").locator('[name="email"]').inputValue()) === t.email("rita"), "unpolished", "a wrong password clears the email too"); await s.audit("login error");
    t.expect(await s.signIn(t.email("rita").toUpperCase()), "refused", "sign-in cares about capitals in the email");
    await s.goto("/login"); t.expect(s.path() === "/", "unpolished", "a signed-in person is shown the sign-in page");
    const again = await t.session("again"); t.expect(!(await again.signUp("Copy", t.email("rita"))), "role-leak", "a second account can take the same email");
    t.expect(/already exists/.test(await again.text()), "bad-message", "a used email gives no clear message"); t.expect((await again.page.getByRole("tabpanel").locator('[name="name"]').inputValue()) === "Copy", "unpolished", "a sign-up error clears the form");
  } },
  { persona: "Undecided diner", why: "filters, clears and searches the list; the screen must follow", run: async (t) => {
    const s = await t.session("andreas", "desktop"); await s.signUp("Andreas Test", t.email("andreas"));
    await s.addManual({ name: "Harbour Grill", city: "Limassol", cuisines: ["Greek"] }); await s.goto("/places"); await s.addManual({ name: "Old Town Cafe", city: "Nicosia" });
    await s.goto("/places"); const box = s.page.getByPlaceholder("Name, dish, area…"); const list = async () => { await s.page.waitForTimeout(900); await s.settle(); return s.main(); };
    await box.fill("grill"); let text = await list(); t.expect(text.includes("Harbour Grill") && !text.includes("Old Town Cafe"), "wrong-value", "typing in the list search does not narrow it");
    await s.page.getByRole("button", { name: "Clear all" }).first().click(); text = await list(); await s.page.waitForTimeout(600);
    t.expect((await box.inputValue()) === "" && (await s.main()).includes("Old Town Cafe"), "action-wrong-effect", "“Clear all” leaves the search on", s.page.url());
    await box.fill("λεμεσός"); text = await list(); t.expect(text.includes("Harbour Grill") && !text.includes("Old Town Cafe"), "text-missing", "the saved list does not know a town by its Greek name");
    await s.page.goBack(); text = await list(); t.expect((await box.inputValue()) === new URL(s.page.url()).searchParams.get("q") || !new URL(s.page.url()).searchParams.get("q"), "wrong-value", "the search box and the list disagree after Back", s.page.url());
    await s.goto("/places?city=Nicosia&sort=distance"); await s.audit("places, one city"); await s.shot("one-city");
    await s.goto("/decide?area=Nicosia"); const claims = (await s.main()).match(/[\d.]+ k?m from [\w ]+/g) ?? []; t.expect(claims.every((c) => c.includes("Nicosia")), "wrong-value", "a distance names another starting point than the one chosen", claims.join("; "));
  } },
  { persona: "Long-time user", why: "a full, realistic library at three screen sizes", run: async (t) => {
    const s = await t.session("lina", "phone"); await s.signUp("Lina Longtime", t.email("lina"));
    const r = rng(t.seed + 7); const real = sql("select name from osm_places where length(name) between 5 and 42 and cuisines <> '[]' order by md5(name) limit 9").split("\n");
    for (const [i, name] of real.entries()) {
      await s.goto("/places"); await s.openAdd(); const hits = await s.search(name); if (!hits.length) { await s.page.keyboard.press("Escape"); continue; }
      await s.dialog().locator("button:has(span.truncate)").first().click(); if (!(await s.dialog().getByRole("button", { name: "Save place" }).isVisible().catch(() => false))) continue;
      await s.field("List").selectOption({ label: ["Want to try", "Saved", "Favourite"][i % 3] }); if (!(await s.savePlace())) continue;
      if (i % 2) await s.logVisit({ date: day(5 + i * 31), rating: 2 + Math.floor(r() * 4), spend: String(8 + Math.floor(r() * 40)), thoughts: "Good service and a slow kitchen, but we would come back for the terrace.", dishes: [{ name: ["Moussaka", "Sheftalia", "Flat white", "Loukoumades"][i % 4], rating: 5, price: "9.50" }] });
    }
    for (const view of ["phone", "desktop"] as const) {
      const v = await t.session(`lina-${view}`, view); await v.signIn(t.email("lina"));
      for (const p of PAGES) { await v.goto(p); await v.audit(`full ${p}`); await v.shot(`full${p.replace(/\W+/g, "-")}`); }
      await v.goto("/places"); await v.page.locator('main a[href^="/places/plc"]').first().click(); await v.page.waitForURL(/plc_/); await v.settle(); await v.audit("full place"); await v.shot("full-place");
    }
  } },
];
