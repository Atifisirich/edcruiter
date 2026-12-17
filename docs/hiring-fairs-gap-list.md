# Hiring fairs: what exists, what was missing, what is built

Plan item 23. The fair is an online fair with an optional venue day. All fair data lives in one table, `fair_records` (JSON per record), so the new fields below need no database change.

## What already existed
- Platform admin: create/edit fair, packages, add-ons, sponsors, talks, coupons, booth payments, reports of bad behaviour, block a teacher, money summary.
- Schools: take and pay for a booth, build the booth page (vacancies, interview windows, room links), invite teachers, see applicants, decision (new / shortlisted / maybe / not selected) with a private note.
- Teachers: register with consent, apply, book an interview slot, join a desk queue on fair day, chat, certificate, career pass tools.
- Reminders (WhatsApp, email), live room for fair day.

## What was missing for a complete lifecycle
| # | Gap | Status |
|---|-----|--------|
| 1 | School dashboard: applied / checked in / interviewed / shortlisted counts | Built (school Fairs page) |
| 2 | Mark "we spoke to this teacher" | Built (auto when the desk finishes a queue entry, or by hand) |
| 3 | QR check-in at the venue (pass for teacher, scanner / typed code for staff) | Built: teacher pass with QR, camera scan where the browser supports it, typed code always; platform admin and each school desk can check in |
| 4 | Slots per school, queue numbers, "next candidate" | Slots (windows) and "Call next" already existed. Added: queue ticket numbers, who is at the venue, the school's booked interview times on its desk |
| 5 | After-fair follow-up into Candidates with the test link | Built: one click adds shortlisted / maybe teachers to Candidates (source "Hiring fair", label = fair name), skips people already there, sends the test link by WhatsApp (only if the teacher ticked WhatsApp) and email |
| 6 | Post-fair summary and CSV, per school and for platform | Built: school results CSV, platform schools CSV and teachers CSV, summary table |

## Needs owner decision (not built)
- **Teacher feedback / school rating after the fair** (changes what teachers and schools see of each other).
- **Refunds or credits for booths under the guarantee** are manual today (a coupon is given). Automatic refunds need Razorpay refunds and a policy.
- **Printed badges / name tags for the venue** (needs a printer format and logo choice).
- **SMS reminders** (needs a DLT-registered sender and templates).
- **Scanning with the phone camera on iPhone Safari**: the browser has no QR reader there, so staff type the code. A scanning library could be added later if wanted.
- **Letting a school walk in a teacher who never applied**: blocked on purpose, because a school may see a teacher only after that teacher applied to it.

## Notes
- Check-in codes are made the first time a teacher opens the pass; older registrations get one then.
- Following up is allowed only while the school can still see contact details (the existing "school access days after the fair" setting).
- A teacher is never shown who else is checked in, nor any school note.
