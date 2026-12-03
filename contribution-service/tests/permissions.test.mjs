import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import worker from "../dist/server/index.js";
import { buildCloudflare } from "../scripts/build-cloudflare.mjs";
import {
  normalizeBatch,
  uniqueQuestions,
  questionKey,
} from "../worker/model.js";
const origin =
  "https://course-library-submissions-yocheng06.yocheng06.chatgpt.site";
async function setup({ provisionAdmin = true, editMode = "direct" } = {}) {
  const sql = new DatabaseSync(":memory:");
  for (const file of (
    await readdir(new URL("../drizzle/", import.meta.url))
  ).filter((n) => n.endsWith(".sql")))
    sql.exec(
      await readFile(new URL("../drizzle/" + file, import.meta.url), "utf8"),
    );
  const DB = {
    prepare(query) {
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async first() {
          return sql.prepare(query).get(...values) || null;
        },
        async all() {
          return { results: sql.prepare(query).all(...values) };
        },
        async run() {
          const result = sql.prepare(query).run(...values);
          return { meta: { changes: Number(result.changes) } };
        },
      };
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const objects = new Map();
  const BUCKET = {
    async put(key, bytes, opts) {
      objects.set(key, { bytes, httpMetadata: opts.httpMetadata });
    },
    async get(key) {
      const obj = objects.get(key);
      return obj ? { body: obj.bytes, httpMetadata: obj.httpMetadata } : null;
    },
    async delete(key) {
      objects.delete(key);
    },
  };
  const env = {
    DB,
    BUCKET,
    REVIEWER_EMAIL: "owner@example.test",
    RATE_HASH_KEY: "test-hash-salt",
    sql,
  };
  if (provisionAdmin) {
    const response = await worker.fetch(
      new Request(origin + "/api/password/setup", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "oai-authenticated-user-id": "owner-id",
          "oai-authenticated-user-email": "owner@example.test",
        },
        body: JSON.stringify({
          username: "reviewer",
          password: "test-admin-password-123",
          confirmPassword: "test-admin-password-123",
        }),
      }),
      env,
    );
    assert.equal(response.status, 200);
    env.testCookie = response.headers.get("set-cookie").split(";")[0];
  }
  if (editMode) {
    sql.exec("CREATE TABLE edit_policy (id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL)");
    sql.prepare("INSERT INTO edit_policy (id,mode) VALUES (1,?)").run(editMode);
  }
  return env;
}
const payload = () => ({
  course: "os",
  unit: "basics",
  title: "新投稿題庫",
  name: "同學",
  source: "課堂補充",
  questions: [
    {
      category: "測試用分類",
      type: "單選題",
      stem: "新的投稿題目：作業系統怎麼分配測試資源？",
      options: ["A. 分配", "B. 忽略"],
      answer: "A",
      explanation: "投稿後直接公開。",
      images: [],
    },
  ],
});
async function call(
  env,
  path,
  {
    method = "GET",
    body,
    reviewer = false,
    otherUser = false,
    cookie,
    siteOrigin = origin,
    ip = "127.0.0.1",
  } = {},
) {
  const headers = {
    "content-type": "application/json",
    origin: siteOrigin,
    "cf-connecting-ip": ip,
  };
  if (reviewer || otherUser) {
    headers["oai-authenticated-user-id"] = reviewer ? "owner-id" : "other-id";
    headers["oai-authenticated-user-email"] = reviewer
      ? "owner@example.test"
      : "student@example.test";
  }
  const authCookie = cookie ?? (reviewer ? env.testCookie : undefined);
  if (authCookie) headers.cookie = authCookie;
  const response = await worker.fetch(
    new Request(origin + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
  let data;
  try {
    data = await response.clone().json();
  } catch {}
  return { response, data };
}
async function submitLegacyPending(env, body, options = {}) {
  const sent = await call(env, "/api/submissions", {
    method: "POST",
    body,
    ...options,
  });
  if (sent.data?.id && sent.data.status === "approved") {
    env.sql
      .prepare("DELETE FROM public_questions WHERE submission_id=?")
      .run(sent.data.id);
    env.sql
      .prepare(
        "UPDATE submissions SET status='pending',revision=1,reviewed_at=NULL,reviewer_id=NULL,note='' WHERE id=?",
      )
      .run(sent.data.id);
  }
  return sent;
}

test("submission and review pages serve their complete local module graph with correct MIME types", async () => {
  const env = await setup({ provisionAdmin: false });
  const queue = [];
  for (const route of ["/submit", "/review"]) {
    const response = await worker.fetch(new Request(origin + route), env);
    assert.equal(response.status, 200, route + " must serve a page");
    assert.match(response.headers.get("content-type"), /^text\/html\b/);
    const html = await response.text();
    for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi))
      queue.push(new URL(match[1], origin + route));
    for (const match of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css(?:\?[^"']*)?)["']/gi))
      queue.push(new URL(match[1], origin + route));
  }
  const visited = new Set();
  while (queue.length) {
    const url = queue.shift();
    if (url.origin !== origin || visited.has(url.pathname)) continue;
    visited.add(url.pathname);
    const response = await worker.fetch(new Request(url), env);
    assert.equal(response.status, 200, url.pathname + " must be included in the Worker assets");
    const content = await response.text();
    assert.equal(
      content,
      await readFile(new URL("../frontend" + url.pathname, import.meta.url), "utf8"),
      url.pathname + " must match its synchronized frontend file",
    );
    if (url.pathname.endsWith(".css")) {
      assert.match(response.headers.get("content-type"), /^text\/css\b/);
      continue;
    }
    assert.match(response.headers.get("content-type"), /^text\/javascript\b/);
    assert(!/^\s*</.test(content), url.pathname + " must not return an HTML fallback");
    for (const match of content.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:[^"';]*?\s+from\s*)?["'](\.[^"']+)["']/g))
      queue.push(new URL(match[1], url));
  }
  for (const path of [
    "/assets/submission-inbox-ui.mjs",
    "/assets/submission-inbox.mjs",
    "/assets/ui-consistency.css",
  ]) assert(visited.has(path), path + " must be exercised by the page dependency graph");
});

test("reviewer password setup requires the bound owner and protects review endpoints", async () => {
  const env = await setup({ provisionAdmin: false });
  const anonymous = await call(env, "/api/session");
  assert.equal(anonymous.data.accountConfigured, false);
  assert.equal(anonymous.data.canManageCredentials, false);
  const ownerSession = await call(env, "/api/session", {
    reviewer: true,
    cookie: "",
  });
  assert.equal(ownerSession.data.canManageCredentials, true);
  assert.equal(
    (
      await call(env, "/api/password/setup", {
        method: "POST",
        otherUser: true,
        body: {
          username: "reviewer",
          password: "test-admin-password-123",
          confirmPassword: "test-admin-password-123",
        },
      })
    ).response.status,
    403,
  );
  const setupResult = await call(env, "/api/password/setup", {
    method: "POST",
    reviewer: true,
    cookie: "",
    body: {
      username: "reviewer",
      password: "test-admin-password-123",
      confirmPassword: "test-admin-password-123",
    },
  });
  assert.equal(setupResult.response.status, 200);
  const stored = env.sql
    .prepare(
      "SELECT username,salt,password_hash,iterations FROM admin_accounts",
    )
    .get();
  assert.equal(stored.username, "reviewer");
  assert.notEqual(stored.password_hash, "test-admin-password-123");
  assert.equal(stored.iterations, 100000);
  const setupCookie = setupResult.response.headers.get("set-cookie");
  assert.match(setupCookie, /HttpOnly/);
  assert.match(setupCookie, /Secure/);
  assert.match(setupCookie, /SameSite=Strict/);
  assert.equal(
    (await call(env, "/api/review", { reviewer: true, cookie: "" })).response
      .status,
    401,
  );
  const wrongPassword = await call(env, "/api/login", {
    method: "POST",
    body: { username: "reviewer", password: "wrong-password" },
  });
  assert.equal(wrongPassword.response.status, 401);
  const login = await call(env, "/api/login", {
    method: "POST",
    body: { username: "reviewer", password: "test-admin-password-123" },
  });
  assert.equal(login.response.status, 200);
  const loginCookie = login.response.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (await call(env, "/api/review", { cookie: loginCookie })).response.status,
    200,
  );
  const logout = await call(env, "/api/logout", {
    method: "POST",
    cookie: loginCookie,
    body: {},
  });
  assert.equal(logout.response.status, 200);
  assert.match(logout.response.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await call(env, "/api/review")).response.status, 401);
  const reset = await call(env, "/api/password/setup", {
    method: "POST",
    reviewer: true,
    cookie: "",
    body: {
      username: "reviewer2",
      password: "new-test-password-456",
      confirmPassword: "new-test-password-456",
    },
  });
  assert.equal(reset.response.status, 200);
  assert.equal(
    (
      await call(env, "/api/login", {
        method: "POST",
        body: { username: "reviewer", password: "test-admin-password-123" },
      })
    ).response.status,
    401,
  );
  const relogin = await call(env, "/api/login", {
    method: "POST",
    body: { username: "reviewer2", password: "new-test-password-456" },
  });
  assert.equal(relogin.response.status, 200);
  for (let attempt = 0; attempt < 5; attempt++)
    assert.equal(
      (
        await call(env, "/api/login", {
          method: "POST",
          ip: "198.51.100.42",
          body: { username: "reviewer2", password: "incorrect-password" },
        })
      ).response.status,
      401,
    );
  assert.equal(
    (
      await call(env, "/api/login", {
        method: "POST",
        ip: "198.51.100.42",
        body: { username: "reviewer2", password: "incorrect-password" },
      })
    ).response.status,
    429,
  );
});
test("one-time setup code creates the admin account without Site identity and cannot be reused", async () => {
  const env = await setup({ provisionAdmin: false });
  env.ADMIN_SETUP_CODE = "f".repeat(48);
  const session = await call(env, "/api/session");
  assert.equal(session.data.canManageCredentials, false);
  assert.equal(session.data.canUseSetupCode, true);
  const setupBody = {
    username: "reviewer",
    password: "test-admin-password-123",
    confirmPassword: "test-admin-password-123",
    setupCode: env.ADMIN_SETUP_CODE,
  };
  const invalid = await call(env, "/api/password/setup", {
    method: "POST",
    ip: "198.51.100.7",
    body: { ...setupBody, setupCode: "invalid-code" },
  });
  assert.equal(invalid.response.status, 401);
  const configured = await call(env, "/api/password/setup", {
    method: "POST",
    body: setupBody,
  });
  assert.equal(configured.response.status, 200);
  assert.match(
    env.sql
      .prepare("SELECT consumed_at FROM admin_setup_state WHERE id=1")
      .get().consumed_at,
    /^\d+:/,
  );
  const afterSetup = await call(env, "/api/session");
  assert.equal(afterSetup.data.canUseSetupCode, false);
  assert.equal(
    (
      await call(env, "/api/password/setup", {
        method: "POST",
        body: { ...setupBody, username: "attacker" },
      })
    ).response.status,
    401,
  );
  assert.equal(
    (
      await call(env, "/api/login", {
        method: "POST",
        body: { username: "reviewer", password: "test-admin-password-123" },
      })
    ).response.status,
    200,
  );
});
test("anonymous submissions publish immediately; only the owner can manage them", async () => {
  const env = await setup();
  const submitted = await call(env, "/api/submissions", {
    method: "POST",
    body: { ...payload(), status: "approved", reviewerId: "owner-id" },
  });
  assert.equal(submitted.response.status, 201);
  const id = submitted.data.id;
  assert.equal(submitted.data.publishedQuestions[0].id,`community-${id}-1`);
  assert.equal(submitted.data.publishedQuestions[0].course,'os');
  const pubBeforeReview = (await call(env, "/api/questions?course=os")).data.questions;
  assert.equal(pubBeforeReview.length, 1);
  assert.equal(pubBeforeReview[0].question.stem, payload().questions[0].stem);
  const status = await call(env, "/api/status/" + id);
  assert.deepEqual(Object.keys(status.data).sort(), [
    "note",
    "reviewedAt",
    "status",
  ]);
  assert.equal(status.data.status, "approved");
  assert.equal((await call(env, "/api/review")).response.status, 401);
  assert.equal(
    (await call(env, "/api/review", { otherUser: true })).response.status,
    401,
  );
  const decision = {
    action: "approve",
    revision: 1,
    payload: payload(),
    note: "",
  };
  assert.equal(
    (await call(env, "/api/review/" + id, { method: "POST", body: decision }))
      .response.status,
    401,
  );
  assert.equal(
    (
      await call(env, "/api/review/" + id, {
        method: "POST",
        body: decision,
        otherUser: true,
      })
    ).response.status,
    401,
  );
  assert.equal(
    (
      await call(env, "/api/review/" + id, {
        method: "POST",
        body: decision,
        reviewer: true,
        siteOrigin: "https://evil.test",
      })
    ).response.status,
    403,
  );
  const list = await call(env, "/api/review", { reviewer: true });
  assert.equal(list.data.items.length, 0);
  const approved = await call(env, "/api/review/" + id, {
    method: "POST",
    body: decision,
    reviewer: true,
  });
  assert.equal(approved.response.status, 409);
  const pub = (await call(env, "/api/questions?course=os")).data.questions;
  assert.equal(pub.length, 1);
  assert.equal(pub[0].question.answer, "A");
  assert.equal(pub[0].question.answerProvided, true);
  assert.equal(pub[0].question.stem, payload().questions[0].stem);
  assert.equal(
    (
      await call(env, "/api/review/" + id, {
        method: "POST",
        body: decision,
        reviewer: true,
      })
    ).response.status,
    409,
  );
  const repeat = await call(env, "/api/submissions", {
    method: "POST",
    body: payload(),
  });
  assert.equal(repeat.response.status, 200);
  assert.equal(repeat.data.status, "duplicates_only");
  assert.equal(repeat.data.id, null);
  assert.equal(repeat.data.acceptedCount, 0);
  assert.equal(repeat.data.skippedCount, 1);
});
test("legacy pending submissions can still be rejected with a status note", async () => {
  const env = await setup(),
    submitted = await submitLegacyPending(env, payload()),
    id = submitted.data.id;
  const result = await call(env, "/api/review/" + id, {
    method: "POST",
    reviewer: true,
    body: { action: "reject", revision: 1, note: "請補充題目條件。" },
  });
  assert.equal(result.response.status, 200);
  assert.equal(
    (await call(env, "/api/questions?course=os")).data.questions.length,
    0,
  );
  assert.equal(
    (await call(env, "/api/status/" + id)).data.note,
    "請補充題目條件。",
  );
});
test("approvals automatically skip questions published since submission", async () => {
  const env = await setup(),
    p = payload(),
    one = await submitLegacyPending(env, p),
    two = await submitLegacyPending(env, p);
  const first = await call(env, "/api/review/" + one.data.id, {
    method: "POST",
    reviewer: true,
    body: { action: "approve", revision: 1, payload: p, note: "" },
  });
  assert.equal(first.response.status, 200);
  const second = await call(env, "/api/review/" + two.data.id, {
    method: "POST",
    reviewer: true,
    body: { action: "approve", revision: 1, payload: p, note: "" },
  });
  assert.equal(second.response.status, 200);
  assert.equal(second.data.acceptedCount, 0);
  assert.equal(second.data.skippedCount, 1);
  assert.equal(
    (await call(env, "/api/status/" + two.data.id)).data.status,
    "approved",
  );
  assert.equal(
    (await call(env, "/api/questions?course=os")).data.questions.length,
    1,
  );
});
test("duplicate items and built-in questions are skipped; invalid data still fails validation", async () => {
  const env = await setup();
  let p = payload();
  p.questions.push(p.questions[0]);
  const deduplicated = await call(env, "/api/submissions", {
    method: "POST",
    body: p,
  });
  assert.equal(deduplicated.response.status, 201);
  assert.equal(deduplicated.data.acceptedCount, 1);
  assert.equal(deduplicated.data.skippedCount, 1);
  assert.equal(deduplicated.data.skipped[0].index, 2);
  assert.equal(deduplicated.data.skipped[0].reason, "batch");
  p = payload();
  p.questions[0].answer = "";
  assert.equal(
    (await call(env, "/api/submissions", { method: "POST", body: p })).response
      .status,
    400,
  );
  p = payload();
  p.questions[0].images = ["javascript:alert(1)"];
  assert.equal(
    (await call(env, "/api/submissions", { method: "POST", body: p })).response
      .status,
    400,
  );
  p = payload();
  p.questions[0].stem = "What is an operating system?";
  p.questions[0].options = [
    "A. A program that manages the computer hardware",
    "B. A text editor",
    "C. A database system",
    "D. A compiler",
  ];
  /* Existing options vary; use exact source below. */ const entries =
    JSON.parse(
      await readFile(
        new URL("../existing-questions.json", import.meta.url),
        "utf8",
      ),
    );
  const q = entries[0];
  p.questions[0] = {
    category: "已有題目",
    type: "單選題",
    stem: q.stem,
    options: q.options,
    answer: "A",
    explanation: "",
    images: [],
  };
  const existing = await call(env, "/api/submissions", {
    method: "POST",
    body: p,
  });
  assert.equal(existing.response.status, 200);
  assert.equal(existing.data.status, "duplicates_only");
  assert.equal(existing.data.skippedCount, 1);
  assert.equal(existing.data.skipped[0].reason, "published");
});
test("legacy hidden question fingerprints are released before duplicate filtering", async () => {
  const env = await setup(),
    body = payload();
  body.questions[0].stem = "舊版下架題目仍可重新投稿：" + crypto.randomUUID();
  const first = await call(env, "/api/submissions", {
    method: "POST",
    body,
  });
  assert.equal(first.response.status, 201);
  const oldId = `community-${first.data.id}-1`,
    originalFingerprint = env.sql
      .prepare("SELECT fingerprint FROM public_questions WHERE id=?")
      .get(oldId).fingerprint;
  // Simulate a database created before hidden-question fingerprint migration.
  env.sql
    .prepare("DELETE FROM content_updates WHERE id=?")
    .run("hidden-question-fingerprints-v1");
  env.sql
    .prepare("UPDATE public_questions SET is_published=0 WHERE id=?")
    .run(oldId);

  const repeated = await call(env, "/api/submissions", {
    method: "POST",
    body,
  });
  assert.equal(repeated.response.status, 201, JSON.stringify(repeated.data));
  assert.equal(repeated.data.status, "approved");
  assert.equal(repeated.data.acceptedCount, 1);
  assert.match(
    env.sql.prepare("SELECT fingerprint FROM public_questions WHERE id=?").get(oldId)
      .fingerprint,
    /^__hidden__:/,
  );
  assert.equal(
    env.sql
      .prepare("SELECT fingerprint FROM public_questions WHERE id=?")
      .get(`community-${repeated.data.id}-1`).fingerprint,
    originalFingerprint,
  );

  const next = await call(env, "/api/submissions", {
    method: "POST",
    body,
  });
  assert.equal(next.response.status, 200);
  assert.equal(next.data.status, "duplicates_only");
});
test("pending images require a reviewer session; only retained images become public after approval", async () => {
  const env = await setup(),
    p = payload();
  p.questions[0].images = [
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=",
  ];
  const submitted = await submitLegacyPending(env, p);
  assert.equal(submitted.response.status, 201);
  const id = submitted.data.id,
    imagePath = "/api/image/" + id + "/0-0";
  assert.equal((await call(env, imagePath)).response.status, 401);
  assert.equal(
    (await call(env, imagePath, { otherUser: true })).response.status,
    401,
  );
  assert.equal(
    (await call(env, imagePath, { reviewer: true })).response.status,
    200,
  );
  const list = (await call(env, "/api/review", { reviewer: true })).data.items;
  const approved = await call(env, "/api/review/" + id, {
    method: "POST",
    reviewer: true,
    body: {
      action: "approve",
      revision: 1,
      payload: list[0].payload,
      note: "",
    },
  });
  assert.equal(approved.response.status, 200);
  assert.equal((await call(env, imagePath)).response.status, 200);
});
test("anonymous posts allow more than 20 operations while checking origins and publishing immediately", async () => {
  const env = await setup();
  assert.equal(
    (
      await call(env, "/api/submissions", {
        method: "POST",
        body: payload(),
        siteOrigin: "https://evil.test",
      })
    ).response.status,
    403,
  );
  // One shared IP can import more than twenty batches in the same hour.
  for (let i = 0; i < 25; i++) {
    const p = payload();
    p.questions[0].stem += " " + i;
    assert.equal((await call(env, "/api/submissions", {method:"POST",body:p})).response.status,201);
  }
  assert.equal((await call(env,"/api/questions?course=os")).data.questions.length,25);
  assert.equal(env.sql.prepare("SELECT count(*) AS n FROM rate_windows").get().n,0);
  assert.equal((await call(env, "/api/review", { reviewer: true })).data.items.length, 0);
  const cors = await call(env, "/api/questions?course=os", {
    siteOrigin: "https://yocheng06.github.io",
  });
  assert.equal(
    cors.response.headers.get("access-control-allow-origin"),
    "https://yocheng06.github.io",
  );
  assert.equal(
    cors.response.headers.get("access-control-allow-credentials"),
    null,
  );
});

test("community submissions can be edited publicly with version history but never deleted or hidden", async () => {
  const env = await setup(),
    original = payload(),
    sent = await call(env, "/api/submissions", {
      method: "POST",
      body: original,
    });
  assert.equal(sent.response.status, 201);
  assert.equal(sent.data.status, "approved");
  const id = `community-${sent.data.id}-1`,
    path = `/api/community/questions/${id}`;
  const loaded = await call(env, path);
  assert.equal(loaded.response.status, 200);
  assert.equal(loaded.data.item.id, id);
  assert.equal(loaded.data.item.revision, 1);

  const revised = {
    ...original,
    questions: [{
      ...original.questions[0],
      stem: "同學補充後修正的投稿題目：作業系統如何安排資源？",
      explanation: "社群直接補充的解析。",
    }],
  };
  const saved = await call(env, path, {
    method: "POST",
    body: { action: "update", revision: 1, payload: revised, note: "修正題幹" },
  });
  assert.equal(saved.response.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.item.revision, 2);
  assert.equal(saved.data.item.published, true);
  assert.equal(saved.data.item.question.explanation, "社群直接補充的解析。");
  const history = env.sql.prepare(
    "SELECT actor,action,data FROM question_history WHERE question_id=? ORDER BY revision",
  ).all(id);
  assert.equal(history.length, 1);
  assert.equal(history[0].actor, "匿名投稿者");
  assert.equal(history[0].action, "update");
  assert.equal(JSON.parse(history[0].data).stem, original.questions[0].stem);
  assert.equal((await call(env, "/api/review", { reviewer: true })).data.items.length, 0);

  const ownerHistory = await call(env, `/api/manage/questions/${id}/history`, {
    reviewer: true,
  });
  const restored = await call(env, `/api/manage/questions/${id}`, {
    method: "POST",
    reviewer: true,
    body: {
      action: "restoreVersion",
      revision: 2,
      historyId: ownerHistory.data.items[0].id,
      note: "還原至修正前版本",
    },
  });
  assert.equal(restored.response.status, 200, JSON.stringify(restored.data));
  assert.equal(restored.data.item.revision, 3);
  assert.equal(restored.data.item.question.stem, original.questions[0].stem);
  assert.equal(
    env.sql.prepare("SELECT action FROM question_history WHERE question_id=? ORDER BY created_at DESC,id DESC LIMIT 1").get(id).action,
    "restoreVersion",
  );

  const stale = await call(env, path, {
    method: "POST",
    body: { action: "update", revision: 1, payload: revised },
  });
  assert.equal(stale.response.status, 409);
  const hide = await call(env, path, {
    method: "POST",
    body: { action: "hide", revision: 3 },
  });
  assert.equal(hide.response.status, 400);
  const publicRestore = await call(env, path, {
    method: "POST",
    body: {
      action: "restoreVersion",
      revision: 3,
      historyId: ownerHistory.data.items[0].id,
    },
  });
  assert.equal(publicRestore.response.status, 400);
  assert.equal((await call(env, path, { method: "DELETE" })).response.status, 405);
  assert.equal((await call(env, "/api/questions?course=os")).data.questions.length, 1);
});

test("mixed submissions keep new questions, report original positions and never overwrite existing answers", async () => {
  const env = await setup(),
    p = payload();
  const first = await submitLegacyPending(env, p);
  await call(env, "/api/review/" + first.data.id, {
    method: "POST",
    reviewer: true,
    body: { action: "approve", revision: 1, payload: p, note: "" },
  });
  const old = {
    ...p.questions[0],
    answer: "A",
    explanation: "不應覆寫既有內容",
  };
  const novel = { ...p.questions[0], stem: "同一批中的新題目？" };
  const mixed = await call(env, "/api/submissions", {
    method: "POST",
    body: {
      ...p,
      questions: [old, novel, old, { ...novel, stem: " 同一批中的新題目？ " }],
    },
  });
  assert.equal(mixed.response.status, 201);
  assert.equal(mixed.data.receivedCount, 4);
  assert.equal(mixed.data.acceptedCount, 1);
  assert.equal(mixed.data.skippedCount, 3);
  assert.deepEqual(
    mixed.data.skipped.map((q) => q.index),
    [1, 3, 4],
  );
  assert.deepEqual(
    mixed.data.skipped.map((q) => q.reason),
    ["published", "batch", "batch"],
  );
  const saved = (
    await call(env, "/api/review?status=approved", { reviewer: true })
  ).data.items.find((q) => q.id === mixed.data.id);
  assert.equal(saved.payload.questions.length, 1);
  assert.equal(saved.payload.questions[0].stem, novel.stem);
  assert.equal(
    (await call(env, "/api/questions?course=os")).data.questions[0].question
      .answer,
    "A",
  );
  const countBefore = env.sql
    .prepare("SELECT count(*) AS n FROM submissions")
    .get().n;
  const allOld = await call(env, "/api/submissions", {
    method: "POST",
    body: { ...p, questions: [old, old] },
  });
  assert.equal(allOld.data.status, "duplicates_only");
  assert.equal(allOld.data.skippedCount, 2);
  assert.equal(
    env.sql.prepare("SELECT count(*) AS n FROM submissions").get().n,
    countBefore,
  );
});

test("reimporting a full draft keeps 200 questions and preserves the first version", () => {
  const p = payload();
  const questions = normalizeBatch({
    ...p,
    questions: Array.from({ length: 200 }, (_, i) => ({
      ...p.questions[0],
      stem: "題目 " + i,
    })),
  }).questions;
  const skipped = [];
  const merged = uniqueQuestions(
    p.course,
    p.unit,
    [...questions, ...questions],
    (q) => skipped.push(q),
  );
  assert.equal(merged.length, 200);
  assert.equal(skipped.length, 200);
  assert.equal(
    normalizeBatch({ ...p, questions: merged }).questions.length,
    200,
  );
  assert.throws(()=>normalizeBatch({...p,questions:[p.questions[0],{...p.questions[0],answer:"B"}]}),/答案或題型不同/);
});

test("approval retries a publication collision and publishes only the remaining new questions", async () => {
  const env = await setup(),
    p = payload();
  const novel = { ...p.questions[0], stem: "並行審核時保留的新題目？" };
  const one = await submitLegacyPending(env, p);
  const both = { ...p, questions: [p.questions[0], novel] };
  const two = await submitLegacyPending(env, both);
  const batch = env.DB.batch;
  let collided = false;
  env.DB.batch = async (statements) => {
    if (!collided) {
      collided = true;
      const concurrent = await call(env, "/api/review/" + one.data.id, {
        method: "POST",
        reviewer: true,
        body: { action: "approve", revision: 1, payload: p, note: "" },
      });
      assert.equal(concurrent.response.status, 200);
    }
    return batch(statements);
  };
  const result = await call(env, "/api/review/" + two.data.id, {
    method: "POST",
    reviewer: true,
    body: { action: "approve", revision: 1, payload: both, note: "" },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.acceptedCount, 1);
  assert.equal(result.data.skippedCount, 1);
  const questions = (await call(env, "/api/questions?course=os")).data
    .questions;
  assert.equal(questions.length, 2);
  assert.equal(
    questions.filter((q) => q.question.stem === novel.stem).length,
    1,
  );
  assert.match(
    (await call(env, "/api/status/" + two.data.id)).data.note,
    /新增 1 題.*略過 1 題/,
  );
});

test("L7-L10 reviewed additions backfill all 35 exact question versions, including dynamic units and original submission positions", async () => {
  const env=await setup();
  const content=JSON.parse(await readFile(new URL('../content/approved-explanations.json',import.meta.url),'utf8'));
  const additions=content.entries.filter(e=>e.sources.some(s=>/^os-(?:sync|deadlocks|memory|virtual)-20261201$/.test(s)));
  assert.equal(additions.length,35);
  const groups=new Map(),expected=new Map();
  for(const [i,e] of additions.entries()){
    const match=e.id.match(/^community-([0-9a-f-]{36})-(\d+)$/),submissionId=match[1],position=Number(match[2])-1;
    const q={id:e.id,category:'HTML 匯入',type:e.options.length?'多選題':'填空題',stem:e.stem,options:e.options,answer:e.answer,explanation:'',answerProvided:true};
    const group=groups.get(submissionId)||{course:e.course,unit:e.unit,title:'L7-L10 reviewed fixture',questions:[]};
    while(group.questions.length<=position)group.questions.push({category:'fixture',type:'填空題',stem:'Unrelated fixture '+group.questions.length,options:[],answer:'fixture',explanation:''});
    group.questions[position]=q;groups.set(submissionId,group);expected.set(e.id,{q,explanation:e.explanation,index:i,submissionId,unit:e.unit});
  }
  for(const [id,payload] of groups)env.sql.prepare("INSERT INTO submissions (id,course,unit,title,payload,status,revision,created_at,note) VALUES (?,?,?,?,?,'approved',2,0,'')").run(id,payload.course,payload.unit,payload.title,JSON.stringify(payload));
  for(const [id,{q,index,submissionId,unit}] of expected)env.sql.prepare('INSERT INTO public_questions (id,fingerprint,submission_id,course,unit,data,created_at) VALUES (?,?,?,?,?,?,?)').run(id,'l7-l10-review-'+index,submissionId,'os',unit,JSON.stringify(q),index);
  const result=await call(env,'/api/questions?course=os');assert.equal(result.response.status,200);assert.equal(result.data.questions.length,35);
  for(const row of result.data.questions){const before=expected.get(row.question.id);assert(before);assert.deepEqual(row.question,{...before.q,explanation:before.explanation});assert.equal(row.unit,before.unit);}
  const review=await call(env,'/api/review?status=approved',{reviewer:true});assert.equal(review.response.status,200);
  const visible=new Set();for(const item of review.data.items)for(const q of item.payload.questions){const before=expected.get(q.id);if(!before)continue;assert.equal(q.explanation,before.explanation);visible.add(q.id);}assert.equal(visible.size,35);
  assert.equal(env.sql.prepare('SELECT count(*) AS n FROM question_history').get().n,35);
  await call(env,'/api/questions?course=os');assert.equal(env.sql.prepare('SELECT count(*) AS n FROM question_history').get().n,35);
});

test("original 76 scheduling explanations appear in the public API and reviewer view without changing questions or answers", async () => {
  const env = await setup();
  const content = JSON.parse(
    await readFile(
      new URL("../content/approved-explanations.json", import.meta.url),
      "utf8",
    ),
  );
  content.entries = content.entries.filter(entry => entry.id.startsWith("community-65307e6c-1612-4c30-b48f-0489756453b5-"));
  assert.equal(content.entries.length, 76);
  const submissionId = "65307e6c-1612-4c30-b48f-0489756453b5";
  const questions = content.entries.map((entry) => ({
    id: entry.id,
    category: "課堂投稿",
    type: "填空題",
    stem: entry.stem,
    options: entry.options,
    answer: entry.answer,
    explanation: "",
    answerProvided: true,
  }));
  for (const [i, q] of questions.entries()) {
    env.sql
      .prepare(
        "INSERT INTO public_questions (id,fingerprint,submission_id,course,unit,data,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        q.id,
        "reviewed-fixture-" + i,
        submissionId,
        "os",
        "scheduling",
        JSON.stringify(q),
        i,
      );
  }
  const batch = {
    course: "os",
    unit: "scheduling",
    title: "已核准課堂題庫",
    questions,
  };
  env.sql
    .prepare(
      "INSERT INTO submissions (id,course,unit,title,payload,status,revision,created_at,note) VALUES (?,?,?,?,?,'approved',2,0,'')",
    )
    .run(
      submissionId,
      batch.course,
      batch.unit,
      batch.title,
      JSON.stringify(batch),
    );
  const publicResult = await call(env, "/api/questions?course=os");
  assert.equal(publicResult.response.status, 200);
  assert.equal(publicResult.data.questions.length, 76);
  for (const [i, row] of publicResult.data.questions.entries()) {
    assert.deepEqual(row.question, {
      ...questions[i],
      explanation: content.entries[i].explanation,
    });
    assert(row.question.explanation.length >= 70);
  }
  const reviewed = await call(env, "/api/review?status=approved", {
    reviewer: true,
  });
  assert.equal(reviewed.data.items.length, 1);
  assert.deepEqual(
    reviewed.data.items[0].payload.questions,
    publicResult.data.questions.map((q) => q.question),
  );
  assert.equal(
    JSON.parse(
      env.sql
        .prepare("SELECT data FROM public_questions WHERE id=?")
        .get(questions[0].id).data,
    ).explanation,
    content.entries[0].explanation,
  );
  assert.equal(
    env.sql.prepare("SELECT count(*) AS n FROM content_updates").get().n,
    2,
  );
  assert.equal(
    env.sql.prepare("SELECT count(*) AS n FROM question_history").get().n,
    76,
  );
  await call(env, "/api/questions?course=os");
  assert.equal(
    env.sql.prepare("SELECT count(*) AS n FROM question_history").get().n,
    76,
  );
  const first = questions[27];
  const cleared = {
    ...batch,
    questions: [
      {
        ...first,
        type: first.options.length ? "單選題" : "填空題",
        images: [],
        explanation: "",
      },
    ],
  };
  const saved = await call(env, "/api/manage/questions/" + first.id, {
    method: "POST",
    reviewer: true,
    body: { action: "update", revision: 2, payload: cleared },
  });
  // Incorporated submissions now have one supported editor: the built-in flow.
  assert.equal(saved.response.status, 409);
  assert.equal(saved.data.code, "builtin_question");
  const builtin=(await call(env,"/api/manage/builtin-questions?course=os&q="+first.id,{reviewer:true})).data.items.find(q=>q.id===saved.data.questionId);
  assert.ok(builtin);
  const changed=await call(env,"/api/manage/builtin-questions/os/"+builtin.id,{method:"POST",reviewer:true,body:{action:"update",revision:builtin.revision,sourceHash:builtin.sourceHash,note:"清除過時解析",question:{...builtin.question,explanation:""}}});
  assert.equal(changed.response.status,200);
  const afterClear = await call(env, "/api/questions?course=os");
  assert.equal(afterClear.data.overrides.find(q=>(q.question.id||q.question.bookmarkId)===builtin.id).question.explanation,"");
  assert.equal(env.sql.prepare("SELECT count(*) AS n FROM question_history").get().n,76);
  assert.equal(env.sql.prepare("SELECT count(*) AS n FROM builtin_question_edits").get().n,1);
  env.sql
    .prepare("UPDATE submissions SET status='pending' WHERE id=?")
    .run(submissionId);
  assert(
    (
      await call(env, "/api/review", { reviewer: true })
    ).data.items[0].payload.questions.every((q) => q.explanation),
  );
});

test("reviewed explanations preserve later edits and require the matching id, question, answer and unit", async () => {
  const content = JSON.parse(
    await readFile(
      new URL("../content/approved-explanations.json", import.meta.url),
      "utf8",
    ),
  );
  const entry = content.entries[0];
  for (const change of [
    { explanation: "站主之後補寫的完整解析" },
    { id: "community-00000000-0000-4000-8000-000000000000-1" },
    { stem: "已改成其他問題" },
    { options: ["A. 已修改選項", "B. 另一選項"] },
    { answer: "B" },
    { unit: "basics" },
  ]) {
    const env = await setup();
    const question = {
      id: entry.id,
      stem: entry.stem,
      options: entry.options,
      answer: entry.answer,
      explanation: "",
      ...change,
    };
    env.sql
      .prepare(
        "INSERT INTO public_questions (id,fingerprint,submission_id,course,unit,data,created_at) VALUES (?,?,?,?,?,?,0)",
      )
      .run(
        question.id,
        "guard-fixture",
        "fixture",
        "os",
        change.unit || entry.unit,
        JSON.stringify(question),
      );
    const result = await call(env, "/api/questions?course=os");
    assert.deepEqual(result.data.questions[0].question, question);
  }
});

test("question images are public immediately after anonymous submission", async () => {
  const env = await setup(),
    p = payload(),
    png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=";
  p.questions = Array.from({ length: 200 }, (_, i) => ({
    ...p.questions[0],
    stem: "圖片邊界 " + i,
    images: i === 100 || i === 199 ? [png] : [],
  }));
  const sent = await call(env, "/api/submissions", { method: "POST", body: p });
  assert.equal(sent.response.status, 201);
  assert.equal(sent.data.status, "approved");
  for (const i of [100, 199])
    assert.equal(
      (await call(env, `/api/image/${sent.data.id}/${i}-0`)).response.status,
      200,
    );
  assert.equal((await call(env, "/api/questions?course=os")).data.questions.length, 200);
});
test("submission validation rejects impossible single-choice and out-of-range answers", async () => {
  for (const answer of ["A,B", "H", "Z", "無法對應的內容"]) {
    const env = await setup(),
      p = payload();
    p.questions[0].answer = answer;
    assert.equal(
      (await call(env, "/api/submissions", { method: "POST", body: p }))
        .response.status,
      400,
    );
  }
  const p = payload();
  p.questions[0].type = "多選題";
  p.questions[0].answer = "A,B";
  assert.equal(normalizeBatch(p).questions[0].choiceKey, "AB");
});
test("option order and relabeling skip immediate duplicates; punctuation differences require submitter confirmation", async () => {
  const env = await setup(),
    p = payload();
  p.questions[0].options = ["A. Alpha", "B. Beta"];
  const sent = await call(env, "/api/submissions", { method: "POST", body: p });
  assert.equal(sent.data.status, "approved");
  const q = {
    ...p,
    questions: [
      { ...p.questions[0], options: ["A. Beta", "B. Alpha"], answer: "B" },
    ],
  };
  const skipped = await call(env, "/api/submissions", {
    method: "POST",
    body: q,
  });
  assert.equal(skipped.data.status, "duplicates_only");
  assert.equal(skipped.data.skippedCount, 1);
  assert.equal(
    (
      await call(env, "/api/submissions", {
        method: "POST",
        body: { ...q, confirmSimilar: true },
      })
    ).data.status,
    "duplicates_only",
  );
  q.questions[0].stem = q.questions[0].stem.replace(/？$/, "");
  const similar = await call(env, "/api/submissions", {
    method: "POST",
    body: q,
  });
  assert.equal(similar.data.status, "duplicates_only");
  assert.equal(
    (
      await call(env, "/api/submissions", {
        method: "POST",
        body: { ...q, confirmSimilar: true },
      })
    ).response.status,
    200,
  );
});
test("妖獸題號標頭在投稿前清除，且不影響一般題幹", async () => {
  const env = await setup();
  const original = payload();
  const sent = await call(env, "/api/submissions", { method: "POST", body: original });
  assert.equal(sent.response.status, 201);
  assert.equal(sent.data.status, "approved");

  const imported = structuredClone(original);
  imported.questions[0].stem = `妖獸 8. ${original.questions[0].stem}`;
  assert.equal(normalizeBatch(imported).questions[0].stem, original.questions[0].stem);
  assert.equal(
    questionKey("os", "basics", imported.questions[0]),
    questionKey("os", "basics", original.questions[0]),
  );
  const duplicate = await call(env, "/api/submissions", {
    method: "POST",
    body: imported,
  });
  assert.equal(duplicate.response.status, 200);
  assert.equal(duplicate.data.status, "duplicates_only");
  assert.equal(duplicate.data.skippedCount, 1);

  const ordinary = normalizeBatch({
    ...original,
    questions: [{
      ...original.questions[0],
      stem: "妖獸在模擬系統中的角色是什麼？",
    }],
  });
  assert.equal(ordinary.questions[0].stem, "妖獸在模擬系統中的角色是什麼？");
});
test("published management enforces permissions, revisions, history, hide/restore and complete exports", async () => {
  const env = await setup(),
    p = payload(),
    sent = await call(env, "/api/submissions", { method: "POST", body: p });
  assert.equal(sent.data.status, "approved");
  const id = `community-${sent.data.id}-1`,
    path = "/api/manage/questions/" + id;
  assert.equal((await call(env, "/api/manage/questions")).response.status, 401);
  assert.equal(
    (await call(env, "/api/manage/export", { otherUser: true })).response
      .status,
    401,
  );
  const current = (await call(env, "/api/manage/questions", { reviewer: true }))
    .data.items[0];
  assert.equal(current.revision, 1);
  const updated = {
    ...p,
    questions: [
      { ...p.questions[0], explanation: "站主在核准之後補上的詳細解析。" },
    ],
  };
  assert.equal(
    (
      await call(env, path, {
        method: "POST",
        body: { action: "update", revision: 1, payload: updated },
      })
    ).response.status,
    401,
  );
  assert.equal(
    (
      await call(env, path, {
        method: "POST",
        reviewer: true,
        siteOrigin: "https://evil.test",
        body: { action: "update", revision: 1, payload: updated },
      })
    ).response.status,
    403,
  );
  const saved = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: { action: "update", revision: 1, payload: updated, note: "補解析" },
  });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.data.item.revision, 2);
  assert.equal(
    (await call(env, "/api/questions?course=os")).data.questions[0].question
      .explanation,
    updated.questions[0].explanation,
  );
  assert.equal(
    (
      await call(env, path, {
        method: "POST",
        reviewer: true,
        body: { action: "hide", revision: 1 },
      })
    ).response.status,
    409,
  );
  assert.equal(
    (
      await call(env, path, {
        method: "POST",
        reviewer: true,
        body: { action: "hide", revision: 2 },
      })
    ).response.status,
    200,
  );
  assert.equal(
    (await call(env, "/api/questions?course=os")).data.questions.length,
    0,
  );
  assert.equal(
    (await call(env, "/api/manage/questions?state=hidden", { reviewer: true }))
      .data.items.length,
    1,
  );
  assert.equal(
    (
      await call(env, path, {
        method: "POST",
        reviewer: true,
        body: { action: "restore", revision: 3 },
      })
    ).response.status,
    200,
  );
  const history = await call(env, path + "/history", { reviewer: true });
  assert.equal(history.data.items.length, 3);
  assert.equal(
    history.data.items.find((r) => r.revision === 1).data.explanation,
    p.questions[0].explanation,
  );
  const backup = await call(env, "/api/manage/export", { reviewer: true });
  assert.equal(backup.response.status, 200);
  assert.equal(
    backup.data.questions[0].question.explanation,
    updated.questions[0].explanation,
  );
  assert.equal(backup.data.history.length, 3);
  assert.equal(backup.data.submissions.length, 1);
  assert.equal(
    (await call(env, "/api/questions?course=os")).data.questions.length,
    1,
  );
});

test("published submission questions can be hidden or restored as a batch or individually", async () => {
  const env = await setup(),
    p = payload();
  p.title = "批次下架回歸題庫";
  p.questions = [1, 2, 3].map((n) => ({
    ...payload().questions[0],
    stem: `批次下架測試題目 ${n}？`,
  }));
  const sent = await call(env, "/api/submissions", {
    method: "POST",
    body: p,
  });
  assert.equal(sent.response.status, 201);
  assert.equal(sent.data.status, "approved");
  assert.equal(sent.data.acceptedCount, 3);

  const submissionId = sent.data.id,
    path = `/api/review/${submissionId}/publications`,
    firstQuestionId = `community-${submissionId}-1`;
  assert.equal(
    env.sql.prepare("SELECT is_published FROM public_questions WHERE id=?").get(firstQuestionId).is_published,
    1,
  );
  const approvedList = await call(env, "/api/review?status=approved", {
      reviewer: true,
    }),
    item = approvedList.data.items.find((entry) => entry.id === submissionId);
  assert.equal(item.publications.length, 3);
  assert.deepEqual(
    item.publications.map((publication) => publication.questionNumber),
    [1, 2, 3],
  );

  const first = item.publications[0];
  assert.equal(
    (
      await call(env, path, {
        method: "POST",
        body: { action: "hide", questions: [{ id: first.id, revision: first.revision }] },
      })
    ).response.status,
    401,
  );
  assert.equal(
    (
      await call(env, path, {
        method: "POST",
        reviewer: true,
        siteOrigin: "https://evil.test",
        body: { action: "hide", questions: [{ id: first.id, revision: first.revision }] },
      })
    ).response.status,
    403,
  );
  const hiddenOne = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: {
      action: "hide",
      questions: [{ id: first.id, revision: first.revision }],
    },
  });
  assert.equal(hiddenOne.response.status, 200, JSON.stringify(hiddenOne.data));
  assert.equal(hiddenOne.data.changedCount, 1);
  assert.equal(
    env.sql.prepare("SELECT is_published FROM public_questions WHERE id=?").get(first.id)
      .is_published,
    0,
  );

  const afterOne = (await call(env, "/api/review?status=approved", {
    reviewer: true,
  })).data.items.find((entry) => entry.id === submissionId);
  const restoredOriginalFingerprint = env.sql
    .prepare("SELECT fingerprint FROM public_questions WHERE id=?")
    .get(afterOne.publications[1].id).fingerprint;
  const hiddenBatch = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: {
      action: "hide",
      questions: afterOne.publications.map(({ id, revision }) => ({ id, revision })),
    },
  });
  assert.equal(hiddenBatch.response.status, 200, JSON.stringify(hiddenBatch.data));
  assert.equal(hiddenBatch.data.changedCount, 2);
  assert.match(
    env.sql
      .prepare("SELECT fingerprint FROM public_questions WHERE id=?")
      .get(afterOne.publications[1].id).fingerprint,
    /^__hidden__:/,
  );
  assert.equal(
    env.sql.prepare("SELECT count(*) AS n FROM public_questions WHERE submission_id=? AND is_published=1").get(submissionId).n,
    0,
  );

  const allHidden = (await call(env, "/api/review?status=approved", {
    reviewer: true,
  })).data.items.find((entry) => entry.id === submissionId);
  const restoreOne = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: {
      action: "restore",
      questions: [{
        id: allHidden.publications[1].id,
        revision: allHidden.publications[1].revision,
      }],
    },
  });
  assert.equal(restoreOne.response.status, 200, JSON.stringify(restoreOne.data));
  assert.equal(restoreOne.data.changedCount, 1);
  assert.equal(
    env.sql
      .prepare("SELECT fingerprint FROM public_questions WHERE id=?")
      .get(allHidden.publications[1].id).fingerprint,
    restoredOriginalFingerprint,
  );

  const stale = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: {
      action: "hide",
      questions: [{ id: allHidden.publications[1].id, revision: 1 }],
    },
  });
  assert.equal(stale.response.status, 409);
  assert.equal(
    env.sql.prepare("SELECT is_published FROM public_questions WHERE id=?").get(allHidden.publications[1].id)
      .is_published,
    1,
  );

  const partiallyRestored = (await call(env, "/api/review?status=approved", {
    reviewer: true,
  })).data.items.find((entry) => entry.id === submissionId);
  const restoreBatch = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: {
      action: "restore",
      questions: partiallyRestored.publications.map(({ id, revision }) => ({ id, revision })),
    },
  });
  assert.equal(restoreBatch.response.status, 200, JSON.stringify(restoreBatch.data));
  assert.equal(restoreBatch.data.changedCount, 2);
  assert.equal(
    env.sql.prepare("SELECT count(*) AS n FROM public_questions WHERE submission_id=? AND is_published=1").get(submissionId).n,
    3,
  );
  assert.equal(
    env.sql.prepare("SELECT count(*) AS n FROM question_history WHERE question_id LIKE ?").get(`community-${submissionId}-%`).n,
    6,
  );
});

test("bulk restore rejects a question that was re-posted while hidden", async () => {
  const env = await setup(),
    body = payload();
  body.title = "下架後重新投稿的還原衝突";
  body.questions[0].stem = "下架後允許重新投稿再阻止重複還原：" + crypto.randomUUID();
  const first = await call(env, "/api/submissions", {
    method: "POST",
    body,
  });
  assert.equal(first.response.status, 201);
  const oldId = `community-${first.data.id}-1`,
    path = `/api/review/${first.data.id}/publications`;
  const hidden = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: { action: "hide", questions: [{ id: oldId, revision: 1 }] },
  });
  assert.equal(hidden.response.status, 200, JSON.stringify(hidden.data));
  const repeated = await call(env, "/api/submissions", {
    method: "POST",
    body,
  });
  assert.equal(repeated.response.status, 201, JSON.stringify(repeated.data));

  const restore = await call(env, path, {
    method: "POST",
    reviewer: true,
    body: { action: "restore", questions: [{ id: oldId, revision: 2 }] },
  });
  assert.equal(restore.response.status, 409);
  assert.match(restore.data.error, /相同題目/);
  assert.equal(
    env.sql.prepare("SELECT is_published FROM public_questions WHERE id=?").get(oldId)
      .is_published,
    0,
  );
});

test("answer matching keeps mathematics case-sensitive and supports explicit bilingual answer labels", () => {
  const key = globalThis.courseChoiceAnswers.expectedChoiceKey;
  assert.equal(key("ω", ["A. ω", "B. O", "C. Ω", "D. o"]), "A");
  assert.equal(key("Ω", ["A. ω", "B. O", "C. Ω", "D. o"]), "C");
  assert.equal(key("o", ["A. O", "B. Ω", "C. o", "D. Θ"]), "C");
  assert.equal(
    key("B. 損毀傾印（Crash dump）", ["A. Logging", "B. Crash dump"]),
    "B",
  );
  assert.equal(key("A. ω", ["A. ω", "B. O", "C. Ω", "D. o"]), "A");
  assert.equal(key("A,B", ["A. first", "B. second"]), "AB");
});

test("L7 reordered valid choices deduplicate and conflicting answers are reviewed", async()=>{
 const env=await setup();
 const builtins=JSON.parse(await readFile(new URL('../builtin-questions.json',import.meta.url),'utf8'));
 const source=builtins.find(q=>q.unit==='synchronization'&&q.question.options?.length===4&&q.question.type==='單選題');
 const original={...source.question,images:[]};
 const good=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:source.unit,questions:[original]}});
 assert.equal(good.data.status,'duplicates_only',JSON.stringify(good.data));
 const key=globalThis.courseChoiceAnswers.expectedChoiceKey(original.answer,original.options);
 const bad={...original,answer:key==='A'?'B':'A'};
 const conflict=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:source.unit,questions:[bad]}});
 assert.equal(conflict.response.status,201,JSON.stringify(conflict.data));
 assert.equal(conflict.data.pendingReviewCount,1);
 assert.equal(env.sql.prepare('SELECT COUNT(*) n FROM public_questions').get().n,1);
});

test("different diagrams stay separate; identical image bytes deduplicate after upload and legacy fingerprints are recomputed", async () => {
  const env = await setup(),
    p = payload();
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=";
  const other =
    "data:image/png;base64," +
    btoa(atob(png.split(",")[1]) + "different-test-bytes");
  p.questions = [png, other].map((image) => ({
    ...p.questions[0],
    type: "圖片題",
    images: [image],
    imageKeys: ["forged-same-key"],
  }));
  assert.equal(normalizeBatch(p).questions.length, 2);
  assert.equal(
    normalizeBatch({ ...p, questions: [p.questions[0], p.questions[0]] })
      .questions.length,
    1,
  );
  const sent = await call(env, "/api/submissions", { method: "POST", body: p });
  assert.equal(sent.response.status, 201);
  const stored = (await call(env, "/api/review?status=approved", { reviewer: true })).data
    .items.find((item) => item.id === sent.data.id);
  assert.notEqual(
    stored.payload.questions[0].imageKeys[0],
    stored.payload.questions[1].imageKeys[0],
  );
  assert(
    stored.payload.questions.every((q) => q.imageKeys[0].startsWith("sha256:")),
  );
  assert.equal(sent.data.status, "approved");
  let live = await call(env, "/api/questions?course=os");
  assert.equal(live.data.questions.length, 2);
  for (const row of live.data.questions)
    assert.equal(
      (await call(env, new URL(row.question.images[0].src).pathname)).response
        .status,
      200,
    );
  // Emulate a legacy publication without stable image identity or the new hash.
  const first = env.sql
    .prepare("SELECT * FROM public_questions ORDER BY id")
    .get();
  const raw = JSON.parse(first.data);
  delete raw.imageKeys;
  env.sql
    .prepare("UPDATE public_questions SET data=?,fingerprint=? WHERE id=?")
    .run(JSON.stringify(raw), "legacy-old-hash", first.id);
  const repeated = await call(env, "/api/submissions", {
    method: "POST",
    body: p,
  });
  assert.equal(repeated.data.status, "duplicates_only");
  assert.equal(repeated.data.skippedCount, 2);
  assert.deepEqual(
    repeated.data.skipped.map((q) => q.index),
    [1, 2],
  );
  const legacy = {
    ...raw,
    id: "community-11111111-1111-4111-8111-111111111111-1",
    type: "單選題",
    images: [],
  };
  env.sql
    .prepare(
      "INSERT INTO public_questions (id,fingerprint,submission_id,course,unit,data,created_at) VALUES (?,?,?,?,?,?,0)",
    )
    .run(
      legacy.id,
      "text-legacy-hash",
      first.submission_id,
      "os",
      "basics",
      JSON.stringify(legacy),
    );
  const edit = {
    ...payload(),
    questions: [{ ...p.questions[0], type: "單選題", images: [] }],
  };
  const second = env.sql
    .prepare("SELECT * FROM public_questions WHERE id<>? AND id<>?")
    .get(first.id, legacy.id);
  const collision = await call(env, "/api/manage/questions/" + second.id, {
    method: "POST",
    reviewer: true,
    body: { action: "update", revision: 1, payload: edit },
  });
  assert.equal(collision.response.status, 409);
});

test("reviewed merges archive 75 exact snapshots, retain the abbreviation question, preserve originals and history, and redirect old IDs", async () => {
  const env = await setup(),
    spec = JSON.parse(
      await readFile(
        new URL("../content/approved-merges.json", import.meta.url),
        "utf8",
      ),
    ).entries;
  const keptId = "community-65307e6c-1612-4c30-b48f-0489756453b5-28",
    submissionId = "65307e6c-1612-4c30-b48f-0489756453b5";
  const kept = {
    id: keptId,
    category: "排程",
    type: "填空題",
    stem: "請填寫 SJF 的大寫縮寫",
    options: [],
    answer: "SJF",
    explanation: "保留格式要求。",
    images: [],
  };
  const all = [...spec.map((q) => q.data), kept];
  env.sql
    .prepare(
      "INSERT INTO submissions (id,course,unit,title,payload,status,revision,created_at,note) VALUES (?,?,?,?,?,'approved',2,0,'原始審核說明')",
    )
    .run(
      submissionId,
      "os",
      "scheduling",
      "L6",
      JSON.stringify({ ...payload(), unit: "scheduling", questions: all }),
    );
  for (const [i, q] of all.entries())
    env.sql
      .prepare(
        "INSERT INTO public_questions (id,fingerprint,submission_id,course,unit,data,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        q.id,
        "legacy-" + i,
        submissionId,
        "os",
        "scheduling",
        JSON.stringify(q),
        i,
      );
  const live = await call(env, "/api/questions?course=os");
  assert.equal(live.data.questions.length, 1);
  assert.equal(live.data.questions[0].question.id, keptId);
  assert.equal(live.data.aliases.length, 75);
  assert.equal(
    live.data.aliases.find((a) => a.id === spec[0].id).target,
    spec[0].canonicalId,
  );
  assert.equal(
    env.sql
      .prepare(
        "SELECT count(*) AS n FROM question_history WHERE action='merge'",
      )
      .get().n,
    75,
  );
  for (const item of spec) {
    const row = env.sql
      .prepare("SELECT * FROM public_questions WHERE id=?")
      .get(item.id);
    const raw = JSON.parse(row.data);
    assert.equal(row.is_published, 0);
    assert.equal(row.revision, 2);
    assert.equal(raw.mergedInto, item.canonicalId);
    delete raw.mergedInto;
    assert.deepEqual(raw, item.data);
  }
  await call(env, "/api/session", { reviewer: true });
  await call(env, "/api/questions?course=os");
  assert.equal(
    env.sql
      .prepare(
        "SELECT count(*) AS n FROM question_history WHERE action='merge'",
      )
      .get().n,
    75,
  );
  const manage = await call(
    env,
    "/api/manage/questions?course=os&state=hidden",
    { reviewer: true },
  );
  assert(manage.data.items.every((q) => q.mergedInto));
  const restore = await call(env, "/api/manage/questions/" + spec[0].id, {
    method: "POST",
    reviewer: true,
    body: { action: "restore", revision: 2 },
  });
  assert.equal(restore.response.status, 409);
  const backup = await call(env, "/api/manage/export", { reviewer: true });
  assert.equal(backup.data.questions.length, 76);
  assert.equal(backup.data.history.length, 75);
  assert(backup.data.submissions[0].note.includes("原始審核說明"));
  assert(backup.data.submissions[0].note.includes("75 題"));
  assert.deepEqual(backup.data.submissions[0].payload.questions, all);
});

test("reviewed merge guards preserve questions edited since the review snapshot", async () => {
  const env = await setup();
  const item = JSON.parse(
    await readFile(
      new URL("../content/approved-merges.json", import.meta.url),
      "utf8",
    ),
  ).entries[0];
  const edited = { ...item.data, stem: item.data.stem + " 新增條件" };
  env.sql
    .prepare(
      "INSERT INTO public_questions (id,fingerprint,submission_id,course,unit,data,created_at) VALUES (?,?,?,?,?,?,0)",
    )
    .run(
      item.id,
      "oldhash",
      "65307e6c-1612-4c30-b48f-0489756453b5",
      item.course,
      item.unit,
      JSON.stringify(edited),
    );
  const live = await call(env, "/api/questions?course=os");
  assert.equal(live.data.questions.length, 1);
  assert.equal(live.data.aliases.length, 0);
  assert.deepEqual(live.data.questions[0].question, edited);
});

test("all course keys normalize placeholders and option labels while preserving mathematics, images and format instructions", () => {
  const a = {
    stem: "A[__1__] + N ≤ n？",
    options: ["A. θ(N)", "B. θ(n)"],
    images: [],
  };
  for (const [course, unit] of [
    ["os", "scheduling"],
    ["os", "threads"],
    ["algorithms", "L2"],
  ]) {
    assert.equal(
      questionKey(course, unit, a),
      questionKey(course, unit, {
        ...a,
        stem: "A_____ + N ≤ n？",
        options: ["A. θ(n)", "B. θ(N)"],
      }),
    );
    assert.notEqual(
      questionKey(course, unit, a),
      questionKey(course, unit, { ...a, stem: "A_____ + n ≤ n？" }),
    );
    assert.notEqual(
      questionKey(course, unit, a),
      questionKey(course, unit, { ...a, stem: a.stem + "（大寫縮寫）" }),
    );
    assert.notEqual(
      questionKey(course, unit, a),
      questionKey(course, unit, {
        ...a,
        images: ["https://example.test/figure.png"],
      }),
    );
    assert.notEqual(
      questionKey(course, unit, { ...a, images: ["one", "two"] }),
      questionKey(course, unit, { ...a, images: ["two", "one"] }),
    );
  }
});

test("verified translated and mixed-language choices are skipped as built-in duplicates before creating a submission", async () => {
  const env = await setup();
  const cases = [
    {
      stem: "在 Windows 排程中，哪個功能允許應用程式獨立於核心來創建和管理執行緒？",
      options: [
        "A. Completely Fair Scheduler",
        "B. 處理器親和性",
        "C. 使用者模式排程 (UMS)",
        "D. Multilevel queue",
      ],
      answer: "C",
    },
    {
      stem: "In the Windows system, what happens to a thread's priority when its quantum expires?",
      options: [
        "A. It is lowered",
        "B. It changes randomly",
        "C. It is boosted",
        "D. It remains unchanged",
      ],
      answer: "A",
    },
    {
      stem: "分派器 (Dispatcher) 模組的工作包含哪些項目？",
      options: [
        "A. 跳轉到使用者程式中的正確位置以重新啟動該程式",
        "B. Selecting the next process to run",
        "C. 切換到使用者模式",
        "D. Switching context",
      ],
      answer: "A、C、D",
    },
    {
      stem: "In the Round Robin (RR) scheduling algorithm, what is the unit of a small amount of CPU time given to each process?",
      options: [
        "A. Time unit",
        "B. Time block",
        "C. Time quantum",
        "D. Time period",
      ],
      answer: "C",
    },
    {
      stem: "在 POSIX 即時排程中，SCHED_FIFO 的特點是什麼？",
      options: [
        "A. 僅限於單核心系統",
        "B. 提供優先提升",
        "C. 沒有時間分片",
        "D. 提供時間分片",
      ],
      answer: "C",
    },
  ];
  const result = await call(env, "/api/submissions", {
    method: "POST",
    body: {
      ...payload(),
      unit: "scheduling",
      questions: cases.map((q) => ({
        category: "查重回歸",
        type: q.answer.includes("、") ? "多選題" : "單選題",
        explanation: "",
        images: [],
        ...q,
      })),
    },
  });
  assert.equal(result.response.status, 200,JSON.stringify(result.data));
  assert.equal(result.data.status, "duplicates_only");
  assert.equal(result.data.skippedCount, 5);
  assert.equal(result.data.acceptedCount, 0);
});

test("reviewed L7 aliases and reordered mixed-language choices deduplicate, while unreviewed option changes remain new", async () => {
  const env = await setup();
  const cases = [
    {
      stem: "哪種同步機制被稱為「自旋鎖」（spinlock）？",
      options: [
        "A. 互斥鎖",
        "B. Condition Variable",
        "C. 具有等待佇列的信號量",
        "D. Monitor",
      ],
      answer: "A",
    },
    {
      stem: "Which synchronization tool is considered a high-level abstraction that provides a convenient and effective mechanism for process synchronization?",
      options: [
        "A. 信號量",
        "B. Monitor",
        "C. 自旋鎖",
        "D. Mutex",
      ],
      answer: "B",
    },
    {
      stem: "In the bounded-buffer problem, wait(empty) and wait(mutex) are both used in the ______ process.",
      options: [],
      answer: "producer",
    },
  ];
  const batch = {
    ...payload(),
    unit: "synchronization",
    questions: cases.map((q) => ({
      category: "查重回歸",
      type: q.options.length ? "單選題" : "填空題",
      explanation: "",
      images: [],
      ...q,
    })),
  };
  const differentType=await call(env,"/api/submissions",{method:"POST",body:{...batch,questions:[batch.questions[2]]}});
  assert.equal(differentType.response.status,201,JSON.stringify(differentType.data));
  assert.equal(differentType.data.pendingReviewCount,1);
  assert.match(JSON.stringify(differentType.data),/題型不同/);
  batch.questions=batch.questions.slice(0,2);
  const duplicate = await call(env, "/api/submissions", { method: "POST", body: batch });
  assert.equal(duplicate.response.status, 200, JSON.stringify(duplicate.data));
  assert.equal(duplicate.data.status, "duplicates_only");
  assert.equal(duplicate.data.skippedCount, batch.questions.length);
  assert.equal(duplicate.data.acceptedCount, 0);

  const changed = {
    ...batch,
    questions: [{
      ...batch.questions[0],
      options: batch.questions[0].options.map((option, index) => index === 1 ? "B. 新版本中尚未核對的同步機制" : option),
    }],
  };
  const newVersion = await call(env, "/api/submissions", { method: "POST", body: changed });
  assert.equal(newVersion.response.status,201,JSON.stringify(newVersion.data));
  assert.equal(newVersion.data.pendingReviewCount,0);
  assert.equal(newVersion.data.addedCount,1);
  const confirmed=await call(env,"/api/submissions",{method:"POST",body:{...changed,confirmSimilar:true}});
  assert.equal(confirmed.response.status,200,JSON.stringify(confirmed.data));
  assert.equal(confirmed.data.status,"duplicates_only");
});

test('anonymous corrections validate real questions, protect review and retain status without changing answers',async()=>{
 const env=await setup();
 const before=await call(env,'/api/questions?course=os');
 const entry=JSON.parse(await readFile(new URL('../existing-questions.json',import.meta.url),'utf8')).find(q=>q.course==='os');
 const body={course:'os',questionId:entry.canonicalId,detail:'此題的解釋可能需要補充適用條件。',suggestion:'請核對課本相關章節。'};
 assert.equal((await call(env,'/api/corrections',{method:'POST',body:{...body,questionId:'missing'}})).response.status,404);
 assert.equal((await call(env,'/api/corrections',{method:'POST',body,siteOrigin:'https://evil.test'})).response.status,403);
 const sent=await call(env,'/api/corrections',{method:'POST',body});assert.equal(sent.response.status,201);
 const id=sent.data.id;
 assert.equal((await call(env,'/api/corrections')).response.status,401);
 const list=await call(env,'/api/corrections',{reviewer:true});assert.equal(list.data.items.length,1);
 const row=list.data.items[0];assert.equal(row.snapshot.canonicalId,entry.canonicalId);
 assert.equal((await call(env,'/api/corrections/'+id,{method:'POST',body:{status:'resolved',revision:1,note:'已確認'}})).response.status,401);
 const decision={status:'confirmed',revision:1,note:'已確認，等待修訂主站題目。'};
 assert.equal((await call(env,'/api/corrections/'+id,{method:'POST',reviewer:true,body:decision})).response.status,200);
 assert.equal((await call(env,'/api/corrections/'+id,{method:'POST',reviewer:true,body:decision})).response.status,409);
 const status=await call(env,'/api/corrections/'+id);assert.equal(status.data.status,'confirmed');assert.equal(status.data.detail,undefined);
 assert.deepEqual((await call(env,'/api/questions?course=os')).data,before.data);
 const exported=await call(env,'/api/manage/export',{reviewer:true});assert.equal(exported.data.corrections.length,1);
});

test('grouped submission retries with the same request ID return one receipt without creating another batch',async()=>{
 const env=await setup();const body={...payload(),clientRequestId:crypto.randomUUID()};
 const first=await call(env,'/api/submissions',{method:'POST',body});assert.equal(first.response.status,201);
 const second=await call(env,'/api/submissions',{method:'POST',body});assert.equal(second.response.status,200);
 assert.deepEqual(second.data.publishedQuestions,first.data.publishedQuestions);
 assert.equal(second.data.id,first.data.id);assert.equal(second.data.acceptedCount,first.data.acceptedCount);
 assert.equal(env.sql.prepare('SELECT count(*) AS n FROM submissions').get().n,1);
 const changed=structuredClone(body);changed.questions[0].answer='B';
 assert.equal((await call(env,'/api/submissions',{method:'POST',body:changed})).response.status,409);
});

test('new algorithm units are discoverable immediately and their name is locked for public edits',async()=>{
 const env=await setup();const body={...payload(),course:'algorithms',unit:'L8',unitTitle:'動態規劃',title:'第八章投稿'};
 body.questions[0].stem='未收錄的第八章投稿題目';
 const posted=await call(env,'/api/submissions',{method:'POST',body});assert.equal(posted.response.status,201);
 assert.equal(posted.data.status,'approved');
 const catalog=await call(env,'/api/units?course=algorithms');assert.equal(catalog.data.units.find(u=>u.id==='L8').title,'動態規劃');
 const published=await call(env,'/api/questions?course=algorithms');assert.equal(published.data.questions.length,1);assert.equal(published.data.questions[0].unit,'L8');assert.equal(published.data.questions[0].question.unitTitle,'動態規劃');
 const path=`/api/community/questions/community-${posted.data.id}-1`;
 const changed={...body,unitTitle:'動態規劃與最佳化'};
 const denied=await call(env,path,{method:'POST',body:{action:'update',revision:1,payload:changed}});assert.equal(denied.response.status,400);
 assert.equal((await call(env,'/api/units?course=invalid')).response.status,400);
});

test('owner-approved community removals appear in the owner hidden list and can be restored',async()=>{
 const env=await setup(),body=payload();
 body.title='可還原刪除測試';
 body.questions[0].stem='社群題目可還原刪除測試：'+crypto.randomUUID();
 const posted=await call(env,'/api/submissions',{method:'POST',body});
 assert.equal(posted.response.status,201);assert.equal(posted.data.status,'approved');
 const id='community-'+posted.data.id+'-1',publicPath='/api/community/questions/'+id;
 assert.equal((await call(env,publicPath)).response.status,200);
 const deleted=await approveRemoval(env,publicPath,{revision:1,note:'誤收錄重複題'});
 assert.equal(deleted.response.status,200,JSON.stringify(deleted.data));assert.equal(deleted.data.item.published,false);assert.equal(deleted.data.item.revision,2);
 assert.equal((await call(env,publicPath)).response.status,404);
 assert.ok(!(await call(env,'/api/questions?course=os')).data.questions.some(row=>row.question.id===id));
 const reposted=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(reposted.response.status,201,JSON.stringify(reposted.data));assert.equal(reposted.data.status,'approved');
  const repostId='community-'+reposted.data.id+'-1';
  const repostDeleted=await approveRemoval(env,'/api/community/questions/'+repostId,{revision:1});
  assert.equal(repostDeleted.response.status,200,JSON.stringify(repostDeleted.data));
 const hidden=(await call(env,'/api/manage/questions?course=os&state=hidden',{reviewer:true})).data.items.find(row=>row.id===id);
 assert.ok(hidden);assert.equal(hidden.published,false);
 const restored=await call(env,'/api/manage/questions/'+id,{method:'POST',reviewer:true,body:{action:'restore',revision:2,note:'站主還原誤刪題目'}});
 assert.equal(restored.response.status,200,JSON.stringify(restored.data));assert.equal(restored.data.item.published,true);assert.equal(restored.data.item.revision,3);
 assert.ok((await call(env,'/api/questions?course=os')).data.questions.some(row=>row.question.id===id));
 const history=(await call(env,'/api/manage/questions/'+id+'/history',{reviewer:true})).data.items;
 assert.equal(history.length,2);assert.ok(history.some(row=>row.action==='delete'));
});

test('built-in management lists every canonical question privately and saves durable revisions without exposing reviewer notes',async()=>{
 const env=await setup();
 const url='/api/manage/builtin-questions?course=os&q=basics-1';
 assert.equal((await call(env,url)).response.status,401);
 const list=await call(env,url,{reviewer:true});assert.equal(list.response.status,200);
 const row=list.data.items.find(q=>q.id==='basics-1');assert.ok(row);assert.equal(row.revision,0);
 const path='/api/manage/builtin-questions/os/'+row.id;
 const question={...row.question,stem:'管理員已修訂的作業系統題目？',options:['A. updated-correct','B. updated-other'],type:'單選題',answer:'B',answerProvided:true,translation:'Administrator revised operating systems question?',optionTranslations:['A. 已更新甲','B. 已更新乙'],explanation:'已修正解析。'};
 const body={action:'update',revision:row.revision,sourceHash:row.sourceHash,note:'私有管理說明',question};
 assert.equal((await call(env,path,{method:'POST',body})).response.status,401);
 assert.equal((await call(env,path,{method:'POST',reviewer:true,siteOrigin:'https://evil.test',body})).response.status,403);
 assert.equal((await call(env,path,{method:'POST',reviewer:true,body:{...body,sourceHash:'old'}})).response.status,409);
 assert.equal((await call(env,path,{method:'POST',reviewer:true,body:{...body,note:''}})).response.status,400);
 assert.equal((await call(env,path,{method:'POST',reviewer:true,body:{...body,question:{...question,answer:'Z'}}})).response.status,400);
 const saved=await call(env,path,{method:'POST',reviewer:true,body});assert.equal(saved.response.status,200,JSON.stringify(saved.data));assert.equal(saved.data.item.revision,1);
 assert.equal((await call(env,path,{method:'POST',reviewer:true,body})).response.status,409);
 const publicData=(await call(env,'/api/questions?course=os')).data;
 const update=publicData.overrides.find(r=>r.question.id===row.id);assert.equal(update.question.answer,'B');assert.equal(update.question.choiceKey,'B');assert.equal(update.question.originalAnswer,row.question.answer);assert.equal(update.question.sourceVariants,undefined);
 assert.ok(!JSON.stringify(publicData).includes('私有管理說明'));
 const fresh=(await call(env,url,{reviewer:true})).data.items.find(q=>q.id===row.id);assert.equal(fresh.question.answer,'B');assert.equal(fresh.revision,1);
 const history=(await call(env,path+'/history',{reviewer:true})).data.items;assert.equal(history.length,1);assert.equal(history[0].before.stem,row.question.stem);assert.equal(history[0].after.stem,question.stem);
 assert.equal((await call(env,path+'/history')).response.status,401);
 const correction=await call(env,'/api/corrections',{method:'POST',body:{course:'os',questionId:row.id,detail:'已修改題目的解析需要再核對。'}});assert.equal(correction.response.status,201);
 const corrections=(await call(env,'/api/corrections',{reviewer:true})).data.items;assert.equal(corrections[0].snapshot.stem,question.stem);assert.equal(corrections[0].snapshot.answer,'B');
 const duplicate={...payload(),questions:[{...question,images:[]}]};
 assert.equal((await call(env,'/api/submissions',{method:'POST',body:duplicate})).data.status,'duplicates_only');
 const translated={...duplicate,questions:[{...question,stem:question.translation,options:[question.optionTranslations[1],question.options[0]],answer:'B',images:[]}]};
 assert.equal((await call(env,'/api/submissions',{method:'POST',body:translated})).data.status,'duplicates_only');
 const similar={...duplicate,questions:[{...question,stem:question.stem.replace('？',''),images:[]}]};
 const suspect=await call(env,'/api/submissions',{method:'POST',body:similar});assert.equal(suspect.data.status,'duplicates_only');
 const reset=await call(env,path,{method:'POST',reviewer:true,body:{action:'reset',revision:1,sourceHash:row.sourceHash,note:'還原題庫原稿'}});assert.equal(reset.response.status,200);assert.equal(reset.data.item.revision,2);assert.equal(reset.data.item.question.answer,row.question.answer);
 assert.ok(!(await call(env,'/api/questions?course=os')).data.overrides.some(r=>r.question.id===row.id));
 const exported=(await call(env,'/api/manage/export',{reviewer:true})).data;assert.equal(exported.builtinEdits.length,2);assert.ok(exported.builtinQuestions.length>1000);
 const history2=(await call(env,path+'/history',{reviewer:true})).data.items;assert.equal(history2[0].action,'reset');assert.equal(history2[0].before.answer,'B');
});

test('anonymous users can update built-in questions and request removal; only the owner can remove or restore',async()=>{
 const env=await setup();
 for(const course of ['os','algorithms']){
  const catalog=(await call(env,'/api/manage/builtin-questions?course='+course,{reviewer:true})).data.items;
  const original=catalog.find(r=>!r.question.images.length&&r.question.options.length);
  const route='/api/community/builtin-questions/'+course+'/'+original.id;
  const loaded=await call(env,route);assert.equal(loaded.response.status,200);
  const row=loaded.data.item;
  const question={...row.question,explanation:'公開修正的解析，保留原題與選項。'};
  const body={action:'update',revision:row.revision,sourceHash:row.sourceHash,note:'',question};
  assert.equal((await call(env,route,{method:'POST',siteOrigin:'https://evil.test',body})).response.status,403);
  for(const action of ['reset','rollback','hide','restore','restoreVersion'])assert.equal((await call(env,route,{method:'POST',body:{...body,action}})).response.status,400);
  assert.equal((await call(env,route,{method:'DELETE'})).response.status,405);
  const saved=await call(env,route,{method:'POST',body});assert.equal(saved.response.status,200,JSON.stringify(saved.data));assert.equal(saved.data.item.revision,1);
  assert.equal((await call(env,route,{method:'POST',body})).response.status,409);
  assert.equal((await call(env,route)).data.item.question.explanation,question.explanation);
  const publicRows=(await call(env,'/api/questions?course='+course)).data.overrides;
  assert.ok(publicRows.some(r=>(r.question.id||r.question.bookmarkId)===row.id));
  const historyPath='/api/manage/builtin-questions/'+course+'/'+row.id+'/history';
  assert.equal((await call(env,historyPath)).response.status,401);
  const history=(await call(env,historyPath,{reviewer:true})).data.items;
  assert.equal(history.length,1);assert.equal(history[0].before.stem,row.question.stem);assert.equal(history[0].after.explanation,question.explanation);
  const deleted=await approveRemoval(env,route,{revision:1,sourceHash:row.sourceHash,note:'清除誤收錄重複題'});
  assert.equal(deleted.response.status,200,JSON.stringify(deleted.data));assert.equal(deleted.data.item.deleted,true);assert.equal(deleted.data.item.revision,2);
  const tombstone=(await call(env,'/api/questions?course='+course)).data.overrides.find(r=>r.deleted&&(r.question.id||r.question.bookmarkId)===row.id);
  assert.ok(tombstone);assert.equal(tombstone.question.id||tombstone.question.bookmarkId,row.id);
  assert.equal((await call(env,route)).data.item.deleted,true);
  assert.equal((await call(env,route,{method:'POST',body:{...body,revision:2}})).response.status,404);
  const deletedList=(await call(env,'/api/manage/builtin-questions?course='+course+'&state=deleted&q='+row.id,{reviewer:true})).data.items.find(item=>item.id===row.id);
  assert.equal(deletedList.deleted,true);
  const repost=await call(env,'/api/submissions',{method:'POST',body:{...payload(),course,unit:row.unit,title:'刪除後重新投稿',questions:[{...row.question,images:[]}]}});
  assert.equal(repost.response.status,201,JSON.stringify(repost.data));assert.equal(repost.data.status,'approved');
  const restore=await call(env,'/api/manage/builtin-questions/'+course+'/'+row.id,{method:'POST',reviewer:true,body:{action:'rollback',revision:2,sourceHash:row.sourceHash,note:'站主還原誤刪題目'}});
  assert.equal(restore.response.status,200,JSON.stringify(restore.data));assert.equal(restore.data.item.deleted,false);assert.equal(restore.data.item.revision,3);assert.equal(restore.data.item.question.explanation,question.explanation);
  assert.ok((await call(env,'/api/questions?course='+course)).data.overrides.some(r=>!r.deleted&&(r.question.id||r.question.bookmarkId)===row.id));
  const reset=await call(env,'/api/manage/builtin-questions/'+course+'/'+row.id,{method:'POST',reviewer:true,body:{action:'reset',revision:3,sourceHash:row.sourceHash,note:'站主還原'}});assert.equal(reset.response.status,200);
  assert.equal((await call(env,route)).data.item.question.explanation,row.question.explanation);
  const historyAfterRestore=(await call(env,historyPath,{reviewer:true})).data.items;
  assert.equal(historyAfterRestore.length,4);assert.ok(historyAfterRestore.some(row=>row.action==='delete'));
 }
});

test('owner can directly roll a built-in question back one version and the current version remains in history',async()=>{
 const env=await setup();
 const row=(await call(env,'/api/manage/builtin-questions?course=os&q=basics-1',{reviewer:true})).data.items.find(item=>item.id==='basics-1');
 const path='/api/manage/builtin-questions/os/'+row.id;
 const firstQuestion={...row.question,stem:'直接還原測試：第一次修改'};
 const first=await call(env,path,{method:'POST',reviewer:true,body:{action:'update',revision:0,sourceHash:row.sourceHash,note:'第一次修改',question:firstQuestion}});
 assert.equal(first.response.status,200);
 const secondQuestion={...first.data.item.question,stem:'直接還原測試：第二次修改'};
 const second=await call(env,path,{method:'POST',reviewer:true,body:{action:'update',revision:1,sourceHash:row.sourceHash,note:'第二次修改',question:secondQuestion}});
 assert.equal(second.response.status,200);
 const rollback=await call(env,path,{method:'POST',reviewer:true,body:{action:'rollback',revision:2,sourceHash:row.sourceHash,note:'站主確認直接退回上一版'}});
 assert.equal(rollback.response.status,200,JSON.stringify(rollback.data));
 assert.equal(rollback.data.item.revision,3);
 assert.equal(rollback.data.item.question.stem,firstQuestion.stem);
 assert.equal(rollback.data.item.modified,true);
 const history=(await call(env,path+'/history',{reviewer:true})).data.items;
 assert.equal(history[0].action,'rollback');
 assert.equal(history[0].before.stem,secondQuestion.stem);
 assert.equal(history[0].after.stem,firstQuestion.stem);
});

test('direct rollback to original built-in content removes the override but preserves its history',async()=>{
 const env=await setup();
 const row=(await call(env,'/api/manage/builtin-questions?course=os&q=basics-1',{reviewer:true})).data.items.find(item=>item.id==='basics-1');
 const path='/api/manage/builtin-questions/os/'+row.id;
 const edited={...row.question,stem:'第一次修改後直接退回原題'};
 const saved=await call(env,path,{method:'POST',reviewer:true,body:{action:'update',revision:0,sourceHash:row.sourceHash,note:'測試原題還原',question:edited}});
 assert.equal(saved.response.status,200);
 const rollback=await call(env,path,{method:'POST',reviewer:true,body:{action:'rollback',revision:1,sourceHash:row.sourceHash,note:'站主退回原題'}});
 assert.equal(rollback.response.status,200,JSON.stringify(rollback.data));
 assert.equal(rollback.data.item.revision,2);
 assert.equal(rollback.data.item.question.stem,row.question.stem);
 assert.equal(rollback.data.item.modified,false);
 assert.ok(!(await call(env,'/api/questions?course=os')).data.overrides.some(item=>item.question.id===row.id));
 const history=(await call(env,path+'/history',{reviewer:true})).data.items;
 assert.equal(history.length,2);
 assert.equal(history[0].action,'reset');
 assert.equal(history[0].before.stem,edited.stem);
 assert.equal(history[0].after.stem,row.question.stem);
});

test('built-in catalog covers both courses, aliases, image retention and conflict protection',async()=>{
 const env=await setup(),catalog=JSON.parse(await readFile(new URL('../builtin-questions.json',import.meta.url),'utf8'));
 for(const course of ['os','algorithms']){
  let cursor=null,count=0;
  do{const result=await call(env,'/api/manage/builtin-questions?course='+course+(cursor?'&cursor='+cursor:''),{reviewer:true});assert.equal(result.response.status,200);count+=result.data.items.length;cursor=result.data.nextCursor;}while(cursor);
  assert.equal(count,catalog.filter(q=>q.course===course).length);
 }
 const image=catalog.find(q=>q.course==='algorithms'&&q.question.images?.length);assert.ok(image);
 const row=(await call(env,'/api/manage/builtin-questions?course=algorithms&q='+image.id,{reviewer:true})).data.items.find(q=>q.id===image.id);
 const path='/api/manage/builtin-questions/algorithms/'+row.id;
 const question={...row.question,answerProvided:false,explanation:'圖形題修正解析。'};
 const body={action:'update',revision:0,sourceHash:row.sourceHash,note:'核對題圖',question};
 assert.equal((await call(env,path,{method:'POST',reviewer:true,body:{...body,question:{...question,images:['https://evil.test/image.png']}}})).response.status,400);
 const results=await Promise.all([call(env,path,{method:'POST',reviewer:true,body}),call(env,path,{method:'POST',reviewer:true,body})]);assert.deepEqual(results.map(r=>r.response.status).sort(),[200,409]);
 const published=(await call(env,'/api/questions?course=algorithms')).data.overrides.find(r=>r.question.bookmarkId===row.id).question;
 assert.equal(published.q,row.question.stem);assert.equal(published.ex,question.explanation);assert.equal(published.answerProvided,false);assert.equal(published.images[0].src,row.question.images[0]);assert.equal(published.imageKeys[0],image.question.imageKeys[0]);
});

test('submission fingerprints recognize the reported blankless bilingual deadlock stems and the reviewed Banker wording',async()=>{
 const env=await setup();
 const {parseQuestions}=await import('../worker/batch-model.js');
 const incoming=parseQuestions(await readFile(new URL('fixtures/batch-deadlocks-20261028.txt',import.meta.url),'utf8'));
 for(const [n,answer] of [[3,'recovery'],[5,'circular wait'],[6,'deadlock'],[9,'C'],[12,'starvation'],[13,'mutual exclusion'],[21,'wait-for'],[23,'hold and wait'],[24,'dining-philosophers'],[26,'unsafe']]){
  const q=incoming[n-1],questions=[{category:'死結回報重現',type:q.options.length?'單選題':'填空題',stem:q.stem,options:q.options.map(o=>o.label+'. '+o.text),answer,images:[]}];
  const result=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'deadlocks',questions}});
  assert.equal(result.response.status,200,`question ${n}: ${JSON.stringify(result.data)}`);assert.equal(result.data.status,'duplicates_only',`question ${n}`);
 }
});

test("批次查題能清除妖獸題號標頭後命中原題",async()=>{
 const {buildIndex,matchQuestion,normalizeStem,parseQuestions}=await import('../worker/batch-model.js');
 const stem='當一個系統發生死結時，以下哪些必要條件是同時成立的？';
 const options=['循環等待','互斥','無搶佔','佔用與等待'];
 const parsed=parseQuestions(`妖獸 8. ${stem}\n${options.map((value,i)=>`${'ABCD'[i]}. ${value}`).join('\n')}`)[0];
 assert.equal(parsed.number,'8');
 assert.equal(normalizeStem(parsed.stem),normalizeStem(stem));
 const structuredImport={...parsed,stem:`妖獸 8. ${stem}`,type:'多選題'};
 assert.equal(normalizeStem(structuredImport.stem),normalizeStem(stem));
 const entry={course:'os',unit:'deadlocks',id:'os8-deadlock-conditions',stem,options,answer:'A、B、C、D',choiceKey:'ABCD',preferred:true,needsImage:false,conditions:[]};
 const matched=matchQuestion(structuredImport,buildIndex([entry]),{course:'os',unit:'deadlocks'});
 assert.equal(matched.status,'matched');
 assert.equal(matched.answer,'A. 循環等待；B. 互斥；C. 無搶佔；D. 佔用與等待');
});

test('unified management returns private lightweight summaries and preserves history after a reset',async()=>{
 const env=await setup();
 for(const path of ['/api/manage/library','/api/manage/library/item?source=builtin&course=os&id=basics-1'])
   assert.equal((await call(env,path)).response.status,401);
 const list=await call(env,'/api/manage/library?course=os&source=builtin',{reviewer:true});
 assert.equal(list.response.status,200,JSON.stringify(list.data));
 assert.equal(list.data.items.length,25);assert.ok(list.data.total>100);
 assert.ok(list.data.items.every(row=>row.source==='builtin'&&!('question'in row)&&!('images'in row)&&!('explanation'in row)));
 assert.ok(list.data.units.some(row=>row.id==='basics'));
 const detail='/api/manage/library/item?source=builtin&course=os&id=basics-1';
 const original=(await call(env,detail,{reviewer:true})).data.item;
 assert.equal(original.hasHistory,false);assert.equal(original.currentOriginal,true);
 const endpoint='/api/manage/builtin-questions/os/basics-1';
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'update',revision:0,sourceHash:original.sourceHash,note:'統一管理測試修改',question:{...original.question,explanation:'新的統一管理測試解析'}}})).response.status,200);
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'reset',revision:1,sourceHash:original.sourceHash,note:'還原原始內容'}})).response.status,200);
 const changed=(await call(env,'/api/manage/library?course=os&state=modified',{reviewer:true})).data.items.find(row=>row.id==='basics-1');
 assert.equal(changed.hasHistory,true);assert.equal(changed.currentOriginal,true);assert.equal(changed.revision,2);
 const after=(await call(env,detail,{reviewer:true})).data.item;
 assert.deepEqual(after.question,after.original);assert.equal(after.hasHistory,true);
 const invalid=await call(env,'/api/manage/library?source=unexpected',{reviewer:true});assert.equal(invalid.response.status,400);
});

test('management import history sends summaries first and loads one batch only when opened',async()=>{
 const env=await setup(),sent=await call(env,'/api/submissions',{method:'POST',body:{...payload(),title:'匯入摘要測試'}});
 const id=sent.data.id,summary=await call(env,'/api/manage/imports?status=approved',{reviewer:true});
 assert.equal(summary.response.status,200);const row=summary.data.items.find(item=>item.id===id);
 assert.ok(row);assert.equal(row.title,'匯入摘要測試');assert.equal(row.questionCount,payload().questions.length);
 assert.equal('payload'in row,false);assert.ok(Array.isArray(row.publications));
 assert.equal((await call(env,'/api/manage/imports/'+id)).response.status,401);
 const detail=await call(env,'/api/manage/imports/'+id,{reviewer:true});
 assert.equal(detail.response.status,200);assert.equal(detail.data.item.payload.questions.length,row.questionCount);
 assert.equal(detail.data.item.publications.length,row.publications.length);
});

test('unified community management restores previous and original versions with conflicts and deletion recovery intact',async()=>{
 const env=await setup(), sent=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'L9',unitTitle:'記憶體管理'}});
 assert.equal(sent.response.status,201,JSON.stringify(sent.data));
 const id='community-'+sent.data.id+'-1',endpoint='/api/manage/questions/'+id;
 const detail='/api/manage/library/item?course=os&source=community&id='+id;
 const original=(await call(env,detail,{reviewer:true})).data.item;
 const body=(answer)=>({action:'update',revision:1,note:'管理測試',payload:{...payload(),unit:'L9',unitTitle:'記憶體管理',questions:[{...original.question,answer}]}});
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:body('B')})).response.status,200);
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'rollback',revision:2,note:'退回上一版'}})).response.status,200);
 assert.equal((await call(env,detail,{reviewer:true})).data.item.question.answer,original.question.answer);
 const second=body('B');second.revision=3;
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:second})).response.status,200);
 const reset=await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'resetOriginal',revision:4,note:'退回原始版'}});
 assert.equal(reset.response.status,200,JSON.stringify(reset.data));assert.equal(reset.data.item.question.answer,original.question.answer);
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'resetOriginal',revision:4}})).response.status,409);
 assert.equal((await call(env,'/api/community/questions/'+id,{method:'POST',body:{action:'resetOriginal',revision:5}})).response.status,400);
 assert.equal((await approveRemoval(env,'/api/community/questions/'+id,{revision:5})).response.status,200);
 const removed=(await call(env,'/api/manage/library?course=os&state=deleted',{reviewer:true})).data;
 assert.ok(removed.items.some(row=>row.id===id&&row.deleted&&row.hasHistory));
 assert.ok(removed.units.some(row=>row.id==='L9'));
 assert.ok(!(await call(env,'/api/manage/library?course=os',{reviewer:true})).data.items.some(row=>row.id===id));
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'restore',revision:6,note:'復原誤刪'}})).response.status,200);
 const history=await call(env,endpoint+'/history',{reviewer:true});assert.equal(history.data.items.length,6);
 assert.ok(history.data.items.some(row=>row.action==='resetOriginal'));
});

test('community editor preserves translation, option translations and notes through saves and history',async()=>{
 const env=await setup(),sent=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'L9',unitTitle:'記憶體管理'}});
 const id='community-'+sent.data.id+'-1',detail='/api/manage/library/item?course=os&source=community&id='+id,endpoint='/api/manage/questions/'+id;
 const original=(await call(env,detail,{reviewer:true})).data.item.question;
 const translation='題幹翻譯保留';
 const optionTranslations=original.options.map((_,i)=>'選項翻譯'+(i+1));
 const question={...original,answer:'B',translation,optionTranslations,note:'題目備註保留'};
 const payloadBody={...payload(),unit:'L9',unitTitle:'記憶體管理',questions:[question]};
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'update',revision:1,note:'修正翻譯',payload:payloadBody}})).response.status,200);
 const updated=(await call(env,detail,{reviewer:true})).data.item.question;
 assert.equal(updated.translation,translation);assert.deepEqual(updated.optionTranslations,optionTranslations);assert.equal(updated.note,'題目備註保留');
 question.explanation='保留翻譯的第二版';
 assert.equal((await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'update',revision:2,note:'第二次修正',payload:payloadBody}})).response.status,200);
 const history=await call(env,endpoint+'/history',{reviewer:true});
 assert.equal(history.data.items[0].data.translation,translation);assert.equal(history.data.items[0].data.note,'題目備註保留');
});

test('traffic and official usage status is owner-only and missing analytics never appears as zero usage',async()=>{
 const env=await setup();
 assert.equal((await call(env,'/api/manage/traffic')).response.status,401);
 const ownerStatus=await call(env,'/api/manage/traffic',{reviewer:true});assert.equal(ownerStatus.response.status,200);
 assert.equal(ownerStatus.data.usage.state,'unconfigured');assert.equal(ownerStatus.data.usage.values,undefined);
 assert(!JSON.stringify(ownerStatus.data).includes(env.RATE_HASH_KEY));
});

test('full library responses reuse bodies but visitor blocks and direct database edits immediately take effect',async()=>{
 const env=await setup(),queries=[],prepare=env.DB.prepare;
 env.DB.prepare=function(sql){queries.push(sql);return prepare.call(this,sql);};
 env.LIBRARY_ASSETS={fetch:async()=>new Response('asset')};
 const first=await call(env,'/api/questions?course=os');assert.equal(first.response.status,200);
 const fullReads=()=>queries.filter(sql=>sql.includes('SELECT unit,data FROM public_questions WHERE course=? AND is_published=1')).length;
 const count=fullReads(),oldTag=first.response.headers.get('etag');
 assert.equal((await call(env,'/api/questions?course=os')).response.status,200);assert.equal(fullReads(),count);
 env.sql.prepare('INSERT INTO library_blocks(kind,target,created_at,expires_at) VALUES (?,?,?,?)').run('ip','127.0.0.1',Date.now(),Date.now()+60000);
 assert.equal((await call(env,'/api/questions?course=os')).response.status,403);
 env.sql.exec("DELETE FROM library_blocks;INSERT INTO unit_settings(course,revision,data,updated_at) VALUES ('os',1,'[]',1) ON CONFLICT(course) DO UPDATE SET revision=revision+1");
 const changed=await call(env,'/api/questions?course=os');assert.equal(changed.response.status,200);assert.notEqual(changed.response.headers.get('etag'),oldTag);assert.equal(fullReads(),count+1);
});

test('read throttling rejects abusive GET before any D1 operation and supplies a visible cooldown header',async()=>{
 const env={DB:{prepare(){throw Error('must not query D1')}},LIBRARY_ASSETS:{},RATE_HASH_KEY:'test',LIBRARY_READ_LIMITER:{limit:async()=>({success:false})}};
 const response=await worker.fetch(new Request(origin+'/api/questions?course=os',{headers:{origin:'https://yocheng06.github.io',cookie:'__Host-course-visitor=11111111-1111-4111-8111-111111111111','cf-connecting-ip':'203.0.113.1'}}),env);
 assert.equal(response.status,429);assert.equal(response.headers.get('retry-after'),'60');assert.match(response.headers.get('access-control-expose-headers'),/Retry-After/);assert.match((await response.json()).error,/60 秒/);
});

test('public conditional synchronization responds 304 only for the current content revision including edits and removals',async()=>{
 const env=await setup();
 const conditional=etag=>worker.fetch(new Request(origin+'/api/questions?course=os',{headers:{origin:'https://yocheng06.github.io',...(etag?{'if-none-match':etag}:{})}}),env);
 const first=await conditional(),etag=first.headers.get('etag');assert.match(etag,/^"[0-9a-f]{64}"$/);
 assert.match(first.headers.get('access-control-expose-headers'),/\bETag\b/);
 assert.equal((await conditional(etag)).status,304);
 const row=(await call(env,'/api/manage/library/item?course=os&source=builtin&id=basics-1',{reviewer:true})).data.item;
 const endpoint='/api/manage/builtin-questions/os/basics-1';
 await call(env,endpoint,{method:'POST',reviewer:true,body:{action:'update',revision:0,sourceHash:row.sourceHash,note:'etag 測試',question:{...row.question,explanation:'etag changed'}}});
 const changed=await conditional(etag);assert.equal(changed.status,200);assert.notEqual(changed.headers.get('etag'),etag);
 const nextTag=changed.headers.get('etag');assert.equal((await conditional(nextTag)).status,304);
 await approveRemoval(env,'/api/community/builtin-questions/os/basics-1',{revision:1,sourceHash:row.sourceHash});
 const deleted=await conditional(nextTag);assert.equal(deleted.status,200);assert.notEqual(deleted.headers.get('etag'),nextTag);
 const preflight=await worker.fetch(new Request(origin+'/api/questions?course=os',{method:'OPTIONS',headers:{origin:'https://yocheng06.github.io'}}),env);
 assert.match(preflight.headers.get('access-control-allow-headers'),/If-None-Match/);
});


test("HTML fill imports skip known Chinese and English variants with format hints", async () => {
  const env=await setup();
  const questions=[
    {stem:"在 Mach IPC 系統中，訊息傳遞系統呼叫包括 msg_send()、msg_receive() 和 ____________ 。(請用小寫英文回答)",answer:"msg_rpc()"},
    {stem:"在遠端程序呼叫（RPC）中， ____________ 是伺服器上實際程序的客戶端代理。(請用小寫英文回答)",answer:"stubs"},
    {stem:"Beast 15. A ____________ is defined as an endpoint for communication, a combination of an IP address and a port.(Please answer in lowercase English)",answer:"socket"}
  ].map(q=>({...q,category:"匯入",type:"填空題",options:[],images:[],explanation:""}));
  const result=await call(env,"/api/submissions",{method:"POST",body:{...payload(),unit:"process",questions}});
  assert.equal(result.response.status,200,JSON.stringify(result.data));
  assert.equal(result.data.status,"duplicates_only");
  assert.equal(result.data.skippedCount,3);
  assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM public_questions").get().n,0);
});

test('legacy records without stored blanks skip identical Intel imports but retain real answer and blank-count differences',async()=>{
  const env=await setup();
  const stem='Intel x86-64 架構在實務上僅實作了位元的虛擬地址空間。 (請用數字回答)';
  const question={category:'HTML 匯入',type:'填空題',stem,options:[],answer:'48',images:[],explanation:''};
  const first=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'L9',questions:[question]}});
  assert.equal(first.response.status,201,JSON.stringify(first.data));
  for(const blank of ['[__1__]','____________']){
    const result=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'L9',questions:[{...question,stem:stem.replace('了位元','了 '+blank+' 位元')}]}});
    assert.equal(result.data.status,'duplicates_only',JSON.stringify(result.data));
    assert.equal(result.data.skippedCount,1);
  }
  const changed=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'L9',questions:[{...question,stem:stem.replace('了位元','了 [__1__] 位元'),answer:'57'}]}});
  assert.equal(changed.data.pendingReviewCount,1,JSON.stringify(changed.data));
  assert.equal(env.sql.prepare('SELECT COUNT(*) n FROM public_questions').get().n,2);
  // Real stored slot counts must remain distinct.
  const other={...question,stem:'測試實際格數 ____ 和 ____ 。',answer:'48/57'};
  await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'L9',questions:[other]}});
  const differentCount=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'L9',questions:[{...other,stem:'測試實際格數 ____ 和 。',answer:'48'}]}});
  assert.equal(differentCount.data.pendingReviewCount,1,JSON.stringify(differentCount.data));
  assert.match(differentCount.data.pendingReviews[0].reason,/填空數不同/);
});

test('pending-review submissions preserve existing answers, deduplicate retries and support owner resolution',async()=>{
  const env=await setup();
  const original=(await call(env,'/api/community/builtin-questions/os/basics-1')).data.item;
  const q={...original.question,answer:'B'};
  const body={...payload(),clientRequestId:crypto.randomUUID(),replaceSimilar:true,questions:[q]};
  const result=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(result.response.status,201,JSON.stringify(result.data));
  assert.equal(result.data.pendingReviewCount,1);assert.equal(result.data.addedCount,0);
  assert.equal(result.data.replacedCount,0);
  const id=`community-${result.data.id}-1`,path='/api/manage/questions/'+id;
  const published=(await call(env,'/api/questions?course=os')).data.questions.find(row=>row.question.id===id).question;
  assert.equal(published.submissionReview.status,'pending');assert.ok(published.submissionReview.references.includes('basics-1'));
  assert.equal((await call(env,'/api/community/builtin-questions/os/basics-1')).data.item.question.answer,original.question.answer);
  assert.deepEqual((await call(env,'/api/submissions',{method:'POST',body})).data,result.data);
  const duplicate=await call(env,'/api/submissions',{method:'POST',body:{...body,clientRequestId:crypto.randomUUID()}});
  assert.equal(duplicate.data.status,'duplicates_only',JSON.stringify(duplicate.data));
  const pending=(await call(env,'/api/manage/library?course=os&state=pending',{reviewer:true})).data;
  assert.equal(pending.counts.pending,1);assert.equal(pending.items[0].id,id);
  const resolve={action:'resolveReview',revision:1,note:'核對後保留'};
  assert.equal((await call(env,path,{method:'POST',body:resolve})).response.status,401);
  assert.equal((await call(env,'/api/community/questions/'+id,{method:'POST',body:resolve})).response.status,400);
  const kept=await call(env,path,{method:'POST',reviewer:true,body:resolve});
  assert.equal(kept.response.status,200,JSON.stringify(kept.data));assert.equal(kept.data.item.question.submissionReview.status,'resolved');
  for(const key of ['stem','type','options','answer','explanation','images'])assert.deepEqual(kept.data.item.question[key],published[key],key+' must be preserved when clearing review');
  assert.equal((await call(env,'/api/manage/library?course=os&state=pending',{reviewer:true})).data.total,0);
  assert.equal((await call(env,path+'/history',{reviewer:true})).data.items[0].action,'resolveReview');
});

test('L9 imports publish different option sets as separate questions and skip reordered duplicates',async()=>{
  const env=await setup();
  const base={...payload().questions[0],stem:'線性探測：以下哪些雜湊表內容正確？',type:'多選題'};
  const first={...base,options:['A[9] = 10','A[8] = 59','A[4] = 15','A[6] = 28'],answer:'B、D'};
  const second={...base,options:['A[8] = 59','A[0] = 22','A[6] = 28','A[3] = 4'],answer:'A、B、C'};
  const body={...payload(),course:'algorithms',unit:'L9',questions:[first,second]};
  const sent=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(sent.response.status,201,JSON.stringify(sent.data));
  assert.equal(sent.data.addedCount,2);
  assert.equal(sent.data.pendingReviewCount,0);
  const data=env.sql.prepare('SELECT data FROM public_questions ORDER BY id').all().map(row=>JSON.parse(row.data));
  assert.deepEqual(data.map(q=>q.a),['B、D','A、B、C']);
  assert.ok(data.every(q=>!q.submissionReview));
  const reordered={...first,options:[...first.options].reverse(),answer:'A、C'};
  const repeat=await call(env,'/api/submissions',{method:'POST',body:{...body,questions:[reordered]}});
  assert.equal(repeat.data.status,'duplicates_only',JSON.stringify(repeat.data));
  const conflict=await call(env,'/api/submissions',{method:'POST',body:{...body,questions:[{...first,answer:'A、B'}]}});
  assert.equal(conflict.data.pendingReviewCount,1);
  assert.match(conflict.data.pendingReviews[0].reason,/答案不同/);
});

test('L9 fill questions asking for different array indices publish separately',async()=>{
  const env=await setup();
  const q={...payload().questions[0],stem:'雜湊表插入完成後，A[1] = ____________，A[6] = ____________',type:'填空題',options:[],answer:'59/17'};
  const alternate={...q,stem:'雜湊表插入完成後，A[3] = ____________，A[7] = ____________',answer:'14/88'};
  const batch={...payload(),course:'algorithms',unit:'L9'};
  for(const questions of [[q],[alternate]]){
    const sent=await call(env,'/api/submissions',{method:'POST',body:{...batch,questions}});
    assert.equal(sent.response.status,201,JSON.stringify(sent.data));
    assert.equal(sent.data.addedCount,1);
    assert.equal(sent.data.pendingReviewCount,0);
  }
});

test('conflicting answers for the same question within a submission both remain pending',async()=>{
  const env=await setup(),q=payload().questions[0];
  const body={...payload(),questions:[q,{...q,answer:'B'}]};
  const sent=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(sent.response.status,201,JSON.stringify(sent.data));assert.equal(sent.data.pendingReviewCount,2);
  assert.deepEqual(sent.data.pendingReviews.map(item=>item.index),[1,2]);
  assert.equal(env.sql.prepare('SELECT count(*) n FROM public_questions').get().n,2);
  const first=JSON.parse(env.sql.prepare('SELECT data FROM public_questions WHERE id=?').get(`community-${sent.data.id}-1`).data);
  assert.ok(first.submissionReview.references.includes(`community-${sent.data.id}-2`));
  const again=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(again.data.status,'duplicates_only',JSON.stringify(again.data));assert.equal(again.data.skippedCount,2);
});

test('concurrent publication of the same pending version retries as a duplicate without orphan submissions',async()=>{
  const env=await setup();
  const original=(await call(env,'/api/community/builtin-questions/os/basics-1')).data.item.question;
  const body={...payload(),clientRequestId:crypto.randomUUID(),questions:[{...original,answer:'B'}]};
  const prepare=env.DB.prepare.bind(env.DB),batch=env.DB.batch.bind(env.DB);let raced=false;
  env.DB.prepare=sql=>Object.assign(prepare(sql),{testSQL:sql});
  env.DB.batch=async statements=>{
    if(!raced&&statements.some(s=>s.testSQL?.startsWith('INSERT INTO submissions '))){raced=true;const competitor=await call(env,'/api/submissions',{method:'POST',body:{...body,clientRequestId:crypto.randomUUID()}});assert.equal(competitor.response.status,201);}
    return batch(statements);
  };
  const result=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(result.response.status,200,JSON.stringify(result.data));assert.equal(result.data.status,'duplicates_only');assert.equal(raced,true);
  assert.equal(env.sql.prepare('SELECT count(*) n FROM public_questions').get().n,1);
  assert.equal(env.sql.prepare('SELECT count(*) n FROM submissions WHERE id=?').get(body.clientRequestId).n,0);
});

test('merge of a pending version archives only that version and remains recoverable with full history',async()=>{
  const env=await setup();
  const original=(await call(env,'/api/community/builtin-questions/os/basics-1')).data.item.question;
  const sent=await call(env,'/api/submissions',{method:'POST',body:{...payload(),questions:[{...original,answer:'B'}]}});
  const id=`community-${sent.data.id}-1`,path='/api/manage/questions/'+id;
  const invalid=await call(env,path,{method:'POST',reviewer:true,body:{action:'mergeReview',revision:1,targetId:'basics-2',note:'錯誤目標'}});
  assert.equal(invalid.response.status,400);
  const merged=await call(env,path,{method:'POST',reviewer:true,body:{action:'mergeReview',revision:1,targetId:'basics-1',note:'合併到既有題目'}});
  assert.equal(merged.response.status,200,JSON.stringify(merged.data));assert.equal(merged.data.item.published,false);
  const publicData=(await call(env,'/api/questions?course=os')).data;
  assert.ok(!publicData.questions.some(row=>row.question.id===id));assert.ok(publicData.aliases.some(row=>row.id===id&&row.target==='basics-1'));
  const recovered=await call(env,path,{method:'POST',reviewer:true,body:{action:'restore',revision:2,note:'還原誤合併'}});
  assert.equal(recovered.response.status,200,JSON.stringify(recovered.data));assert.equal(recovered.data.item.question.submissionReview.status,'pending');
  assert.equal((await call(env,path+'/history',{reviewer:true})).data.items.length,2);
});

test('owner removal of built-in questions preserves history and supports recovery',async()=>{
  const env=await setup(),path='/api/manage/builtin-questions/os/basics-1';
  const original=(await call(env,'/api/community/builtin-questions/os/basics-1')).data.item;
  const body={action:'delete',revision:original.revision,sourceHash:original.sourceHash,note:'站主批次移除題目（可還原）'};
  assert.equal((await call(env,path,{method:'POST',body})).response.status,401);
  const removed=await call(env,path,{method:'POST',reviewer:true,body});
  assert.equal(removed.response.status,200,JSON.stringify(removed.data));
  assert.equal(removed.data.item.deleted,true);
  const list=(await call(env,'/api/manage/library?course=os&state=deleted',{reviewer:true})).data;
  assert.ok(list.items.some(row=>row.id==='basics-1'));
  const history=(await call(env,path+'/history',{reviewer:true})).data.items;
  assert.equal(history[0].action,'delete');assert.deepEqual(history[0].before,history[0].after);
  const restored=await call(env,path,{method:'POST',reviewer:true,body:{...body,revision:removed.data.item.revision,action:'rollback',note:'還原誤刪'}});
  assert.equal(restored.response.status,200,JSON.stringify(restored.data));assert.equal(restored.data.item.deleted,false);
  assert.deepEqual(restored.data.item.question,original.question);
});

for (const mode of [{},{confirmSimilar:true},{replaceSimilar:true}]) test(`SJF grouped import keeps the original and adds a flagged version (${JSON.stringify(mode)})`, async()=>{
  const env=await setup(),path='/api/community/builtin-questions/os/os6-032';
  const before=(await call(env,path)).data.item;
  const question={category:'CPU 排程',type:'多選題',stem:'短工作優先（SJF）排程的優點包含哪些？',options:['易於實現','適合即時系統','給定程序集的最小平均等待時間','可以預測下一個 CPU burst 的長度'],answer:'C',explanation:'',images:[]};
  const body={...payload(),unit:'scheduling',clientRequestId:crypto.randomUUID(),...mode,questions:[question]};
  const sent=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(sent.response.status,201,JSON.stringify(sent.data));assert.equal(sent.data.pendingReviewCount,1);assert.equal(sent.data.replacedCount,0);
  assert.deepEqual((await call(env,path)).data.item,before);
  assert.equal(env.sql.prepare('SELECT count(*) n FROM public_questions').get().n,1);
  assert.deepEqual((await call(env,'/api/submissions',{method:'POST',body})).data,sent.data);
  const retry=await call(env,'/api/submissions',{method:'POST',body:{...body,clientRequestId:crypto.randomUUID()}});
  assert.equal(retry.data.status,'duplicates_only',JSON.stringify(retry.data));assert.equal(retry.data.skippedCount,1);
});

test("same-stem answer conflicts are published as pending even without similar confirmation",async()=>{
  const env=await setup();
  const body={...payload(),unit:'process',questions:[{category:'匯入',type:'填空題',stem:'A ____________ is defined as an endpoint for communication, a combination of an IP address and a port.(Please answer in lowercase English)',options:[],answer:'pipe',images:[],explanation:''}]};
  const result=await call(env,'/api/submissions',{method:'POST',body});
  assert.equal(result.response.status,201,JSON.stringify(result.data));assert.equal(result.data.pendingReviewCount,1);assert.match(result.data.pendingReviews[0].reason,/答案不同/);
});

test("known formatting cleanup retains original text and semantic parenthetical conditions", async () => {
  const stem="Beast 15. A ____________ is defined as an endpoint for communication, a combination of an IP address and a port.(Please answer in lowercase English)";
  const original=normalizeBatch({...payload(),questions:[{category:"匯入",type:"填空題",stem,options:[],answer:"socket",images:[],explanation:""}]}).questions[0];
  assert.match(original.stem,/____________/);
  assert.match(original.stem,/Please answer in lowercase English/);
  assert.equal(questionKey("os","process",original),questionKey("os","process",{...original,stem:"A [__1__] is defined as an endpoint for communication, a combination of an IP address and a port."}));
  assert.notEqual(questionKey("os","process",original),questionKey("os","process",{...original,stem:original.stem+" (Ignore network sockets)"}));
  assert.throws(()=>normalizeBatch({...payload(),questions:[original,{...original,answer:"pipe"}]}),/答案或題型不同/);
});


test("a multiple-choice question may legitimately have one selected answer",async()=>{
 const env=await setup();const body=payload();body.questions[0].type='多選題';
 const first=await call(env,'/api/submissions',{method:'POST',body});assert.equal(first.response.status,201,JSON.stringify(first.data));
 const again=await call(env,'/api/submissions',{method:'POST',body});assert.equal(again.data.status,'duplicates_only',JSON.stringify(again.data));
});


test("same-batch reordered options retain the answer by content",()=>{
 const body=payload();const first={...body.questions[0],options:['A. Alpha','B. Beta'],answer:'A'};
 const second={...first,options:['A. Beta','B. Alpha'],answer:'B'};
 assert.equal(normalizeBatch({...body,questions:[first,second]}).questions.length,1);
 assert.throws(()=>normalizeBatch({...body,questions:[first,{...second,answer:'A'}]}),/答案或題型不同/);
});


test("reported queue deletion permits replacement and conflict indices retain original input positions",async()=>{
 const env=await setup();
 const route='/api/community/builtin-questions/os/process-19';
 const row=(await call(env,route)).data.item;
 const deleted=await approveRemoval(env,route,{revision:row.revision,sourceHash:row.sourceHash,note:'原題誤判為填空'});
 assert.equal(deleted.response.status,200,JSON.stringify(deleted.data));
 const queue={category:'程序與 IPC',type:'多選題',stem:'以下哪些是作業系統中的佇列？',options:['作業佇列','交換佇列','就緒佇列','設備佇列'],answer:'A、C、D',images:[]};
 const parent={category:'程序與 IPC',type:'多選題',stem:'以下哪些原因可能導致父程序終止子程序？',options:['分配給子程序的任務不再需要','子程序陷入無限迴圈','父程序正在退出，且作業系統不允許子程序繼續','子程序超出分配的資源'],answer:'A、C、D',images:[]};
 const wrong={...parent,answer:'A、B、C、D'};
 const conflict=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'process',questions:[parent,wrong]}});
 assert.equal(conflict.response.status,201,JSON.stringify(conflict.data));assert.equal(conflict.data.pendingReviewCount,1);assert.equal(conflict.data.pendingReviews[0].index,2);
 const socket={category:'程序與 IPC',type:'填空題',stem:'A ____________ is defined as an endpoint for communication, a combination of an IP address and a port.(Please answer in lowercase English)',options:[],answer:'socket',images:[]};
 const batch=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'process',questions:[socket,wrong]}});
 assert.equal(batch.response.status,200,JSON.stringify(batch.data));assert.equal(batch.data.status,'duplicates_only');assert.equal(batch.data.skippedCount,2);
 const imported=await call(env,'/api/submissions',{method:'POST',body:{...payload(),unit:'process',questions:[parent,queue]}});
 assert.equal(imported.response.status,201,JSON.stringify(imported.data));assert.equal(imported.data.acceptedCount,1);assert.equal(imported.data.skippedCount,1);
});


test("one shared IP can repeatedly edit community questions beyond the old hourly quota",async()=>{
 const env=await setup(), original=payload();
 const sent=await call(env,"/api/submissions",{method:"POST",body:original});
 assert.equal(sent.response.status,201);
 const id=`community-${sent.data.id}-1`, path=`/api/community/questions/${id}`;
 for(let i=0;i<25;i++){
  const revised={...original,questions:[{...original.questions[0],explanation:`第 ${i+1} 次修正解析。`}]};
  const saved=await call(env,path,{method:"POST",body:{action:"update",revision:i+1,payload:revised,note:"修正解析"}});
  assert.equal(saved.response.status,200,JSON.stringify(saved.data));
  assert.equal(saved.data.item.revision,i+2);
 }
 const deleted=await approveRemoval(env,path,{revision:26,note:"測試可還原刪題"});
 assert.equal(deleted.response.status,200,JSON.stringify(deleted.data));
 assert.equal(env.sql.prepare("SELECT count(*) AS n FROM question_history WHERE question_id=?").get(id).n,26);
 assert.equal(env.sql.prepare("SELECT count(*) AS n FROM rate_windows").get().n,0);
});

test('treasure is available between scheduling and synchronization and accepts public submissions managed by the owner',async()=>{
 const env=await setup(),catalog=await call(env,'/api/units?course=os'),ids=catalog.data.units.map(u=>u.id),i=ids.indexOf('treasure');assert.deepEqual(ids.slice(i-1,i+2),['scheduling','treasure','synchronization']);assert.equal(catalog.data.units[i].title,'挖寶單元');
 const body={...payload(),unit:'treasure'};body.questions[0].stem='合成挖寶投稿測試：資源應如何處理？';
 const posted=await call(env,'/api/submissions',{method:'POST',body});assert.equal(posted.response.status,201,JSON.stringify(posted.data));
 const published=await call(env,'/api/questions?course=os');assert.ok(published.data.questions.some(q=>q.unit==='treasure'));
 const managed=await call(env,'/api/manage/library?course=os&unit=treasure',{reviewer:true});assert.equal(managed.response.status,200);assert.equal(managed.data.total,1);assert.equal(managed.data.items[0].unit,'treasure');
});


test('health endpoint is owner-only, reflects current edits and excludes removed questions',async()=>{
 const env=await setup(),path='/api/manage/health?course=os';
 assert.equal((await call(env,path)).response.status,401);
 assert.ok([401,403].includes((await call(env,path,{otherUser:true})).response.status));
 const before=await call(env,path,{reviewer:true});assert.equal(before.response.status,200,JSON.stringify(before.data));assert.equal(before.data.complete,true);
 const item=(await call(env,'/api/manage/library/item?source=builtin&course=os&id=basics-1',{reviewer:true})).data.item;
 const changed=await call(env,'/api/manage/builtin-questions/os/basics-1',{method:'POST',reviewer:true,body:{action:'update',revision:item.revision,sourceHash:item.sourceHash,note:'健檢測試',question:{...item.question,explanation:'最新健檢測試解析'}}});assert.equal(changed.response.status,200);
 const after=await call(env,path,{reviewer:true});assert.equal(after.data.items.find(r=>r.id==='basics-1').question.explanation,'最新健檢測試解析');assert.ok(after.data.items.find(r=>r.id==='basics-1').stemKeys.length);
 const removed=await call(env,'/api/manage/builtin-questions/os/basics-1',{method:'POST',reviewer:true,body:{action:'delete',revision:changed.data.item.revision,sourceHash:item.sourceHash,note:'移除健檢測試'}});assert.equal(removed.response.status,200,JSON.stringify(removed.data));
 const filtered=await call(env,path,{reviewer:true});assert.ok(!filtered.data.items.some(r=>r.id==='basics-1'));
 assert.equal((await call(env,'/api/manage/health?course=invalid',{reviewer:true})).response.status,400);
});

test('unit settings are owner-only, revision-protected, audited, and synchronized to public metadata without rewriting questions',async()=>{
 const env=await setup();
 assert.equal((await call(env,'/api/manage/units?course=os')).response.status,401);
 const before=await call(env,'/api/questions?course=os');
 const base=await call(env,'/api/manage/units?course=os',{reviewer:true});assert.equal(base.response.status,200);
 const units=base.data.units.map(({id,title})=>({id,title}));const index=units.findIndex(u=>u.id==='basics');units[index].title='基礎新名稱';
 const scheduling=units.splice(units.findIndex(u=>u.id==='scheduling'),1)[0];units.unshift(scheduling);
 const bad=await call(env,'/api/manage/units?course=os',{method:'POST',body:{revision:base.data.revision,units}});assert.equal(bad.response.status,401);
 const saved=await call(env,'/api/manage/units?course=os',{reviewer:true,method:'POST',body:{revision:base.data.revision,units}});
 assert.equal(saved.response.status,200,JSON.stringify(saved.data));assert.equal(saved.data.revision,1);assert.equal(saved.data.units[0].id,'scheduling');
 const stale=await call(env,'/api/manage/units?course=os',{reviewer:true,method:'POST',body:{revision:0,units}});assert.equal(stale.response.status,409);
 const catalog=await call(env,'/api/units?course=os');assert.equal(catalog.data.units.find(u=>u.id==='basics').label,'L2 · 基礎新名稱');
 const after=await call(env,'/api/questions?course=os');assert.notEqual(after.response.headers.get('etag'),before.response.headers.get('etag'));assert.deepEqual(after.data.questions,before.data.questions);assert.deepEqual(after.data.overrides,before.data.overrides);assert.equal(after.data.units[0].id,'scheduling');
 const listing=await call(env,'/api/manage/library?course=os&unit=basics',{reviewer:true});assert(listing.data.items.every(item=>item.unitLabel==='L2 · 基礎新名稱'));
 const invalid=await call(env,'/api/manage/units?course=os',{reviewer:true,method:'POST',body:{revision:1,units:units.slice(1)}});assert.equal(invalid.response.status,400);
 const backup=await call(env,'/api/manage/export',{reviewer:true});assert.equal(backup.data.unitSettings.length,1);assert.equal(backup.data.unitSettingsHistory.length,1);
 assert.equal(env.sql.prepare('SELECT count(*) AS n FROM builtin_question_edits').get().n,0);
});

for(const course of ['os','algorithms'])test(course+' unit English metadata persists, preserves omitted values, allows clearing and rejects invalid names',async()=>{
 const env=await setup(),path='/api/manage/units?course='+course;
 let current=(await call(env,path,{reviewer:true})).data;
 const id=current.units[0].id;
 const post=async(en,omit=false)=>{
  const units=current.units.map(u=>({id:u.id,title:u.title,...(u.id===id&&!omit?{en}: {})}));
  return call(env,path,{reviewer:true,method:'POST',body:{revision:current.revision,units}});
 };
 let saved=await post('CUSTOM ENGLISH');assert.equal(saved.response.status,200);current=saved.data;
 assert.equal(current.units.find(u=>u.id===id).en,'CUSTOM ENGLISH');
 const published=(await call(env,'/api/questions?course='+course)).data;assert.equal(published.units.find(u=>u.id===id).en,'CUSTOM ENGLISH');
 saved=await post(undefined,true);assert.equal(saved.response.status,200);current=saved.data;assert.equal(current.units.find(u=>u.id===id).en,'CUSTOM ENGLISH');
 for(const invalid of ['x'.repeat(101),'first\nsecond',null])assert.equal((await post(invalid)).response.status,400);
 saved=await post('');assert.equal(saved.response.status,200);assert.equal(saved.data.units.find(u=>u.id===id).en,'');
});

test('owner can move a community question between existing units while preserving the original history and public-edit boundary',async()=>{
 const env=await setup(),p=payload();const posted=await call(env,'/api/submissions',{method:'POST',body:p});assert.equal(posted.response.status,201);
 const row=(await call(env,'/api/questions?course=os')).data.questions[0],id=row.question.id;
 const detail=await call(env,'/api/manage/library/item?course=os&source=community&id='+id,{reviewer:true});
 const moved=await call(env,'/api/manage/questions/'+id,{reviewer:true,method:'POST',body:{action:'update',revision:detail.data.item.revision,payload:{...p,unit:'scheduling',questions:[row.question]},note:'調整所屬單元'}});
 assert.equal(moved.response.status,200,JSON.stringify(moved.data));
 const after=(await call(env,'/api/questions?course=os')).data.questions.find(r=>r.question.id===id);
 assert.equal(after.unit,'scheduling');assert.equal(after.question.answer,row.question.answer);
 const history=await call(env,'/api/manage/questions/'+id+'/history',{reviewer:true});assert.equal(history.data.items[0].unit,'basics');
});

test('owner can create an empty unit without deleting or renumbering existing units; public catalogs expose it before questions are submitted',async()=>{
 const env=await setup(),base=await call(env,'/api/manage/units?course=os',{reviewer:true});
 const units=base.data.units.map(({id,title})=>({id,title}));units.push({id:'L10',title:'虛擬記憶體'});
 const saved=await call(env,'/api/manage/units?course=os',{reviewer:true,method:'POST',body:{revision:base.data.revision,units}});
 assert.equal(saved.response.status,200,JSON.stringify(saved.data));assert.equal(saved.data.units.at(-1).id,'L10');
 const publicUnits=await call(env,'/api/units?course=os');assert.equal(publicUnits.data.units.find(u=>u.id==='L10').title,'虛擬記憶體');
 const publicQuestions=await call(env,'/api/questions?course=os');assert(publicQuestions.data.units.some(u=>u.id==='L10'));assert.equal(publicQuestions.data.questions.length,0);
 const alias=[...units,{id:'L2',title:'重複基礎'}];assert.equal((await call(env,'/api/manage/units?course=os',{reviewer:true,method:'POST',body:{revision:1,units:alias}})).response.status,400);
 const renamed=units.map((u,i)=>i===0?{id:'L11',title:u.title}:u);assert.equal((await call(env,'/api/manage/units?course=os',{reviewer:true,method:'POST',body:{revision:1,units:renamed}})).response.status,400);
 assert.equal((await call(env,'/api/manage/units?course=os',{reviewer:true})).data.revision,1);
});

test('system status is owner-only and exposes version fingerprints without secrets',async()=>{
 const env=await setup();
 const anonymous=await call(env,'/api/manage/system');assert.equal(anonymous.response.status,401);
 const result=await call(env,'/api/manage/system',{reviewer:true});
 assert.equal(result.response.status,200);assert.match(result.data.build.sourceHash,/^[0-9a-f]{64}$/);assert.equal(typeof result.data.build.version,'string');assert(result.data.snapshots.os.generatedAt);
 assert(!JSON.stringify(result.data).includes(env.RATE_HASH_KEY));assert(!JSON.stringify(result.data).includes(env.REVIEWER_EMAIL));
});
import vm from 'node:vm';
const securitySource=await readFile(new URL('../worker/admin-security.js',import.meta.url),'utf8');
const securityTest=vm.runInNewContext(securitySource+';({securityTotp,securityCounter,securityBase32})',{crypto,TextEncoder,Uint8Array,DataView,Date,WeakSet,BigInt,sameSecret:(a,b)=>a===b});
function securityDecode(s){let bits=0,value=0,out=[];for(const c of s){value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;if(bits>=8){bits-=8;out.push((value>>>bits)&255);}}return Uint8Array.from(out);}
const adminPassword='test-admin-password-123';
async function enrollSecurity(env){
 const start=await call(env,'/api/manage/security/enroll',{reviewer:true,method:'POST',body:{password:adminPassword}});assert.equal(start.response.status,200,JSON.stringify(start.data));
 const secret=securityDecode(start.data.secret),counter=Math.floor(Date.now()/30000),code=await securityTest.securityTotp(secret,counter);
 const confirmed=await call(env,'/api/manage/security/confirm',{reviewer:true,method:'POST',body:{code}});assert.equal(confirmed.response.status,200,JSON.stringify(confirmed.data));
 return {secret,code,counter,codes:confirmed.data.recoveryCodes,cookie:confirmed.response.headers.get('set-cookie').split(';')[0]};
}
test('RFC 6238 SHA-1 vectors match and window validation rejects malformed and expired codes',async()=>{
 const secret=new TextEncoder().encode('12345678901234567890');
 for(const [time,expected] of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']])assert.equal(await securityTest.securityTotp(secret,Math.floor(time/30),8),expected);
 assert.equal(await securityTest.securityCounter(secret,'abc123',59000),null);
 assert.equal(await securityTest.securityCounter(secret,await securityTest.securityTotp(secret,1),300000),null);
});
test('security settings require authenticated same-origin access and enrollment confirmation; secrets stay encrypted',async()=>{
 const env=await setup();
 assert.equal((await call(env,'/api/manage/security')).response.status,401);
 assert.equal((await call(env,'/api/manage/security/enroll',{reviewer:true,method:'POST',siteOrigin:'https://evil.test',body:{password:adminPassword}})).response.status,403);
 assert.equal((await call(env,'/api/manage/security/enroll',{reviewer:true,method:'POST',body:{password:'wrong'}})).response.status,401);
 const start=await call(env,'/api/manage/security/enroll',{reviewer:true,method:'POST',body:{password:adminPassword}});assert.equal(start.response.status,200);
 const pending=env.sql.prepare('SELECT * FROM admin_security').get();assert(!pending.pending_secret.includes(start.data.secret));assert.equal(pending.enabled,0);
 env.sql.prepare('UPDATE admin_security SET pending_at=1').run();
 const expired=await call(env,'/api/manage/security/confirm',{reviewer:true,method:'POST',body:{code:'123456'}});assert.equal(expired.response.status,409);
 assert.equal((await call(env,'/api/manage/security',{reviewer:true})).data.enabled,false);
});
test('enabling TOTP revokes older sessions; passwords alone and replayed OTP/recovery codes cannot log in',async()=>{
 const env=await setup(),e=await enrollSecurity(env);
 assert.equal((await call(env,'/api/manage/security',{reviewer:true})).response.status,401);
 const login=code=>call(env,'/api/login',{method:'POST',ip:'second-factor-login',body:{username:'reviewer',password:adminPassword,code}});
 assert.equal((await login('')).response.status,401);
 assert.equal((await login(e.code)).response.status,401);
 const future=await securityTest.securityTotp(e.secret,e.counter+1);
 const correct=await login(future);assert.equal(correct.response.status,200);
 assert.equal((await login(future)).response.status,401);
 const recovered=await login(e.codes[0]);assert.equal(recovered.response.status,200);
 assert.equal((await login(e.codes[0])).response.status,401);
 const status=await call(env,'/api/manage/security',{cookie:e.cookie});assert.equal(status.data.recoveryRemaining,7);assert(!JSON.stringify(status.data).includes(e.codes[1]));
});
test('logout invalidates a copied session token and revoke-all keeps only the freshly issued session',async()=>{
 const env=await setup(),old=env.testCookie;
 const revoke=await call(env,'/api/manage/security/revoke',{cookie:old,method:'POST',body:{password:adminPassword}});assert.equal(revoke.response.status,200);
 const fresh=revoke.response.headers.get('set-cookie').split(';')[0];assert.equal((await call(env,'/api/manage/security',{cookie:old})).response.status,401);assert.equal((await call(env,'/api/manage/security',{cookie:fresh})).response.status,200);
 assert.equal((await call(env,'/api/logout',{cookie:fresh,method:'POST'})).response.status,200);assert.equal((await call(env,'/api/manage/security',{cookie:fresh})).response.status,401);
});
test('disabling TOTP requires password plus a fresh second factor and consumes all old sessions',async()=>{
 const env=await setup(),e=await enrollSecurity(env);
 const disable=body=>call(env,'/api/manage/security/disable',{cookie:e.cookie,method:'POST',ip:'disable-proof',body});
 assert.equal((await disable({password:adminPassword})).response.status,401);
 const result=await disable({password:adminPassword,code:e.codes[0]});assert.equal(result.response.status,200);
 assert.equal((await call(env,'/api/manage/security',{cookie:e.cookie})).response.status,401);
 const fresh=result.response.headers.get('set-cookie').split(';')[0],status=await call(env,'/api/manage/security',{cookie:fresh});assert.equal(status.data.enabled,false);assert.equal(status.data.recoveryRemaining,0);
});
test('all responses restrict script execution, framing, sensitive permissions and insecure transport',async()=>{
 const env=await setup();
 for(const path of ['/review','/submit','/api/manage/export','/does-not-exist']){
 const {response}=await call(env,path);assert.match(response.headers.get('content-security-policy'),/script-src 'self';/);assert(!response.headers.get('content-security-policy').includes("'unsafe-eval'"));assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(response.headers.get('strict-transport-security'),/max-age=31536000/);assert.match(response.headers.get('permissions-policy'),/camera=\(\)/);
 }
});
test('simultaneous use of one recovery code succeeds only once, and a password hash alone cannot sign a valid session',async()=>{
 const env=await setup(),e=await enrollSecurity(env);
 const body={username:'reviewer',password:adminPassword,code:e.codes[0]};
 const attempts=await Promise.all([call(env,'/api/login',{method:'POST',ip:'recovery-a',body}),call(env,'/api/login',{method:'POST',ip:'recovery-b',body})]);assert.deepEqual(attempts.map(r=>r.response.status).sort(),[200,401]);
 const token=e.cookie.split('=')[1],payload=token.split('.')[0],account=env.sql.prepare('SELECT password_hash FROM admin_accounts').get();
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(account.password_hash.match(/../g),v=>parseInt(v,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload))).toString('base64url');
 assert.equal((await call(env,'/api/manage/security',{cookie:'__Host-course-admin='+payload+'.'+signature})).response.status,401);
});

const moderationPath = '/api/manage/edit-moderation';
async function approveRemoval(env, path, body) {
  const direct = await call(env,path,{method:'POST',body:{...body,action:'delete'}});
  assert.equal(direct.response.status,403);
  const queued = await call(env,path,{method:'POST',body:{...body,action:'request-delete'}});
  assert.equal(queued.response.status,202,JSON.stringify(queued.data));
  const stillPublic = await call(env,path);
  assert.equal(stillPublic.data.item.revision,body.revision);
  const panel = await call(env,moderationPath,{reviewer:true});
  const proposal = panel.data.pending.find(row=>path.endsWith('/'+row.question_id) && row.action==='request-delete');
  assert.ok(proposal);
  return call(env,moderationPath,{reviewer:true,method:'POST',body:{action:'approve',id:proposal.id}});
}

test('the explicit review mode checks ownership and queued revisions',async()=>{
  const env=await setup({ editMode: "review" }), path='/api/community/builtin-questions/os/basics-1';
  const read=()=>call(env,path);
  const manage=(body)=>call(env,moderationPath,{reviewer:true,...(body?{method:'POST',body}:{})});
  const initial=(await read()).data.item;
  const body={action:'update',revision:initial.revision,sourceHash:initial.sourceHash,browserId:crypto.randomUUID(),
    question:{...initial.question,explanation:'待審解析'}};
  assert.equal((await call(env,moderationPath)).response.status,401);
  assert.equal((await call(env,moderationPath,{method:'POST',body:{action:'policy',mode:'review'}})).response.status,401);
  assert.equal((await read()).data.editPolicy,'review');
  assert.equal((await manage()).data.mode,'review');
  const proposed=await call(env,path,{method:'POST',body,ip:'192.0.2.17'});
  assert.equal(proposed.response.status,202);
  assert.deepEqual(proposed.data,{queued:true});
  assert.equal((await read()).data.item.question.explanation,initial.question.explanation);
  const [proposal]=(await manage()).data.pending;
  assert.equal(proposal.ip,'192.0.2.17');
  assert.ok(proposal.browser && proposal.browser!==body.browserId);
  const second=await call(env,path,{method:'POST',body:{...body,question:{...body.question,explanation:'另一份待審解析'}}});
  assert.equal(second.response.status,202);
  assert.equal((await manage({action:'policy',mode:'paused'})).response.status,200);
  assert.equal((await call(env,path,{method:'POST',body})).response.status,403);
  assert.equal((await manage({action:'approve',id:proposal.id})).response.status,200);
  assert.equal((await read()).data.item.question.explanation,'待審解析');
  const {audit,pending}=(await manage()).data;
  assert.equal(audit[0].ip,proposal.ip);
  assert.equal(audit[0].browser,proposal.browser);
  assert.equal((await manage({action:'approve',id:pending[0].id})).response.status,409);
  assert.equal((await manage({action:'reject',id:pending[0].id})).response.status,200);
  env.sql.prepare('UPDATE edit_audit SET source_at=0').run();
  await worker.scheduled(null,env);
  assert.equal((await manage()).data.audit[0].ip,null);
  assert.equal((await manage()).data.audit[0].browser,null);
});

test('anonymous edits publish by default and only the owner can undo the audited current version', async () => {
  const env = await setup({editMode: null});
  const builtinId = 'basics-1', builtinPath = '/api/community/builtin-questions/os/' + builtinId;
  const readAudit = async () => (await call(env, moderationPath, {reviewer:true})).data.audit;
  const undo = (id, reviewer=true) => call(env, moderationPath, {reviewer, method:'POST', body:{action:'rollback', id}});
  const initial = await call(env, builtinPath);
  assert.equal(initial.data.editPolicy, 'direct');
  const changeBuiltin = (item, explanation) => call(env, builtinPath, {
    method:'POST', body:{action:'update',revision:item.revision,sourceHash:item.sourceHash,question:{...item.question,explanation}},
  });
  const first = await changeBuiltin(initial.data.item, '第一筆公開修改');
  assert.equal(first.response.status, 200, JSON.stringify(first.data));
  const originalAudit = (await readAudit()).find(row => row.question_id === builtinId);
  assert.equal(originalAudit.can_rollback, 1);
  assert.equal((await undo(originalAudit.id, false)).response.status, 401);
  const second = await changeBuiltin(first.data.item, '第二筆公開修改');
  assert.equal(second.response.status, 200);
  assert.equal((await undo(originalAudit.id)).response.status, 409);
  const currentAudit = (await readAudit()).find(row => row.question_id === builtinId && row.can_rollback);
  assert.notEqual(currentAudit.id, originalAudit.id);
  const restored = await undo(currentAudit.id);
  assert.equal(restored.response.status, 200, JSON.stringify(restored.data));
  assert.equal(restored.data.item.question.explanation, '第一筆公開修改');
  assert.equal(restored.data.item.revision, second.data.item.revision + 1);
  assert.equal((await undo(currentAudit.id)).response.status, 409);

  const original = payload();
  const sent = await call(env,'/api/submissions',{method:'POST',body:original});
  assert.equal(sent.response.status,201);
  const communityId = 'community-' + sent.data.id + '-1';
  const path = '/api/community/questions/' + communityId;
  const edit = await call(env,path,{method:'POST',body:{action:'update',revision:1,
    payload:{...original,questions:[{...original.questions[0],explanation:'同學直接修改解析'}]}}});
  assert.equal(edit.response.status,200,JSON.stringify(edit.data));
  const communityAudit = (await readAudit()).find(row => row.question_id === communityId);
  assert.equal(communityAudit.can_rollback,1);
  const restoredCommunity = await undo(communityAudit.id);
  assert.equal(restoredCommunity.response.status,200,JSON.stringify(restoredCommunity.data));
  assert.equal((await call(env,path)).data.item.question.explanation,original.questions[0].explanation);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM question_history WHERE question_id=?').get(communityId).total,2);
});

test('Android models may come from explicit headers or legacy UA, while reduced placeholders and desktop hints are not hardware',async()=>{
 const env=await setup();env.LIBRARY_ASSETS={fetch:async()=>new Response('library',{headers:{'content-type':'text/html'}})};
 const cases=[
  {device:'Android 手機',expected:'SM-S9260',ua:'Mozilla/5.0 (Linux; Android 14; SM-S9260 Build/UP1A) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'},
  {device:'Android 手機',expected:'Pixel 8',ua:'Mozilla/5.0 (Linux; Android 14; en-US; Pixel 8 Build/AP1A) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'},
  {device:'Android 手機',expected:'',ua:'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36'},
  {device:'Windows',expected:'',ua:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36',model:'"SM-S9260"'},
  {device:'Android 手機',expected:'',ua:'Mozilla/5.0 (Linux; Android 10; unknown Build/test) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36'},
 ];
 for(const [index,c] of cases.entries()){
  const ip='192.0.2.'+(100+index),headers={'CF-Connecting-IP':ip,'user-agent':c.ua,...(c.model?{'sec-ch-ua-model':c.model}:{})};
  const response=await worker.fetch(new Request(origin+'/course-library/',{headers}),env);assert.equal(response.status,200);
  const visitors=(await call(env,'/api/manage/visitor-access',{reviewer:true})).data.visitors,row=visitors.find(v=>v.ip===ip);
  assert.equal(row.device,c.device);assert.equal(row.model,c.expected);
 }
});

test('the controlled library logs visits privately and enforces IP and browser blocks before fetching content', async()=>{
  const env=await setup();
  const reads=[];
  env.LIBRARY_ASSETS={fetch:async request=>{
    reads.push(new URL(request.url).pathname);
    const type=request.url.includes('.json')?'application/json':'text/html';
    return new Response('library asset',{headers:{'content-type':type,'cache-control':'public, max-age=60',etag:'"asset"'}});
  }};
  const browserIP='192.0.2.20';
  const panel='/api/manage/visitor-access';
  const manage=(body)=>call(env,panel,{reviewer:true,...(body?{method:'POST',body}:{})});
  assert.equal((await call(env,panel,{ip:browserIP})).response.status,401);
  assert.equal((await call(env,panel,{ip:browserIP,method:'POST',body:{action:'block',kind:'ip',target:browserIP,days:1}})).response.status,401);

  const home=(await call(env,'/course-library/',{ip:browserIP})).response;
  assert.equal(home.status,200);
  assert.equal(reads.at(-1),'/course-library/home.html');
  const visitorCookie=home.headers.get('set-cookie').split(';')[0];
  assert.match(home.headers.get('set-cookie'),/Secure; HttpOnly/);
  assert.equal(home.headers.get('cache-control'),'private, no-store');
  const first=(await manage()).data.visitors[0];
  assert.equal(first.ip,browserIP);
  assert.equal(first.last_path,'index.html');
  assert.ok(!visitorCookie.includes(first.browser));
  assert.equal(first.device,null);

  const visitWithDevice = headers => worker.fetch(new Request(origin + '/course-library/', {headers}), env);
  const androidHeaders = {
    cookie: visitorCookie,
    'CF-Connecting-IP': browserIP,
    'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36',
    'sec-ch-ua-platform': '"Android"',
    'sec-ch-ua-mobile': '?1',
  };
  const androidVisit = await visitWithDevice(androidHeaders);
  assert.equal(androidVisit.headers.get('accept-ch'),'Sec-CH-UA-Model');
  const withoutModel = (await manage()).data.visitors.find(row => row.browser === first.browser);
  assert.deepEqual([withoutModel.device,withoutModel.browser_name,withoutModel.model],['Android 手機','Chrome','']);
  await visitWithDevice({...androidHeaders,'sec-ch-ua-model':'"Pixel 9"'});
  await visitWithDevice(androidHeaders);
  const withModel = (await manage()).data.visitors.find(row => row.browser === first.browser);
  assert.deepEqual([withModel.device,withModel.browser_name,withModel.model],['Android 手機','Chrome','Pixel 9']);
  const iphoneIP = '192.0.2.22';
  const iphoneVisit = await visitWithDevice({
    'CF-Connecting-IP': iphoneIP,
    'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1',
  });
  assert.equal(iphoneVisit.headers.get('accept-ch'),null);
  const iphone = (await manage()).data.visitors.find(row => row.ip === iphoneIP);
  assert.deepEqual([iphone.device,iphone.browser_name,iphone.model],['iPhone','Safari','']);

  const block={action:'block',kind:'browser',target:first.browser,durationHours:1,note:' 短時間內大量連線 '};
  const beforeBlock=Date.now();
  const initialBlock=await manage(block);
  assert.equal(initialBlock.response.status,200);
  assert.ok(initialBlock.data.expires_at>=beforeBlock+3600000);
  assert.ok(initialBlock.data.expires_at<=Date.now()+3600000);
  const extension=await manage({action:'extend',kind:block.kind,target:block.target,durationHours:24});
  assert.equal(extension.response.status,200);
  assert.equal(extension.data.expires_at,initialBlock.data.expires_at+86400000);
  assert.deepEqual((await manage()).data.blocks,[{kind:'browser',target:first.browser,note:'短時間內大量連線',expires_at:extension.data.expires_at}]);
  assert.equal((await manage({...block,durationHours:2})).response.status,400);
  assert.equal((await manage({...block,note:'x'.repeat(201)})).response.status,400);
  const count=reads.length;
  for(const path of ['/course-library/','/course-library/os.html','/course-library/assets/batch-library.json','/api/questions?course=os','/api/community/builtin-questions/os/basics-1']){
    assert.equal((await call(env,path,{ip:'192.0.2.21',cookie:visitorCookie})).response.status,403,path);
  }
  assert.equal(reads.length,count);
  assert.equal((await call(env,'/course-library/os.html',{ip:browserIP})).response.status,200);
  assert.equal((await manage({...block,action:'unblock'})).response.status,200);
  assert.equal((await manage({...block,action:'extend'})).response.status,404);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM library_block_notes').get().total,0);
  assert.equal((await call(env,'/course-library/os.html',{ip:browserIP,cookie:visitorCookie})).response.status,200);

  const ipBlock={action:'block',kind:'ip',target:browserIP,days:1};
  assert.equal((await manage(ipBlock)).response.status,200);
  assert.equal((await call(env,'/course-library/',{ip:browserIP})).response.status,403);
  assert.equal((await call(env,'/course-library/',{ip:'192.0.2.21',cookie:visitorCookie})).response.status,200);
  env.sql.prepare('UPDATE library_blocks SET expires_at=0').run();
  assert.equal((await call(env,'/course-library/',{ip:browserIP})).response.status,200);
  assert.deepEqual((await manage()).data.blocks,[]);
  assert.equal((await call(env,'/course-library/home.html',{ip:browserIP})).response.status,404);
  assert.equal((await call(env,'/assets/batch-library.json',{ip:browserIP})).response.status,404);
  env.sql.prepare('UPDATE library_visitors SET last_at=0').run();
  await worker.scheduled(null,env);
  assert.deepEqual((await manage()).data.visitors,[]);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM library_visitor_devices').get().total,0);
});

test('visitor environment uses same-origin cookie identity, validates snapshots and restricts reading to owner', async()=>{
 const env=await setup();env.LIBRARY_ASSETS={fetch:async()=>new Response('library',{headers:{'content-type':'text/html'}})};
 const home=(await call(env,'/course-library/')).response;
 const cookie=home.headers.get('set-cookie').split(';')[0];
 const body={batteryLevel:81,charging:true,screenWidth:960,screenHeight:1707,pixelRatio:2,darkMode:true,browser:'forged',extra:'discard'};
 const post=options=>call(env,'/api/visitor-environment',{method:'POST',body,cookie,...options});
 assert.equal((await post({cookie:''})).response.status,403);
 assert.equal((await post({siteOrigin:'https://evil.example'})).response.status,403);
 assert.equal((await post()).response.status,200);
 assert.equal((await call(env,'/api/visitor-environment',{cookie})).response.status,405);
 assert.equal((await call(env,'/api/manage/visitor-access',{cookie})).response.status,401);
 let row=(await call(env,'/api/manage/visitor-access',{reviewer:true})).data.visitors[0];
 const snapshot=JSON.parse(row.environment);
 assert.equal(snapshot.batteryLevel,81);assert.equal(snapshot.charging,true);assert.equal(snapshot.darkMode,true);
 assert.equal(snapshot.browser,undefined);assert.equal(snapshot.extra,undefined);assert.ok(row.environment_at);
 const updated=row.environment_at;
 await post({body:{batteryLevel:20}});
 assert.equal(env.sql.prepare('SELECT updated_at FROM library_visitor_environment').get().updated_at,updated);
 env.sql.exec('UPDATE library_visitor_environment SET updated_at=0');
 await post({body:{batteryLevel:999,charging:'yes',screenWidth:-1,pixelRatio:Infinity,darkMode:'yes'}});
 row=env.sql.prepare('SELECT data FROM library_visitor_environment').get();
 assert.ok(Object.values(JSON.parse(row.data)).every(value=>value===null));
 env.sql.exec('UPDATE library_visitors SET last_at=0');
 await call(env,'/api/manage/visitor-access',{reviewer:true});
 assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM library_visitor_environment').get().total,0);
});

test('activity snapshots require same-origin visitor cookies, minimize content and stay owner-only',async()=>{
 const env=await setup();env.LIBRARY_ASSETS={fetch:async()=>new Response('library',{headers:{'content-type':'text/html'}})};
 const visit=(await call(env,'/course-library/')).response;
 const cookie=visit.headers.get('set-cookie').split(';')[0];
 const event=(extra={})=>({id:crypto.randomUUID(),kind:'edit',path:'/course-library/os.html',scope:'edit',field:'explanation',question:'q1',unit:'L2',value:'<img src=x>',seconds:0,loadMs:0,at:Date.now(),...extra});
 const post=(body,opts={})=>call(env,'/api/visitor-activity',{method:'POST',cookie,body,...opts});
 const row=event();
 assert.equal((await post({contentAllowed:true,events:[row]},{cookie:''})).response.status,403);
 assert.equal((await post({contentAllowed:true,events:[row]},{siteOrigin:'https://evil.example'})).response.status,403);
 assert.equal((await post({events:[row]})).response.status,200);
 let saved=env.sql.prepare('SELECT * FROM library_visitor_activity').get();assert.equal(saved.value,'');assert.equal(saved.content_allowed,0);
 assert.equal((await post({contentAllowed:true,events:[event(),event({kind:'paste',value:'clipboard secret'})]})).response.status,200);
 const data=env.sql.prepare('SELECT * FROM library_visitor_activity').all();assert.ok(data.some(r=>r.value==='<img src=x>'&&r.content_allowed===1));assert.equal(data.find(r=>r.kind==='paste').value,'');
 for(const extra of [{field:'password'},{path:'/review?password=secret'},{value:'x'.repeat(16001)},{at:0},{seconds:-1}])assert.equal((await post({contentAllowed:true,events:[event(extra)]})).response.status,400);
 const browser=saved.browser;
 assert.equal((await call(env,'/api/manage/visitor-activity',{method:'POST',body:{browser}})).response.status,401);
 const managed=await call(env,'/api/manage/visitor-activity',{method:'POST',reviewer:true,body:{browser}});assert.equal(managed.response.status,200);assert.equal(managed.data.events.length,3);
 assert.equal((await call(env,'/api/manage/visitor-activity',{method:'POST',reviewer:true,body:{browser,before:'bad'}})).response.status,400);
 env.sql.exec('UPDATE library_visitor_activity SET received_at=0');await call(env,'/api/manage/visitor-access',{reviewer:true});assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM library_visitor_activity').get().total,0);
});

test('page activity updates are idempotent, cannot overwrite another visitor, and paginate without repeats',async()=>{
 const env=await setup();env.LIBRARY_ASSETS={fetch:async()=>new Response('library',{headers:{'content-type':'text/html'}})};
 const cookie=(await call(env,'/course-library/')).response.headers.get('set-cookie').split(';')[0];
 const page={id:crypto.randomUUID(),kind:'page',path:'/course-library/os.html',scope:'page',field:'',question:'',unit:'',value:'',seconds:10,loadMs:200,at:Date.now()};
 const post=(events,using=cookie)=>call(env,'/api/visitor-activity',{method:'POST',cookie:using,body:{events}});
 await post([page]);await post([{...page,seconds:20}]);await post([{...page,seconds:5}]);
 let row=env.sql.prepare('SELECT * FROM library_visitor_activity').get();assert.equal(row.seconds,20);assert.equal(row.load_ms,200);
 const other=(await call(env,'/course-library/',{ip:'192.0.2.100'})).response.headers.get('set-cookie').split(';')[0];await post([{...page,seconds:100}],other);
 assert.equal(env.sql.prepare('SELECT seconds FROM library_visitor_activity WHERE id=?').get(page.id).seconds,20);
 for(let i=0;i<5;i++)await post(Array.from({length:8},()=>({...page,id:crypto.randomUUID()})));
 const query=before=>call(env,'/api/manage/visitor-activity',{method:'POST',reviewer:true,body:{browser:row.browser,...(before?{before}:{})}});
 const first=(await query()).data;assert.equal(first.events.length,30);assert.ok(first.nextCursor);
 const second=(await query(first.nextCursor)).data;assert.equal(second.events.length,11);assert.ok(second.events.every(r=>!first.events.some(a=>a.id===r.id)));
 assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM library_visitor_activity').get().total,41);
 const clone=env.sql.prepare('INSERT INTO library_visitor_activity SELECT ?,browser,kind,path,scope,field,question,unit,value,content_allowed,truncated,seconds,load_ms,event_at,received_at,part FROM library_visitor_activity WHERE id=?');
 for(let i=0;i<1001;i++)clone.run(crypto.randomUUID(),page.id);
 await post([{...page,id:crypto.randomUUID()}]);
 assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM library_visitor_activity WHERE browser=?').get(row.browser).total,1000);
 env.sql.prepare("INSERT INTO library_blocks (kind,target,created_at,expires_at) VALUES ('browser',?,?,?)").run(row.browser,Date.now(),Date.now()+60000);
 assert.equal((await post([{...page,id:crypto.randomUUID()}])).response.status,403);
});

test('submission and management documents establish visitor identity without collecting login credentials',async()=>{
 const env=await setup();env.LIBRARY_ASSETS={fetch:async()=>new Response('library',{headers:{'content-type':'text/html'}})};
 for(const path of ['/submit','/review.html']){
  const response=(await call(env,path)).response;assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/__Host-course-visitor=.*HttpOnly/);
  const body=await response.text();assert.match(body,/visitor-activity.mjs/);assert.match(body,/visitor-activity.css/);
 }
 assert.equal(env.sql.prepare('SELECT COUNT(*) AS total FROM library_visitor_activity').get().total,0);
});

test('visitor nicknames, retained search and block history stay scoped to the owner', async () => {
  const env=await setup();
  env.LIBRARY_ASSETS={fetch:async()=>new Response('library asset',{headers:{'content-type':'text/html'}})};
  const panel='/api/manage/visitor-access';
  const manage=body=>call(env,panel,{reviewer:true,...(body?{method:'POST',body}:{})});
  assert.equal((await manage()).response.status,200);
  const now=Date.now();
  const day=86400000;
  const oldBrowser='abcde123'.padEnd(64,'a');
  const expiredBrowser='abcde124'.padEnd(64,'a');
  const insert=env.sql.prepare('INSERT INTO library_visitors (browser,ip,last_path,last_at) VALUES (?,?,?,?)');
  insert.run(oldBrowser,'198.51.100.40','os.html',now-2*day);
  insert.run(oldBrowser,'198.51.100.41','batch.html',now-day);
  insert.run(expiredBrowser,'198.51.100.40','os.html',now-31*day);
  for(let i=1;i<=100;i++) insert.run(i.toString(16).padStart(64,'0'),'198.51.100.1','index.html',now-i*1000);
  env.sql.prepare('INSERT INTO library_visitor_devices VALUES (?,?,?,?)').run(oldBrowser,'Android 手機','Chrome','SM-S9260');

  for(const body of [{action:'nickname',target:oldBrowser,nickname:'我的手機'},{action:'search',query:'198.51.100.40'},{action:'history'}]){
    assert.equal((await call(env,panel,{method:'POST',body})).response.status,401);
  }
  assert.equal((await manage({action:'nickname',target:oldBrowser,nickname:' 我的手機 '})).response.status,200);
  assert.equal((await manage({action:'nickname',target:expiredBrowser,nickname:'不應儲存'})).response.status,404);
  assert.ok(!(await manage()).data.visitors.some(row=>row.browser===oldBrowser));
  for(const query of ['198.51.100.40','我的手機','ABCDe123','作業系統','Galaxy S24+']){
    const search=await manage({action:'search',query});
    assert.equal(search.response.status,200,JSON.stringify(search.data));
    assert.equal(search.data.visitors.length,2);
    assert.ok(search.data.visitors.every(row=>row.browser===oldBrowser&&row.nickname==='我的手機'));
  }
  assert.deepEqual((await manage({action:'search',query:'我的手機',period:1})).data.visitors,[]);
  const page1=(await manage({action:'search'})).data;
  const page2=(await manage({action:'search',offset:25})).data;
  assert.equal(page1.visitors.length,25);
  assert.equal(page1.hasMore,true);
  assert.ok(!page2.visitors.some(row=>page1.visitors.some(first=>first.browser===row.browser)));

  const block={action:'block',kind:'browser',target:oldBrowser,durationHours:1,note:'測試封鎖'};
  const initial=(await manage(block)).data.expires_at;
  assert.equal((await manage({...block,action:'extend'})).data.expires_at,initial+3600000);
  assert.equal((await manage({...block,action:'unblock'})).response.status,200);
  const history=(await manage({action:'history'})).data.events;
  assert.deepEqual(history.map(row=>row.action),['unblock','extend','block']);
  assert.ok(history.every(row=>row.nickname==='我的手機'&&row.note==='測試封鎖'));
  assert.ok(!(await manage()).data.blocks.length);
  assert.equal((await manage({action:'nickname',target:oldBrowser,nickname:''})).response.status,200);
  assert.equal((await manage({action:'search',query:'我的手機'})).data.visitors.length,0);

  await manage(block);
  env.sql.prepare('UPDATE library_blocks SET expires_at=? WHERE target=?').run(now-1000,oldBrowser);
  await worker.scheduled(null,env);
  await worker.scheduled(null,env);
  const expired=(await manage({action:'history'})).data.events.filter(row=>row.action==='expire');
  assert.equal(expired.length,1);
  assert.equal(expired[0].event_at,now-1000);
  env.sql.prepare('UPDATE library_block_history SET event_at=?').run(now-31*day);
  assert.deepEqual((await manage({action:'history'})).data.events,[]);
});

test('the Cloudflare library serves legacy builtin images locally and accepts their new URLs in edit requests', async () => {
  const cloudOrigin = 'https://course-library-protected.example';
  const built = await buildCloudflare(cloudOrigin, { protectedLibrary: true });
  const protectedWorker = (await import(pathToFileURL(built.entry))).default;
  const env = await setup({ editMode: "review" });
  env.PUBLIC_ORIGIN = cloudOrigin;
  env.LIBRARY_ASSETS = { fetch: async request => {
    const { pathname } = new URL(request.url);
    assert.equal(pathname, '/course-library/assets/questions/algorithms-l4/l4-047.png');
    const bytes = await readFile(new URL('../dist/cloudflare/library-assets' + pathname, import.meta.url));
    return new Response(bytes, { headers: { 'content-type': 'image/png' } });
  }};
  const route = cloudOrigin + '/api/community/builtin-questions/algorithms/L4-047';
  const read = await protectedWorker.fetch(new Request(route), env);
  assert.equal(read.status, 200);
  const { item, editPolicy } = await read.json();
  assert.equal(editPolicy, 'review');
  const image = cloudOrigin + '/course-library/assets/questions/algorithms-l4/l4-047.png';
  assert.equal(item.availableImages[0], image);
  const response = await protectedWorker.fetch(new Request(image), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.ok((await response.arrayBuffer()).byteLength > 0);
  const body = {
    action: 'update', revision: item.revision, sourceHash: item.sourceHash,
    question: { ...item.question, explanation: '新版圖址核對', images: [image] },
  };
  const edit = await protectedWorker.fetch(new Request(route, {
    method: 'POST', headers: { origin: cloudOrigin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), env);
  assert.equal(edit.status, 202, await edit.text());
});
