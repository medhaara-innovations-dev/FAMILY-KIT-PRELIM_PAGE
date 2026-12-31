import test from "node:test";
import assert from "node:assert/strict";
import { buildInsights, nameDifference, nameKey } from "./smartInsights.mjs";

const SELF = "PROFILE#SELF";
const now = new Date("2026-12-31T06:30:00Z"); // 31/12/2026 in India
const self = (choices = {}) => ({ memberId: SELF, self: true, name: "Krishna Mohan Noti", dateOfBirth: "1980-04-02",
  mobile: "9999999999", label: "My profile", path: "/my-profile", choices });
const member = (memberId, name, dateOfBirth, extra = {}) => ({ memberId, name, dateOfBirth, label: "Profile",
  path: "/family/profile?memberId=" + memberId, choices: {}, ...extra });
let next = 0;
const doc = (memberId, category, subcategory, extracted) => ({ documentId: "d" + ++next, memberId, category, subcategory,
  scanStatus: "READY", createdAt: "2026-01-01T00:00:00Z", extracted });
const idDoc = (memberId, subcategory, name, father) => doc(memberId, "Identity & Personal", subcategory, { documentType: subcategory,
  details: [{ fieldKey: "name", value: name }, ...(father ? [{ fieldKey: "fatherName", value: father }] : [])] });
const run = (people, documents, extra = {}) => buildInsights({ people, documents, contacts: null, complete: true,
  detailsComplete: true, now, ...extra });

test("same words in any order, capitals, dots and titles are the same name", () => {
  assert.equal(nameKey("Noti Krishna Mohan"), nameKey("Krishna Mohan Noti"));
  assert.equal(nameKey("Mr. KRISHNA MOHAN NOTI."), nameKey("Krishna Mohan Noti"));
  assert.notEqual(nameKey("N Krishna Mohan"), nameKey("Krishna Mohan Noti"));
});

test("says how a name is written differently", () => {
  assert.equal(nameDifference("Krishna Mohan Noti", "N Krishna Mohan"), "“Noti” is written as the initial “N”");
  assert.equal(nameDifference("NOTI VENKATA AARYA VARDHAN", "Aarya Vardhan NV"), "“Noti Venkata” is written as initials “NV”");
  assert.equal(nameDifference("Krishna Mohan Noti", "Krisna Mohan Noti"), "the spelling differs (“Krisna” for “Krishna”)");
  assert.equal(nameDifference("Krishna Mohan Noti", "Krishna Mohan"), "“Noti” is missing");
  assert.equal(nameDifference("Krishna Mohan", "Krishna Mohan Kumar"), "it adds “Kumar”");
  assert.equal(nameDifference("Krishna Mohan Noti", "Ravi Teja"), "");
});

test("an initial on one certificate is flagged against the others, with a Same person choice", () => {
  const documents = [idDoc(SELF, "Aadhaar Card", "Krishna Mohan Noti"), idDoc(SELF, "PAN Card", "NOTI KRISHNA MOHAN"),
    doc(SELF, "Education & Work", "SSC Certificate", { details: [{ fieldKey: "studentName", value: "N Krishna Mohan" }] })];
  const { findings } = run([self()], documents);
  assert.equal(findings.length, 1);
  const [card] = findings;
  assert.equal(card.title, "SSC Certificate shows the name differently");
  assert.match(card.text, /^My profile, Aadhaar Card and PAN Card say “Krishna Mohan Noti”\. SSC Certificate says “N Krishna Mohan”: “Noti” is written as the initial “N”\. Passport/);
  assert.deepEqual(card.links.map(({ label }) => label), ["SSC Certificate", "My profile"]);
  assert.deepEqual(card.actions, [{ label: "Same person", check: true,
    choice: { memberId: SELF, field: "sameName", value: ["Krishna Mohan Noti", "N Krishna Mohan"] } }]);

  // Confirmed: no card. A new spelling on another record is still flagged.
  const confirmed = run([self({ sameName: card.actions[0].choice.value })], documents);
  assert.equal(confirmed.findings.length, 0);
  assert.equal(confirmed.confirmed[0].text, "Name written as “Krishna Mohan Noti” and “N Krishna Mohan” is the same");
  assert.deepEqual(confirmed.confirmed[0].choice, { memberId: SELF, field: "sameName", value: [] });
  const later = run([self({ sameName: card.actions[0].choice.value })], [...documents, idDoc(SELF, "Passport", "Krishna Mohan Nooti")]);
  assert.equal(later.findings[0].title, "Passport shows the name differently");
  assert.match(later.findings[0].text, /the spelling differs \(“Nooti” for “Noti”\)/);
});

test("reordered names are not flagged; father's name differences are, with Same father", () => {
  const documents = [idDoc(SELF, "Aadhaar Card", "Krishna Mohan Noti", "Venkata Rao Noti"),
    idDoc(SELF, "PAN Card", "Noti Krishna Mohan", "Venkata Rao N")];
  const { findings } = run([self()], documents);
  assert.deepEqual(findings.map(({ title }) => title), ["PAN Card shows the father’s name differently"]); // Aadhaar wins a tie
  assert.equal(findings[0].actions[0].label, "Same father");
  assert.match(findings[0].text, /“Noti” is written as the initial “N”.*parents’ names/);
});

test("the profile is the odd one out when a certificate disagrees on a tie", () => {
  const aarya = member("m1", "Aarya Vardhan NV", "2015-06-01");
  const { findings } = run([self(), aarya], [idDoc(SELF, "Aadhaar Card", "Krishna Mohan Noti"),
    doc("m1", "Family", "Birth Certificate", { details: [{ fieldKey: "childName", value: "NOTI VENKATA AARYA VARDHAN" }] })]);
  const card = findings.find(({ who }) => who === "Aarya Vardhan NV");
  assert.equal(card.title, "Name on profile is written differently");
  assert.match(card.text, /^Birth Certificate says “NOTI VENKATA AARYA VARDHAN”\. Profile says “Aarya Vardhan NV”: “Noti Venkata” is written as initials “NV”\./);
  assert.deepEqual(card.actions[0].choice, { memberId: "m1", field: "sameName", value: ["Aarya Vardhan NV", "NOTI VENKATA AARYA VARDHAN"] });
});

test("health cover: one family card when no policy is saved, else one per person not on a policy", () => {
  const people = [self(), member("m1", "Varalakshmi Neelam", "1985-01-01", { connected: true }), member("m2", "Kondamma Noti", "1950-01-01")];
  const none = run(people, [idDoc(SELF, "Aadhaar Card", "Krishna Mohan Noti")]);
  const family = none.overview.find(({ title }) => title === "Health cover for your family");
  assert.equal(family.actions[0].label, "We’re covered");
  assert.equal(run([self({ healthCovered: true }), ...people.slice(1)], []).overview.some(({ kind }) => kind === "insurance"), false);

  const policy = doc(SELF, "Insurance", "Health Insurance", { policy: { coverageType: "Health Insurance", insurer: "Care Health",
    policyholder: "Krishna Mohan Noti" }, coveredMembers: ["Krishna Mohan Noti"] });
  const some = run(people, [policy]).overview.filter(({ kind }) => kind === "insurance");
  assert.deepEqual(some.map(({ who }) => who), ["Kondamma Noti"]); // the connected member manages their own
  assert.match(some[0].text, /^No health policy is saved for Kondamma Noti yet\./);
  assert.deepEqual(some[0].actions[0].choice, { memberId: "m2", field: "healthCovered", value: true });
  const covered = [self(), people[1], { ...people[2], choices: { healthCovered: true } }];
  assert.equal(run(covered, [policy]).overview.some(({ kind }) => kind === "insurance"), false);
  assert.equal(run(covered, [policy]).confirmed[0].text, "Has health cover that isn’t saved here");
});

test("vehicles: names the papers not saved yet, renewals within 30 days and a missing licence", () => {
  const insurance = doc(SELF, "Insurance", "Vehicle Insurance", { policy: { coverageType: "Motor", expiryDate: "2027-01-15" } });
  const vehicles = [{ name: "Honda Activa", plate: "AP 39 XX 1234", members: [SELF], rc: ["r1"], insurance: [insurance.documentId], puc: [] }];
  const { overview } = run([self({ healthCovered: true })], [insurance], { vehicles });
  const card = overview.find(({ kind }) => kind === "vehicle");
  assert.equal(card.who, "Krishna Mohan Noti");
  assert.equal(card.title, "Honda Activa · AP 39 XX 1234");
  assert.equal(card.text, "Keep the papers you need on the road in one place. RC and insurance are saved. PUC certificate isn’t saved yet. Insurance renews on 15/01/2027.");
  assert.ok(overview.some(({ title }) => title === "Driving licence"));

  const complete = [{ ...vehicles[0], puc: ["p1"] }];
  const withLicence = [insurance, idDoc(SELF, "Driving Licence", "Krishna Mohan Noti")];
  const ok = run([self({ healthCovered: true })], withLicence, { vehicles: complete, now: new Date("2026-11-01T06:30:00Z") });
  assert.equal(ok.overview.length, 0);
});

test("nothing is reported missing while some details could not be read", () => {
  const vehicles = [{ name: "Honda Activa", plate: "", members: [SELF], rc: ["r1"], insurance: [], puc: [] }];
  const { overview } = run([self()], [], { vehicles, detailsComplete: false });
  assert.equal(overview.some(({ kind }) => ["vehicle", "insurance", "missing"].includes(kind)), false);
});

test("adult profiles you manage get an invitation suggestion with Not now", () => {
  const people = [self({ healthCovered: true }), member("m1", "Varalakshmi Neelam", "1985-01-01", { connected: true }),
    member("m2", "Kondamma Noti", "1950-01-01"), member("m3", "Aarya Vardhan NV", "2015-06-01"), member("m4", "Turns Eighteen", "2009-01-01")];
  const invites = run(people, []).overview.filter(({ kind }) => kind === "invite");
  assert.deepEqual(invites.map(({ who }) => who), ["Kondamma Noti"]); // m4 turns 18 tomorrow
  assert.equal(invites[0].title, "A FamilyKit of their own");
  assert.deepEqual(invites[0].links, [{ label: "Invite", path: "/refer-family" }]);
  assert.deepEqual(invites[0].actions[0], { label: "Not now", choice: { memberId: "m2", field: "inviteLater", value: "2027-03-31" } });

  const later = people.map(person => person.memberId === "m2" ? { ...person, choices: { inviteLater: "2027-03-31" } } : person);
  const result = run(later, []);
  assert.equal(result.overview.some(({ kind }) => kind === "invite"), false);
  assert.deepEqual(result.confirmed.map(({ text }) => text), ["Has health cover that isn’t saved here", "Invitation suggestion hidden until 31/03/2027"]);
  // An expired "Not now" shows the suggestion again.
  assert.equal(run(later, [], { now: new Date("2027-04-01T06:30:00Z") }).overview.some(({ kind }) => kind === "invite"), true);
});

test("no access list and no vehicle service summary in the overview", () => {
  const { overview } = run([self({ healthCovered: true })], [], { access: ["A → B (Full Access)"] });
  assert.deepEqual(overview, []);
});
