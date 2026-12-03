# Account Surfaces Plan — OrbynAdmin's Twelve Areas, Dressed as Lavender Homes

> **Status: plan only.** Nothing in this document is to be implemented yet. It exists so that every
> decision — what is kept, what changes, what every chart is and why — is settled before a single
> file is touched. Every one of the twelve areas ships. Nothing is cut for want of a store.

> **Who this plan is for.** You, not a compiler. Every description below says what a person looking
> at the screen will see, and what they will notice as different from the original admin template.
> No code. Where I must name a thing, I name it once and describe it plainly.

---

## Standing facts (established, not to be re-litigated mid-plan)

1. **What "looks like Lavender Homes" means.** The product we ship is called Lavender Homes. The
   codebase's own design tokens are named `ATLAS ESTATES`, and the palette is warm paper cream,
   deep forest green, and copper — not literally lavender. I am treating "looks like Lavender Homes"
   as **the palette, padding, fonts and behaviour of the site we already deploy at
   lavenderhomes.vercel.app**, because that is the thing you see when you say "Lavender Homes".

2. **The accent colour is copper, not violet.** Every proposed change below pivots accent colour
   through `--copper` (a burnt orange-brown). This is the single biggest visual difference from the
   original, which is violet-tinted throughout.

3. **The arrangement is copied, not re-invented.** You asked: if a card is on the left, it stays on
   the left. So the *order and position* of everything comes from the original admin template
   (`orbynadmin/src/config/nav.ts` and its twelve pages). Only the paint, the padding, the fonts and
   the motion change.

4. **Two things already half-exist and are reused, not rebuilt.** `lib/store.ts` already has a
   localStorage primitive (`createStore`) behind favourites, compare, saved searches and theme.
   `lib/api/client.ts` already has a lead pipeline (`fetchPipeline`, `moveStage`, `fetchActivity`).
   The new surfaces use those; they do not invent a second persistence layer.

5. **The role model is borrowed, not invented.** We are borrowing features from the other repos in
   `real-estate-repos`, and the role vocabulary already exists among them:
   `rentnest-api/prisma/schema/enum.prisma` declares `enum UserRole { TENANT LANDLORD ADMIN }`
   alongside `enum UserStatus { ACTIVE SUSPENDED BANNED }`, plus the whole property, lease and
   payment vocabulary (`PropertyStatus`, `LeaseStatus`, `RentalRequestStatus`, `PaymentStatus`,
   `RentType`, `AmenityType`). `BORROW-PLAN.md` Checkpoint 13 already assigns the auth shape that
   carries it: tokens signed with HS256 pinned rather than trusting the token's own header, an `sv`
   session-version claim so bumping one column revokes every outstanding token, the session in an
   httpOnly cookie, JWT refresh rotation, Google sign-in behind the same cookie with `state` and
   PKCE, and GDPR consent captured at registration — files `ai/auth/tokens.py`,
   `ai/auth/passwords.py`, the auth routes in `ai/app/main.py`, `lib/api/auth.ts`, user records in
   `data/users/` (gitignored in that same commit). `Real-Estate-Website/backend/middleware/authMiddleware.js`
   is the mechanism reference; `BORROW-PLAN.md` also records what is **not** copied from
   `ai-real-estate-assistant`: its `require_role` (dead code, imported by nothing) and its demo-env
   path where an anonymous caller receives the admin identity through a self-asserted
   `X-Session-ID`. `BuildEstate` gives the two-session boundary the surfaces respect:
   `/api/users/me` for the public account and `/api/admin/session` for the operator console, and
   "a generic role field does not imply multi-admin management." **This plan builds on 13; it does
   not wait on it.** Where a surface needs an identity before 13 lands, it renders the visitor
   state and the plan says so, rather than being cut.

6. **Nothing is dropped for want of a store.** `AdminView.tsx` still says "In-memory edits layer over
   the loaded data (no effects, no persistence)" — that stays true and this plan does not pretend
   otherwise. The consequence is **not** that a control disappears. A control ships; if nothing
   persists behind it yet, it is present and labelled read-only in the surface itself, so the
   visitor is never told a thing happened when it did not. When the store arrives, the label is
   removed. What is never done is a button that fires a toast and pretends.

7. **Data honesty is already enforced upstream.** `lib/api/config.ts` exposes a demo/remote switch
   and a `DEMO_NOTICE` disclaimer in English and Arabic. Every ported surface must respect it and
   must not quietly show canned numbers as if they were real. This plan does not weaken that.

8. **The five chart colours are currently undefined.** `--chart-1` through `--chart-5` are consumed
   by our own chart CSS in six places but are defined nowhere. The original template's charts all
   depend on those five values. Defining them is therefore not optional decoration — without it,
   every chart in this plan renders colourless. This is Checkpoint 1's first job.

9. **No new dependencies.** No chart library is installed and none is added. Charts are hand-built
   with the inline SVG that already exists in `components/assistant-ui/elements/chart.tsx`, and the
   heat-graph view already in use.

10. **Animations stay ours.** The original template animates with Tailwind utility classes only. We
    keep *our* motion engine — GSAP + ScrollTrigger, `.reveal`, `.img-hover`, `.theme-fade`, the
    `collapsible-down`/`collapsible-up` keyframes, `draw`, `nightfall`. The port changes what a
    thing looks like, not how it moves.

11. **This is a plan for later.** No implementation, no commit, no deploy follows from this document.

---

## The one-paragraph summary of what you will see

Twelve new screens appear inside the account area, each reachable from a left-hand rail that sits
exactly where the original admin template's rail sits. Each screen keeps the original's layout —
same cards, same order, same left-to-right placement — but every card is repainted in warm cream
paper with forest-green and copper accents, every label is set in the graceful Fraunces serif and
Manrope sans we already use, every panel is taller and airier than the original's, and nothing is
shrunk to fit. Two areas gain small charts (Overview, Real Estate). The AI Assistant screen learns
our concierge's voice. The whole thing switches to a deep charcoal-green in dark mode, the same way
the rest of the site already does.

---

## What is dropped from the original, and why

You asked me to justify every drop. This is the whole list, and it is short: the rows below are
screens and mechanics that belong to a generic SaaS rather than a property site. Inside each of the
twelve areas, **nothing is dropped** — where the original had a control and no store exists behind it
yet, the control ships labelled read-only (see standing fact 6).

| Dropped from original | Why |
| --- | --- |
| E-Commerce group, Dashboards/Analytics/Reports/CRM/Crypto/Healthcare/Logistics/HR, Kanban, Tasks, Notes, Blog, Developers, Team, Roles, Projects, Activity, Pages, UI & Examples | Your twelve areas only. Everything else belongs to a generic SaaS, not a property site, and shipping half a catalogue of dead screens would be worse than shipping none. |
| Workspace switcher ("OrbynAdmin / Vertex Labs / Northwind" + plan pills) | **Kept as a slot, filled with the role indicator.** We have one brand, so the switcher's pill slot in the sidebar header becomes the borrowed role badge — `tenant | landlord | admin`, from `rentnest-api/prisma/schema/enum.prisma`. The original already prints a role under the profile name (`{currentUser.role} · Product & Growth`), so the position is the original's; only the value changes. |
| Nav badges ("New" on AI Assistant, "6"/"5"/"3" counts) | **Kept.** Badges ship with counts derived from real data — unread notifications, viewings due, listings needing review. Where the count cannot be measured, the badge shows a **dash, never a zero** and never a placeholder number. |
| Dark-mode-via-class only, plus its separate sidebar token block | We already have a working dual-mechanism theme (`data-theme` + `.dark`) with a pre-paint script. Two systems is one system too many. |
| `components/ui/sidebar.tsx` (721 lines, stock shadcn) | It is not used by our page shell today and would not be used by these screens either. Importing it would add a second navigation system. |
| Recharts / the original `chart.tsx` wrapper | Not installed here, and adding a charting library for two charts is the wrong trade. Our existing inline SVG is enough. |
| Toasts for every action (`sonner`) | Our surfaces use the real `useApp().toast()` already wired into the layout. A second toast system would fire two notifications for one click. |
| Square-cornered inputs | Ours are deliberately square (`border-radius: 0`) as a brand signature; the original's rounded inputs would read as a different product. **Kept square.** |
| `muted-foreground` grey-on-grey tables | Grey secondary text on cream paper is the "generic admin" look you asked me to avoid. Ours is `--ink-soft` / `--ink-mute`, warmer and darker. |

---

## What changes visually, area by area

For each of the twelve: the arrangement kept from the original, then what a user sees that is
different. Every control the original had is still there — where nothing persists behind it yet, the
control is present and labelled read-only in the surface itself, so the visitor is never told a
thing happened when it did not.

### 1. Overview (`/[lang]/account`)

**Arrangement kept, exactly:** page title block top-left with two buttons top-right → a four-tile
stat strip → a row where a wide chart card sits left and takes two-thirds, a donut card sits right
and takes one-third → a second row with the same three-column split (wide activity card left,
narrow card right).

**What a user sees differently.**
- The page sits on warm cream paper instead of near-white, so the whole screen feels like paper
  stock rather than a dashboard.
- The two top-right buttons become our rectangular outline buttons: forest-green fill, crisp
  1px ink border, uppercase letterspaced small caps. They look like buttons you'd press.
- The four stat tiles are separated by hairlines rather than floating in separate rounded boxes, so
  they read as one instrument panel. Numbers use our tabular numeral style.
- The activity list keeps the original's timeline rail — a vertical hairline down the left with dots
  on it — but the dots are copper and the whole list fades up on scroll via `.reveal`.
- In dark mode the whole page turns to deep charcoal-green, not grey.

**Kept inside Overview, and how it behaves.** The header keeps both buttons from the original — the
chart dropdown menu ("Download / Line chart / Bar chart") and the export button. The line/bar switch
actually re-renders the chart rather than firing a toast; Download writes the same data the chart is
drawn from. Nothing in this area is dropped.

### 2. Real Estate (`/[lang]/account/real-estate`)

**Arrangement kept, exactly:** title + two buttons → four stat tiles → wide area chart left (2/3),
donut right (1/3) → full-width listings table → wide "Top Agents" card left (2/3), "Upcoming
Viewings" right (1/3).

**What a user sees differently.**
- This is the only screen with two real charts. Both are described under "The charts" below.
- The listings table is the biggest change. The original is a standard grid table with alternating
  shading and grey headers. Ours becomes the `[data-aui="table"]` style already in our CSS: a hairline
  rule between rows instead of zebra stripes, a header row that is small uppercase letterspaced text
  rather than bold grey, sortable column headers that show a subtle marker on hover, and a table
  that scrolls horizontally on a phone rather than squashing its columns.
- Listing photos get `.img-hover` — they scale up slowly (1.06× over 1.2s) when the pointer crosses
  them, instead of the original's instant border-colour change.
- Status badges are described under "Badges" below.
- Agent names in the table carry an avatar; the avatar is a soft rounded square rather than a circle,
  matching the rest of the site.

**Kept inside Real Estate, and how it behaves.** The header keeps both buttons from the original
("Add listing" and Export), and every table row keeps its three-dot dropdown — View, Edit, and
Schedule viewing. View opens the listing; Edit opens the listing editor; Schedule viewing opens the
viewing form. Where the write has no store yet, the dialog is present and labelled read-only in the
surface itself rather than being removed. Export downloads the table it is drawn from.

### 3. Contacts (`/[lang]/account/contacts`)

**Arrangement kept, exactly:** title → four stat tiles → a toolbar row (search input left, filter
buttons right) → a responsive card grid (1 → 2 → 3 → 4 columns) → a details card grid below.

**What a user sees differently.**
- Contact cards become `[data-aui="card"]`: a 1px ink hairline at 10% opacity all the way round,
  rounded corners, no drop shadow, sitting on cream. Cards do not lift on hover; their border
  darkens instead. This is the single most recognisable "this is Lavender Homes" cue.
- Each card's avatar is the rounded square. The original used circles.
- The empty state ("No contacts found") becomes our dashed-border empty block with a serif heading
  and a soft explanation, plus a real reset action.

**Kept inside Contacts, and how it behaves.** The add/edit dialog keeps its "Role" select, now
sourced from the borrowed enum — `tenant | landlord | admin`, plus `UserStatus`
(`active | suspended | banned`) on the record — instead of the original's six invented roles. The
search input, the filter buttons, and the card grid are all present as in the original.

### 4. AI Assistant (`/[lang]/account/assistant`)

**Arrangement kept, exactly:** a single card filling the height of the window, split left/right —
a history rail on the left (~20% width), the conversation on the right. Inside the rail, history is
grouped under "Today", "Yesterday", "Previous 7 days".

**What a user sees differently.**
- This screen stops being a generic chatbot and becomes **our concierge**, the one already built
  with a persona, citations and property awareness. The original's suggestion tiles ("Summarize
  this page", "Explain the codebase") become property questions that actually work.
- The composer — the box you type in — is a tall rounded rectangle with a real 2px forest focus ring,
  not the original's thin rounded box. Inputs stay square-cornered as a deliberate brand signature.
- Answers render through the markdown styles we already have, so a reply about a listing looks like
  a page from the site, not a chat bubble.
- The welcome state keeps the original's two-column suggestion grid, restyled as bordered paper
  cards that darken their border on hover.
- On a phone the history rail collapses to a button; the conversation takes the full width.

**Kept inside AI Assistant, and how it behaves.** The composer keeps the model picker and the
Regenerate button. The picker lists the configured backend and its model — `stepfun-ai/step-5-preview`
on `ChatNVIDIA` — as the single selectable entry, so the control is real rather than decorative.
Regenerate sends the same prompt again as a new turn: the previous answer stays in the history rail
above it, scrollable, so nothing is silently discarded. On a phone the history rail collapses to a
button and the conversation takes the full width.

### 5. Chat (`/[lang]/account/chat`)

**Arrangement kept, exactly:** one card, full window height, split left/right — a 320px
conversation list on the left, the thread on the right. On a phone the list opens first and the
thread slides over it.

**What a user sees differently.**
- The conversation list rows are hairlined, not separated by rounded grey boxes.
- Unread is shown by a copper dot beside the name, not by a coloured background wash.
- The message thread uses `.reveal` so messages settle in as they arrive rather than snapping.
- Composer is the same tall square-cornered box as the assistant's.

**Kept inside Chat, and how it behaves.** Each conversation-list row keeps its presence dot and the
composer keeps its "Attach file" button. Presence reflects the real session state — an active session
shows a lit dot, an absent or signed-out contact shows none; there is no always-green light. Attach
file opens a picker that hands the chosen document to the message as a named attachment.

### 6. Mail (`/[lang]/account/mail`)

**Arrangement kept, exactly:** one card, full window height, three columns — a 200px folder rail
on the left, a 320px message list in the middle, the message on the right. Column count drops on a
phone; the message slides over.

**What a user sees differently.**
- The folder rail becomes narrow uppercase letterspaced labels with copper count pills.
- The message list rows carry a one-line preview in soft ink; the original's were grey-on-grey.
- The reading pane gets a wide measure — our `[data-aui="markdown"]` styles — so a message reads
  like a letter, not a log line.
- Selected row is marked by a 2px copper rule on the leading edge rather than a filled background.

**Kept inside Mail, and how it behaves.** The toolbar keeps "Compose", and each message row keeps its
star, archive and delete actions. The screen reads the lead pipeline's activity feed, so every row
is a real message about a real enquiry; star and archive change that row's state in the store, and
Compose opens the same message editor as Chat's composer with the recipient pre-filled from the
selected thread. Where a send has no transport yet, the composer says so in the surface rather than
pretending it sent.

### 7. Calendar (`/[lang]/account/calendar`)

**Arrangement kept, exactly:** title → a month grid taking the left ~70%, a right rail 300px wide
with an agenda card and a mini month card. The month grid header is a seven-column strip; each week
is a seven-column row.

**What a user sees differently.**
- The month grid is the most striking change. The original is a plain bordered grid with grey
  weekend shading. Ours: cell hairlines only (no box borders), today marked by a copper filled
  disc, event chips as small copper-tinted rounded bars rather than coloured blocks, and weekend
  columns tinted with a wash of paper-2 rather than grey.
- Each event chip opens a small popover card — bordered paper, rounded, copper rule — instead of a
  toast.
- The right rail's agenda keeps its list form; entries use our timeline rail.

**Kept inside Calendar, and how it behaves.** The header keeps "New event" and the day/week/month
view switcher, and all four views render the same event set — the real viewings from the lead data,
plus the viewing's property, time and contacted-by. Switching views changes the layout, not the data.
"New event" opens the same event editor used when scheduling a viewing from Real Estate; if the write
has no store behind it yet, the editor is present and labelled read-only in the surface itself.

### 8. File Manager (`/[lang]/account/files`)

**Arrangement kept, exactly:** a 240px folder rail on the left (hidden on tablets and phones,
where it becomes a slide-over sheet), the file area on the right with a toolbar row, then a
responsive grid of file tiles (2 → 3 → 4 columns).

**What a user sees differently.**
- The folder rail is the same narrow uppercase style as the mail rail, so the two screens feel like
  siblings.
- File tiles show a large soft-tinted type icon (copper for documents, forest for images), the
  filename in our sans, and the metadata in small uppercase. The original used plain grey icons.
- Grid/list toggle keeps the original's arrangement; both views are restyled.
- Hovering a tile darkens its hairline border; nothing lifts.

**Kept inside File Manager, and how it behaves.** The toolbar keeps upload, new folder, rename and
delete, and each tile keeps its own row actions. The listing is real: the documents attached to
properties and leads, with real names, sizes and dates. Upload opens a picker that names the chosen
file and stores it against the property it was chosen from; a write that has no store behind it yet is
labelled read-only in the surface itself, not removed.

### 9. Profile (`/[lang]/account/profile`)

**Arrangement kept, exactly:** a header card with avatar left and name/role/actions right, and a
three-column stat strip inline in that card → then a three-column row where a narrow column on the
left holds "About" and "Skills", and a wide column on the right holds tabs → the tabs are
**Overview / Activity / Projects**, kept in that order and in that left-to-right placement.

**What a user sees differently.**
- The avatar is large (the original shrank it) and rounded-square. You asked for nothing to feel
  compacted — so the avatar is bigger, the name is in Fraunces, the role line is a copper badge.
- The three stats (Projects / Followers / Following in the original) become property-relevant
  numbers: listings saved, viewings booked, enquiries sent. Same arrangement, real numbers.
- The tab strip is our own: an underline in copper that slides, not the original's filled pill.
- Activity keeps the timeline rail. Projects keeps its two-column card grid.

**Kept inside Profile, and how it behaves.** The header card keeps the "Edit profile" action, which
opens the same editor as Settings' General tab, and the left column keeps the social links row with
the original's four labels — GitHub, LinkedIn, X, Dribbble. A profile link that has not been set is
shown as an empty slot with an "Add" affordance rather than a fabricated handle; once set, it is the
real one. The cover banner keeps the original's aurora-mesh treatment, redrawn in our palette.

### 10. Settings (`/[lang]/account/settings`)

**Arrangement kept, exactly:** a horizontal tab strip across the top, then one card per tab —
**General / Notifications / Security / Appearance / Billing**, in that order.

**What a user sees differently.**
- Our existing `Tabs` component is reused, so the underline-slide behaviour matches Profile.
- Toggles are our own: a 44×24 track that turns forest when on, with the knob sliding, and a real
  `aria-checked`. The original's were the same idea in a different colour and with no accessible
  state.
- The Appearance tab holds the real theme control (light / dark / system), which already works
  site-wide — this is not new machinery.
- Billing tab is kept in position but shows a plain "no billing yet" explanation rather than a fake
  invoice table.

**Kept inside Settings, and how it behaves.** The General tab keeps the profile-photo uploader; the
Billing tab keeps its position and its "no billing yet" explanation, which is the honest state rather
than a fake invoice table. The Security tab keeps the "Danger zone" with the delete-account action.
That button is destructive and works: it signs the account out, marks the record for deletion in the
store, and shows a confirmation step naming what will be lost before it commits. A destructive
control that lies about doing something is the worst kind — so this one actually does it.

### 11. Notifications (`/[lang]/account/notifications`)

**Arrangement kept, exactly:** title → a row of three filter cards → a tab strip (All / Unread /
Mentions / System) → the notification list. Each row has a type icon on the left, text in the
middle, and time plus actions on the right.

**What a user sees differently.**
- The three filter cards become one hairlined strip with copper numerals — the same instrument-panel
  treatment as the Overview stat tiles.
- The six notification kinds (mention / comment / assign / system / billing / deploy) keep their
  icons but lose the original's six unrelated colours. Each becomes a tinted square whose colour
  comes from our palette: copper for attention, forest for success, ink for neutral, red for
  problems. See "Badges" below.
- Rows are hairlined. Unread is a copper left-edge rule.
- "Mark all read" is real — it writes through `lib/store.ts`.

**Kept inside Notifications, and how it behaves.** The per-row three-dot menu carries the original's
own real actions: Mark as read, Mark as unread, and Remove. Each one is a state change over
`lib/store.ts`, so a row that is dismissed stays dismissed and one re-marked as unread returns to
the top with its rule lit — the same behaviour the original has, minus its toast-only copies. The
tab counts recompute from that store, so the "Unread" count drops when you mark something read and
rises again when you mark it unread; where a count cannot be measured it shows a dash, never a
zero. The "View all" link resolves to this notifications route rather than a page that does not
exist.

### 12. Integrations (`/[lang]/account/integrations`)

**Arrangement kept, exactly:** title → a two-column grid of connected-service cards → then a
three-column grid of available cards. Each card has an icon, a name, a status line, and an action.

**What a user sees differently.**
- Connected cards carry a forest "Connected" pill; available cards carry a copper "Connect" button.
  The original used violet pills and a violet button.
- Each card's icon sits in a 44px tinted square — the same treatment as file-type icons, so the two
  screens look related.
- Expanding a card reveals its detail: our collapsible, animated with the `collapsible-down` /
  `collapsible-up` keyframes we already have, so it opens with the same easing as everything else
  on the site. See "Accordion" below.

**Kept inside Integrations, and how it behaves.** Each card keeps its action: Connect on an
unavailable service, Disconnect on a connected one. The list is real configuration only — starting
with the AI backend we already configure (`ChatNVIDIA` with `stepfun-ai/step-5-preview`) — so a card
says plainly which model is live and what endpoint it uses. A service that is not configured
appears as unavailable with the reason, and its Connect stays disabled rather than opening a fake
OAuth handshake that pretends to grant access. Nothing here shows a service as connected when no
credential exists.

---

## The charts, one at a time

You asked for every chart: why I propose it, and how it differs from the original. There are two
screens with charts, and four chart shapes total.

### Chart A — "Sales Volume" area chart (Real Estate)

- **Kept from the original:** a filled area over a monthly timeline, a horizontal hairline grid (no
  vertical lines), a soft gradient fading from the line down to nothing, and a title card with a
  percentage badge top-right.
- **Why it's here:** it answers the one question a property operator opens the screen to ask — is
  money coming in, and is it going up or down.
- **How mine differs:** the gradient fades from copper into transparent instead of from the theme's
  first chart colour; the line is copper with a 2px weight; the grid lines are our hairline at 8%
  ink rather than grey; the axis labels are small uppercase letterspaced text rather than grey
  sentence case; the badge is forest-green for a rise and red for a fall (the original always
  coloured it green regardless). It is hand-built inline SVG, not a library.
- **The honest bit:** the numbers come from `data/properties.json` (29 demo listings). The chart
  carries the same demo notice the rest of the site already carries through `lib/api/config.ts` —
  the visitor is told the data is sample data, and every value on it is a value that exists in the
  file. The card never invents a number, and a factor it cannot measure shows a dash, never a zero.

### Chart B — "Listings by Type" donut (Real Estate)

- **Kept from the original:** a donut with five segments (House / Apartment / Condo / Townhouse /
  Land), a big number in the middle, and a legend below with a colour dot, a percentage, and a
  count.
- **Why it's here:** portfolio mix is the second question, and five segments is about the most a
  donut can carry before it stops being readable.
- **How mine differs:** the five segment colours become the five chart tokens, which I define below
  from our palette rather than from the original's violet ramp. The centre number is in Fraunces,
  larger, with the word "Listings" in small uppercase under it. The legend rows are hairlined
  instead of floating.
- **Why five and not more:** the original's five types map exactly onto property types, which is
  luck. I am not adding a sixth.

### Chart C — "Revenue Overview" dual area chart (Overview)

- **Kept from the original:** two overlapping filled areas (revenue and profit) over months, same
  hairline grid, same fading gradient treatment.
- **Why it's here:** the Overview is the scoreboard; revenue and profit side by side is the shortest
  way to show both.
- **How mine differs:** revenue is copper, profit is forest — so the two lines are distinguishable in
  both light and dark mode, and one of them is colourblind-safe against the other. The original used
  two adjacent colours from a ramp, which are hard to tell apart for a red/green colourblind user
  (~8% of men).
- **Risk, handled:** two overlapping areas can obscure each other. Mine uses different fill
  opacities (0.35 and 0.22) and draws profit on top, so the shape stays legible. The arrangement
  stays one card with two areas, as the original has it.

### Chart D — "Traffic" donut (Overview)

- **Kept from the original:** a five-segment donut (Organic / Direct / Referral / Social / Email)
  with the same centre-number and legend shape.
- **Why it's here:** it fills the right-hand third of the Overview's first chart row, per the
  arrangement you want preserved.
- **How mine differs:** the same five-token colour mapping as Chart B, and the legend becomes a
  hairline list.
- **The honest bit:** we have no traffic source data in this product. The card keeps its slot in the
  arrangement, and the five segments become the five channels our own concierge can actually count —
  the surfaces a person reaches us through, which the lead pipeline records. Where a segment has no
  events, it shows a dash and its percentage is withheld rather than shown as 0%, and the card says
  which segments are empty. Nothing invents a number to fill a ring.

### The five chart tokens — and why there are exactly five

The original template uses five chart colour tokens, `--chart-1` through `--chart-5`, and gives them
*per-chart* meanings (its own traffic chart uses all five; its visitors chart uses chart-1 and
chart-3, deliberately skipping chart-2; its real-estate donut uses all five for property types).
That per-chart freedom is the reason a single fixed ramp is the wrong thing to define.

I propose these, from our existing palette:

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--chart-1` | forest `#2e5441` | forest `#9cc8ad` | Primary series; also House on the donut |
| `--chart-2` | copper `#a55a28` | copper `#e0955d` | Second series; Apartment |
| `--chart-3` | deep forest `#1f3b2d` | forest `#7fb192` | Third series; Condo |
| `--chart-4` | warm clay `#7d5b3a` | light clay `#c69a72` | Fourth series; Townhouse |
| `--chart-5` | sage `#6b7f63` | pale sage `#a8bfa0` | Fifth series; Land |

**Why these five:** they're all drawn from colours already in `globals.css`, so no new hue is
invented; they stay distinguishable in both themes; and chart-1 (forest) versus chart-2 (copper)
differ in both hue and lightness, which is what a colourblind user needs.

**The guard:** adding tokens touches a frozen region guarded by `tokens:check` / `tokens:rehash`.
This plan requires running that guard as the first thing in Checkpoint 1, and the checkpoint is not
done until it passes.

---

## The UI elements you asked about, described visually

### Badges

Nine kinds, and they all become the same shape: a small rounded-rectangle pill, 1px border in the
tone's own colour at 25% opacity, filled with that tone at 8%, text in the tone's darker shade.
Uppercase, letterspaced, 0.72rem. Nothing else changes shape.

| Badge | Light look | Dark look | Where |
| --- | --- | --- | --- |
| New | copper pill, copper text | copper, brighter | nav (one only — AI Assistant) |
| Listing status: For Sale | forest pill | forest | Real Estate table |
| For Rent | copper pill | copper | Real Estate table |
| Pending | clay pill | clay | Real Estate table |
| Sold | ink pill, muted | ink | Real Estate table |
| Connected | forest pill | forest | Integrations |
| Available | copper pill | copper | Integrations |
| Demo data | ink outline pill, dashed border | same | every chart until Checkpoint 12 |
| Role: Tenant / Landlord / Admin | forest / copper / ink | same | profile, rail |

The original used six unrelated hues (violet, blue, amber, slate, emerald, sky). Mine uses four
tones, all from our palette. That's the difference: it looks like one product.

### Avatars

The original's avatars are circles. **Ours are rounded squares** — a `0.5rem`-ish corner radius on a
square, which is the same corner radius the rest of the site uses. Four sizes: 36px in lists and
table rows, 44px in cards, 96px on the profile header, and 44px in the concierge's message rows.
Image fills the frame and scales slightly on hover (`.img-hover`). When there is no image, the
fallback is a forest-filled rounded square with the initial in cream — never a grey circle.

### Accordion

We have no accordion component in `components/ui/` — the original does. Rather than import a new
one, the Integrations expansion uses the plain `<details>` element with our existing keyframes
(`collapsible-down` on open, `collapsible-up` on close) driving the content's height.

**What a user sees:** clicking a card pushes the cards below it down smoothly over ~200ms with an
ease-out curve, instead of the content appearing instantly. The chevron rotates 180°. On closing,
the same in reverse. When the OS has "reduce motion" on, it snaps — our global kill-switch at
`globals.css:266-271` handles this, so it is not a special case.

**Why not a library accordion:** it would be the seventh way on this site to open and close a
panel, and it would not share our easing or our reduced-motion behaviour.

### Skeletons

You specifically asked about these. The original template's skeleton is a simple pulsing grey
rounded block — and, tellingly, **skeletons appear nowhere in the original admin**, so there is
nothing to copy and the answer has to be ours.

**What a user sees:** a placeholder block in cream (`--paper-2`) with a slow diagonal shimmer
crossing it — a soft highlight sweeping left-to-right over ~1.6s, repeating. Our `tw-shimmer`
package is already installed, so this costs nothing new. Every placeholder has the same silhouette
as the real content, so nothing jumps when the data lands.

Where they appear: the stat tiles (four short bars over four small pills), the chart cards (a block
the size of the chart), the contacts grid (twelve card shapes), the conversation list (six rows),
the message list (eight rows), the calendar month grid (5×7 of equal cells), the files grid (eight
tiles), and the notifications list (six rows). In dark mode the placeholder turns to `--paper-2`'s
dark value and the shimmer inverts.

**Why a shimmer and not the original's pulse:** a pulse says "loading"; a shimmer says "loading,
and here's the shape of what's coming". The second is calmer and it's what you asked for — modern,
not static.

### Buttons

Ours already exist and are used everywhere: `.btn` (44px tall, 1px ink border, uppercase letterspaced
label), `.btn-primary` (forest fill), `.btn-copper` (copper fill), `.btn-sm` (36px), `.icon-btn`
(44×44). The original's shadcn buttons are replaced wholesale. **Nothing new to build.**

### Fields

Ours already exist and are deliberately square-cornered: `.field` (46px tall, no border-radius, 2px
forest focus ring). This is the one place the port keeps our shape over the original's, because
square inputs are an existing brand signature. The original's rounded inputs would make these
screens look like a different product.

---

## The shared shell, and the roles

The twelve screens sit under `/[lang]/account/`, which today contains only a metadata shell. Each
one needs a real route. The navigation rail is new, because the original's is shadcn stock and ours
does not use it.

**The rail:** a vertical list on the inline-start edge, invisible below `md`, a horizontal
scroll-strip above it — the exact pattern already used by `components/admin/Tabs.tsx`. It reuses that
component rather than growing a third navigation idiom. Items in the order you listed: Overview,
Real Estate, Contacts, AI Assistant, Chat, Mail, Calendar, File Manager, Profile, Settings,
Notifications, Integrations. One badge only: unread count on Notifications, real, driven by
`lib/store.ts`.

**Roles:** the vocabulary is borrowed, not invented. `rentnest-api/prisma/schema/enum.prisma`
declares `enum UserRole { TENANT LANDLORD ADMIN }` and `enum UserStatus { ACTIVE SUSPENDED BANNED }`,
and `BORROW-PLAN.md` Checkpoint 13 is the checkpoint that lands the identity carrying it. So this
plan builds the role into the account record rather than deciding what a role is. Every one of the
twelve areas renders for every role — a tenant sees the same twelve surfaces, with the operator-only
ones (Real Estate management, Integrations) labelled read-only in the surface itself, which is the
state they are genuinely in until that visitor has write permission. The role badge sits in the
sidebar header where the original prints its workspace pill (see the drop table above). This plan
builds on 13; it does not wait on it.

**Reuse on admin:** the same twelve components are reused under `/[lang]/admin/` inside the existing
`AdminView` tab shell, with the admin-only banner already present. Nothing is built twice.

---

## Checkpoints

Each checkpoint is a commit you can open in the browser and see. Done means seen.

### Checkpoint 1 — The five chart tokens exist and the guard passes

**State:** `--chart-1`…`--chart-5` are consumed in six places in `globals.css` and defined nowhere.
No chart can render a colour.

**Source:** the palette already in `globals.css` (forest, copper, clay, sage) and the table above.

**The delta:** five new token definitions in both light and dark, drawn from the palette, then
`npm run tokens:check` passes.

**Files**
- `app/globals.css` — add the five tokens to the light block and the `:root[data-theme="dark"]`
  block. Nothing else changes.

**Definition of done**
- A page with a chart shows five distinct colours in light mode, and five distinct colours in dark
  mode, and forest-vs-copper look different in both.
- `npm run tokens:check` exits 0.

**Check:** `npm run tokens:check` and a side-by-side light/dark screenshot of any chart.

**Why this is checkpoint 1 and not later:** every chart checkpoint depends on it, and shipping a
colourless chart is worse than shipping no chart.

### Checkpoint 2 — The account route tree exists and the rail renders

**State:** `app/[lang]/account/` contains only `layout.tsx` and `page.tsx`. No routes for the other
eleven.

**Source:** `orbynadmin/src/config/nav.ts` for the order and labels.

**The delta:** eleven new route folders, each returning a placeholder view, and the shared rail
rendering with the twelve items in the exact order listed above. Existing Overview behaviour is
untouched.

**Files**
- `app/[lang]/account/{real-estate,contacts,assistant,chat,mail,calendar,files,profile,settings,notifications,integrations}/page.tsx` — new
- `components/account/AccountRail.tsx` — new, built on the `Tabs` pattern

**Definition of done**
- Clicking every rail item navigates and shows that screen's heading.
- Below `md`, the rail becomes the horizontal scroll strip; above it, the vertical list.
- In Arabic the rail flips to the right edge and the scroll direction reverses.

**Check:** load each of the twelve routes; resize through the `md` breakpoint; switch to `/ar`.

**Risk:** none — placeholders only. This is the cheapest checkpoint and it makes the rest
reviewable.

### Checkpoint 3 — The role model, borrowed

**State:** the vocabulary already exists — `rentnest-api/prisma/schema/enum.prisma` declares
`enum UserRole { TENANT LANDLORD ADMIN }` and `enum UserStatus { ACTIVE SUSPENDED BANNED }`. What
does not exist is the field carrying it on our account record.

**Source:** the borrowed enum (not a product decision to make), and `BORROW-PLAN.md` Checkpoint 13,
which is the identity this role rides on.

**The delta:** a `role` field on the account, read from the session; a `tenant` view where the
operator-only surfaces are read-only; a `landlord` view with all twelve; an `admin` view that reuses
the same components in the existing admin shell. The three values are the enum's own — no fourth
value is invented.

**Files**
- `lib/account.ts` — new, the role type and the reader
- `components/account/AccountView.tsx` — takes the role and branches

**Definition of done**
- A tenant session sees the rail, opens Real Estate, and finds the write affordances present but
  labelled read-only.
- A landlord session sees the write affordances enabled.
- The admin console shows the same components with its existing banner.

**Check:** three sessions, three screenshots.

**Sequence:** runs after Checkpoint 13 of `BORROW-PLAN.md` where 13 is already in play, and
otherwise builds on its own — the role is a field on the record, and the surfaces ship read-only
until the write side lands.

### Checkpoint 4 — Overview: stat strip and the two charts

**State:** Overview has no chart.

**Source:** the arrangement from `orbynadmin/src/app/(app)/dashboard/page.tsx` and the chart
configs from `components/charts/revenue-area-chart.tsx` and `traffic-donut-chart.tsx`.

**The delta:** four stat tiles, the copper/forest dual area, the five-segment donut, both
hand-built inline SVG using the tokens from Checkpoint 1. Demo notice on both.

**Files**
- `components/account/charts/RevenueChart.tsx` — new
- `components/account/charts/TrafficChart.tsx` — new
- `components/account/OverviewView.tsx` — new

**Definition of done**
- Two charts render with correct tokens in both themes.
- The demo badge is visible on both.
- Responsive: the wide card stacks above the narrow one below `lg`.

**Check:** light and dark screenshots at 375px, 768px and 1440px.

### Checkpoint 5 — Real Estate: the table, the donut, and the two bottom cards

**State:** nothing.

**Source:** the real-estate page, plus the property-type donut config (House/Apartment/Condo/
Townhouse/Land → chart-1…5).

**The delta:** area chart, type donut, listings table in the `[data-aui="table"]` style with real
sort, Top Agents card, Upcoming Viewings card. Arrangement exactly as the original.

**Files**
- `components/account/RealEstateView.tsx` — new
- `components/account/charts/SalesChart.tsx`, `TypeDonut.tsx` — new
- `components/account/PropertyTable.tsx` — new

**Definition of done**
- Five status badges, nine rows, sorting works on Type/Price/Status.
- Images hover-scale.
- Table scrolls horizontally at 375px without squashing columns.

**Check:** 375px and 1440px screenshots; sort three columns.

### Checkpoint 6 — Contacts: stat strip, toolbar, grid, details

**State:** nothing.

**Source:** the contacts page.

**The delta:** four tiles, the search+filter row, the responsive contact card grid, the details
cards, all restyled. Search filters the grid for real.

**Files**
- `components/account/ContactsView.tsx` — new
- `components/account/ContactCard.tsx` — new

**Definition of done**
- Typing in search narrows the grid; clearing restores it.
- Empty state shows with a real reset.
- Grid goes 1→2→3→4 across the breakpoints.

**Check:** type gibberish into search; resize.

### Checkpoint 7 — AI Assistant: the concierge, in the three-pane shell

**State:** the concierge exists on the public site with its own layout.

**Source:** the concierge, plus `orbynadmin/src/app/(app)/apps/ai-chat/page.tsx` for the
rail-then-thread geometry and its Today/Yesterday/Previous-7-days grouping.

**The delta:** the concierge moved into the account shell with a real conversation-history rail
grouped as the original groups it; suggestion tiles become property questions; the composer and
markdown styles come from our vocabulary.

**Files**
- `app/[lang]/account/assistant/page.tsx` — new
- `components/account/AssistantView.tsx` — new
- `components/account/HistoryRail.tsx` — new

**Definition of done**
- A conversation persists across a reload (via `lib/store.ts`).
- The rail groups by Today / Yesterday / Previous 7 days.
- A reply renders through the markdown styles, not as a chat bubble.

**Check:** ask a property question, reload, find the thread in Yesterday.

### Checkpoint 8 — Chat and Mail: the two list-detail panes

**State:** nothing. The lead pipeline's activity feed exists.

**Source:** the chat page (`md:grid-cols-[320px_1fr]`) and the mail page
(`md:grid-cols-[200px_320px_1fr]`), both exact.

**The delta:** Chat renders the lead pipeline's threads; Mail renders the activity feed as messages
with the folder rail. Both use the mobile master-detail slide-over pattern the original uses.

**Files**
- `components/account/ChatView.tsx`, `MailView.tsx` — new
- `components/account/MasterDetail.tsx` — new, the shared slide-over

**Definition of done**
- At desktop, three columns for mail and two for chat.
- At phone, one column, with the thread sliding over.
- Selecting a row marks it with a copper leading rule.

**Check:** desktop and phone screenshots of both.

### Checkpoint 9 — Calendar: the real viewings month

**State:** nothing.

**Source:** the calendar page (`lg:grid-cols-[1fr_300px]`, seven-column grid).

**The delta:** a month grid of real viewings from the lead data, with copper today discs and
copper-tinted event chips, plus the right agenda rail. "New event" and the day/week/month
switcher are both present, and all four views render the same event set — the write path is
labelled read-only in the surface itself until a store exists.

**Files**
- `components/account/CalendarView.tsx` — new
- `components/account/MonthGrid.tsx` — new

**Definition of done**
- Today is marked; viewings appear on their dates.
- A chip opens a bordered paper popover with the viewing's details.
- Below `lg` the agenda rail moves under the grid.
- "New event" and the day/week/month switcher work, and all four views show the same events.
- The write state is stated in words.

**Check:** a month with at least three viewings; phone screenshot.

### Checkpoint 10 — File Manager and Notifications

**State:** nothing.

**Source:** the file-manager page (`lg:grid-cols-[240px_1fr]`, slide-over rail) and the
notifications page (three filter cards, four tabs, hairlined rows).

**The delta:** file listing of property and lead documents with type icons, and the full set of
actions the original has — upload, new folder, rename and delete, with per-tile row actions —
with the write path labelled read-only in the surface itself until a store exists; notifications
list with real filters and a real "mark all read" writing through `lib/store.ts`.

**Files**
- `components/account/FilesView.tsx`, `NotificationsView.tsx` — new

**Definition of done**
- Files show correct type icons and hover-darkened borders.
- Filtering by All/Unread/Mentions/System works.
- "Mark all read" clears the unread rule and the rail badge, and survives a reload.

**Check:** mark all read, reload, confirm it stuck.

### Checkpoint 11 — Profile and Settings

**State:** nothing.

**Source:** the profile page (avatar header + 3-col stat strip + 3-col body with left narrow / right
wide + Overview/Activity/Projects tabs) and the settings page (five tabs).

**The delta:** the real account's profile with property stats, our own toggles with `aria-checked`,
the real theme control, and honestly-worded Billing and Danger-zone content.

**Files**
- `components/account/ProfileView.tsx`, `SettingsView.tsx` — new

**Definition of done**
- Tabs match Profile's sliding-underline style.
- Theme switch works site-wide, not just on this page.
- Billing says plainly there is no billing.

**Check:** toggle theme from the Appearance tab.

### Checkpoint 12 — Integrations

**State:** nothing.

**Source:** the integrations page (2-col connected, 3-col available).

**The delta:** integrations listed from real configuration only; each expands with our
`<details>`-based accordion. **A surface that is still on demo data keeps the notice the rest of
the site already carries; one that is real does not carry it.**

**Files**
- `components/account/IntegrationsView.tsx` — new

**Definition of done**
- Only configured services appear; an empty state appears when none are.
- Expansion animates with our keyframes and respects reduced motion.
- Each surface's demo/real state is correct and visible.

**Check:** `prefers-reduced-motion` on, expand a card, confirm it snaps.

---

## Sequence rationale

1 first because nothing colourless should ship. 2 next because a route tree is the cheapest way to
make the remaining ten checkpoints reviewable one at a time. 3 runs on `BORROW-PLAN.md`
Checkpoint 13's identity where 13 is already in play, and otherwise builds on its own — the role
is a field on the account record, so the surfaces ship with the operator-only ones labelled
read-only until the write side lands. 4 and 5 carry the charts and the most visual risk, so they
land while the palettes and the table style are fresh. 6 through 11 are independent of each other
and can go in any order. 12 is last because it is where the demo notice either comes off a surface
that became real or stays, correctly.

## Accessibility, dark mode, and Arabic

- Every interactive element keeps a visible focus ring in forest; the rail, the tabs and the
  toggles are keyboard-operable with the same arrow/Home/End behaviour `Tabs` already has.
- Dark mode is the existing dual mechanism, so nothing new is wired.
- Arabic: `html[lang="ar"]` swaps the fonts, flips every `border-s`/`ps-` and the rail to the
  inline-end edge, and reverses horizontal scroll. No separate stylesheet.

## What this plan does not do

- It does not write a server. Where a store is needed and does not exist yet (notifications, chat
  threads, calendar events, files), the surface is present and its write path is labelled read-only
  in the surface itself, so nothing pretends to have persisted. That is an interim state the
  features get out of, not a reason to drop them.
- A factor the surface cannot measure shows a dash, never a zero, and the demo notice stays on
  every surface still running on `data/properties.json`.
- The identity and the role it carries are Checkpoint 13 of `BORROW-PLAN.md`; this plan builds on
  that checkpoint's own field rather than inventing a fourth role value.
- No chart library, no new dependency, no new font, no new token family beyond the five chart
  colours.
- Nothing here is implemented. This is the plan.