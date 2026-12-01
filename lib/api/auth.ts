/**
 * The browser's half of sign-in.
 *
 * Every call goes to this site's own `/api/auth/*` routes, which proxy the Python
 * server in `ai/`: the tokens never reach the browser, and the refresh token in
 * particular lives in an `HttpOnly` cookie the page's JavaScript cannot read. A
 * visitor who signs in therefore sends no token a script could exfiltrate.
 *
 * The two outcomes are deliberately different shapes, because a failed sign-in
 * and a failed network are not the same thing and must not look alike: one is a
 * visitor-facing answer, the other is a broken connection that says nothing about
 * the credential.
 */

export interface Account {
  id: string;
  email: string;
  session_version: number;
}

export type SignInOutcome =
  | { ok: true; account: Account }
  | { ok: false; error: string };

/**
 * What a route this file calls answered with.
 *
 * `account` and `credentials` are named by the routes that have them, and null
 * where the route had none — only the four sign-in routes answer with an account,
 * and only the credential list route with credentials. `options` belongs to the
 * two ceremony routes, which have neither. Reading a field a route does not
 * answer with is how a visitor gets told they were refused for a ceremony that
 * never started.
 */
type Answered =
  | { ok: true; account: Account | null; credentials: Passkey[] | null; options: Record<string, unknown> | null }
  | { ok: false; error: string };

/**
 * One JSON round trip, and the same two outcomes every other call here reports.
 *
 * The two optional collections are read back as null rather than defaulted to
 * empty ones: a route that answers without naming them has not said "none", and
 * a caller that turned the absence into an empty list would tell a visitor with
 * passkeys that they have none to remove.
 */
const call = async (
  path: string,
  method: "GET" | "POST" | "DELETE" = "POST",
  body?: unknown,
): Promise<Answered> => {
  try {
    const res = await fetch(path, {
      method,
      headers: body === undefined
        ? { Accept: "application/json" }
        : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      account?: Account | null;
      credentials?: Passkey[] | null;
      options?: Record<string, unknown> | null;
      error?: string;
    };
    if (!res.ok || !json.ok) return { ok: false, error: json.error ?? "unknown" };
    return {
      ok: true,
      account: json.account ?? null,
      credentials: json.credentials ?? null,
      options: json.options ?? null,
    };
  } catch {
    return { ok: false, error: "network" };
  }
};

const signIn = async (path: string, body: unknown): Promise<SignInOutcome> => {
  const answered = await call(path, "POST", body);
  if (!answered.ok) return { ok: false, error: answered.error };
  // A route that reports success without naming the account has not signed
  // anyone in, so it is a failure rather than a session with nobody in it.
  if (!answered.account) return { ok: false, error: "unknown" };
  return { ok: true, account: answered.account };
};

export const signInWithPassword = (email: string, password: string) =>
  signIn("/api/auth/login", { email, password });
/** Registration also sends a name, which sign-in does not ask for. */
export const register = (email: string, password: string, name: string) =>
  signIn("/api/auth/register", { email, password, name });
export const signOut = () => fetch("/api/auth/logout", { method: "POST" });

/** A registered passkey, as the store holds it. */
export interface Passkey {
  credential_id: string;
  nickname: string;
}

/**
 * Why a ceremony did not finish.
 *
 * `refused` is an answer: the server inspected the credential or the challenge and
 * said no, or the browser refused to run the ceremony at all, and its sentence is
 * the reason. `abandoned` is the visitor closing the prompt, which says nothing
 * about the credential and must not be reported as a refusal. `network` is a
 * broken connection. `unsupported` is this browser, which cannot do the ceremony
 * at all — reporting it as a refusal would send a visitor looking for a problem
 * with their passkey when the page they are on is the problem.
 */
export type PasskeyFailure = "refused" | "abandoned" | "network" | "unsupported";

export type PasskeyOutcome =
  | { ok: true }
  | { ok: false; kind: PasskeyFailure; error: string };

const toOptions = (json: Record<string, unknown>, kind: "create" | "get") => {
  // The proxy hands the server's options through untouched, and the browser has
  // had `parseCreationOptionsFromJSON`/`parseRequestOptionsFromJSON` since March
  // 2025. A browser without it is reported as `unsupported` rather than decoded
  // by hand here: a second, hand-rolled base64url decoder in this file would be
  // a second definition of the same wire format, and the two would drift.
  const parse = kind === "create" ? PublicKeyCredential.parseCreationOptionsFromJSON : PublicKeyCredential.parseRequestOptionsFromJSON;
  if (typeof parse !== "function") return null;
  return parse(json as never);
};

/** The one sentence a browser-side failure is reduced to, for the login form. */
const sentence = (kind: PasskeyFailure) =>
  kind === "abandoned" ? "That passkey was cancelled before it finished."
  : kind === "unsupported" ? "This browser can't use passkeys."
  : "That passkey could not be reached. Check your connection and try again.";

/**
 * What the authenticator answered with.
 *
 * `value` is the credential the ceremony needs. A failure carries the same
 * `kind`/`error` pair every other failure in this file carries, so a visitor sees
 * one reporting convention whether the browser refused the prompt or the server
 * refused the result.
 */
type Asked =
  | { ok: true; value: PublicKeyCredential }
  | { ok: false; kind: PasskeyFailure; error: string };

/**
 * Run the prompt, and separate "the visitor said no" from "this ceremony failed".
 *
 * The two outcomes are not the same and must not look alike: a cancelled prompt
 * means the visitor declined, which is not a fact about the credential, while an
 * error from the authenticator — a timeout, a `SecurityError` for an RP this page
 * is not on — is the browser refusing to run the ceremony at all. Reporting both
 * as refusals would send a visitor looking for a problem with a passkey that was
 * never presented to them.
 */
const ask = async (
  credentials: CredentialsContainer,
  options: PublicKeyCredentialCreationOptions | PublicKeyCredentialRequestOptions,
  kind: "create" | "get",
): Promise<Asked> => {
  try {
    const value = kind === "create"
      ? await credentials.create({ publicKey: options as PublicKeyCredentialCreationOptions })
      : await credentials.get({ publicKey: options as PublicKeyCredentialRequestOptions });
    if (!value) return { ok: false, kind: "abandoned", error: sentence("abandoned") };
    return { ok: true, value: value as PublicKeyCredential };
  } catch (failure) {
    // A declined prompt rejects with `NotAllowedError`; a null answers the same
    // thing. Every other rejection is the ceremony failing, and its name is the
    // reason worth showing.
    if (failure instanceof DOMException && failure.name === "NotAllowedError") {
      return { ok: false, kind: "abandoned", error: sentence("abandoned") };
    }
    return { ok: false, kind: "refused", error: failure instanceof Error ? failure.message : sentence("refused") };
  }
};

const ceremony = async (
  kind: "create" | "get",
  optionsPath: string,
  finishPath: string,
): Promise<PasskeyOutcome> => {
  if (typeof window === "undefined" || !window.PublicKeyCredential) {
    return { ok: false, kind: "unsupported", error: sentence("unsupported") };
  }
  const requested = await call(optionsPath, "POST");
  if (!requested.ok) return { ok: false, kind: "network", error: sentence("network") };

  // The two ceremony routes answer `{ok, options}` and no account. The options
  // carry the challenge this ceremony is verified against, so options without a
  // challenge cannot be completed: that is a failure to report, not a ceremony
  // the authenticator is asked to finish. The JSON is thrown out whole when the
  // browser has no `parse*FromJSON`, because hand-decoding base64url here would
  // put a second, disagreeing definition of the wire format in this file.
  const json = requested.options;
  const options = json && toOptions(json, kind);
  if (!options || !json || typeof json.challenge !== "string") {
    return { ok: false, kind: "unsupported", error: "This browser can't start a passkey ceremony." };
  }

  // `create` and `get` answer `Credential | null`, and only `PublicKeyCredential`
  // carries `toJSON`; the platform always hands back the latter, so the cast is
  // the types being narrower than the platform, not a guess about the value.
  const asked = await ask(navigator.credentials, options, kind);
  if (!asked.ok) return asked;

  // The challenge goes back exactly as the server encoded it. The browser returns
  // the string it was handed, and that string is the key the ceremony is filed
  // under, so re-encoding it here would be asking for a different ceremony.
  const answer = await call(finishPath, "POST", { credential: asked.value.toJSON(), challenge: json.challenge });
  if (!answer.ok) {
    // The two ceremonies answer 401 for a challenge this process never issued and
    // for a credential it does not hold. Both are refusals, and the store's
    // sentence is the reason. A broken connection reaches here as `network`,
    // which says nothing about the credential and must not read as a refusal.
    return {
      ok: false,
      kind: answer.error === "network" ? "network" : "refused",
      error: answer.error === "network" ? sentence("network") : answer.error,
    };
  }
  return { ok: true };
};

/** Ask the authenticator for a new credential, and register it to this session. */
export const registerPasskey = () => ceremony(
  "create",
  "/api/auth/webauthn/register/options",
  "/api/auth/webauthn/register",
);

/** Ask the authenticator to name a credential it already holds, and sign in with it. */
export const signInWithPasskey = () => ceremony(
  "get",
  "/api/auth/webauthn/authenticate/options",
  "/api/auth/webauthn/authenticate",
);

export const listPasskeys = () => call("/api/auth/webauthn/credentials", "GET");
export const removePasskey = (id: string) =>
  call(`/api/auth/webauthn/credentials/${encodeURIComponent(id)}`, "DELETE");

/**
 * The account the server currently recognises.
 *
 * `signed_out` is a real answer — the server examined the credential and it is
 * not a session. A network failure or a server error is `unknown`, never
 * `signed_out`: telling a signed-in visitor they are anonymous because a fetch
 * failed would hide the failure behind a successful-looking answer.
 */
export const currentAccount = async (): Promise<
  { ok: true; account: Account | null } | { ok: false; error: string }
> => {
  try {
    const res = await fetch("/api/auth/session", { headers: { Accept: "application/json" } });
    if (res.status === 401) return { ok: true, account: null };
    const json = (await res.json()) as { ok?: boolean; account?: Account | null; error?: string };
    if (res.ok) return { ok: true, account: json.account ?? null };
    return { ok: false, error: json.error ?? "unknown" };
  } catch {
    return { ok: false, error: "network" };
  }
};