# Edcruiter changes: plan

Written 2026-12-17 after reading the code on branch `clean-main` (including the uncommitted subject work).
Nothing has been changed yet. Each item says **what the app does today**, **what to change**, and **size** (S = under a day, M = 1–3 days, L = a week or more).

---

## Answers first (the things you asked me to find out)

### 1. Why are candidates "Shortlisted" without doing a single stage?
**Found the cause.** The **Shortlist** button on a candidate's profile (`src/lib/hiringDecision.ts`, the `shortlist` case) does not check how many stages are done. HR can press it at any time. The candidate list then puts anyone shortlisted into the Shortlisted tab, whatever their progress (`src/lib/candidateProgress.ts`).
A second, older route (`src/app/api/evaluations/route.ts`) also sets status to "passed" on an "approve", without checking stages.

So it is almost certainly what you guessed: a recruiter talked to the teacher and shortlisted them directly. The audit log records who pressed it, so I can confirm this for each of those candidates on the live data before changing anything.

**Fix (S):**
- When HR shortlists someone who has not finished the stages, ask "Shortlist without the test?" and require a short reason.
- Save it as **"Shortlisted by HR – direct interview"**, with a badge on the card and a filter in the list.
- The normal Shortlisted tab then shows only teachers who finished the test, and the direct ones are clearly marked.
- Old cases: mark existing shortlisted candidates with 0 stages as "direct" in a one-time fix.

### 2. Pay Guide table: can it be generated from jobs + years of experience?
**Yes, this is possible, and half of it exists.** The Pay Guide already stores each job with pay by years of experience (from-years, to-years, min / ideal / max). It can already read an Excel sheet the school uploads, and offers a fixed example sheet.

What is missing is the step you describe. Plan (M):
1. **"Build my table"**: the school types its jobs (PRT English, TGT Maths…) and its experience bands (for example 0–1, 1–2, 2–3, 3–4, 4–5, 5–6, 6+).
2. The app **generates the empty table** at once: one row per job, one column per band.
3. They either fill it in on screen, or **download it as an Excel template already set up with their own jobs and bands**, fill it in Excel and upload it back (the upload reader already understands this layout).
4. **Download the finished table** as Excel at any time.
5. Options: monthly or yearly figures, one pay or min/ideal/max per cell, per campus.

### 3. Background verification: a fixed step, or part of the school interview?
**Recommendation: a fixed checklist step in Edcruiter, after the final interview round and before the offer goes out.** Each school can choose to make it required "before offer", "before joining", or switch it off.

- HR ticks items: ID checked, certificates checked, previous school reference called, police verification (optional), plus a date, a note and an upload. The app records who ticked each and when.
- The offer button stays locked until it is done (when the school makes it required).
- The candidate gives consent to the check (needed under India's data protection law, the DPDP Act 2023). I'm not a lawyer, so the school should confirm its own wording.
- Size: M.

### 4. "Subject not stated" (175 candidates)
Some of this is already built in your uncommitted work: HR can set a subject for many candidates at once (`BulkSubject`), a teacher can choose their own subject (`/api/candidates/my-subject`), and a test cannot start until a subject is chosen (`testGate`).

Plan for the 175 (M), in this order:
1. **Auto-fill where we can**: from the vacancy they applied to (if that vacancy has a subject), from their CV text, or from their lead screening call. HR sees these as suggestions and confirms them; nothing is changed silently.
2. **Ask the teacher**: send the rest a WhatsApp/email "Choose your subject" link that opens the subject picker.
3. **HR bulk set** for anyone who still has no subject after a few days (the "Needs subject" filter already exists).
4. **Stop it happening again**: remove "Subject not stated" as an option everywhere. For a general vacancy the teacher **must pick the subjects they can teach** (one main subject, plus others) before applying.

I'll check the real count on live data first.

### 5. "Need a look" reasons in lead screening: what are they?
Today a lead lands in "Need a look" for one of four reasons (`src/lib/leadLists.ts`):
| Shown as | What it means |
|---|---|
| Could not confirm: *X* | A must-have (for example B.Ed) was not clearly answered on the call |
| Preference not met: *X* | They answered, but did not meet a "nice to have" |
| Asked for a call-back | They asked to be called later, and the call-backs ran out |
| AI was not sure | The AI could not decide |

**Plan (M):** rename these in plain words, show the line from the call that caused the result next to each reason, and add one-click "Move in" / "Set aside". To check the "wrong classification" problem I need 5–10 real examples you think are wrong. I'll compare them with the call transcripts and fix the rules.

### 6. Good fits from lead screening show up in "All" candidates
This is how it was built: good fits move into Candidates on their own. Recommendation (M), combined with the "must create an account" item below:
- A good fit **stays on the lead screening page** until they create their Edcruiter account and start the test.
- Once in Candidates they carry a **"From lead screening"** badge, and the list gets a **Source** filter (Applied online / Added by school / Lead screening / Hiring fair).

You said this needs more thought. This is my suggestion; tell me if you prefer a separate tab instead.

---

## Phase 1: quick fixes (about 1–1.5 weeks in total)

| # | Change | Today | Plan | Size |
|---|---|---|---|---|
| 1 | **On hold tab** | On-hold candidates are mixed into "Ready to review" | New "On hold" tab in Candidates | S |
| 2 | **Reject in the decision card** | It exists but is labelled "Not moving forward", and only HR/admin see it | Rename it to **Reject**, pick a reason from a list plus a note (required) | S |
| 3 | **Hold needs a reason** | Hold has no note | Reason required (list plus comment); shown on the card | S |
| 4 | **"Future pool"** | Not there | New decision: **Talent pool – available later**, with "available from" date (3 months, 6 months, a date) and reason. Its own tab. A reminder to HR on that date | M |
| 5 | **Shortlisted by HR – direct** | See answer 1 | See answer 1 | S |
| 6 | **In progress split into stages** | One "In progress" tab | Small filter chips inside it: Invited · Stage 1 · 2 · 3 · 4 · 5 | S |
| 7 | **Pop-up messages** | Disappear after 4.5 s, no close button | Close (×) button, 5 seconds | S |
| 8 | **Registration cards clickable** | 4 cards (Link sent, Registered, Test started, Test completed) only show counts | Clicking a card filters the list, and the 4 are added as tabs after "Everyone" | S |
| 9 | **Boost job: smaller** | A full card listing every open job, pushing the vacancy dashboard down | A small "Boost jobs on Edcruiter" button in the corner, opening its own boosting page | S |
| 10 | **Teacher account count for platform admin** | Not shown | Card on the platform admin page: total teacher accounts, new this week/month | S |
| 11 | **Principal sees everything, read-only** | Principal only sees Overview, Candidates, Follow-ups, My reviews | Give Principal the read-only "see everything" view that Management already has. They keep their review rounds; every edit button is hidden for them | M |
| 12 | **Follow-ups and assigning: easy to find** | Exists, but "Take / Assign" is only inside a candidate's profile (Workspace section); follow-ups are under "My follow-ups" in the sidebar | Add an **Owner** column, "Mine / Unassigned" filter, bulk **Assign** and a **Follow-up** button on each row of the candidate list | M |

## Phase 2: workflow features (about 3–4 weeks)

| # | Change | Plan | Size |
|---|---|---|---|
| 13 | **Automatic assignment (equal load)** | A school setting: "Assign new candidates automatically". Round-robin across active recruiters: 1 → R1, 2 → R2, 3 → R1… The admin picks who is in the rotation, can pause someone (leave), and can still reassign by hand. Every assignment is logged and the recruiter is notified | M |
| 14 | **Recruiter MIS / performance dashboard** | Per recruiter, per day/week/month: candidates assigned, calls made, WhatsApp replies sent (the app already records who sent each reply), notes, follow-ups done and overdue, how fast they reply to a new candidate, shortlists, offers, joins. **Time worked** estimated from activity (first to last action each day, ignoring gaps over 30 min). Export to Excel. Visible to admin, management and principal | L |
| 15 | **5-minute reminder before interviews** | Today: a notification when it is scheduled; the bell checks only once a minute. Add a pop-up 5 minutes before (with "Join meeting"), for everyone on that interview. Also a phone push notification once the Android app exists (item 21) | M |
| 16 | **Background verification step** | See answer 3 | M |
| 17 | **Subject not stated clean-up** | See answer 4 | M |
| 18 | **Edcruiter account required before the test** | Today candidates and leads open the test by a sign-in link with no account. Change: before stage 1, the teacher creates their Edcruiter account in one step (phone + OTP, or Google; name and email prefilled from what we already have). Applies to candidates added by the school and to leads | M |
| 19 | **Lead good fits: own place** | See answer 6 | M |
| 20 | **Reports page redesign** | Rebuild the charts and cards: clear headline numbers, a hiring funnel, time to hire, source of hire, per vacancy, per recruiter | M |
| 21 | **Pay Guide table builder** | See answer 2 | M |

## Phase 3: bigger projects (each its own project)

| # | Change | Plan | Size |
|---|---|---|---|
| 22 | **School page redesign** | Rebuild the public school page: banner, logo, about, campuses with map, open jobs, photos, benefits, "why teach here". I'll first review it in the browser and show you a design before building | L |
| 23 | **Hiring fairs: complete** | A good part exists (public fair pages, registration, school decisions, certificates, platform admin page). Next I need to list what is missing: stall/slot booking, on-the-spot test or interview queue at the fair, QR check-in, live dashboard, follow-up after the fair. **Tell me what "complete" means to you**, or I'll make a gap list from the current screens | L |
| 24 | **Android app on Play Store** | Recommendation: **step 1**, wrap the existing site as an Android app (a "Trusted Web Activity") with push notifications. It is fast (about 1–2 weeks) and every web feature works on day one. **Step 2**, only if needed, a fully native app later (months). You need a Google Play developer account (one-time US$25, which you create and pay yourself), and the store listing, screenshots and privacy policy (the policy page already exists) | L |
| 25 | **Lead collection from job portals and ads (CRM)** | Realistic order: **(a)** Facebook/Instagram Lead Ads: the school's ad form sends each lead straight into an Edcruiter lead list (Meta offers this officially). **(b)** Google Ads lead forms (same idea). **(c)** A unique apply link per source (Naukri post, WhatsApp group, newspaper…) so every applicant shows where they came from. **(d)** Job portals (Naukri, Indeed, Shine): mostly no open API; they need paid partner agreements. Until then, forward their application emails to an Edcruiter address and the app reads them, or use the existing Excel upload | L |

---

## Suggested order
1. Phase 1 (items 1–12): small, visible, low risk. One deploy.
2. Items 5 and 17 first in Phase 2 (they fix bad data), then 13, 14, 15.
3. Items 18 + 19 together (they change how leads become candidates).
4. Phase 3 projects one at a time, each with a short design check with you first.

## What I need from you
- 5–10 lead screening results you think are classified wrong (item 5 / answer 5).
- Your choice for lead good fits: my suggestion (stay on the leads page until they register, then a badge) or a separate tab.
- What "complete" means for hiring fairs.
- A name for the future basket. I've used **"Talent pool – available later"**; other options: "Future pipeline", "Reserve pool".
- OK to read the live data to confirm the shortlisted-without-stages cases and the 175 subject count.
