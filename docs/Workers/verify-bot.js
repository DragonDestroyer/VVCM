/**
 * Working on github pages now
 * VAULT verify-bot + ledger
 * Paste entire file into Cloudflare Worker verify-bot → Save and deploy
 *
 * KV AUTH keys:
 *   citizen:<username>     → profile + uuid + balance
 *   uuid:<uuid>            → username (reverse index)
 *   session:<token>        → { discordUsername, uuid, exp }
 *   tx:<uuid>              → JSON array of recent transactions (capped)
 *   challenge:*, code:*    → auth flow
 *
 * Compatibility date: 2024-09-23+
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return cors(env, new Response(null, { status: 204 }));
    }
    if (env.DISCORD_GUILD_ID) ctx.waitUntil(env.AUTH.put("config:guildId", String(env.DISCORD_GUILD_ID)));
    try {
      if (url.pathname === "/discord/interactions" && request.method === "POST") {
        return await handleDiscordInteraction(request, env, ctx);
      }
      if (url.pathname === "/discord/register-commands" && request.method === "POST") {
        const s = await sessionFromRequest(request, env);
        if (!s) return cors(env, json({ error: "Unauthorized" }, 401));
        const uname = String(s.session.discordUsername || "").toLowerCase();
        const list = (await env.AUTH.get("directory:admins", "json")) || [];
        const allowed = new Set((Array.isArray(list) ? list : []).map((a) => String(a.username || a).toLowerCase()).filter(Boolean));
        allowed.add("dragon_destroyer");
        allowed.add("apple");
        const citizen = await loadCitizen(env, uname);
        if (!allowed.has(uname) && citizen?.admin !== true) return cors(env, json({ error: "Forbidden" }, 403));
        return cors(env, await registerSlashCommands(env));
      }
      if (url.pathname === "/auth/lookup" && request.method === "POST") {
        return cors(env, await lookup(request, env));
      }
      if (url.pathname === "/auth/start-challenge" && request.method === "POST") {
        return cors(env, await startChallenge(request, env));
      }
      if (url.pathname === "/auth/challenge-status" && request.method === "GET") {
        return cors(env, await challengeStatus(url, env));
      }
      if (url.pathname === "/auth/test-status" && request.method === "GET") {
        return cors(env, await testLoginStatus(url, env));
      }
      if (url.pathname === "/auth/verify" && request.method === "POST") {
        return cors(env, await verify(request, env));
      }
      if (url.pathname === "/auth/logout" && request.method === "POST") {
        return cors(env, await logout(request, env));
      }
      if (url.pathname === "/me" && request.method === "GET") {
        return cors(env, await me(request, env));
      }
      if (url.pathname === "/me/activity" && request.method === "GET") {
        return cors(env, await meActivity(request, env));
      }
      if (url.pathname === "/me/gigs" && request.method === "GET") {
        return cors(env, await meGigs(request, env));
      }
      if (url.pathname === "/citizens" && request.method === "GET") {
        return cors(env, await listCitizens(request, env));
      }
      if (url.pathname === "/ledger/transfer" && request.method === "POST") {
        return cors(env, await transfer(request, env));
      }
      return cors(env, json({ ok: true, service: "verify-bot" }));
    } catch (e) {
      return cors(env, json({ error: String(e.message || e) }, 500));
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(settleSelectBoard(env));
    ctx.waitUntil(syncMayors(env));
  },
};

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store, private", Vary: "Authorization" },
  });
}

function cors(env, res) {
  const origin = env.CORS_ORIGIN || "*";
  const headers = new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Vault-Device");
  return new Response(res.body, { status: res.status, headers });
}

function randomInt(min, max) {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return min + (buf[0] % (max - min + 1));
}

async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const clean = String(hex || "").replace(/^0x/, "").trim();
  if (!clean || clean.length % 2 !== 0) throw new Error("Invalid hex");
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.substr(i * 2, 2), 16);
  return bytes;
}

function makeChoices() {
  const correct = randomInt(10, 99);
  const set = new Set([correct]);
  while (set.size < 3) set.add(randomInt(10, 99));
  const arr = [...set];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return { correctNumber: correct, choices: arr };
}

async function verifyDiscordSignature(publicKeyHex, signatureHex, timestamp, body) {
  try {
    if (!publicKeyHex || !signatureHex || timestamp == null) return false;
    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(publicKeyHex),
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      hexToBytes(signatureHex),
      new TextEncoder().encode(String(timestamp) + body)
    );
  } catch (e) {
    console.error("signature verify error", e);
    return false;
  }
}

/* ---------- citizen / ledger helpers ---------- */

function avatarUrl(discordId, avatarHash) {
  if (avatarHash) {
    const ext = String(avatarHash).startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${discordId}/${avatarHash}.${ext}?size=128`;
  }
  const idx = Number(BigInt(discordId) >> 22n) % 6;
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

async function fetchDiscordUser(env, discordId) {
  const res = await fetch(`https://discord.com/api/v10/users/${discordId}`, {
    headers: { Authorization: `Bot ${String(env.DISCORD_BOT_TOKEN).trim()}` },
  });
  if (!res.ok) return null;
  return res.json();
}

async function loadCitizen(env, username) {
  const key = `citizen:${String(username).toLowerCase()}`;
  return env.AUTH.get(key, "json");
}

async function saveCitizen(env, citizen) {
  const username = String(citizen.username || citizen.handle || "").toLowerCase();
  citizen.username = username;
  await env.AUTH.put(`citizen:${username}`, JSON.stringify(citizen));
  if (citizen.uuid) await env.AUTH.put(`uuid:${citizen.uuid}`, username);
  if (citizen.discordId) await env.AUTH.put(`discord:${citizen.discordId}`, username);
}

/** Ensure uuid + balance; refresh Discord profile fields */
async function ensureCitizenProfile(env, citizen) {
  if (!citizen.uuid) citizen.uuid = crypto.randomUUID();
  if (typeof citizen.balance !== "number") citizen.balance = 0;
  if (!citizen.createdAt) citizen.createdAt = new Date().toISOString();

  if (citizen.discordId && env.DISCORD_BOT_TOKEN) {
    const du = await fetchDiscordUser(env, citizen.discordId);
    if (du) {
      citizen.displayName = du.global_name || du.username || citizen.displayName;
      citizen.handle = du.username || citizen.handle;
      citizen.avatarHash = du.avatar || null;
      citizen.avatar = avatarUrl(citizen.discordId, du.avatar);
    }
  }
  if (!citizen.avatar && citizen.discordId) {
    citizen.avatar = avatarUrl(citizen.discordId, citizen.avatarHash);
  }
  await saveCitizen(env, citizen);
  return citizen;
}

function publicCitizen(c) {
  return {
    uuid: c.uuid,
    displayName: c.displayName || c.username,
    handle: c.handle || c.username,
    avatar: c.avatar,
    balance: c.balance ?? 0,
    discordId: c.discordId,
    joined: c.joined || (c.createdAt ? c.createdAt.slice(0, 10) : null),
  };
}

async function sessionFromRequest(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const session = await env.AUTH.get(`session:${token}`, "json");
  if (!session) return null;
  if (session.exp && Date.now() > session.exp) return null;
  if (session.epoch !== 2) return null;
  const active = session.discordUsername
    ? await env.AUTH.get(`activeSession:${String(session.discordUsername).toLowerCase()}`)
    : "";
  if (active && active !== token) return null;
  return { token, session };
}

async function appendTx(env, uuid, entry) {
  const key = `tx:${uuid}`;
  const list = (await env.AUTH.get(key, "json")) || [];
  list.unshift({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    ...entry,
  });
  await env.AUTH.put(key, JSON.stringify(list.slice(0, 100)));
}

/* ---------- auth ---------- */


const TEST_USERNAME_SEED = "82^wRZ%A4I^PAo*j&cj8A2yPP8ntQUuJ";
const TEST_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789^%*&";

async function currentTestUsername(env) {
  const stored = await env.AUTH.get("testaccount:username");
  return stored || TEST_USERNAME_SEED;
}

function isTestUsername(input, current) {
  const a = String(input || "").trim();
  const b = String(current || "").trim();
  return a.length > 0 && a.toLowerCase() === b.toLowerCase();
}

async function approverDiscordId(env) {
  const secret = String(env.TEST_APPROVER_ID || "").trim();
  if (/^\d{17,20}$/.test(secret)) return secret;
  const owner = await loadCitizen(env, "dragon_destroyer");
  return owner?.discordId ? String(owner.discordId) : "";
}

async function ensureTestCitizen(env) {
  const username = await currentTestUsername(env);
  const keyName = username.toLowerCase();
  let citizen = await loadCitizen(env, keyName);
  if (!citizen) {
    citizen = {
      username: keyName,
      displayName: "VAULT test",
      handle: username,
      testAccount: true,
      balance: 0,
      uuid: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    await saveCitizen(env, citizen);
  } else if (!citizen.testAccount) {
    citizen.testAccount = true;
    citizen.displayName = citizen.displayName || "VAULT test";
    await saveCitizen(env, citizen);
  }
  return { username, citizen };
}

function physicsUsername() {
  const buf = new Uint32Array(8);
  crypto.getRandomValues(buf);
  let x = (buf[0] / 2 ** 32) * 2 - 1;
  let y = (buf[1] / 2 ** 32) * 2 - 1;
  let z = (buf[2] / 2 ** 32) * 2 - 1;
  let vx = (buf[3] / 2 ** 32) * 0.5 - 0.25;
  let vy = (buf[4] / 2 ** 32) * 0.5 - 0.25;
  let vz = (buf[5] / 2 ** 32) * 0.5 - 0.25;
  const out = [];
  for (let i = 0; i < 32; i++) {
    vx += -0.18 * x + 0.09 * Math.sin(y * 6.28 + i);
    vy += -0.14 * y + 0.08 * Math.cos(z * 5.1);
    vz += -0.11 * z + 0.06 * Math.sin(x * 4.3 + y);
    vx *= 0.9;
    vy *= 0.9;
    vz *= 0.9;
    x += vx;
    y += vy;
    z += vz;
    const sample = Math.abs(Math.sin(x * 12.7 + y * 7.3 + z * 3.1) * 1e7 + buf[i % 8]);
    out.push(TEST_CHARSET[Math.floor(sample) % TEST_CHARSET.length]);
  }
  return out.join("");
}

async function regenerateTestUsername(env) {
  const prev = await currentTestUsername(env);
  const next = physicsUsername();
  const old = await loadCitizen(env, prev.toLowerCase());
  if (old) await env.AUTH.delete(`citizen:${prev.toLowerCase()}`);
  await env.AUTH.put("testaccount:username", next);
  const citizen = {
    username: next.toLowerCase(),
    displayName: "VAULT test",
    handle: next,
    testAccount: true,
    balance: 0,
    uuid: old?.uuid || crypto.randomUUID(),
    createdAt: old?.createdAt || new Date().toISOString(),
  };
  await saveCitizen(env, citizen);
  return { previous: prev, username: next };
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
}

async function memberInGuild(env, username) {
  if (!env.DISCORD_GUILD_ID || !env.DISCORD_BOT_TOKEN) return false;
  const url = `https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/members/search?query=${encodeURIComponent(username)}&limit=5`;
  const res = await fetch(url, { headers: { Authorization: `Bot ${String(env.DISCORD_BOT_TOKEN).trim()}` } });
  if (!res.ok) return false;
  const members = await res.json().catch(() => []);
  const want = username.toLowerCase();
  return (Array.isArray(members) ? members : []).some((m) => {
    const u = m.user || {};
    return [u.username, u.global_name, m.nick].some((n) => String(n || "").toLowerCase() === want);
  });
}

async function discordDmComponents(env, discordId, content, components) {
  const channel = await discordApi(env, "/users/@me/channels", {
    method: "POST",
    body: JSON.stringify({ recipient_id: String(discordId) }),
  });
  await discordApi(env, `/channels/${channel.id}/messages`, {
    method: "POST",
    body: JSON.stringify({ content, components }),
  });
}

async function ensureTestCommand(env) {
  const appId = env.DISCORD_APPLICATION_ID || env.APPLICATION_ID;
  if (!appId || !env.DISCORD_BOT_TOKEN) return;
  const guildId = env.DISCORD_GUILD_ID;
  const path = guildId
    ? `/applications/${appId}/guilds/${guildId}/commands`
    : `/applications/${appId}/commands`;
  await fetch(`https://discord.com/api/v10${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bot ${String(env.DISCORD_BOT_TOKEN).trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: "testuser",
      description: "Regenerate the VAULT test username. Owner only.",
      type: 1,
    }),
  }).catch(() => {});
}


async function logout(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ ok: true });
  await env.AUTH.delete(`session:${s.token}`);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const active = uname ? await env.AUTH.get(`activeSession:${uname}`) : "";
  if (active && active === s.token) await env.AUTH.delete(`activeSession:${uname}`);
  return json({ ok: true });
}

const MAYOR_ROLE_ID = "1460666062981824643";
async function syncMayors(env) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) return;
  await env.AUTH.put("config:guildId", String(env.DISCORD_GUILD_ID));
  const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
  const ids = [];
  for (const row of Array.isArray(dir) ? dir : []) {
    const username = String(row.username || row.handle || "").toLowerCase();
    if (!username) continue;
    const citizen = await loadCitizen(env, username);
    const id = String(citizen?.discordId || "");
    if (!/^\d{17,20}$/.test(id)) continue;
    const res = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/members/${id}`, {
      headers: { Authorization: `Bot ${String(env.DISCORD_BOT_TOKEN).trim()}` },
    });
    if (!res.ok) continue;
    const member = await res.json().catch(() => ({}));
    const has = Array.isArray(member.roles) && member.roles.map(String).includes(MAYOR_ROLE_ID);
    await env.AUTH.put(`mayor:${id}`, has ? "1" : "0", { expirationTtl: 3600 });
    if (has) ids.push(id);
  }
  await env.AUTH.put("directory:mayors", JSON.stringify(ids));
}

async function lookup(request, env) {
  const body = await request.json().catch(() => ({}));
  const raw = String(body.discordUsername || "").trim();
  const username = raw.toLowerCase();
  if (!raw) return json({ error: "discordUsername required" }, 400);
  const testName = await currentTestUsername(env);
  if (isTestUsername(raw, testName)) {
    await ensureTestCitizen(env);
    return json({ exists: true, testAccount: true, displayName: "VAULT test" });
  }
  const citizen = await loadCitizen(env, username);
  if (!citizen) {
    const inServer = await memberInGuild(env, raw);
    if (!inServer) return json({ exists: false, error: "Failed to verify" }, 404);
    return json({ exists: false, error: "Not a registered citizen" }, 404);
  }
  return json({ exists: true, displayName: citizen.displayName || username });
}

async function startChallenge(request, env) {
  if (!env.DISCORD_BOT_TOKEN) return json({ error: "DISCORD_BOT_TOKEN secret is not set" }, 500);
  const body = await request.json().catch(() => ({}));
  const raw = String(body.discordUsername || "").trim();
  const username = raw.toLowerCase();
  if (!raw) return json({ error: "discordUsername required" }, 400);
  const testName = await currentTestUsername(env);
  if (isTestUsername(raw, testName)) return startTestLogin(request, env, raw);
  const citizen = await loadCitizen(env, username);
  if (!citizen?.discordId) return json({ error: "Not a registered citizen" }, 404);

  const { correctNumber, choices } = makeChoices();
  const challengeId = crypto.randomUUID();
  const record = {
    id: challengeId,
    discordUsername: username,
    discordId: String(citizen.discordId),
    correctNumber,
    choices,
    status: "pending",
    createdAt: Date.now(),
  };
  await env.AUTH.put(`challenge:${challengeId}`, JSON.stringify(record), { expirationTtl: 600 });
  await env.AUTH.put(`user_challenge:${username}`, challengeId, { expirationTtl: 600 });
  await discordDmChallenge(env, record.discordId, challengeId, choices);
  return json({
    challengeId,
    correctNumber,
    displayName: citizen.displayName || username,
  });
}


async function startTestLogin(request, env, rawUsername) {
  const { username, citizen } = await ensureTestCitizen(env);
  const deviceId = String(request.headers.get("X-Vault-Device") || "").slice(0, 80);
  const ip = clientIp(request);
  const country = request.headers.get("CF-IPCountry") || "unknown";
  const city = request.headers.get("CF-IPCity") || "";
  const ua = String(request.headers.get("User-Agent") || "unknown").slice(0, 180);
  const seen = await env.AUTH.get(`testseen:${deviceId || ip}`);
  const recognized = Boolean(seen);
  const id = crypto.randomUUID();
  const record = {
    id,
    username,
    citizenUsername: citizen.username,
    ip,
    country,
    city,
    ua,
    deviceId,
    recognized,
    status: "pending",
    createdAt: Date.now(),
    approverId: "",
  };
  await env.AUTH.put(`testlogin:${id}`, JSON.stringify(record), { expirationTtl: 600 });
  const where = [ip, country, city].filter(Boolean).join(" · ");
  const when = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const text = [
    "**VAULT test sign-in**",
    "Someone is trying to sign in with the test account.",
    "",
    "Username: `" + username + "`",
    "From: " + where,
    "Device: " + ua,
    "Recognized: " + (recognized ? "yes — this device or IP was approved before" : "no — new device / IP"),
    "Time: " + when,
    "",
    "Allow or deny this sign-in.",
  ].join("\n");
  const buttons = [{
    type: 1,
    components: [
      { type: 2, style: 3, label: "Allow", custom_id: "test_login:approve:" + id },
      { type: 2, style: 4, label: "Deny", custom_id: "test_login:deny:" + id },
    ],
  }];
  const secretId = String(env.TEST_APPROVER_ID || "").trim();
  const owner = await loadCitizen(env, "dragon_destroyer");
  const ownerId = owner?.discordId ? String(owner.discordId) : "";
  const secretOk = /^\d{17,20}$/.test(secretId);
  const target = secretOk ? secretId : ownerId;
  if (!target) {
    return json({ error: "Set TEST_APPROVER_ID to your numeric Discord user ID (17-20 digits)." }, 500);
  }
  record.approverId = target;
  await env.AUTH.put(`testlogin:${id}`, JSON.stringify(record), { expirationTtl: 600 });
  try {
    await discordDmComponents(env, target, text, buttons);
  } catch (e) {
    return json({ error: "Could not DM the approver: " + (e.message || e) }, 502);
  }
  ctxEnsureTestCommand(env);
  return json({ testLogin: true, approvalId: id, displayName: "VAULT test" });
}

function ctxEnsureTestCommand(env) {
  ensureTestCommand(env).catch(() => {});
}

async function testLoginStatus(url, env) {
  const id = url.searchParams.get("id");
  if (!id) return json({ status: "expired" });
  const row = await env.AUTH.get(`testlogin:${id}`, "json");
  if (!row) return json({ status: "expired" });
  if (row.status === "approved" && row.token) {
    const citizen = await loadCitizen(env, row.citizenUsername);
    return json({ status: "approved", token: row.token, citizen: citizen ? publicCitizen(citizen) : null });
  }
  return json({ status: row.status });
}

async function processTestLoginDecision(env, interaction, action, approvalId) {
  const appId = interaction.application_id;
  const token = interaction.token;
  const userId = String(interaction.user?.id || interaction.member?.user?.id || "");
  const edit = async (content) => {
    await fetch(`https://discord.com/api/v10/webhooks/${appId}/${token}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  };
  try {
    const row = await env.AUTH.get(`testlogin:${approvalId}`, "json");
    if (!row) return edit("This sign-in request expired.");
    const owner = await loadCitizen(env, "dragon_destroyer");
    const allowed = new Set([String(row.approverId || ""), String(owner?.discordId || ""), await approverDiscordId(env)].filter(Boolean));
    if (!userId || !allowed.has(userId)) return edit("Only the VAULT owner can approve a test sign-in.");
    if (row.status !== "pending") return edit("This sign-in was already decided.");
    if (action === "deny") {
      row.status = "denied";
      await env.AUTH.put(`testlogin:${approvalId}`, JSON.stringify(row), { expirationTtl: 600 });
      return edit("Denied. The test sign-in was rejected.");
    }
    const citizen = await ensureTestCitizen(env);
    const sessionToken = crypto.randomUUID();
    await env.AUTH.put(`activeSession:${citizen.citizen.username}`, sessionToken, { expirationTtl: 72 * 3600 });
    await env.AUTH.put(
      `session:${sessionToken}`,
      JSON.stringify({
        discordUsername: citizen.citizen.username,
        uuid: citizen.citizen.uuid,
        epoch: 2,
        testAccount: true,
        exp: Date.now() + 72 * 3600 * 1000,
      }),
      { expirationTtl: 72 * 3600 }
    );
    row.status = "approved";
    row.token = sessionToken;
    await env.AUTH.put(`testlogin:${approvalId}`, JSON.stringify(row), { expirationTtl: 600 });
    if (row.deviceId || row.ip) await env.AUTH.put(`testseen:${row.deviceId || row.ip}`, "1");
    return edit(`Allowed. ${row.ip} can enter the test account.`);
  } catch (e) {
    console.error(e);
    try { await edit("Could not record that decision."); } catch (_) {}
  }
}

async function slashTestUser(env, interaction) {
  const userId = String(interaction.member?.user?.id || interaction.user?.id || "");
  const approver = await approverDiscordId(env);
  if (!approver || userId !== approver) return ephemeral("This command is only for the VAULT owner.");
  const next = await regenerateTestUsername(env);
  return ephemeral(`Test username regenerated with a physics-seeded 32-character value.\n\nNew username:\n\`${next.username}\`\n\nThe previous username no longer signs in.`);
}

async function challengeStatus(url, env) {
  const username = String(url.searchParams.get("discordUsername") || "").trim().toLowerCase();
  const challengeId = url.searchParams.get("challengeId");
  if (!username || !challengeId) return json({ status: "expired" });
  const raw = await env.AUTH.get(`challenge:${challengeId}`, "json");
  if (!raw || raw.discordUsername !== username) return json({ status: "expired" });
  return json({ status: raw.status, codeSent: raw.status === "matched" });
}

async function verify(request, env) {
  const body = await request.json().catch(() => ({}));
  const username = String(body.discordUsername || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  const challengeId = String(body.challengeId || "").trim();
  if (!username || !code || !challengeId) return json({ error: "Missing fields" }, 400);

  const row = await env.AUTH.get(`code:${username}`, "json");
  if (!row || Date.now() > row.expiresAt) return json({ error: "Code expired or missing" }, 400);
  if (row.challengeId !== challengeId) return json({ error: "Code does not match this sign-in" }, 401);
  const hash = await sha256(code);
  if (hash !== row.codeHash) return json({ error: "Invalid code" }, 401);
  await env.AUTH.delete(`code:${username}`);
  await env.AUTH.delete(`challenge:${challengeId}`);

  let citizen = await loadCitizen(env, username);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  citizen = await ensureCitizenProfile(env, citizen);

  const token = crypto.randomUUID();
  await env.AUTH.put(`activeSession:${username}`, token, { expirationTtl: 72 * 3600 });
  await env.AUTH.put(
    `session:${token}`,
    JSON.stringify({
      discordUsername: username,
      discordId: citizen.discordId ? String(citizen.discordId) : "",
      uuid: citizen.uuid,
      epoch: 2,
      exp: Date.now() + 72 * 3600 * 1000,
    }),
    { expirationTtl: 72 * 3600 }
  );

  return json({ citizen: publicCitizen(citizen), token });
}

/* ---------- me / ledger ---------- */

async function me(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  let citizen = await loadCitizen(env, s.session.discordUsername);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  citizen = await ensureCitizenProfile(env, citizen);
  return json(publicCitizen(citizen));
}

async function meActivity(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uuid = s.session.uuid;
  const list = (await env.AUTH.get(`tx:${uuid}`, "json")) || [];
  return json({
    items: list.map((t) => ({
      label: t.label || t.type || "Transaction",
      when: t.at ? new Date(t.at).toLocaleString() : "",
      amount: t.amount,
    })),
  });
}

async function meGigs(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const citizen = await loadCitizen(env, s.session.discordUsername);
  const items = Array.isArray(citizen?.gigs) ? citizen.gigs : [];
  return json({ items });
}

async function listCitizens(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
  return json({
    items: dir.map((c) => ({
      displayName: c.displayName || c.username,
      name: c.displayName || c.username,
      uuid: c.uuid,
    })),
  });
}

async function transfer(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const body = await request.json().catch(() => ({}));
  const toUsername = String(body.toUsername || body.to || "").trim().toLowerCase();
  const amount = Number(body.amount);
  const note = String(body.note || "Transfer").slice(0, 120);
  if (!toUsername || !(amount > 0)) return json({ error: "Invalid transfer" }, 400);

  const from = await loadCitizen(env, s.session.discordUsername);
  const to = await loadCitizen(env, toUsername);
  if (!from || !to) return json({ error: "Citizen not found" }, 404);
  if ((from.balance || 0) < amount) return json({ error: "Insufficient balance" }, 400);

  from.balance = Number(from.balance || 0) - amount;
  to.balance = Number(to.balance || 0) + amount;
  await saveCitizen(env, from);
  await saveCitizen(env, to);

  await appendTx(env, from.uuid, {
    type: "transfer_out",
    label: `Transfer to ${to.displayName || to.username}`,
    amount: -amount,
    note,
    counterparty: to.uuid,
  });
  await appendTx(env, to.uuid, {
    type: "transfer_in",
    label: `Transfer from ${from.displayName || from.username}`,
    amount: amount,
    note,
    counterparty: from.uuid,
  });

  return json({ ok: true, balance: from.balance });
}

/* ---------- Discord REST ---------- */

async function discordApi(env, path, init = {}) {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    ...init,
    headers: {
      Authorization: `Bot ${String(env.DISCORD_BOT_TOKEN).trim()}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.errors ? JSON.stringify(data.errors).slice(0, 300) : "";
    throw new Error(`${res.status}: ${data.message || res.statusText}${detail ? " " + detail : ""}`);
  }
  return data;
}

async function discordDmChallenge(env, discordId, challengeId, choices) {
  const channel = await discordApi(env, "/users/@me/channels", {
    method: "POST",
    body: JSON.stringify({ recipient_id: String(discordId) }),
  });
  await discordApi(env, `/channels/${channel.id}/messages`, {
    method: "POST",
    body: JSON.stringify({
      content: "**VAULT sign-in**\nPick the number shown on the website.",
      components: [
        {
          type: 1,
          components: choices.map((n) => ({
            type: 2,
            style: 2,
            label: String(n),
            custom_id: `auth_pick:${challengeId}:${n}`,
          })),
        },
      ],
    }),
  });
}

async function discordDmText(env, discordId, content) {
  const channel = await discordApi(env, "/users/@me/channels", {
    method: "POST",
    body: JSON.stringify({ recipient_id: String(discordId) }),
  });
  await discordApi(env, `/channels/${channel.id}/messages`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}

/* ---------- interactions ---------- */

async function handleDiscordInteraction(request, env, ctx) {
  const signature = request.headers.get("X-Signature-Ed25519") || "";
  const timestamp = request.headers.get("X-Signature-Timestamp") || "";
  const bodyText = await request.text();
  const valid = await verifyDiscordSignature(env.DISCORD_PUBLIC_KEY, signature, timestamp, bodyText);
  if (!valid) return new Response("Bad signature", { status: 401 });

  const interaction = JSON.parse(bodyText);
  if (interaction.type === 1) return Response.json({ type: 1 });

  if (interaction.type === 2) {
    const name = interaction.data?.name || "";
    if (name === "syncmembers") {
      ctx.waitUntil(processSyncMembers(env, interaction));
      return Response.json({ type: 5, data: { flags: 64 } });
    }
    if (name === "pay") return slashPay(env, interaction);
    if (name === "act") return slashAct(env, interaction);
    if (name === "comp") return slashComp(env, interaction);
    if (name === "help" || interaction.data?.type === 4) return slashHelp(interaction);
    if (name === "jail" || name === "unjail" || name === "scrub") {
      ctx.waitUntil(processJailCommand(env, interaction, name));
      return Response.json({ type: 5, data: { flags: 64 } });
    }
    if (name === "selectboard") {
      ctx.waitUntil(processSelectBoard(env, interaction));
      return Response.json({ type: 5, data: { flags: 64 } });
    }
    if (name === "testuser") return slashTestUser(env, interaction);
    return Response.json({ type: 4, data: { content: "Unknown command.", flags: 64 } });
  }

  if (interaction.type === 3) {
    const customId = interaction.data?.custom_id || "";
    if (customId.startsWith("test_login:")) {
      const [, action, approvalId] = customId.split(":");
      ctx.waitUntil(processTestLoginDecision(env, interaction, action, approvalId));
      return Response.json({ type: 4, data: { content: "Recording your decision…", flags: 64 } });
    }
    if (!customId.startsWith("auth_pick:")) {
      return Response.json({ type: 4, data: { content: "Unknown button." } });
    }
    const parts = customId.split(":");
    ctx.waitUntil(processAuthPick(env, interaction, parts[1], Number(parts[2])));
    return Response.json({ type: 4, data: { content: "Checking your selection…" } });
  }
  return Response.json({ type: 4, data: { content: "Unsupported interaction." } });
}

async function processAuthPick(env, interaction, challengeId, picked) {
  const appId = interaction.application_id;
  const token = interaction.token;
  const userId = String(interaction.user?.id || interaction.member?.user?.id || "");
  const edit = async (content) => {
    await fetch(`https://discord.com/api/v10/webhooks/${appId}/${token}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  };
  try {
    const challenge = await env.AUTH.get(`challenge:${challengeId}`, "json");
    if (!challenge) return edit("Challenge expired. Start again on the website.");
    if (userId !== String(challenge.discordId)) return edit("This challenge is not for your account.");
    if (challenge.status !== "pending") return edit("This challenge was already used.");
    if (picked !== challenge.correctNumber) {
      challenge.status = "failed";
      await env.AUTH.put(`challenge:${challengeId}`, JSON.stringify(challenge), { expirationTtl: 600 });
      return edit("Wrong number. Start over on the website.");
    }
    const code = String(randomInt(100000, 999999));
    const codeHash = await sha256(code);
    await env.AUTH.put(
      `code:${challenge.discordUsername}`,
      JSON.stringify({ codeHash, challengeId, expiresAt: Date.now() + 5 * 60 * 1000 }),
      { expirationTtl: 300 }
    );
    challenge.status = "matched";
    await env.AUTH.put(`challenge:${challengeId}`, JSON.stringify(challenge), { expirationTtl: 600 });
    await discordDmText(
      env,
      challenge.discordId,
      `Your **VAULT** login code is: **${code}**\nIt expires in 5 minutes. Enter it on the website.`
    );
    await edit("Correct. Check your DMs for the login code.");
  } catch (e) {
    console.error(e);
    try {
      await edit("Something went wrong. Try signing in again on the website.");
    } catch (_) {}
  }
}


const CITIZEN_ROLE_ID = "1459428814684684383";

async function registerSlashCommands(env) {
  const appId = env.DISCORD_APPLICATION_ID || env.APPLICATION_ID;
  const token = env.DISCORD_BOT_TOKEN;
  if (!appId || !token) {
    return json({ error: "DISCORD_APPLICATION_ID and DISCORD_BOT_TOKEN required" }, 500);
  }
  const guildId = env.DISCORD_GUILD_ID;
  const body = [
    {
      name: "help",
      description: "List the commands you can use.",
      type: 1,
    },
    {
      name: "syncmembers",
      description: "Create VAULT accounts only for recent joins who do not already have one.",
      type: 1,
      options: [
        { name: "days", description: "How recently they must have joined. Default 7.", type: 4, required: false },
      ],
    },
    {
      name: "pay",
      description: "Pay another citizen from your personal vault.",
      type: 1,
      options: [
        { name: "user", description: "Citizen to pay", type: 6, required: true },
        { name: "amount", description: "Vidiadollars", type: 10, required: true },
        { name: "note", description: "Optional note", type: 3, required: false },
      ],
    },
    {
      name: "act",
      description: "Show the balance of one of your bank accounts.",
      type: 1,
      options: [
        {
          name: "type",
          description: "Account type",
          type: 3,
          required: true,
          choices: [
            { name: "checking", value: "checking" },
            { name: "savings", value: "savings" },
            { name: "loan", value: "loan" },
          ],
        },
      ],
    },
    {
      name: "comp",
      description: "Show or advertise a company.",
      type: 1,
      options: [
        { name: "company", description: "Company name", type: 3, required: true },
        {
          name: "action",
          description: "What to show",
          type: 3,
          required: true,
          choices: [
            { name: "showoff", value: "showoff" },
            { name: "check", value: "check" },
            { name: "report", value: "report" },
            { name: "chart", value: "chart" },
          ],
        },
        {
          name: "style",
          description: "Chart style, only used with chart",
          type: 3,
          required: false,
          choices: [
            { name: "pie", value: "pie" },
            { name: "bar", value: "bar" },
            { name: "stock", value: "stock" },
          ],
        },
      ],
    },
    {
      name: "jail",
      description: "Vault admins: jail a citizen and store their roles.",
      type: 1,
      options: [
        { name: "user", description: "Citizen to jail", type: 6, required: true },
        { name: "reason", description: "Sentence note", type: 3, required: false },
      ],
    },
    {
      name: "unjail",
      description: "Vault admins: restore a citizen and remove the prison ID.",
      type: 1,
      options: [
        { name: "user", description: "Citizen to release", type: 6, required: true },
        { name: "scrub", description: "Also remove the criminal role", type: 5, required: false },
      ],
    },
    {
      name: "scrub",
      description: "Vault admins: remove the criminal role from a released citizen.",
      type: 1,
      options: [
        { name: "user", description: "Citizen whose record to scrub", type: 6, required: true },
      ],
    },
    {
      name: "testuser",
      description: "Regenerate the VAULT test username. Owner only.",
      type: 1,
    },
    {
      name: "selectboard",
      description: "Vault admins: clear the board and open the next vote.",
      type: 1,
      options: [
        { name: "action", description: "Start a vote or close the current one", type: 3, required: true, choices: [
          { name: "start", value: "start" },
          { name: "close", value: "close" },
        ] },
        { name: "hours", description: "How long the poll stays open", type: 4, required: false },
        { name: "candidate_1", description: "Candidate", type: 6, required: false },
        { name: "candidate_2", description: "Candidate", type: 6, required: false },
        { name: "candidate_3", description: "Candidate", type: 6, required: false },
        { name: "candidate_4", description: "Candidate", type: 6, required: false },
        { name: "candidate_5", description: "Candidate", type: 6, required: false },
        { name: "candidate_6", description: "Candidate", type: 6, required: false },
        { name: "candidate_7", description: "Candidate", type: 6, required: false },
        { name: "candidate_8", description: "Candidate", type: 6, required: false },
        { name: "candidate_9", description: "Candidate", type: 6, required: false },
        { name: "candidate_10", description: "Candidate", type: 6, required: false },
      ],
    },
  ];
  const path = guildId
    ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
    : `https://discord.com/api/v10/applications/${appId}/commands`;
  const res = await fetch(path, {
    method: "PUT",
    headers: {
      Authorization: "Bot " + String(token).trim(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: data.message || res.statusText, data }, res.status);
  let entry = null;
  try {
    const entryRes = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
      method: "PUT",
      headers: {
        Authorization: "Bot " + String(token).trim(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify([{ name: "help", description: "Show the commands you can use", type: 4, handler: 1 }]),
    });
    entry = await entryRes.json().catch(() => ({}));
    if (!entryRes.ok) entry = { error: entry.message || entryRes.statusText };
  } catch (e) {
    entry = { error: String(e.message || e) };
  }
  return json({ ok: true, commands: data, entryPoint: entry });
}

async function processSyncMembers(env, interaction) {
  const appId = interaction.application_id;
  const token = interaction.token;
  const edit = async (content) => {
    await fetch(`https://discord.com/api/v10/webhooks/${appId}/${token}/messages/@original`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  };
  try {
    const guildId = String(interaction.guild_id || env.DISCORD_GUILD_ID || "").trim();
    const roleId = String(env.DISCORD_CITIZEN_ROLE_ID || CITIZEN_ROLE_ID).trim();
    if (!guildId) return edit("This command must be used inside the VidiaVille server.");
    if (!env.DISCORD_BOT_TOKEN) return edit("Bot token is not configured on the worker.");

    const days = Math.max(1, Math.min(30, Number(slashOpt(interaction, "days") || 7)));
    const result = await syncGuildRoleToCitizens(env, guildId, roleId, days);
    await edit(
      `VAULT sync complete.\n` +
        `Role \`${roleId}\`\n` +
        `Recent window: **${days}** day(s)\n` +
        `Matched **${result.matched}** members with the role\n` +
        `Created **${result.created}** new accounts (Ꝟ1,000 bonus each)\n` +
        `Skipped **${result.skippedExisting}** who already had an account\n` +
        `Skipped **${result.skippedOld}** who joined before the window\n` +
        `Updated **${result.updated}** existing accounts\n` +
        `Directory size: **${result.totalDirectory}**`
    );
  } catch (e) {
    await edit("Sync failed: " + String(e.message || e));
  }
}

async function syncGuildRoleToCitizens(env, guildId, roleId, recentDays = 7) {
  const members = [];
  let after = "0";
  for (let page = 0; page < 50; page++) {
    const res = await fetch(
      `https://discord.com/api/v10/guilds/${guildId}/members?limit=1000&after=${after}`,
      { headers: { Authorization: "Bot " + String(env.DISCORD_BOT_TOKEN).trim() } }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`Discord members ${res.status}: ${err.message || res.statusText}`);
    }
    const batch = await res.json();
    if (!Array.isArray(batch) || !batch.length) break;
    members.push(...batch);
    after = batch[batch.length - 1].user?.id || after;
    if (batch.length < 1000) break;
  }

  const withRole = members.filter(
    (m) => Array.isArray(m.roles) && m.roles.includes(roleId) && m.user && !m.user.bot
  );

  let created = 0;
  let updated = 0;
  let skippedExisting = 0;
  let skippedOld = 0;
  const cutoff = Date.now() - Number(recentDays) * 24 * 60 * 60 * 1000;
  const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
  const dirMap = new Map(dir.map((c) => [String(c.username || "").toLowerCase(), c]));

  for (const m of withRole) {
    const u = m.user;
    const username = String(u.username || "").toLowerCase();
    if (!username) continue;
    let citizen = (await env.AUTH.get(`citizen:${username}`, "json")) || null;
    if (!citizen) citizen = await citizenByDiscordId(env, u.id);
    if (citizen) {
      citizen.discordId = String(u.id);
      citizen.displayName = m.nick || u.global_name || u.username || citizen.displayName;
      citizen.guildNick = m.nick || citizen.guildNick || "";
      citizen.handle = u.username || citizen.handle;
      if (!citizen.uuid) citizen.uuid = crypto.randomUUID();
      if (typeof citizen.balance !== "number") citizen.balance = 0;
      updated++;
      skippedExisting++;
    } else {
      const joined = Date.parse(m.joined_at || "");
      if (!joined || joined < cutoff) {
        skippedOld++;
        continue;
      }
      citizen = {
        username,
        discordId: String(u.id),
        displayName: m.nick || u.global_name || u.username,
        guildNick: m.nick || "",
        handle: u.username,
        balance: 1000,
        signupBonus: 1000,
        uuid: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        joinedAt: m.joined_at,
        source: "syncmembers",
        gigs: [],
        companies: [],
      };
      await appendTx(env, citizen.uuid, {
        type: "signup_bonus",
        label: "Account creation bonus",
        amount: 1000,
      });
      created++;
    }
    const keyName = String(citizen.username || username).toLowerCase();
    await env.AUTH.put(`citizen:${keyName}`, JSON.stringify(citizen));
    if (citizen.uuid) await env.AUTH.put(`uuid:${citizen.uuid}`, keyName);
    if (citizen.discordId) await env.AUTH.put(`discord:${citizen.discordId}`, keyName);
    dirMap.set(keyName, {
      username: keyName,
      displayName: citizen.displayName,
      uuid: citizen.uuid,
      balance: citizen.balance ?? 0,
      handle: citizen.handle,
      discordId: citizen.discordId,
    });
  }

  const newDir = [...dirMap.values()];
  await env.AUTH.put("directory:citizens", JSON.stringify(newDir));
  await env.AUTH.put(
    "sync:last",
    JSON.stringify({
      at: new Date().toISOString(),
      source: "syncmembers",
      guildId,
      roleId,
      matched: withRole.length,
      created,
      updated,
      skippedExisting,
      skippedOld,
      recentDays,
    })
  );
  return { ok: true, matched: withRole.length, created, updated, skippedExisting, skippedOld, totalDirectory: newDir.length };
}

function slashOpt(interaction, name) {
  const opts = interaction.data?.options || [];
  return opts.find((o) => o.name === name)?.value;
}

function ephemeral(content, extra = {}) {
  return Response.json({ type: 4, data: { content, flags: 64, ...extra } });
}

function money(n) {
  return "Ꝟ" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function citizenByDiscordId(env, discordId) {
  const id = String(discordId || "");
  if (!id) return null;
  const linked = await env.AUTH.get(`discord:${id}`);
  if (linked) return loadCitizen(env, linked);
  const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
  const row = dir.find((c) => String(c.discordId || "") === id);
  if (!row?.username) return null;
  const citizen = await loadCitizen(env, row.username);
  if (citizen?.username) await env.AUTH.put(`discord:${id}`, citizen.username);
  return citizen;
}

async function findCompanyByName(env, name) {
  const want = String(name || "").trim().toLowerCase().replace(/[™®©℠]/g, "").replace(/\s+/g, " ");
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const hit = dir.find((c) => String(c.name || "").trim().toLowerCase().replace(/[™®©℠]/g, "").replace(/\s+/g, " ") === want);
  if (!hit) return null;
  return (await env.AUTH.get(`company:${hit.id}`, "json")) || hit;
}

function companyRole(co, citizen) {
  const uname = String(citizen?.username || "").toLowerCase();
  if (!uname) return "";
  if (String(co.owner || "").toLowerCase() === uname) return "owner";
  const cos = (co.coOwners || []).map((x) => String(typeof x === "string" ? x : x.username || x.handle || "").toLowerCase());
  if (cos.includes(uname)) return "co-owner";
  if ((citizen.gigs || []).some((g) => g.companyId === co.id)) return "employee";
  if ((citizen.companies || []).some((c) => c.id === co.id)) return "employee";
  return "";
}

async function slashPay(env, interaction) {
  const fromId = interaction.member?.user?.id || interaction.user?.id;
  const toId = slashOpt(interaction, "user");
  const amount = Math.round(Number(slashOpt(interaction, "amount")) * 100) / 100;
  const note = String(slashOpt(interaction, "note") || "Discord pay").slice(0, 120);
  if (!(amount > 0)) return ephemeral("Amount must be positive.");
  if (String(fromId) === String(toId)) return ephemeral("You cannot pay yourself.");
  const from = await citizenByDiscordId(env, fromId);
  const to = await citizenByDiscordId(env, toId);
  if (!from) return ephemeral("You do not have a VAULT citizen account.");
  if (!to) return ephemeral("That person does not have a VAULT citizen account.");
  if (from.testAccount || to.testAccount) return ephemeral("The test account cannot pay or receive money.");
  if (Number(from.balance || 0) < amount) return ephemeral("Insufficient vault balance.");
  from.balance = Math.round((Number(from.balance || 0) - amount) * 100) / 100;
  to.balance = Math.round((Number(to.balance || 0) + amount) * 100) / 100;
  await saveCitizen(env, from);
  await saveCitizen(env, to);
  await appendTx(env, from.uuid, { type: "transfer_out", label: `Paid ${to.displayName || to.username}`, amount: -amount, note, counterparty: to.uuid });
  await appendTx(env, to.uuid, { type: "transfer_in", label: `Paid by ${from.displayName || from.username}`, amount, note, counterparty: from.uuid });
  const receipt = `${from.displayName || from.username} paid ${to.displayName || to.username} ${money(amount)}${note ? ` · ${note}` : ""}`;
  try { await discordDmText(env, to.discordId || toId, receipt); } catch (e) { console.error("pay dm", e); }
  return ephemeral(receipt + "\nThe other citizen was sent the same receipt.");
}

async function slashAct(env, interaction) {
  const userId = interaction.member?.user?.id || interaction.user?.id;
  const type = String(slashOpt(interaction, "type") || "").toLowerCase();
  const citizen = await citizenByDiscordId(env, userId);
  if (!citizen) return ephemeral("You do not have a VAULT citizen account.");
  if (type === "loan") {
    const loans = (await env.AUTH.get(`bank:loans:${citizen.username}`, "json")) || [];
    const open = loans.filter((l) => l.status !== "closed");
    if (!open.length) return ephemeral("You have no open VAULT loan.");
    const owed = open.reduce((s, l) => s + Number(l.balance || 0), 0);
    return ephemeral(`Loan balance owed: ${money(owed)} across ${open.length} loan${open.length === 1 ? "" : "s"}.`);
  }
  const accounts = (await env.AUTH.get(`bank:accounts:${citizen.username}`, "json")) || [];
  const account = accounts.find((a) => a.type === type && a.status !== "closed");
  if (!account) return ephemeral(`You do not have an open ${type} account.`);
  return ephemeral(`${type} balance: ${money(account.balance)} · ${account.apr}% APR`);
}

async function slashComp(env, interaction) {
  const userId = interaction.member?.user?.id || interaction.user?.id;
  const citizen = await citizenByDiscordId(env, userId);
  if (!citizen) return ephemeral("You do not have a VAULT citizen account.");
  const co = await findCompanyByName(env, slashOpt(interaction, "company"));
  if (!co) return ephemeral("No company with that name.");
  const action = String(slashOpt(interaction, "action") || "");
  const role = companyRole(co, citizen);
  if (!role) return ephemeral("You are not part of that company.");
  if (action === "showoff") {
    const content = `**${co.name}**\n${co.description || "Now open in VidiaVille."}\nStaff ${co.staff ?? "—"} · ask a member how to join.`;
    return Response.json({ type: 4, data: { content } });
  }
  if (action === "check") {
    if (role === "employee") return ephemeral("Only an owner or co-owner can check the company balance.");
    return ephemeral(`${co.name} balance: ${money(co.balance)}`);
  }
  const txs = ((await env.AUTH.get(`ctx:${co.id}`, "json")) || []).slice(0, 8);
  if (action === "report") {
    const last = txs.slice(0, 5);
    if (!last.length) return ephemeral(`${co.name} has no recorded transactions.`);
    const lines = last.map((t) => `• ${t.label || t.type || "Transaction"} ${money(t.amount)}`).join("\n");
    return ephemeral(`Last transactions for ${co.name}:\n${lines}`);
  }
  if (action === "chart") {
    const style = String(slashOpt(interaction, "style") || "bar");
    if (!txs.length) return ephemeral(`${co.name} has no transactions to chart.`);
    const labels = txs.slice().reverse().map((t, i) => t.label ? String(t.label).slice(0, 18) : String(i + 1));
    const values = txs.slice().reverse().map((t) => Number(t.amount) || 0);
    let chart;
    if (style === "pie") {
      const inn = values.filter((n) => n > 0).reduce((s, n) => s + n, 0);
      const out = values.filter((n) => n < 0).reduce((s, n) => s + Math.abs(n), 0);
      chart = { type: "pie", data: { labels: ["In", "Out"], datasets: [{ data: [inn, out] }] } };
    } else if (style === "stock") {
      let run = Number(co.balance || 0);
      const series = [];
      for (const t of txs) {
        series.push(run);
        run -= Number(t.amount) || 0;
      }
      series.reverse();
      chart = { type: "line", data: { labels: series.map((_, i) => String(i + 1)), datasets: [{ label: co.name, data: series, fill: false }] } };
    } else {
      chart = { type: "bar", data: { labels, datasets: [{ label: co.name, data: values }] } };
    }
    const url = "https://quickchart.io/chart?w=600&h=320&c=" + encodeURIComponent(JSON.stringify(chart));
    return ephemeral(`${co.name} ${style} chart`, { embeds: [{ title: `${co.name} · ${style}`, image: { url } }] });
  }
  return ephemeral("Unknown company action.");
}


const VAULT_ADMIN_ROLE_ID = "1561097303027093595";
const POLICE_ROLE_ID = "1460726539045044225";
const JAILED_ROLE_ID = "1559704335590490244";

function criminalRoleId(env) {
  return String(env.DISCORD_CRIMINAL_ROLE_ID || "1459596363120509111").trim();
}

async function interactionEdit(env, interaction, content) {
  const base = `https://discord.com/api/v10/webhooks/${interaction.application_id}/${interaction.token}`;
  const patched = await fetch(base + "/messages/@original", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (patched.ok) return;
  const followed = await fetch(base, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, flags: 64 }),
  });
  if (!followed.ok && interaction.channel_id) {
    await discordApi(env, `/channels/${interaction.channel_id}/messages`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  }
}

function discordError(e) {
  const msg = String(e?.message || e || "unknown error");
  if (msg.includes("50013") || msg.includes("Missing Permissions")) {
    return "Discord refused the role change. Give the bot Manage Roles and move its role above the person you are jailing.";
  }
  if (msg.includes("403") || msg.includes("Missing Access")) {
    return "Discord blocked the member lookup. Enable Server Members Intent on the bot, then try again.";
  }
  return "Jail command failed: " + msg;
}

function memberRoles(interaction) {
  return (interaction.member?.roles || []).map(String);
}
function isVaultAdminMember(interaction) {
  return memberRoles(interaction).includes(VAULT_ADMIN_ROLE_ID);
}
function isPoliceMember(interaction) {
  return memberRoles(interaction).includes(POLICE_ROLE_ID) || isVaultAdminMember(interaction);
}

async function guildMember(env, guildId, userId) {
  return discordApi(env, `/guilds/${guildId}/members/${userId}`);
}

async function setMemberRoles(env, guildId, userId, roles) {
  return discordApi(env, `/guilds/${guildId}/members/${userId}`, {
    method: "PATCH",
    body: JSON.stringify({ roles }),
  });
}

async function createPrisonRole(env, guildId, number) {
  const label = String(number).padStart(3, "0");
  return discordApi(env, `/guilds/${guildId}/roles`, {
    method: "POST",
    body: JSON.stringify({
      name: `Inmate ${label}`,
      permissions: "0",
      mentionable: false,
      hoist: false,
    }),
  });
}

async function deleteRole(env, guildId, roleId) {
  await discordApi(env, `/guilds/${guildId}/roles/${roleId}`, { method: "DELETE" });
}

async function nextPrisonNumber(env) {
  const current = Number(await env.AUTH.get("jail:next")) || 1;
  const number = current > 999 ? 1 : current;
  await env.AUTH.put("jail:next", String(number >= 999 ? 1 : number + 1));
  return number;
}

async function processJailCommand(env, interaction, name) {
  try {
    await interactionEdit(env, interaction, "Working…");
    if ((name === "jail" || name === "unjail") && !isPoliceMember(interaction)) {
      return interactionEdit(env, interaction, "Only police or a vault admin can use this.");
    }
    if (name === "scrub" && !isVaultAdminMember(interaction)) {
      return interactionEdit(env, interaction, "Only a vault admin can scrub a record.");
    }
    const guildId = String(interaction.guild_id || env.DISCORD_GUILD_ID || "").trim();
    if (!guildId) return interactionEdit(env, interaction, "This command must be used in the server.");
    const userId = String(slashOpt(interaction, "user") || "");
    const citizen = await citizenByDiscordId(env, userId);
    if (!citizen?.uuid) return interactionEdit(env, interaction, "That person needs a VAULT citizen account first.");
    if (name === "jail") return jailCitizen(env, interaction, guildId, userId, citizen);
    if (name === "unjail") return unjailCitizen(env, interaction, guildId, userId, citizen);
    return scrubCitizen(env, interaction, guildId, userId, citizen);
  } catch (e) {
    console.error(e);
    return interactionEdit(env, interaction, discordError(e));
  }
}

async function jailCitizen(env, interaction, guildId, userId, citizen) {
  const existing = await env.AUTH.get(`jail:${citizen.uuid}`, "json");
  if (existing && !existing.releasedAt) return interactionEdit(env, interaction, "That citizen is already jailed.");
  const resolved = interaction.data?.resolved?.members?.[userId];
  const member = resolved?.roles ? { roles: resolved.roles } : await guildMember(env, guildId, userId);
  const kept = new Set([JAILED_ROLE_ID]);
  const criminal = criminalRoleId(env);
  if (criminal) kept.add(criminal);
  const stored = (member.roles || []).map(String).filter((id) => !kept.has(id));
  const number = await nextPrisonNumber(env);
  const prison = await createPrisonRole(env, guildId, number);
  const roles = [JAILED_ROLE_ID, prison.id];
  if (criminal) roles.push(criminal);
  await setMemberRoles(env, guildId, userId, roles);
  await env.AUTH.put(`jail:${citizen.uuid}`, JSON.stringify({
    uuid: citizen.uuid,
    discordId: userId,
    roles: stored,
    prisonRoleId: prison.id,
    prisonNumber: number,
    reason: String(slashOpt(interaction, "reason") || "").slice(0, 180),
    jailedAt: new Date().toISOString(),
    jailedBy: String(interaction.member?.user?.id || interaction.user?.id || ""),
  }));
  return interactionEdit(env, interaction, `Jailed. Inmate ${String(number).padStart(3, "0")} is stored under VAULT uuid ${citizen.uuid}.`);
}

async function unjailCitizen(env, interaction, guildId, userId, citizen) {
  const record = await env.AUTH.get(`jail:${citizen.uuid}`, "json");
  if (!record || record.releasedAt) return interactionEdit(env, interaction, "No open jail record for that citizen.");
  const scrub = slashOpt(interaction, "scrub") === true;
  const criminal = criminalRoleId(env);
  const restore = (record.roles || []).filter((id) => id !== JAILED_ROLE_ID && id !== record.prisonRoleId && (scrub || id !== criminal));
  if (!scrub && criminal && !restore.includes(criminal)) restore.push(criminal);
  await setMemberRoles(env, guildId, userId, restore);
  if (record.prisonRoleId) {
    try { await deleteRole(env, guildId, record.prisonRoleId); } catch (e) { console.error("prison role", e); }
  }
  record.releasedAt = new Date().toISOString();
  record.scrubbed = scrub;
  await env.AUTH.put(`jail:${citizen.uuid}`, JSON.stringify(record));
  return interactionEdit(env, interaction, scrub ? "Released and record scrubbed." : "Released. Criminal role remains until /scrub.");
}

async function scrubCitizen(env, interaction, guildId, userId, citizen) {
  const criminal = criminalRoleId(env);
  if (!criminal) return interactionEdit(env, interaction, "Set DISCORD_CRIMINAL_ROLE_ID on the worker first.");
  const member = await guildMember(env, guildId, userId);
  const roles = (member.roles || []).map(String).filter((id) => id !== criminal);
  await setMemberRoles(env, guildId, userId, roles);
  const record = await env.AUTH.get(`jail:${citizen.uuid}`, "json");
  if (record) {
    record.scrubbed = true;
    record.scrubbedAt = new Date().toISOString();
    await env.AUTH.put(`jail:${citizen.uuid}`, JSON.stringify(record));
  }
  return interactionEdit(env, interaction, "Criminal role removed.");
}


const SELECT_BOARD_ROLE_ID = "1548709592974893106";

async function listGuildMembers(env, guildId) {
  const members = [];
  let after = "0";
  for (let page = 0; page < 10; page++) {
    const batch = await discordApi(env, `/guilds/${guildId}/members?limit=1000&after=${after}`);
    if (!Array.isArray(batch) || !batch.length) break;
    members.push(...batch);
    after = batch[batch.length - 1].user.id;
    if (batch.length < 1000) break;
  }
  return members;
}

async function stripSelectBoard(env, guildId) {
  const members = await listGuildMembers(env, guildId);
  let removed = 0;
  for (const member of members) {
    const roles = (member.roles || []).map(String);
    if (!roles.includes(SELECT_BOARD_ROLE_ID) || member.user?.bot) continue;
    await setMemberRoles(env, guildId, member.user.id, roles.filter((id) => id !== SELECT_BOARD_ROLE_ID));
    removed++;
  }
  return removed;
}

async function processSelectBoard(env, interaction) {
  try {
    await interactionEdit(env, interaction, "Working…");
    if (!isVaultAdminMember(interaction)) return interactionEdit(env, interaction, "Only the vault admin role can use this.");
    const guildId = String(interaction.guild_id || env.DISCORD_GUILD_ID || "").trim();
    const channelId = interaction.channel_id;
    if (!guildId || !channelId) return interactionEdit(env, interaction, "Use this in the server channel where the poll should appear.");
    const action = String(slashOpt(interaction, "action") || "start");
    if (action === "close") {
      const result = await settleSelectBoard(env, true);
      return interactionEdit(env, interaction, result || "No open Select Board poll.");
    }
    const ids = [];
    for (let i = 1; i <= 10; i++) {
      const id = slashOpt(interaction, "candidate_" + i);
      if (id && !ids.includes(String(id))) ids.push(String(id));
    }
    if (ids.length < 2) return interactionEdit(env, interaction, "Add at least two candidates. Discord polls allow up to 10.");
    const hours = Math.max(1, Math.min(168, Number(slashOpt(interaction, "hours")) || 24));
    const removed = await stripSelectBoard(env, guildId);
    const users = interaction.data?.resolved?.users || {};
    const answers = ids.map((id) => ({
      poll_media: { text: String(users[id]?.global_name || users[id]?.username || id).slice(0, 55) },
    }));
    const message = await discordApi(env, `/channels/${channelId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        content: "Select Board vote. The six names with the most votes take the role.",
        poll: {
          question: { text: "Who should sit on the Select Board?" },
          answers,
          duration: hours,
          allow_multiselect: true,
          layout_type: 1,
        },
      }),
    });
    const answerMap = {};
    (message.poll?.answers || []).forEach((answer, index) => { answerMap[answer.answer_id || answer.id] = ids[index]; });
    await env.AUTH.put("selectboard:current", JSON.stringify({
      guildId, channelId, messageId: message.id, answers: answerMap, hours, openedAt: new Date().toISOString(),
    }));
    return interactionEdit(env, interaction, `Select Board cleared from ${removed} member${removed === 1 ? "" : "s"}. Poll is open for ${hours} hours.`);
  } catch (e) {
    return interactionEdit(env, interaction, discordError(e));
  }
}

async function settleSelectBoard(env, force = false) {
  const current = await env.AUTH.get("selectboard:current", "json");
  if (!current?.messageId) return "";
  const message = await discordApi(env, `/channels/${current.channelId}/messages/${current.messageId}`);
  const poll = message.poll;
  const expired = poll?.expiry && Date.parse(poll.expiry) <= Date.now();
  if (!force && !poll?.results?.is_finalized && !expired) return "";
  const counts = poll?.results?.answer_counts || [];
  const ranked = counts
    .map((row) => ({ id: current.answers[row.id], count: row.count || 0 }))
    .filter((row) => row.id)
    .sort((a, b) => b.count - a.count);
  const winners = ranked.filter((row) => row.count > 0).slice(0, 6);
  for (const winner of winners) {
    const member = await guildMember(env, current.guildId, winner.id);
    const roles = new Set((member.roles || []).map(String));
    roles.add(SELECT_BOARD_ROLE_ID);
    await setMemberRoles(env, current.guildId, winner.id, [...roles]);
  }
  await env.AUTH.delete("selectboard:current");
  const names = winners.length ? winners.map((row) => `<@${row.id}> (${row.count})`).join(", ") : "No one received a vote.";
  await discordApi(env, `/channels/${current.channelId}/messages`, {
    method: "POST",
    body: JSON.stringify({ content: `Select Board seated: ${names}` }),
  });
  return `Seated ${winners.length} member${winners.length === 1 ? "" : "s"}.`;
}


const HELP = {
  resident: [
    ["/help", "List the commands you can use."],
    ["/pay user amount [note]", "Pay another citizen from your vault. Both people see the receipt."],
    ["/act type", "Show your checking, savings, or loan balance."],
    ["/comp company action [style]", "Company tools. showoff is public. check, report, and chart are private."],
  ],
  police: [
    ["/jail user [reason]", "Store their roles, give jailed, criminal, and a prison ID."],
    ["/unjail user [scrub]", "Restore stored roles. Scrub also removes criminal."],
  ],
  admin: [
    ["/scrub user", "Remove the criminal role."],
    ["/selectboard start", "Clear the board and open a poll. Top 6 are seated."],
    ["/selectboard close", "Close the current poll and seat the winners."],
    ["/syncmembers", "Create accounts only for people who joined recently and do not already have one."],
  ],
};

function slashHelp(interaction) {
  const admin = isVaultAdminMember(interaction);
  const police = isPoliceMember(interaction);
  const lines = ["**Commands you can use**", ...HELP.resident.map(([c, d]) => `\`${c}\` — ${d}`)];
  if (police) lines.push("", "**Police**", ...HELP.police.map(([c, d]) => `\`${c}\` — ${d}`));
  if (admin) lines.push("", "**Vault admin**", ...HELP.admin.map(([c, d]) => `\`${c}\` — ${d}`));
  return ephemeral(lines.join("\n"));
}
