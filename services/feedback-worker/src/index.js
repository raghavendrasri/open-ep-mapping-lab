// Open EP Mapping Lab: feedback relay (Cloudflare Worker).
//
// The site's Feedback form (assets/feedback.html) posts here. The Worker checks the input, verifies the
// Cloudflare Turnstile spam check and delivers the feedback in one of two ways:
//   - email (the default, docs/decisions.md 2026-12-01): a private plain-text email to the course author, sent
//     through Cloudflare Email Routing to a verified address. The address is the Worker secret FEEDBACK_TO, so
//     it appears neither in the repository nor on the site.
//   - GitHub (only if no email binding is set up): a public issue in the course repository, using the
//     GITHUB_TOKEN secret.
// Nothing secret lives in the repository or in the page.
//
// What is sent: the kind of feedback, the message, the page address and title, any text the reader chose to
// quote, and, only if the reader typed one, their email address as Reply-To. The reader's email never goes
// into a GitHub issue. No name or IP address is collected.
//
// Setup and deployment: services/feedback-worker/README.md. Tests: services/feedback-worker/test/,
// run by tests/test_feedback.py (they mock every network call, so CI stays offline).

export const KINDS = {
  error: "Error in the content",
  unclear: "Something is unclear",
  broken: "Broken page or demo",
  suggestion: "Suggestion",
  other: "Other",
};

export const LIMITS = {
  messageMin: 10,
  messageMax: 4000,
  selectionMax: 1000,
  pageTitleMax: 150,
  tokenMax: 2048,
  emailMax: 254,
  requestBytes: 20000,
};

export const GITHUB_API_VERSION = "2026-03-10";
export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// Control characters except tab and newline.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function cleanText(value) {
  return String(value).replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
}

// Page titles go into the issue as plain text: drop characters Markdown would act on (links, emphasis,
// tables, HTML, @mentions) and collapse whitespace.
export function cleanTitle(value) {
  return cleanText(value)
    .replace(/[\[\]<>@`*_|\\#]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, LIMITS.pageTitleMax)
    .trim();
}

// A code fence longer than any run of tildes in the text, so reader text can never close it. Inside a fence,
// Markdown, links and @mentions are shown as typed and do not notify anyone.
export function fence(text) {
  const longest = Math.max(0, ...(String(text).match(/~+/g) || []).map((run) => run.length));
  return "~".repeat(Math.max(4, longest + 1));
}

function fenced(text) {
  const f = fence(text);
  return `${f}text\n${text}\n${f}`;
}

// A plain address: one @, no spaces, angle brackets, quotes, commas or control characters, and a dot in the
// domain. Stricter than the standard on purpose; it only has to hold a reply address.
const EMAIL = /^[^\s@<>()"',;:\\[\]]+@[^\s@<>()"',;:\\[\]]+\.[^\s@<>()"',;:\\[\]]+$/;

export function cleanEmail(value) {
  if (value === undefined || value === null || value === "") return { ok: true, value: "" };
  if (typeof value !== "string") return { ok: false };
  const email = value.trim();
  if (!email) return { ok: true, value: "" };
  if (email.length > LIMITS.emailMax || /[\u0000-\u001f\u007f]/.test(email) || !EMAIL.test(email)) return { ok: false };
  return { ok: true, value: email };
}

// Returns { ok: true, value } or { ok: false, error }.
export function validate(input, siteUrl) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "bad-request" };
  if (input.website) return { ok: false, error: "spam-check" }; // hidden field that people never fill in
  if (!Object.hasOwn(KINDS, input.kind)) return { ok: false, error: "bad-kind" };

  const message = typeof input.message === "string" ? cleanText(input.message) : "";
  if (message.length < LIMITS.messageMin) return { ok: false, error: "message-too-short" };
  if (message.length > LIMITS.messageMax) return { ok: false, error: "message-too-long" };

  let page;
  try {
    page = new URL(String(input.page));
  } catch {
    return { ok: false, error: "bad-page" };
  }
  const site = new URL(siteUrl);
  if (page.origin !== site.origin) return { ok: false, error: "bad-page" };

  let selection = typeof input.selection === "string" ? cleanText(input.selection) : "";
  if (selection.length > LIMITS.selectionMax) selection = selection.slice(0, LIMITS.selectionMax) + " …";

  const replyTo = cleanEmail(input.email);
  if (!replyTo.ok) return { ok: false, error: "bad-email" };

  const token = typeof input.token === "string" ? input.token : "";
  if (!token || token.length > LIMITS.tokenMax) return { ok: false, error: "spam-check" };

  return {
    ok: true,
    value: {
      kind: input.kind,
      message,
      selection,
      pageUrl: page.origin + page.pathname, // no query string or fragment
      pagePath: page.pathname,
      pageTitle: cleanTitle(input.pageTitle || ""),
      replyTo: replyTo.value,
      token,
    },
  };
}

function shortPathOf(pagePath) {
  return pagePath.replace(/^\/+/, "").replace(/\.html$/, "").replace(/(^|\/)index$/, "$1") || "home page";
}

// The email to the course author: plain text only, so nothing the reader typed can act as markup. The
// subject holds no reader text, only the kind and the page path.
export function buildEmail(value, env) {
  const subject = `Feedback (${KINDS[value.kind]}): ${shortPathOf(value.pagePath)}`;
  const lines = [
    `Kind: ${KINDS[value.kind]}`,
    `Page: ${value.pageTitle ? value.pageTitle + " - " : ""}${value.pageUrl}`,
    "",
    "Feedback",
    "--------",
    value.message,
  ];
  if (value.selection) lines.push("", "Text the reader selected on the page", "------------------------------------", value.selection);
  lines.push(
    "",
    value.replyTo
      ? `Reply: the reader left an email address (${value.replyTo}). Replying to this email reaches them.`
      : "Reply: the reader left no email address, so there is no way to reply.",
    "",
    "--",
    "Sent with the Feedback button on the course site. Please check the claim against its source before " +
      "changing the course.",
  );
  const message = {
    from: { email: env.FEEDBACK_FROM, name: "Open EP Mapping Lab feedback" },
    to: env.FEEDBACK_TO,
    subject,
    text: lines.join("\n"),
  };
  if (value.replyTo) message.replyTo = value.replyTo;
  return message;
}

// No labels here: .github/workflows/label-feedback.yml labels every feedback issue, whichever route made it.
// The reader's email is never part of an issue: issues are public.
export function buildIssue(value) {
  const shortPath = shortPathOf(value.pagePath);
  const title = `Feedback (${KINDS[value.kind]}): ${shortPath}`;
  // The title comes from the reader's browser, so it is shown as inline code: no links, mentions or markup.
  const pageLine = value.pageTitle ? `\`${value.pageTitle}\` ${value.pageUrl}` : value.pageUrl;
  const parts = [
    `**Kind:** ${KINDS[value.kind]}`,
    `**Page:** ${pageLine}`,
    "",
    "**Feedback**",
    "",
    fenced(value.message),
  ];
  if (value.selection) parts.push("", "**Text the reader selected on the page**", "", fenced(value.selection));
  parts.push(
    "",
    "---",
    "Sent with the Feedback button on the course site. The sender is anonymous: the form collects no name, " +
      "email or IP address. Please check the claim against its source before changing the course.",
  );
  return { title, body: parts.join("\n") };
}

export async function verifyTurnstile(token, secret, expectedHostname) {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  const res = await fetch(SITEVERIFY_URL, { method: "POST", body: form });
  const outcome = await res.json();
  if (!outcome.success) return false;
  if (expectedHostname && outcome.hostname !== expectedHostname) return false;
  return true;
}

export async function createIssue(env, issue) {
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "open-ep-mapping-lab-feedback",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
    },
    body: JSON.stringify(issue),
  });
  if (!res.ok) {
    console.error(`GitHub answered ${res.status} when creating a feedback issue`);
    return null;
  }
  const data = await res.json();
  return { url: data.html_url, number: data.number };
}

// Which route is set up: email when the binding and both addresses exist, otherwise GitHub, otherwise none.
export function deliveryMode(env) {
  if (env.EMAIL && env.FEEDBACK_TO && env.FEEDBACK_FROM) return "email";
  if (env.GITHUB_TOKEN && env.GITHUB_REPO) return "github";
  return null;
}

export async function sendEmail(env, message) {
  try {
    const result = await env.EMAIL.send(message);
    return { ok: true, id: result && result.messageId };
  } catch (error) {
    console.error(`Email sending failed: ${(error && error.code) || "unknown error"}`);
    return { ok: false };
  }
}

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

function corsHeaders(origin, env) {
  const headers = { Vary: "Origin" };
  if (origin && allowedOrigins(env).includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function json(status, payload, headers) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin, env);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method === "GET") {
      return new Response("Open EP Mapping Lab feedback relay. The site's Feedback form posts here.\n", {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (request.method !== "POST") return json(405, { error: "method-not-allowed" }, cors);
    if (!cors["Access-Control-Allow-Origin"]) return json(403, { error: "origin-not-allowed" }, cors);

    const dryRun = env.DRY_RUN === "1";
    const mode = deliveryMode(env);
    if (!env.TURNSTILE_SECRET || !env.SITE_URL || (!dryRun && !mode)) {
      return json(500, { error: "not-configured" }, cors);
    }

    const text = await request.text();
    if (text.length > LIMITS.requestBytes) return json(413, { error: "too-large" }, cors);
    let input;
    try {
      input = JSON.parse(text);
    } catch {
      return json(400, { error: "bad-request" }, cors);
    }

    const checked = validate(input, env.SITE_URL);
    if (!checked.ok) return json(checked.error === "spam-check" ? 403 : 400, { error: checked.error }, cors);

    let human;
    try {
      human = await verifyTurnstile(checked.value.token, env.TURNSTILE_SECRET, env.EXPECTED_HOSTNAME);
    } catch {
      return json(503, { error: "spam-check-unavailable" }, cors);
    }
    if (!human) return json(403, { error: "spam-check" }, cors);

    // A dry run previews the route that is set up; with none, the email route if its binding exists.
    const route = mode || (env.EMAIL ? "email" : "github");
    if (route === "email") {
      const message = buildEmail(checked.value, env);
      if (dryRun) return json(200, { ok: true, dryRun: true, email: { ...message, to: "(FEEDBACK_TO)" } }, cors);
      const sent = await sendEmail(env, message);
      if (!sent.ok) return json(502, { error: "email-failed" }, cors);
      return json(201, { ok: true, delivered: "email" }, cors);
    }

    const issue = buildIssue(checked.value);
    if (dryRun) return json(200, { ok: true, dryRun: true, issue }, cors);

    let created;
    try {
      created = await createIssue(env, issue);
    } catch {
      created = null;
    }
    if (!created) return json(502, { error: "github-failed" }, cors);
    return json(201, { ok: true, delivered: "github", url: created.url, number: created.number }, cors);
  },
};
