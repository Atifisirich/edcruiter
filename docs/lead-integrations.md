# Lead integrations: what works today

Open **Lead sources** (from the Lead screening page) to set any of these up. Inbound leads from webhooks land in a list called "Inbound leads". Tracked-link applicants land in Candidates. Every person is tagged with where they came from, and the Lead sources page shows leads, registered, tested, shortlisted and joined for each source.

## Channels

| Channel | Status | How |
|---|---|---|
| Tracked apply links (Naukri post, newspaper, WhatsApp group, referral...) | Works now | Create a link per place. Put it in the advert. Applicants are tagged with that name. |
| Facebook / Instagram lead ads | Works after the school connects | School saves its Facebook Page ID. We set up the Meta app once and subscribe the Page to leads. |
| Google Ads lead forms | Works through a webhook | Google's lead form extension can post to a web address, or use Zapier/Make. Use the generic webhook. |
| Zapier / Make / any tool that can post | Works now | Generic lead webhook with the school's key. |
| Naukri, Indeed, Shine | No open API for schools | Use a tracked link in the post, forward applicant emails to Zapier/Make and post them to the webhook, or download the Excel and upload it as a lead list. A direct partner API needs a paid agreement with each portal; it is not built. |

## Generic lead webhook

`POST /api/webhooks/lead-intake` with header `x-lead-key: <school key>` (or `Authorization: Bearer <key>`).

Body: `{ "name": "...", "phone": "...", "email": "...", "subject": "...", "job": "...", "source": "Naukri" }`. Name and phone are required. The same phone or email is never added twice (the answer says `created: false`). Source text such as Naukri, Facebook, Google is mapped to the right source; anything else is kept as written. Limited to 120 requests a minute per address. The school makes or replaces its key on the Lead sources page.

## Facebook / Instagram lead ads

Callback URL: `/api/webhooks/meta-leads`. Meta checks it with a GET (verify token) and signs every POST.

Environment variables (names only):

- `META_LEADS_VERIFY_TOKEN`: the token typed into Meta's webhook setup. If missing, verification fails (403).
- `META_APP_SECRET`: checks each POST's signature (shared with the WhatsApp webhook). If missing, every POST is refused (401).
- `META_LEADS_PAGE_ACCESS_TOKEN`: optional. Meta's post only carries a lead id; with this token we read the form answers from Meta. Without it nothing is fetched from Meta, and only posts that already contain the answers (for example forwarded by Zapier/Make) become leads.

Steps once: create or reuse the Meta app, add the Leads webhook with the callback URL and verify token, give the app permission to read leads (`leads_retrieval`, `pages_manage_metadata`, which Meta must approve), and subscribe each school's Page. Per school: save the Page ID (and optionally one form ID) on the Lead sources page. Leads from an unconnected Page are ignored.

The form's `full_name`, `email` and `phone_number` fields become the lead; other questions are kept as answers on the lead. Subject questions fill the subject.

## Where things are stored

Source links, the connected Page and the webhook key are in `data/lead-sources.json` next to the main store, so they need the same persistent data folder as the rest of the app.
