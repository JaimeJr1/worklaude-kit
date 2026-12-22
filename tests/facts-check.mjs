// Checks postingFacts on small made-up postings, one per shape an answer comes in, and on traps. Prints ok / FAIL; exits 1 on a failure.
//   node tests/facts-check.mjs        (exit code 1 if a check fails)
import fs from "fs";
const text = fs.readFileSync(new URL("../worklaude.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const a = text.indexOf("function postingFacts("), END = "\n} catch { return null; } }", b = text.indexOf(END, a);
if (a < 0 || b < 0){ console.log("FAIL the function is not in the file"); process.exit(1); }
const src = text.slice(a, b + END.length), postingFacts = new Function(src + "; return postingFacts;")();
let bad = 0;
const ok = (name, yes, got) => { console.log((yes ? "ok   " : "FAIL ") + name + (yes ? "" : "  got " + JSON.stringify(got))); if (!yes) bad++; };
const is = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), got);
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

ok("source has nothing that ends or comments out a page's script", !/<\/script|<!--/i.test(src));

const ABOUT = "As a Robotics Intern, you will build test rigs for small arms. You will write the reports &amp; share them.";
const BODY = `<p>Example Robotics raised $50 million in funding and is valued at $2B.</p><h2>About the role</h2><p>${ABOUT}</p>
<h3>What you'll do</h3><ul><li>Build rigs</li><li>Write reports</li></ul>
<h3>Requirements</h3><ul><li>Studying engineering</li><li><p>Some Python &amp; C++</p></li><li>${"Comfortable with long words ".repeat(8)}</li></ul>
<p><b>Nice to have</b></p><ul><li>Owns a robot</li></ul>
<p>Example Robotics is an equal opportunity employer. All applicants are considered without regard to age.</p>`;
const WANT = "As a Robotics Intern, you will build test rigs for small arms. You will write the reports & share them.";
const asks = f => f && f.asks.length === 3 && f.asks[0] === "Studying engineering" && f.asks[1] === "Some Python & C++" && f.asks[2].endsWith("…") && f.asks[2].length <= 110;

let f = postingFacts(JSON.stringify({content: esc(BODY), first_published: "2026-10-02T17:54:11-04:00", updated_at: "2026-12-20T10:00:00-05:00", application_deadline: null, pay_input_ranges: [{min_cents: 4800, max_cents: 5500, currency_type: "USD", title: "Zone 1 hourly rate", blurb: ""}, {min_cents: 5000, max_cents: 6200, currency_type: "USD", title: "Zone 2 hourly rate", blurb: ""}]}), "");
is("Greenhouse pay, two zones", f.pay, "$48 to $62 an hour"); is("Greenhouse first published, not updated", f.posted, "2026-10-02"); is("Greenhouse about", f.about, WANT); ok("Greenhouse asks", asks(f), f.asks);
f = postingFacts(JSON.stringify({content: esc(BODY), first_published: "2026-10-02", pay_input_ranges: [{min_cents: 12000000, max_cents: 15000000, currency_type: "USD", title: "Pay range", blurb: ""}]}));
is("no period when the posting gives none", f.pay, "$120,000 to $150,000");
f = postingFacts(JSON.stringify({description: BODY.split("<h3>Requirements")[0], descriptionPlain: "x", lists: [{text: "Requirements", content: "<li>Studying engineering</li><li>Some Python &amp; C++</li>"}], createdAt: Date.UTC(2026, 10, 7), salaryRange: {min: 120000, max: 150000, currency: "USD", interval: "per-year-salary"}}));
is("Lever", [f.pay, f.posted, f.about, f.asks], ["$120,000 to $150,000 a year", "2026-11-07", WANT, ["Studying engineering", "Some Python & C++"]]);
f = postingFacts(JSON.stringify({jobPostingInfo: {jobDescription: BODY + "<p>The annual salary range is &#36;28.60 to &#36;53.12 an hour.</p>", startDate: "2026-11-30", endDate: "2027-01-15", timeType: "Full time"}}));
is("Workday", [f.pay, f.posted, f.due, f.about], ["$28.60 to $53.12 an hour", "2026-11-30", "2027-01-15", WANT]); ok("Workday asks", asks(f), f.asks);
f = postingFacts(JSON.stringify({releasedDate: "2026-12-22T22:02:54.214Z", compensation: {min: 26.25, max: 35, currency: "USD", period: "HOURLY"}, jobAd: {sections: {companyDescription: {title: "Company Description", text: "<p>As a customer of Example Robotics, you will love our robots very much.</p>"}, jobDescription: {title: "Job Description", text: "<p>" + ABOUT + "</p>"}, qualifications: {title: "Qualifications", text: "<ul><li>Studying engineering</li></ul>"}, additionalInformation: {title: "Additional Information", text: "<p>The application deadline will be 03/22/2027.</p>"}}}}));
is("SmartRecruiters", [f.pay, f.posted, f.due, f.about, f.asks], ["$26.25 to $35 an hour", "2026-12-22", "2027-03-22", WANT, ["Studying engineering"]]);
f = postingFacts(`<html><script>window.__appData = {"organization":{"name":"Example"},"posting":{"id":"1","descriptionHtml":${JSON.stringify(BODY)},"publishedDate":"2026-09-15","applicationDeadline":"2027-02-28T08:00:00.000Z","compensationTierSummary":"$12.5K per month"}}</script></html>`);
is("Ashby", [f.pay, f.posted, f.due, f.about], ["$12,500 a month", "2026-09-15", "2027-02-28", WANT]); ok("Ashby asks", asks(f), f.asks);
f = postingFacts(`<html><nav><a>Jobs</a></nav><script type="application/ld+json">${JSON.stringify({"@graph": [{"@type": "WebPage"}, {"@type": "JobPosting", description: BODY, datePosted: "2026-12-01", validThrough: "2027-01-31T00:00", baseSalary: {currency: "GBP", value: {minValue: 24000, maxValue: 26000, unitText: "YEAR"}}}]})}</script></html>`);
is("schema.org JobPosting", [f.pay, f.posted, f.due, f.about], ["£24,000 to £26,000 a year", "2026-12-01", "2027-01-31", WANT]);
f = postingFacts(`<html><style>p{}</style><nav><li>Benefits</li></nav><meta itemprop="datePosted" content="Mon Dec 21 00:00:00 UTC 2026">${BODY}<p>The hourly pay for this role is $25 for undergraduates and $30 for graduates.</p><h2>Required Cookies</h2><ul><li>"route" keeps the session</li></ul></html>`);
is("plain page", [f.posted, f.about, f.asks.length], ["2026-12-21", WANT, 3]); ok("plain page pay starts at $25 an hour", /^\$25\b.* an hour$/.test(f.pay), f.pay);

const pay = s => (postingFacts(`<p>${s}</p><h2>Requirements</h2><ul><li>Studying engineering</li></ul>`) || {}).pay;
is("funding", pay("We raised $50,000,000 and pay well."), ""); is("millions", pay("Pay is fair at a company with $40 million in revenue"), "");
is("sign-on bonus", pay("Great pay plus a $5,000 signing bonus"), ""); is("bonus of", pay("Base pay and a bonus of $10,000"), "");
is("housing stipend", pay("Paid internship with a $3,000 monthly housing stipend"), ""); is("401k and benefits", pay("401(k) match up to $4,000 per year; fertility benefits up to $10,000 per year"), "");
is("pay beside a stipend", pay("The monthly rate is $12,500 USD + housing stipend"), "$12,500 a month"); is("up to", pay("Pay: up to $45 per hour"), "Up to $45 an hour");
is("code after the amount", pay("Starting pay: 63,155.00 USD annually"), "$63,155 a year"); is("k", pay("Salary: $120k - $150k per year"), "$120,000 to $150,000 a year");
is("another currency", pay("The salary range is CAD 60,000 - 70,000 per year"), "CA$60,000 to CA$70,000 a year"); is("days a week are not the period", pay("Work 3 days a week. Base salary: $90,000"), "$90,000");

const date = s => (postingFacts(`<p>Application deadline: ${s}</p>`) || {due: ""}).due;
is("deadline in words", date("January 31st, 2027"), "2027-01-31"); is("day first", date("15 March 2027"), "2027-03-15"); is("03/04/2027 could be two dates", date("03/04/2027"), "");

f = postingFacts(`<p>Example Robotics makes robots for everyone who wants one at home.</p><p>We are an equal opportunity employer. As an applicant, you will be considered without regard to age.</p><p>Date posted: 2026-12-01</p>`);
is("no role, no requirements", [f.about, f.asks], ["", []]);
f = postingFacts(`<h2>What you'll do</h2><ul><li>Check &lt;b&gt;this&lt;/b&gt; &lt;img src=x onerror=alert(1)&gt; and that &eacute;t&eacute;</li></ul>`);
is("tags and entities come out as plain text", f.about, "Check this and that été.");
f = postingFacts(`<h2>Responsibilities</h2><ul>${"<li>Run one more careful test of the arm in the lab each and every single day of the week</li>".repeat(9)}</ul>`);
ok("about: at most 320 letters and 3 sentences", f.about.length <= 320 && f.about.split(". ").length <= 3 && f.about.endsWith("."), f.about);

for (const [name, raw] of [["empty text", ""], ["nothing", undefined], ["broken JSON", '{"content":"<p>As a'], ["another JSON", '{"error":"not found"}'], ["a list", "[1,2]"], ["odd types", '{"content":5,"pay_input_ranges":"x"}'], ["odd Lever", '{"lists":[null,3],"createdAt":"x"}'], ["a page drawn by script", "<html><script>var a = '<p>x</p>'</script><div id=root></div></html>"]]){
  let r; try { r = postingFacts(raw, ""); } catch (e){ r = "threw " + e.message; } is(name + " gives null", r, null); }
let t = Date.now(); postingFacts(BODY.repeat(Math.ceil(3e6 / BODY.length)), ""); postingFacts("<".repeat(3e6)); postingFacts("<script ".repeat(4e5)); postingFacts("<p>pay $" + "1".repeat(3e6)); t = Date.now() - t;
ok(`four 3 MB answers, three of them hostile, in ${t} ms`, t < 3000, t);
process.exit(bad ? 1 : 0);
