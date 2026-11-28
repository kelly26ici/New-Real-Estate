/**
 * The live-deployment suite: what tests the code you SHIPPED.
 *
 * Derived from the local suite rather than written from scratch, so the device
 * definitions, timeouts and reporters have one home. The `live` job in CI uses
 * this file explicitly (`--config playwright.config.live.js`), which is what
 * keeps Guard 4 out of it — the visual projects are simply not carried over.
 *
 * The two suites have different subjects:
 *
 *   local  — "does the code I just built change what Atlas looks like?"
 *              Needs the site AND the 28 pictures of it. Origin: localhost.
 *   live   — "does the shipped site still behave?" — a11y, hydration, routing,
 *              i18n, form flows. Origin-independent, origin-irrelevant.
 *
 * A baseline recorded on localhost, compared against the live site, does not
 * measure drift. It measures the delta between two deployments — a new
 * revision, a re-built font subset, an analytics host. Every comparison then
 * fails for a reason that means "you pointed me at a different server", and
 * each looks exactly like "the Atlas identity changed". A guard that cannot
 * distinguish its own misconfiguration from a design regression is a guard
 * people learn to ignore, and once they ignore it, the one failure that is real
 * goes unread.
 *
 * Note what does NOT guard against that here: a `testIgnore` in the projects
 * below. If someone later re-adds a visual project to this file, nothing would
 * stop it. That is the residual risk of a second config, and it is accepted in
 * exchange for the removal of a CLI flag that can be dropped silently. The
 * check that covers this gap is not a config guard but a review rule, stated in
 * eslint-rules/README.md: Guard 4 baselines are reviewed before landing, and a
 * diff that moves one is a conversation about design.
 */
import base from './playwright.config.js';

const live = base.projects.filter((p) => !p.testMatch);

export default {
  ...base,
  projects: live,
  use: {
    ...base.use,
    baseURL: process.env.BASE_URL || 'https://new-real-estate-jade.vercel.app',
  },
};
