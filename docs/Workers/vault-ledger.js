/**
 * Working on github pages now
 * VAULT Ledger Worker (separate from verify-bot)
 *
 * Create a new Worker in Cloudflare, e.g. name: vault-ledger
 * Bind the SAME KV namespace as verify-bot, variable name: AUTH
 *
 * Secret DISCORD_BOT_TOKEN — same bot token as verify-bot (needed for live profile pictures)
 * Optional var:     CORS_ORIGIN = https://vvcm.pages.dev
 *
 * Endpoints:
 *   GET  /me
 *   GET  /me/activity
 *   GET  /me/gigs
 *   GET  /citizens
 *   GET  /account/:uuid
 *   POST /ledger/transfer
 *   POST /ledger/credit   (admin-style; protect later)
 *   POST /ledger/debit
 */

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(settleShiftPayroll(env).catch((e) => console.error("payroll", e)));
    ctx.waitUntil(settleWeeklyBank(env).catch((e) => console.error("weekly", e)));
  },

  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return cors(env, new Response(null, { status: 204 }));
    }

    try {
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
      if (url.pathname.startsWith("/account/") && request.method === "GET") {
        const uuid = url.pathname.slice("/account/".length);
        return cors(env, await accountByUuid(request, env, uuid));
      }
      if (url.pathname === "/ledger/transfer" && request.method === "POST") {
        return cors(env, await transfer(request, env));
      }
      if (url.pathname === "/ledger/queue" && request.method === "POST") {
        return cors(env, await applyQueue(request, env));
      }
      if (url.pathname === "/ledger/credit" && request.method === "POST") {
        return cors(env, await credit(request, env));
      }
      if (url.pathname === "/ledger/debit" && request.method === "POST") {
        return cors(env, await debit(request, env));
      }
      if (url.pathname === "/companies/apply" && request.method === "POST") {
        return cors(env, await companyApply(request, env));
      }
      if (url.pathname === "/companies/application/pending" && request.method === "GET") {
        return cors(env, await myPendingCompanyApp(request, env));
      }
      if (url.pathname === "/contracts" && request.method === "POST") {
        return cors(env, await createContract(request, env));
      }
      if (url.pathname === "/contracts" && request.method === "GET") {
        return cors(env, await listMyContracts(request, env));
      }
      if (url.pathname === "/me/companies" && request.method === "GET") {
        return cors(env, await meCompanies(request, env));
      }
      if (url.pathname === "/companies" && request.method === "GET") {
        return cors(env, await listCompaniesPublic(request, env));
      }
      if (url.pathname.startsWith("/companies/") && request.method === "GET") {
        const rest = url.pathname.slice("/companies/".length);
        if (rest === "mine/owner") {
          return cors(env, await mineOwnerCompany(request, env));
        }
        if (rest.endsWith("/contracts")) {
          const id = rest.slice(0, -"/contracts".length);
          return cors(env, await companyContracts(request, env, id));
        }
        if (rest.endsWith("/worker-view")) {
          const id = rest.slice(0, -"/worker-view".length);
          return cors(env, await workerView(request, env, id));
        }
        if (rest.endsWith("/ledger") && request.method === "GET") {
          const id = rest.slice(0, -"/ledger".length);
          return cors(env, await companyLedgerGet(request, env, id));
        }
        if (rest.endsWith("/jobs")) {
          const id = rest.slice(0, -"/jobs".length);
          return cors(env, await listCompanyJobs(request, env, id));
        }
        if (rest.endsWith("/reports")) {
          const id = rest.slice(0, -"/reports".length);
          return cors(env, await listCompanyReports(request, env, id));
        }
        return cors(env, await getCompany(request, env, rest));
      }
      if (url.pathname.startsWith("/companies/") && url.pathname.endsWith("/ledger") && request.method === "POST") {
        const id = url.pathname.slice("/companies/".length, -"/ledger".length);
        return cors(env, await companyLedgerPost(request, env, id));
      }
      if (url.pathname.startsWith("/companies/") && url.pathname.endsWith("/pay") && request.method === "POST") {
        const id = url.pathname.slice("/companies/".length, -"/pay".length);
        return cors(env, await companyPay(request, env, id));
      }
      if (url.pathname.startsWith("/companies/") && url.pathname.endsWith("/structure") && request.method === "POST") {
        const id = url.pathname.slice("/companies/".length, -"/structure".length);
        return cors(env, await updateCompanyStructure(request, env, id));
      }
      if (url.pathname.startsWith("/companies/") && url.pathname.endsWith("/payroll-mode") && request.method === "POST") {
        const id = url.pathname.slice("/companies/".length, -"/payroll-mode".length);
        return cors(env, await setPayrollMode(request, env, id));
      }
      if (url.pathname === "/me/payroll-notices" && request.method === "GET") {
        return cors(env, await payrollNotices(request, env));
      }
      if (url.pathname.startsWith("/companies/") && url.pathname.endsWith("/gov-request") && request.method === "POST") {
        const id = url.pathname.slice("/companies/".length, -"/gov-request".length);
        return cors(env, await createGovRequest(request, env, id));
      }
      if (url.pathname.startsWith("/contracts/") && url.pathname.endsWith("/respond") && request.method === "POST") {
        const id = url.pathname.slice("/contracts/".length, -"/respond".length);
        return cors(env, await respondContract(request, env, id));
      }
      if (url.pathname.startsWith("/contracts/") && url.pathname.endsWith("/close") && request.method === "POST") {
        const id = url.pathname.slice("/contracts/".length, -"/close".length);
        return cors(env, await closeContract(request, env, id));
      }
      if (url.pathname.startsWith("/contracts/") && request.method === "GET" && !url.pathname.endsWith("/chat")) {
        const id = url.pathname.slice("/contracts/".length).replace(/\/$/, "");
        if (id && !id.includes("/")) return cors(env, await getContract(request, env, id));
      }
      if (url.pathname === "/jobs" && request.method === "GET") {
        return cors(env, await listMyJobs(request, env));
      }
      if (url.pathname === "/jobs/offer" && request.method === "POST") {
        return cors(env, await createJobOffer(request, env));
      }
      if (url.pathname === "/jobs/apply" && request.method === "POST") {
        return cors(env, await createJobApplication(request, env));
      }
      if (url.pathname.startsWith("/jobs/") && url.pathname.endsWith("/respond") && request.method === "POST") {
        const id = url.pathname.slice("/jobs/".length, -"/respond".length);
        return cors(env, await respondJob(request, env, id));
      }
      if (url.pathname.startsWith("/companies/") && url.pathname.endsWith("/jobs") && request.method === "GET") {
        const id = url.pathname.slice("/companies/".length, -"/jobs".length);
        return cors(env, await listCompanyJobs(request, env, id));
      }
      if (url.pathname === "/reports" && request.method === "POST") {
        return cors(env, await submitShiftReport(request, env));
      }
      if (url.pathname === "/feedback" && request.method === "POST") {
        return cors(env, await submitFeedback(request, env));
      }
      if (url.pathname === "/reports/mine" && request.method === "GET") {
        return cors(env, await myShiftReports(request, env));
      }
      if (url.pathname.startsWith("/companies/") && url.pathname.endsWith("/reports") && request.method === "GET") {
        const id = url.pathname.slice("/companies/".length, -"/reports".length);
        return cors(env, await listCompanyReports(request, env, id));
      }
      if (url.pathname.startsWith("/reports/") && url.pathname.endsWith("/reject") && request.method === "POST") {
        const id = url.pathname.slice("/reports/".length, -"/reject".length);
        return cors(env, await rejectShiftReport(request, env, id));
      }
      if (url.pathname === "/payroll/run" && request.method === "POST") {
        return cors(env, await runPayrollNow(request, env));
      }
      if (url.pathname === "/bank/rates" && request.method === "GET") {
        return cors(env, await bankRates(request, env));
      }
      if (url.pathname === "/bank/rates" && request.method === "POST") {
        return cors(env, await setBankRates(request, env));
      }
      if (url.pathname === "/bank/accounts" && request.method === "GET") {
        return cors(env, await bankAccounts(request, env));
      }
      if (url.pathname === "/bank/accounts" && request.method === "POST") {
        return cors(env, await openBankAccount(request, env));
      }
      if (url.pathname === "/bank/accounts/transfer" && request.method === "POST") {
        return cors(env, await bankTransfer(request, env));
      }
      if (url.pathname === "/bank/loans" && request.method === "GET") {
        return cors(env, await bankLoans(request, env));
      }
      if (url.pathname === "/bank/loans" && request.method === "POST") {
        return cors(env, await openBankLoan(request, env));
      }
      return cors(env, json({ ok: true, service: "vault-ledger" }));
    } catch (e) {
      return cors(env, json({ error: String(e.message || e) }, 500));
    }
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

function avatarUrl(discordId, avatarHash) {
  if (avatarHash) {
    const ext = String(avatarHash).startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${discordId}/${avatarHash}.${ext}?size=128`;
  }
  try {
    const idx = Number(BigInt(discordId) >> 22n) % 6;
    return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
  } catch {
    return "https://cdn.discordapp.com/embed/avatars/0.png";
  }
}

async function fetchDiscordUser(env, discordId) {
  if (!env.DISCORD_BOT_TOKEN || !discordId) return null;
  const res = await fetch(`https://discord.com/api/v10/users/${discordId}`, {
    headers: { Authorization: `Bot ${String(env.DISCORD_BOT_TOKEN).trim()}` },
  });
  if (!res.ok) return null;
  return res.json();
}

const ADMIN_DISCORD_IDS = ["709539702599974953", "1264679298980249791"];
const MAYOR_ROLE_ID = "1460666062981824643";
const ADMIN_NAMES = [];

function normCompanyName(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}


function coOwnerNames(co) {
  const list = Array.isArray(co?.coOwners) ? co.coOwners : [];
  return list
    .map((x) => String(typeof x === "string" ? x : x.username || x.handle || "").toLowerCase())
    .filter(Boolean);
}


function normId(s) {
  return String(s || "").toLowerCase().replace(/^@/, "").trim();
}

function memberNames(m) {
  if (typeof m === "string") return [normId(m)].filter(Boolean);
  return [m?.username, m?.handle, m?.name, m?.displayName]
    .map(normId)
    .filter(Boolean);
}

function rosterMembership(co, uname, aliases = []) {
  const wanted = new Set([normId(uname), ...aliases.map(normId)].filter(Boolean));
  if (!wanted.size || !co) return null;
  const matches = (m) => memberNames(m).some((n) => wanted.has(n));
  for (const dept of co.departments || []) {
    const deptName = dept.name || "General";
    for (const m of dept.members || []) {
      if (matches(m)) {
        return {
          role: (typeof m === "object" && (m.role || m.name)) || "Worker",
          department: deptName,
          salary: Number((typeof m === "object" && (m.salary || m.rate)) || 0) || 0,
        };
      }
    }
    const roles = [];
    walkRoles(dept.roles || dept.jobs || [], (role) => roles.push(role));
    for (const role of roles) {
      for (const m of role.members || role.assignees || []) {
        if (!matches(m)) continue;
        return {
          role: role.role || role.name || "Worker",
          department: deptName,
          salary: Number(role.salary || 0) || 0,
        };
      }
    }
  }
  return null;
}

function collectRosterMembers(co) {
  const out = [];
  const seen = new Set();
  const push = (username, role, department, salary) => {
    username = normId(username);
    if (!username || seen.has(username)) return;
    seen.add(username);
    out.push({ username, role, department, salary: Number(salary || 0) || 0 });
  };
  for (const dept of co?.departments || []) {
    const deptName = dept.name || "General";
    for (const m of dept.members || []) {
      const username = typeof m === "string" ? m : (m.username || m.handle || m.name);
      push(username, (typeof m === "object" && m.role) || "Worker", deptName, typeof m === "object" ? m.salary || m.rate : 0);
    }
    const roles = [];
    walkRoles(dept.roles || dept.jobs || [], (role) => roles.push(role));
    for (const role of roles) {
      for (const m of role.members || role.assignees || []) {
        const username = typeof m === "string" ? m : (m.username || m.handle || m.name);
        push(username, role.role || role.name || "Worker", deptName, role.salary || 0);
      }
    }
  }
  return out;
}

async function syncRosterToCitizens(env, co) {
  for (const m of collectRosterMembers(co)) {
    const citizen = await loadCitizen(env, m.username);
    if (!citizen) continue;
    citizen.gigs = Array.isArray(citizen.gigs) ? citizen.gigs : [];
    const existing = citizen.gigs.find((g) => g.companyId === co.id);
    if (existing) {
      existing.role = m.role;
      existing.department = m.department;
      existing.salary = m.salary;
      existing.company = co.name;
    } else {
      citizen.gigs.push({
        companyId: co.id,
        company: co.name,
        role: m.role,
        department: m.department,
        salary: m.salary,
        href: "worker-overview.html?id=" + encodeURIComponent(co.id),
      });
    }
    await saveCitizen(env, citizen);
  }
}

function isCoOwnerOf(co, uname) {
  const u = String(uname || "").toLowerCase();
  if (!u) return false;
  if (String(co?.owner || "").toLowerCase() === u) return true;
  return coOwnerNames(co).includes(u);
}

async function hasMayorRole(env, discordId) {
  const id = String(discordId || "");
  if (!/^\d{17,20}$/.test(id)) return false;
  const cached = await env.AUTH.get(`mayor:${id}`);
  if (cached === "1") return true;
  if (cached === "0") return false;
  const guildId = env.DISCORD_GUILD_ID || await env.AUTH.get("config:guildId");
  if (!env.DISCORD_BOT_TOKEN || !guildId) {
    const list = (await env.AUTH.get("directory:mayors", "json")) || [];
    return (Array.isArray(list) ? list : []).map(String).includes(id);
  }
  const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members/${id}`, {
    headers: { Authorization: `Bot ${String(env.DISCORD_BOT_TOKEN).trim()}` },
  });
  if (!res.ok) return false;
  const member = await res.json().catch(() => ({}));
  const has = Array.isArray(member.roles) && member.roles.map(String).includes(MAYOR_ROLE_ID);
  await env.AUTH.put(`mayor:${id}`, has ? "1" : "0", { expirationTtl: 180 });
  return has;
}

async function isAdminUser(env, username) {
  const uname = String(username || "").toLowerCase();
  if (!uname) return false;
  const c = await loadCitizen(env, uname);
  if (!c) return false;
  const id = String(c.discordId || "");
  if (ADMIN_DISCORD_IDS.includes(id)) return true;
  if (await hasMayorRole(env, id)) return true;
  return false;
}

async function resolveCitizen(env, ref) {
  const raw = String(ref || "").trim();
  if (!raw) return null;
  const byName = await loadCitizen(env, raw.toLowerCase());
  if (byName) return byName;
  const username = await env.AUTH.get(`uuid:${raw}`);
  return username ? loadCitizen(env, username) : null;
}

async function appendCityTransfer(env, entry) {
  const list = (await env.AUTH.get("city:transfers", "json")) || [];
  list.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), ...entry });
  await env.AUTH.put("city:transfers", JSON.stringify(list.slice(0, 500)));
}

async function loadCitizen(env, username) {
  return env.AUTH.get(`citizen:${String(username).toLowerCase()}`, "json");
}

async function saveCitizen(env, citizen) {
  const username = String(citizen.username || citizen.handle || "").toLowerCase();
  citizen.username = username;
  await env.AUTH.put(`citizen:${username}`, JSON.stringify(citizen));
  if (citizen.uuid) await env.AUTH.put(`uuid:${citizen.uuid}`, username);
  // keep directory in sync for admin lists / pay search
  try {
    const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
    const idx = dir.findIndex((c) => String(c.username || "").toLowerCase() === username);
    const row = {
      username,
      displayName: citizen.displayName || username,
      uuid: citizen.uuid,
      balance: citizen.balance ?? 0,
      handle: citizen.handle || username,
    };
    if (idx >= 0) dir[idx] = { ...dir[idx], ...row };
    else dir.push(row);
    await env.AUTH.put("directory:citizens", JSON.stringify(dir));
  } catch (_) {}
}

async function ensureLedgerFields(env, citizen) {
  let changed = false;
  if (!citizen.uuid) {
    citizen.uuid = crypto.randomUUID();
    changed = true;
  }
  if (typeof citizen.balance !== "number") {
    citizen.balance = 0;
    changed = true;
  }
  if (!citizen.createdAt) {
    citizen.createdAt = new Date().toISOString();
    changed = true;
  }

  // Refresh Discord profile when bot token is available
  if (citizen.discordId && env.DISCORD_BOT_TOKEN) {
    const du = await fetchDiscordUser(env, citizen.discordId);
    if (du) {
      citizen.displayName = du.global_name || du.username || citizen.displayName;
      citizen.handle = du.username || citizen.handle;
      citizen.avatarHash = du.avatar || null;
      citizen.avatar = avatarUrl(citizen.discordId, du.avatar);
      changed = true;
    }
  }
  if (!citizen.avatar && citizen.discordId) {
    citizen.avatar = avatarUrl(citizen.discordId, citizen.avatarHash);
    changed = true;
  }

  if (changed) await saveCitizen(env, citizen);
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
    joined: c.joined || (c.createdAt ? String(c.createdAt).slice(0, 10) : null),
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

async function me(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  let citizen = await loadCitizen(env, s.session.discordUsername);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  citizen = await ensureLedgerFields(env, citizen);

  // Keep session uuid in sync
  if (s.session.uuid !== citizen.uuid) {
    s.session.uuid = citizen.uuid;
    await env.AUTH.put(`session:${s.token}`, JSON.stringify(s.session), {
      expirationTtl: 604800,
    });
  }

  return json(publicCitizen(citizen));
}

async function meActivity(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);

  let uuid = s.session.uuid;
  if (!uuid) {
    const c = await loadCitizen(env, s.session.discordUsername);
    uuid = c?.uuid;
  }
  if (!uuid) return json({ items: [] });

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
  let items = Array.isArray(citizen?.gigs) ? citizen.gigs.slice() : [];
  // Also surface owned companies
  const cos = Array.isArray(citizen?.companies) ? citizen.companies : [];
  for (const c of cos) {
    if (!items.some((g) => g.companyId === c.id)) {
      items.push({
        companyId: c.id,
        company: c.name,
        role: c.role || "Owner",
        href: "owner-overview?id=" + encodeURIComponent(c.id),
      });
    }
  }
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const aliases = [uname, citizen?.username, citizen?.handle, citizen?.displayName, citizen?.name];
  const companies = Array.isArray(dir) ? dir : [];
  let dirty = false;
  for (const co of companies) {
    if (!co?.id) continue;
    if (items.some((g) => g.companyId === co.id)) continue;
    const full = (await env.AUTH.get(`company:${co.id}`, "json")) || co;
    const owner = aliases.some((a) => normId(a) && normId(a) === normId(full.owner || co.owner));
    const coOwn = aliases.some((a) => a && isCoOwnerOf(full, normId(a)));
    const hit = rosterMembership(full, uname, aliases);
    if (!owner && !coOwn && !hit) continue;
    const gig = {
      companyId: co.id,
      company: full.name || co.name,
      role: owner ? "Owner" : coOwn ? "Co-owner" : hit.role,
      department: hit?.department,
      salary: hit?.salary,
      href: (owner || coOwn)
        ? "owner-overview.html?id=" + encodeURIComponent(co.id)
        : "worker-overview.html?id=" + encodeURIComponent(co.id),
    };
    items.push(gig);
    if (citizen && !owner && !coOwn) {
      citizen.gigs = Array.isArray(citizen.gigs) ? citizen.gigs : [];
      if (!citizen.gigs.some((g) => g.companyId === co.id)) {
        citizen.gigs.push(gig);
        dirty = true;
      }
    }
  }
  if (dirty && citizen) await saveCitizen(env, citizen);
  return json({ items });
}

async function listCitizens(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const admin = await isAdminUser(env, s.session.discordUsername);
  const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
  const items = [];
  for (const row of dir) {
    const username = String(row.username || row.handle || "").toLowerCase();
    let live = username ? await loadCitizen(env, username) : null;
    const c = live || row;
    if (!c.uuid && live) {
      c.uuid = crypto.randomUUID();
      await saveCitizen(env, c);
    }
    const displayName = c.displayName || "Citizen";
    if (admin) {
      items.push({
        username: String(c.username || username || "").toLowerCase(),
        displayName,
        name: displayName,
        handle: c.handle || username,
        uuid: c.uuid || row.uuid,
        discordId: c.discordId || "",
      });
    } else if (c.uuid) {
      items.push({ uuid: c.uuid, displayName, name: displayName });
    }
  }
  return json({ items });
}

async function accountByUuid(request, env, uuid) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const me = await loadCitizen(env, s.session.discordUsername);
  const admin = await isAdminUser(env, s.session.discordUsername);
  if (!admin && String(me?.uuid || "") !== String(uuid)) return json({ error: "Forbidden" }, 403);
  const username = await env.AUTH.get(`uuid:${uuid}`);
  if (!username) return json({ error: "Unknown uuid" }, 404);
  let citizen = await loadCitizen(env, username);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  citizen = await ensureLedgerFields(env, citizen);
  return json(publicCitizen(citizen));
}


async function applyQueue(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const body = await request.json().catch(() => ({}));
  const items = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
  const from = await loadCitizen(env, s.session.discordUsername);
  if (!from) return json({ error: "Citizen not found" }, 404);
  await ensureLedgerFields(env, from);
  const doneKey = `queue_done:${String(from.username).toLowerCase()}`;
  const done = new Set((await env.AUTH.get(doneKey, "json")) || []);
  const results = [];
  let stopped = false;
  for (const item of items) {
    const id = String(item.id || "");
    const kind = String(item.kind || "");
    const amount = Number(item.body?.amount || item.debit || 0);
    if (!id) {
      results.push({ id, valid: false, reason: "Missing request id." });
      continue;
    }
    if (done.has(id)) {
      results.push({ id, valid: true, reason: "Already applied. Not applied again.", code: "VAULT-DUP" });
      continue;
    }
    if (kind !== "transfer") {
      results.push({ id, valid: false, reason: "This queued action is not a payment, so it was left for its own page." });
      continue;
    }
    if (stopped) {
      results.push({ id, valid: false, reason: "Skipped because an earlier payment would have gone below zero.", code: "VAULT-NEG" });
      continue;
    }
    const toUsername = String(item.body?.toUsername || item.body?.to || "").trim().toLowerCase();
    const note = String(item.body?.note || "Queued transfer").slice(0, 120);
    if (!toUsername || !(amount > 0)) {
      results.push({ id, valid: false, reason: "Invalid payment. A recipient and a positive amount are required." });
      stopped = true;
      continue;
    }
    if ((from.balance || 0) < amount) {
      results.push({
        id,
        valid: false,
        reason: "Not applied. This payment would make the balance negative. Balance is " + Number(from.balance || 0) + ".",
        code: "VAULT-NEG",
      });
      stopped = true;
      continue;
    }
    const to = await resolveCitizen(env, toUsername);
    if (!to) {
      results.push({ id, valid: false, reason: "Recipient was not found." });
      continue;
    }
    if (to.testAccount || from.testAccount) {
      results.push({ id, valid: false, reason: "The test account cannot send or receive money." });
      continue;
    }
    from.balance = Number(from.balance || 0) - amount;
    to.balance = Number(to.balance || 0) + amount;
    await saveCitizen(env, to);
    await appendTx(env, from.uuid, {
      type: "transfer_out",
      label: `Transfer to ${to.displayName || to.username}`,
      amount: -amount,
      note,
      counterparty: to.uuid,
      queueId: id,
    });
    await appendTx(env, to.uuid, {
      type: "transfer_in",
      label: `Transfer from ${from.displayName || from.username}`,
      amount,
      note,
      counterparty: from.uuid,
      queueId: id,
    });
    done.add(id);
    results.push({ id, valid: true, reason: "Applied.", code: "VAULT-OK" });
  }
  await saveCitizen(env, from);
  await env.AUTH.put(doneKey, JSON.stringify([...done].slice(-200)));
  return json({ results, balance: from.balance });
}

async function transfer(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);

  const body = await request.json().catch(() => ({}));
  const toUsername = String(body.toUsername || body.to || "").trim().toLowerCase();
  const amount = Number(body.amount);
  const note = String(body.note || "Transfer").slice(0, 120);
  if (!toUsername || !(amount > 0) || !Number.isFinite(amount)) {
    return json({ error: "Invalid transfer" }, 400);
  }

  const from = await loadCitizen(env, s.session.discordUsername);
  const to = await resolveCitizen(env, toUsername);
  if (!from || !to) return json({ error: "Citizen not found" }, 404);

  await ensureLedgerFields(env, from);
  await ensureLedgerFields(env, to);

  if ((from.balance || 0) < amount) {
    return json({ error: "Insufficient balance" }, 400);
  }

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
    amount,
    note,
    counterparty: from.uuid,
  });
  await appendCityTransfer(env, {
    type: "citizen_transfer",
    label: `${from.displayName || from.username} → ${to.displayName || to.username}`,
    amount,
    note,
    from: from.username,
    to: to.username,
  });

  return json({ ok: true, balance: from.balance });
}

async function credit(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  if (!(await isAdminUser(env, s.session.discordUsername))) return json({ error: "Forbidden" }, 403);
  const body = await request.json().catch(() => ({}));
  const username = String(body.username || "").trim().toLowerCase();
  const amount = Number(body.amount);
  const label = String(body.label || "Credit").slice(0, 120);
  if (!username || !(amount > 0)) return json({ error: "Invalid credit" }, 400);

  let citizen = await loadCitizen(env, username);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  citizen = await ensureLedgerFields(env, citizen);
  citizen.balance = Number(citizen.balance || 0) + amount;
  await saveCitizen(env, citizen);
  await appendTx(env, citizen.uuid, { type: "credit", label, amount });
  return json({ ok: true, balance: citizen.balance, uuid: citizen.uuid });
}

async function debit(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  if (!(await isAdminUser(env, s.session.discordUsername))) return json({ error: "Forbidden" }, 403);
  const body = await request.json().catch(() => ({}));
  const username = String(body.username || "").trim().toLowerCase();
  const amount = Number(body.amount);
  const label = String(body.label || "Debit").slice(0, 120);
  if (!username || !(amount > 0)) return json({ error: "Invalid debit" }, 400);

  let citizen = await loadCitizen(env, username);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  citizen = await ensureLedgerFields(env, citizen);
  if ((citizen.balance || 0) < amount) return json({ error: "Insufficient balance" }, 400);
  citizen.balance = Number(citizen.balance || 0) - amount;
  await saveCitizen(env, citizen);
  await appendTx(env, citizen.uuid, { type: "debit", label, amount: -amount });
  return json({ ok: true, balance: citizen.balance, uuid: citizen.uuid });
}



async function normalizeCoOwners(env, list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const ref = typeof raw === "string" ? raw : (raw.username || raw.uuid || raw.id || "");
    const citizen = await resolveCitizen(env, ref);
    const username = String(citizen?.username || "").toLowerCase();
    if (username && !out.includes(username)) out.push(username);
  }
  return out;
}

async function companyApply(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const username = String(s.session.discordUsername || "").toLowerCase();
  let citizen = await loadCitizen(env, username);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  citizen = await ensureLedgerFields(env, citizen);

  const body = await request.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  if (!name) return json({ error: "Company name required" }, 400);
  const want = normCompanyName(name);
  const existingCos = (await env.AUTH.get("directory:companies", "json")) || [];
  if (existingCos.some((c) => normCompanyName(c.name) === want)) {
    return json({ error: "A company with that name already exists." }, 409);
  }

  const personalFunds = Math.max(0, Number(body.personalFunds || 0) || 0);
  const requested = Math.max(0, Number(body.requested || body.startingFunds || 0) || 0);

  const appsExisting = (await env.AUTH.get("directory:applications", "json")) || [];
  const nameTakenPending = appsExisting.find(
    (a) =>
      String(a.status || "pending").toLowerCase() === "pending" &&
      normCompanyName(a.companyName || a.name) === want
  );
  if (nameTakenPending) {
    return json({ error: "A pending application already uses that company name." }, 409);
  }
  const pending = appsExisting.find(
    (a) =>
      String(a.applicant || "").toLowerCase() === username &&
      String(a.status || "pending").toLowerCase() === "pending"
  );
  if (pending) {
    return json({
      error: "You already have a company application pending review. Wait for it to be approved or rejected before submitting another.",
      pendingId: pending.id,
      pendingName: pending.companyName || pending.name,
    }, 409);
  }

  if (personalFunds > 0 && Number(citizen.balance || 0) < personalFunds) {
    return json({ error: "Insufficient balance for personal contribution" }, 400);
  }

  // Hold personal funds: debit now so they can't double-spend while pending
  if (personalFunds > 0) {
    citizen.balance = Number(citizen.balance || 0) - personalFunds;
    await saveCitizen(env, citizen);
    await appendTx(env, citizen.uuid, {
      type: "company_pledge",
      label: `Company application pledge · ${name}`,
      amount: -personalFunds,
    });
  }

  const id = crypto.randomUUID();
  const app = {
    id,
    companyName: name,
    name,
    description: String(body.description || "").slice(0, 2000),
    applicant: username,
    applicantDisplay: citizen.displayName || username,
    coOwners: await normalizeCoOwners(env, body.coOwners),
    departments: Array.isArray(body.departments) ? body.departments : [],
    application: String(body.application || "").slice(0, 4000),
    personalFunds,
    requested,
    startingFunds: personalFunds, // base capital held; admin may add more on approve
    status: "pending",
    submitted: new Date().toISOString(),
    at: new Date().toISOString(),
  };
  const logo = String(body.logo || "").trim();
  if (logo.startsWith("data:image/") && logo.length < 400000) {
    app.logo = logo;
  }

  const apps = (await env.AUTH.get("directory:applications", "json")) || [];
  const slim = { ...app };
  delete slim.logo;
  apps.unshift(slim);
  await env.AUTH.put("directory:applications", JSON.stringify(apps.slice(0, 200)));
  await env.AUTH.put(`application:${id}`, JSON.stringify(app));

  return json({ ok: true, application: app, balance: citizen.balance });
}

async function createContract(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const username = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));

  const target = String(body.target || "").trim();
  if (!target) return json({ error: "target required" }, 400);

  const id = crypto.randomUUID();
  const contract = {
    id,
    from: username,
    targetType: body.targetType || "resident",
    target,
    payType: body.payType || "hourly",
    rate: body.rate != null ? Number(body.rate) : null,
    total: body.total != null ? Number(body.total) : null,
    duration: Number(body.duration) || 1,
    unit: body.unit || "days",
    description: String(body.description || "").slice(0, 2000),
    access: Array.isArray(body.access) ? body.access : [],
    companyId: body.companyId || null,
    companyName: body.companyName || null,
    status: "pending",
    sentAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
  };

  const data = (await env.AUTH.get("directory:contracts", "json")) || { active: [], pending: [] };
  data.pending = data.pending || [];
  data.pending.unshift(contract);
  await env.AUTH.put("directory:contracts", JSON.stringify(data));
  await env.AUTH.put(`contract:${id}`, JSON.stringify(contract));

  return json({ ok: true, contract });
}

async function listMyContracts(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const username = String(s.session.discordUsername || "").toLowerCase();
  const data = (await env.AUTH.get("directory:contracts", "json")) || { active: [], pending: [] };
  const mine = (list) =>
    (list || []).filter(
      (c) =>
        String(c.from || "").toLowerCase() === username ||
        String(c.target || "").toLowerCase() === username
    );
  return json({
    active: mine(data.active),
    pending: mine(data.pending),
    past: mine(data.past),
  });
}


async function meCompanies(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const citizen = await loadCitizen(env, uname);
  const items = [];
  const seen = new Set();

  const push = async (id, role) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    const co = (await env.AUTH.get(`company:${id}`, "json")) || null;
    if (co) {
      items.push({ ...co, role: role || "member" });
      return;
    }
    const dir = (await env.AUTH.get("directory:companies", "json")) || [];
    const row = dir.find((c) => c.id === id);
    if (row) items.push({ ...row, role: role || "member" });
  };

  for (const c of citizen?.companies || []) await push(c.id, c.role || "owner");
  for (const g of citizen?.gigs || []) if (g.companyId) await push(g.companyId, g.role || "member");

  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const companies = Array.isArray(dir) ? dir : [];
  for (const co of companies) {
    if (String(co.owner || "").toLowerCase() === uname) await push(co.id, "owner");
    else if (isCoOwnerOf(co, uname)) await push(co.id, "co-owner");
    else {
      const full = (await env.AUTH.get(`company:${co.id}`, "json")) || co;
      const aliases = [uname, citizen?.username, citizen?.handle, citizen?.displayName, citizen?.name];
      const hit = rosterMembership(full, uname, aliases);
      if (hit) await push(co.id, hit.role);
    }
  }
  return json({ items });
}

function isVaultCompany(co) {
  const name = normCompanyName(co?.name).replace(/[™®©℠]/g, "").trim();
  return name === "vault" || name.startsWith("vault ");
}

function companyOpenings(co) {
  const openings = [];
  for (const dept of co?.departments || []) {
    const roles = [];
    walkRoles(dept.roles || dept.jobs || [], (role) => roles.push(role));
    for (const role of roles) {
      const amount = Number(role.amount || role.openings || 0);
      if (!(amount > 0)) continue;
      const filled = (role.members || role.assignees || []).length;
      const open = Math.max(0, amount - filled);
      if (open > 0 && (role.role || role.name)) {
        openings.push({
          title: role.role || role.name,
          open,
          department: dept.name || "General",
          salary: Number(role.salary || 0) || 0,
        });
      }
    }
  }
  return openings;
}

async function listCompaniesPublic(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const items = [];
  for (const row of Array.isArray(dir) ? dir : []) {
    const full = (await env.AUTH.get(`company:${row.id}`, "json")) || row;
    items.push({
      id: full.id || row.id,
      name: full.name || row.name,
      description: full.description || row.description || "",
      status: full.status || row.status || "Active",
      openings: companyOpenings(full),
      public: isVaultCompany(full),
    });
  }
  return json({ items });
}

async function getCompany(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  id = decodeURIComponent(id);
  let co = await env.AUTH.get(`company:${id}`, "json");
  if (!co) {
    const dir = (await env.AUTH.get("directory:companies", "json")) || [];
    co = dir.find((c) => c.id === id) || null;
  }
  if (!co) return json({ error: "Company not found" }, 404);

  const uname = String(s.session.discordUsername || "").toLowerCase();
  const admin = await isAdminUser(env, uname);
  const isOwner = String(co.owner || "").toLowerCase() === uname;
  const isCo = isCoOwnerOf(co, uname);
  if (!admin && !isOwner && !isCo && !isVaultCompany(co)) {
    const citizen = await loadCitizen(env, uname);
    const linked = (citizen?.companies || []).some((c) => c.id === id) ||
      (citizen?.gigs || []).some((g) => g.companyId === id);
    if (!linked) return json({ error: "Forbidden" }, 403);
  }
  return json({
    id: co.id,
    name: co.name,
    description: co.description || "",
    owner: co.owner,
    balance: co.balance ?? 0,
    staff: co.staff ?? 1,
    status: co.status || "Active",
    departments: co.departments || [],
    coOwners: co.coOwners || [],
    createdAt: co.createdAt || null,
    role: isOwner ? "owner" : (coOwnerNames(co).includes(uname) ? "co-owner" : (admin ? "admin" : "member")),
    viewingAsAdmin: admin && !isOwner && !coOwnerNames(co).includes(uname),
    logo: co.logo || "",
  });
}

async function mineOwnerCompany(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const owned = dir.filter((c) => String(c.owner || "").toLowerCase() === uname);
  if (!owned.length) return json({ error: "No owned company" }, 404);
  return getCompany(request, env, owned[0].id);
}

async function companyContracts(request, env, companyId) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const data = (await env.AUTH.get("directory:contracts", "json")) || { active: [], pending: [] };
  const match = (c) =>
    String(c.companyId || "") === companyId ||
    String(c.from || "").toLowerCase() === uname ||
    String(c.target || "").toLowerCase() === uname;
  return json({
    active: (data.active || []).filter(match),
    past: (data.past || []).filter(match),
    outgoing: (data.pending || []).filter((c) => String(c.from || "").toLowerCase() === uname),
    incoming: (data.pending || []).filter((c) => String(c.target || "").toLowerCase() === uname),
  });
}


async function workerView(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  id = decodeURIComponent(String(id || "").replace(/\/$/, ""));
  const uname = String(s.session.discordUsername || "").toLowerCase();
  let citizen = await loadCitizen(env, uname);
  if (!citizen) return json({ error: "Citizen not found" }, 404);

  let co = await env.AUTH.get(`company:${id}`, "json");
  if (!co) {
    const dir = (await env.AUTH.get("directory:companies", "json")) || [];
    co = dir.find((c) => c.id === id) || null;
  }
  if (!co) return json({ error: "Company not found" }, 404);

  const gig =
    (citizen.gigs || []).find((g) => g.companyId === id) ||
    (citizen.companies || []).find((c) => c.id === id) ||
    null;

  // Allow owners to open worker view too; otherwise require membership
  const isOwner = String(co.owner || "").toLowerCase() === uname;
  if (!gig && !isOwner) {
    return json({ error: "You are not a member of this company" }, 403);
  }

  const role = gig?.role || (isOwner ? "Owner" : "Worker");
  const department = gig?.department || gig?.dept || "General";
  const salary = Number(gig?.salary ?? gig?.rate ?? 0);

  // Build department roster from company departments if staff assignments exist
  let roster = [];
  const depts = Array.isArray(co.departments) ? co.departments : [];
  const dept = depts.find(
    (d) => String(d.name || "").toLowerCase() === String(department).toLowerCase()
  );
  if (dept && Array.isArray(dept.members)) {
    roster = dept.members.map((m) => ({
      name: m.name || m.displayName || m.username,
      handle: m.handle || m.username || "",
      role: m.role || "",
      rate: m.salary ?? m.rate ?? null,
      isYou: String(m.username || m.handle || "").toLowerCase() === uname,
    }));
  }
  // Always include current worker
  if (!roster.some((r) => r.isYou)) {
    roster.unshift({
      name: citizen.displayName || citizen.username,
      handle: citizen.handle || citizen.username,
      role,
      rate: salary || null,
      isYou: true,
    });
  }

  return json({
    id: co.id,
    name: co.name,
    description: co.description || "",
    logo: co.logo || "",
    role,
    department,
    salary,
    salaryNote: gig?.salaryNote || null,
    roster,
    // never expose company balance on worker view
  });
}


async function loadCompanyRecord(env, id) {
  id = decodeURIComponent(String(id || "").replace(/\/$/, ""));
  let co = await env.AUTH.get(`company:${id}`, "json");
  if (!co) {
    const dir = (await env.AUTH.get("directory:companies", "json")) || [];
    co = dir.find((c) => c.id === id) || null;
  }
  return co;
}

async function saveCompanyRecord(env, co) {
  if (!co?.id) return;
  await env.AUTH.put(`company:${co.id}`, JSON.stringify(co));
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const idx = dir.findIndex((c) => c.id === co.id);
  const row = {
    id: co.id,
    name: co.name,
    owner: co.owner,
    balance: co.balance ?? 0,
    staff: co.staff ?? 1,
    status: co.status || "Active",
    href: co.href || ("owner-overview?id=" + encodeURIComponent(co.id)),
    description: co.description || "",
  };
  if (idx >= 0) dir[idx] = { ...dir[idx], ...row };
  else dir.push(row);
  await env.AUTH.put("directory:companies", JSON.stringify(dir));
}

async function appendCompanyTx(env, companyId, entry) {
  const key = `ctx:${companyId}`;
  const list = (await env.AUTH.get(key, "json")) || [];
  list.unshift({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    ...entry,
  });
  await env.AUTH.put(key, JSON.stringify(list.slice(0, 200)));
  return list[0];
}

async function assertCompanyAccess(env, co, uname, { ownerOnly = false } = {}) {
  if (!co) return { error: json({ error: "Company not found" }, 404) };
  const admin = await isAdminUser(env, uname);
  const isOwner = String(co.owner || "").toLowerCase() === uname || admin;
  const cos = Array.isArray(co.coOwners)
    ? co.coOwners.map((x) => String(typeof x === "string" ? x : x.username || "").toLowerCase())
    : [];
  if (ownerOnly) {
    if (!isOwner && !cos.includes(uname) && !admin) return { error: json({ error: "Forbidden" }, 403) };
  }
  return { isOwner, admin };
}

async function companyLedgerGet(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const co = await loadCompanyRecord(env, id);
  const gate = await assertCompanyAccess(env, co, uname, { ownerOnly: false });
  if (gate.error) {
    // members can view? only owner for full ledger - workers use personal pay
    // allow owner and co-owners only
    return gate.error;
  }
  // require owner for full company ledger
  if (!gate.isOwner) {
    const citizen = await loadCitizen(env, uname);
    const linked = (citizen?.companies || []).some((c) => c.id === co.id && String(c.role || "").toLowerCase() === "owner");
    if (!linked && String(co.owner || "").toLowerCase() !== uname) {
      return json({ error: "Forbidden" }, 403);
    }
  }
  const list = (await env.AUTH.get(`ctx:${co.id}`, "json")) || [];
  return json({ items: list, balance: co.balance ?? 0 });
}

async function companyLedgerPost(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const co = await loadCompanyRecord(env, id);
  const gate = await assertCompanyAccess(env, co, uname, { ownerOnly: true });
  if (gate.error) return gate.error;

  const body = await request.json().catch(() => ({}));
  const type = String(body.type || "expense").toLowerCase();
  const label = String(body.label || body.detail || type).slice(0, 200);
  let amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount === 0) return json({ error: "Invalid amount" }, 400);

  // Owners cannot mint money. Income/seed/deposit are rejected from this endpoint.
  if (["income", "deposit", "transfer_in", "seed", "credit"].includes(type)) {
    return json({ error: "Cannot add funds from thin air. Use company pay to send existing company balance." }, 400);
  }
  if (amount > 0) amount = -Math.abs(amount);

  const next = Number(co.balance || 0) + amount;
  if (next < 0) return json({ error: "Insufficient company balance" }, 400);
  co.balance = next;
  await saveCompanyRecord(env, co);
  const entry = await appendCompanyTx(env, co.id, {
    type,
    label,
    amount,
    by: uname,
  });
  return json({ ok: true, balance: co.balance, entry });
}


async function getContract(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  id = decodeURIComponent(id);
  const c = await env.AUTH.get(`contract:${id}`, "json");
  if (!c) return json({ error: "Contract not found" }, 404);
  return json(c);
}

function contractPayoutAmount(c) {
  if (Number(c.total) > 0) return Math.round(Number(c.total) * 100) / 100;
  if (Number(c.rate) > 0 && Number(c.duration) > 0) return Math.round(Number(c.rate) * Number(c.duration) * 100) / 100;
  return 0;
}

async function closeContract(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  id = decodeURIComponent(id);
  const body = await request.json().catch(() => ({}));
  const payout = body.payout === true || String(body.payout || "").toLowerCase() === "yes";
  const data = (await env.AUTH.get("directory:contracts", "json")) || { active: [], pending: [], past: [] };
  data.active = data.active || [];
  data.past = data.past || [];
  const idx = data.active.findIndex((c) => c.id === id);
  const stored = await env.AUTH.get(`contract:${id}`, "json");
  const c = idx >= 0 ? data.active[idx] : stored;
  if (!c || c.status === "closed") return json({ error: "Active contract not found" }, 404);
  let allowed = String(c.from || "").toLowerCase() === uname;
  if (!allowed && c.companyId) {
    const co = await loadCompanyRecord(env, c.companyId);
    allowed = !!co && (String(co.owner || "").toLowerCase() === uname || isCoOwnerOf(co, uname));
  }
  if (!allowed) return json({ error: "Only the company side can close this contract" }, 403);
  const amount = payout ? contractPayoutAmount(c) : 0;
  if (payout && !(amount > 0)) return json({ error: "This contract has no payout amount" }, 400);
  if (payout) {
    const targetName = String(c.target || "").toLowerCase();
    const target = await loadCitizen(env, targetName);
    if (!target) return json({ error: "Contract target not found" }, 404);
    if (c.companyId) {
      const co = await loadCompanyRecord(env, c.companyId);
      if (!co) return json({ error: "Company not found" }, 404);
      if (Number(co.balance || 0) < amount) return json({ error: "Company cannot cover the full payout" }, 400);
      co.balance = Math.round((Number(co.balance || 0) - amount) * 100) / 100;
      await saveCompanyRecord(env, co);
      await appendCompanyTx(env, co.id, {
        type: "contract_payout",
        label: `Contract closed · ${target.displayName || targetName}`,
        amount: -amount,
        by: uname,
        counterparty: targetName,
      });
    } else {
      const payer = await loadCitizen(env, uname);
      if (!payer || Number(payer.balance || 0) < amount) return json({ error: "Not enough balance for the full payout" }, 400);
      payer.balance = Math.round((Number(payer.balance || 0) - amount) * 100) / 100;
      await saveCitizen(env, payer);
    }
    if (!target.uuid) target.uuid = crypto.randomUUID();
    target.balance = Math.round((Number(target.balance || 0) + amount) * 100) / 100;
    await saveCitizen(env, target);
    await appendTx(env, target.uuid, {
      type: "contract_payout",
      label: `Contract payout · ${c.companyName || c.from}`,
      amount,
      note: c.description || "",
      counterparty: c.companyId || c.from,
    });
  }
  c.status = "closed";
  c.closedAt = new Date().toISOString();
  c.closedBy = uname;
  c.payout = payout;
  c.payoutAmount = amount;
  if (idx >= 0) data.active.splice(idx, 1);
  data.past.unshift(c);
  await env.AUTH.put("directory:contracts", JSON.stringify(data));
  await env.AUTH.put(`contract:${id}`, JSON.stringify(c));
  return json({ ok: true, contract: c });
}

async function respondContract(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));
  const decision = String(body.decision || "").toLowerCase(); // accept | decline
  if (!["accept", "decline"].includes(decision)) {
    return json({ error: "decision must be accept or decline" }, 400);
  }

  id = decodeURIComponent(id);
  let data = (await env.AUTH.get("directory:contracts", "json")) || { active: [], pending: [] };
  data.pending = data.pending || [];
  data.active = data.active || [];
  const idx = data.pending.findIndex((c) => c.id === id);
  if (idx < 0) return json({ error: "Pending contract not found" }, 404);
  const c = data.pending[idx];

  // Target must match (citizen username or display name)
  const target = String(c.target || "").toLowerCase();
  const citizen = await loadCitizen(env, uname);
  const aliases = [
    uname,
    String(citizen?.handle || "").toLowerCase(),
    String(citizen?.displayName || "").toLowerCase(),
  ].filter(Boolean);
  const isTarget = aliases.includes(target) || target === uname;
  if (!isTarget) {
    // also allow company-target if user owns that company
    if (c.targetType === "company") {
      const dir = (await env.AUTH.get("directory:companies", "json")) || [];
      const owned = dir.some(
        (co) =>
          String(co.name || "").toLowerCase() === target &&
          String(co.owner || "").toLowerCase() === uname
      );
      if (!owned) return json({ error: "Forbidden — not the contract target" }, 403);
    } else {
      return json({ error: "Forbidden — not the contract target" }, 403);
    }
  }

  data.pending.splice(idx, 1);
  if (decision === "accept") {
    c.status = "active";
    c.acceptedAt = new Date().toISOString();
    c.acceptedBy = uname;
    data.active.unshift(c);
  } else {
    c.status = "declined";
    c.declinedAt = new Date().toISOString();
    c.declinedBy = uname;
  }
  await env.AUTH.put("directory:contracts", JSON.stringify(data));
  await env.AUTH.put(`contract:${id}`, JSON.stringify(c));
  return json({ ok: true, contract: c, decision });
}


async function loadJobsDir(env) {
  return (
    (await env.AUTH.get("directory:jobs", "json")) || { pending: [], active: [] }
  );
}

async function saveJobsDir(env, data) {
  await env.AUTH.put("directory:jobs", JSON.stringify(data));
}

function jobAliases(citizen, uname) {
  return [
    String(uname || "").toLowerCase(),
    String(citizen?.username || "").toLowerCase(),
    String(citizen?.handle || "").toLowerCase(),
    String(citizen?.displayName || "").toLowerCase(),
  ].filter(Boolean);
}

async function listMyJobs(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const citizen = await loadCitizen(env, uname);
  const aliases = jobAliases(citizen, uname);
  const data = await loadJobsDir(env);

  const mine = (list) =>
    (list || []).filter((j) => {
      const from = String(j.from || "").toLowerCase();
      const to = String(j.toUsername || j.target || "").toLowerCase();
      const owner = String(j.companyOwner || "").toLowerCase();
      return aliases.includes(from) || aliases.includes(to) || aliases.includes(owner);
    });

  const pending = mine(data.pending);
  return json({
    incoming: pending.filter((j) => aliases.includes(String(j.toUsername || j.target || "").toLowerCase())),
    outgoing: pending.filter((j) => aliases.includes(String(j.from || "").toLowerCase())),
    incomingApplications: pending.filter(
      (j) => j.kind === "application" && aliases.includes(String(j.companyOwner || "").toLowerCase())
    ),
    active: mine(data.active),
  });
}

async function listCompanyJobs(request, env, companyId) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const co = await loadCompanyRecord(env, companyId);
  if (!co) return json({ error: "Company not found" }, 404);
  const isOwner = String(co.owner || "").toLowerCase() === uname;
  if (!isOwner) return json({ error: "Forbidden" }, 403);
  const data = await loadJobsDir(env);
  const pending = (data.pending || []).filter((j) => j.companyId === co.id);
  return json({
    offers: pending.filter((j) => j.kind === "offer"),
    applications: pending.filter((j) => j.kind === "application"),
    active: (data.active || []).filter((j) => j.companyId === co.id),
  });
}

async function createJobOffer(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));
  const companyId = String(body.companyId || "").trim();
  const toUsername = String(body.toUsername || body.target || "").trim().toLowerCase();
  const role = String(body.role || "").trim();
  const message = String(body.message || "").slice(0, 500);
  const department = String(body.department || "").trim();
  const salary = Number(body.salary || 0) || 0;
  if (!companyId || !toUsername || !role) {
    return json({ error: "companyId, toUsername, and role required" }, 400);
  }
  const co = await loadCompanyRecord(env, companyId);
  if (!co) return json({ error: "Company not found" }, 404);
  if (String(co.owner || "").toLowerCase() !== uname) {
    return json({ error: "Only the owner can send job offers" }, 403);
  }
  const target = await resolveCitizen(env, toUsername);
  if (!target) return json({ error: "Citizen not found" }, 404);

  const id = crypto.randomUUID();
  const job = {
    id,
    kind: "offer",
    companyId: co.id,
    companyName: co.name,
    companyOwner: uname,
    from: uname,
    toUsername,
    target: toUsername,
    role,
    department,
    salary,
    message,
    status: "pending",
    sentAt: new Date().toISOString(),
  };
  const data = await loadJobsDir(env);
  data.pending = data.pending || [];
  data.pending.unshift(job);
  await saveJobsDir(env, data);
  await env.AUTH.put(`job:${id}`, JSON.stringify(job));
  return json({ ok: true, job });
}

async function createJobApplication(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));
  const companyId = String(body.companyId || "").trim();
  const role = String(body.role || "").trim();
  const message = String(body.message || "").slice(0, 500);
  if (!companyId) return json({ error: "companyId required" }, 400);
  const co = await loadCompanyRecord(env, companyId);
  if (!co) return json({ error: "Company not found" }, 404);

  const id = crypto.randomUUID();
  const job = {
    id,
    kind: "application",
    companyId: co.id,
    companyName: co.name,
    companyOwner: String(co.owner || "").toLowerCase(),
    from: uname,
    toUsername: String(co.owner || "").toLowerCase(),
    target: String(co.owner || "").toLowerCase(),
    role: role || "Open role",
    department: String(body.department || "").trim(),
    salary: Number(body.salary || 0) || 0,
    message,
    status: "pending",
    sentAt: new Date().toISOString(),
  };
  const data = await loadJobsDir(env);
  data.pending = data.pending || [];
  data.pending.unshift(job);
  await saveJobsDir(env, data);
  await env.AUTH.put(`job:${id}`, JSON.stringify(job));
  return json({ ok: true, job });
}

async function attachWorkerToCompany(env, co, citizen, job) {
  const uname = String(citizen.username || "").toLowerCase();
  citizen.gigs = Array.isArray(citizen.gigs) ? citizen.gigs : [];
  if (!citizen.gigs.some((g) => g.companyId === co.id)) {
    citizen.gigs.push({
      companyId: co.id,
      company: co.name,
      role: job.role || "Worker",
      department: job.department || "General",
      salary: job.salary || 0,
      href: "worker-overview?id=" + encodeURIComponent(co.id),
    });
  }
  await saveCitizen(env, citizen);

  co.departments = Array.isArray(co.departments) ? co.departments : [];
  let dept = co.departments.find(
    (d) => String(d.name || "").toLowerCase() === String(job.department || "General").toLowerCase()
  );
  if (!dept) {
    dept = { id: "dept_" + crypto.randomUUID().slice(0, 8), name: job.department || "General", roles: [] };
    co.departments.push(dept);
  }
  dept.roles = dept.roles || dept.jobs || [];
  let role = dept.roles.find(
    (r) => String(r.role || r.name || "").toLowerCase() === String(job.role || "").toLowerCase()
  );
  if (!role) {
    role = { role: job.role || "Worker", salary: job.salary || 0, amount: 1, members: [] };
    dept.roles.push(role);
  }
  role.members = role.members || [];
  if (!role.members.some((m) => String(m.username || "").toLowerCase() === uname)) {
    role.members.push({
      username: uname,
      displayName: citizen.displayName || uname,
      handle: citizen.handle || uname,
    });
  }
  co.staff = Number(co.staff || 1) + 1;
  await saveCompanyRecord(env, co);
}

async function respondJob(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));
  const decision = String(body.decision || "").toLowerCase();
  if (!["accept", "decline"].includes(decision)) {
    return json({ error: "decision must be accept or decline" }, 400);
  }
  id = decodeURIComponent(id);
  const data = await loadJobsDir(env);
  data.pending = data.pending || [];
  const idx = data.pending.findIndex((j) => j.id === id);
  if (idx < 0) return json({ error: "Job request not found" }, 404);
  const job = data.pending[idx];
  const citizen = await loadCitizen(env, uname);
  const aliases = jobAliases(citizen, uname);

  const isOfferTarget = job.kind === "offer" && aliases.includes(String(job.toUsername || "").toLowerCase());
  const isAppOwner = job.kind === "application" && aliases.includes(String(job.companyOwner || "").toLowerCase());
  if (!isOfferTarget && !isAppOwner) {
    return json({ error: "Forbidden — not the recipient of this request" }, 403);
  }

  data.pending.splice(idx, 1);
  if (decision === "accept") {
    job.status = "accepted";
    job.acceptedAt = new Date().toISOString();
    job.acceptedBy = uname;
    const workerName = job.kind === "offer" ? job.toUsername : job.from;
    const worker = await loadCitizen(env, workerName);
    const co = await loadCompanyRecord(env, job.companyId);
    if (worker && co) await attachWorkerToCompany(env, co, worker, job);
    data.active = data.active || [];
    data.active.unshift(job);
  } else {
    job.status = "declined";
    job.declinedAt = new Date().toISOString();
    job.declinedBy = uname;
  }
  await saveJobsDir(env, data);
  await env.AUTH.put(`job:${id}`, JSON.stringify(job));
  return json({ ok: true, job, decision });
}


async function companyPay(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const co = await loadCompanyRecord(env, id);
  const gate = await assertCompanyAccess(env, co, uname, { ownerOnly: true });
  if (gate.error) return gate.error;

  const body = await request.json().catch(() => ({}));
  const toUsername = String(body.toUsername || body.to || body.citizen || "").trim().toLowerCase();
  const amount = Number(body.amount);
  const note = String(body.note || body.label || "Company pay").slice(0, 160);
  const kind = String(body.kind || "pay").toLowerCase(); // pay | salary | transfer
  if (!toUsername || !(amount > 0) || !Number.isFinite(amount)) {
    return json({ error: "Citizen and a positive amount are required" }, 400);
  }
  const to = await resolveCitizen(env, toUsername);
  if (!to) return json({ error: "Citizen not found" }, 404);
  if (!to.uuid) to.uuid = crypto.randomUUID();
  if (typeof to.balance !== "number") to.balance = 0;

  const next = Number(co.balance || 0) - amount;
  if (next < 0) return json({ error: "Insufficient company balance" }, 400);

  co.balance = next;
  to.balance = Number(to.balance || 0) + amount;
  await saveCompanyRecord(env, co);
  await saveCitizen(env, to);

  const type = kind === "salary" ? "salary" : "transfer_out";
  await appendCompanyTx(env, co.id, {
    type,
    label: `${note} · ${to.displayName || to.username}`,
    amount: -amount,
    by: uname,
    counterparty: to.username,
  });
  await appendTx(env, to.uuid, {
    type: "company_pay",
    label: `Paid by ${co.name}`,
    amount,
    note,
    counterparty: co.id,
  });
  await appendCityTransfer(env, {
    type: "company_pay",
    label: `${co.name} → ${to.displayName || to.username}`,
    amount,
    note,
    from: co.name,
    to: to.username,
    companyId: co.id,
  });

  return json({
    ok: true,
    companyBalance: co.balance,
    citizenBalance: to.balance,
    to: to.username,
  });
}


async function myPendingCompanyApp(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const username = String(s.session.discordUsername || "").toLowerCase();
  const apps = (await env.AUTH.get("directory:applications", "json")) || [];
  const pending = apps.find(
    (a) =>
      String(a.applicant || "").toLowerCase() === username &&
      String(a.status || "pending").toLowerCase() === "pending"
  );
  return json({
    pending: pending
      ? {
          id: pending.id,
          name: pending.companyName || pending.name,
          submitted: pending.submitted || pending.at,
          status: "pending",
        }
      : null,
  });
}



function walkCompanyRoles(co, fn) {
  for (const dept of co?.departments || []) {
    walkRoles(dept.roles || dept.jobs || [], (role) => fn(role, dept));
  }
}

async function payrollNotices(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const acked = new Set((await env.AUTH.get(`payroll:notice:${uname}`, "json")) || []);
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const items = [];
  for (const row of dir) {
    const co = await loadCompanyRecord(env, row.id);
    if (!co) continue;
    const owner = String(co.owner || "").toLowerCase();
    const cos = (co.coOwners || []).map((x) => String(x.username || x || "").toLowerCase());
    if (owner !== uname && !cos.includes(uname)) continue;
    if (acked.has(co.id)) continue;
    items.push({ id: co.id, name: co.name, mode: co.payrollMode || "weekly" });
  }
  return json({ items });
}

async function setPayrollMode(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const co = await loadCompanyRecord(env, id);
  const gate = await assertCompanyAccess(env, co, uname, { ownerOnly: true });
  if (gate.error) return gate.error;
  const body = await request.json().catch(() => ({}));
  const mode = body.mode === "reports" ? "reports" : "weekly";
  co.payrollMode = mode;
  walkCompanyRoles(co, (role) => {
    role.autopay = mode === "weekly";
  });
  await saveCompanyRecord(env, co);
  const key = `payroll:notice:${uname}`;
  const acked = new Set((await env.AUTH.get(key, "json")) || []);
  acked.add(co.id);
  await env.AUTH.put(key, JSON.stringify([...acked]));
  return json({ ok: true, mode, companyId: co.id });
}

async function updateCompanyStructure(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const co = await loadCompanyRecord(env, id);
  const gate = await assertCompanyAccess(env, co, uname, { ownerOnly: true });
  if (gate.error) return gate.error;
  const body = await request.json().catch(() => ({}));
  if (Array.isArray(body.departments)) co.departments = body.departments;
  if (Array.isArray(body.coOwners)) co.coOwners = await normalizeCoOwners(env, body.coOwners);
  if (typeof body.description === "string") co.description = body.description.slice(0, 2000);
  const logo = String(body.logo || "");
  if (logo.startsWith("data:image/") && logo.length < 400000) co.logo = logo;
  if (body.logo === "") delete co.logo;
  await saveCompanyRecord(env, co);
  await syncRosterToCitizens(env, co);
  return json({ ok: true, company: { id: co.id, departments: co.departments, logo: co.logo || "" } });
}

function utcDay(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function reportsKey(companyId) {
  return `shift-reports:${companyId}`;
}

async function loadReports(env, companyId) {
  return (await env.AUTH.get(reportsKey(companyId), "json")) || [];
}

async function saveReports(env, companyId, items) {
  await env.AUTH.put(reportsKey(companyId), JSON.stringify(items.slice(0, 400)));
}

function memberRate(citizen, co, uname) {
  const gig =
    (citizen?.gigs || []).find((g) => g.companyId === co.id) ||
    (citizen?.companies || []).find((c) => c.id === co.id) ||
    null;
  let rate = Number(gig?.salary ?? gig?.rate ?? 0);
  if (!(rate > 0) && Array.isArray(co.departments)) {
    for (const d of co.departments) {
      for (const m of d.members || []) {
        if (String(m.username || m.handle || "").toLowerCase() === uname) {
          rate = Number(m.salary ?? m.rate ?? 0);
        }
      }
    }
  }
  return { gig, rate };
}


async function submitFeedback(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Sign in before sending a report." }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));
  const kind = String(body.kind || "bug").toLowerCase() === "suggestion" ? "suggestion" : "bug";
  const title = String(body.title || "").trim().slice(0, 120);
  const details = String(body.details || "").trim().slice(0, 4000);
  const page = String(body.page || "").trim().slice(0, 300);
  const allowed = new Set(["low", "medium", "high", "critical"]);
  const severity = kind === "bug" && allowed.has(String(body.severity || "").toLowerCase())
    ? String(body.severity).toLowerCase()
    : "";
  if (!title) return json({ error: "A title is required." }, 400);
  if (details.length < 8) return json({ error: "Add a little more detail." }, 400);
  const report = {
    id: crypto.randomUUID(),
    kind,
    title,
    details,
    page,
    severity,
    username: uname,
    createdAt: new Date().toISOString(),
  };
  const items = (await env.AUTH.get("feedback:reports", "json")) || [];
  items.unshift(report);
  await env.AUTH.put("feedback:reports", JSON.stringify(items.slice(0, 200)));

  const token = String(env.GITHUB_TOKEN || env.GITHUB_ISSUES_TOKEN || "").trim();
  if (!token) {
    return json({ ok: true, saved: true, github: false, report, warning: "Saved in VAULT. GitHub token is not set on the ledger worker." });
  }
  const label = kind === "suggestion" ? "suggestion" : "bug";
  const issueBody = [
    details,
    "",
    "---",
    `Type: ${kind}`,
    severity ? `Severity: ${severity}` : "",
    `From: ${uname}`,
    page ? `Page: ${page}` : "",
    `Report id: ${report.id}`,
  ].filter(Boolean).join("\n");
  const gh = await fetch("https://api.github.com/repos/DragonDestroyer/VVCM/issues", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "vault-ledger",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title: `[${kind === "suggestion" ? "Suggestion" : "Bug"}${severity ? " · " + severity : ""}] ${title}`,
      body: issueBody,
      labels: [label],
    }),
  });
  let issue = null;
  if (!gh.ok && gh.status === 422) {
    const retry = await fetch("https://api.github.com/repos/DragonDestroyer/VVCM/issues", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "vault-ledger",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: `[${kind === "suggestion" ? "Suggestion" : "Bug"}${severity ? " · " + severity : ""}] ${title}`,
        body: issueBody,
      }),
    });
    if (retry.ok) issue = await retry.json();
    else return json({ ok: true, saved: true, github: false, report, warning: "Saved in VAULT. GitHub rejected the issue." });
  } else if (gh.ok) {
    issue = await gh.json();
  } else {
    return json({ ok: true, saved: true, github: false, report, warning: "Saved in VAULT. GitHub issue was not created." });
  }
  report.issueUrl = issue.html_url;
  report.issueNumber = issue.number;
  items[0] = report;
  await env.AUTH.put("feedback:reports", JSON.stringify(items.slice(0, 200)));
  return json({ ok: true, saved: true, github: true, issueUrl: issue.html_url, report });
}

async function submitShiftReport(request, env) {
  await settleShiftPayroll(env);
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const citizen = await loadCitizen(env, uname);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  const body = await request.json().catch(() => ({}));
  const companyId = String(body.companyId || "").trim();
  const hours = Math.round(Number(body.hours) * 100) / 100;
  const description = String(body.description || "").trim().slice(0, 280);
  if (!companyId) return json({ error: "companyId required" }, 400);
  if (!(hours > 0) || hours > 24) return json({ error: "Hours must be between 0.25 and 24" }, 400);
  if (description.length < 8) return json({ error: "Add a short description (at least 8 characters)" }, 400);
  const co = await loadCompanyRecord(env, companyId);
  if (!co) return json({ error: "Company not found" }, 404);
  const isOwner = String(co.owner || "").toLowerCase() === uname;
  const { gig, rate } = memberRate(citizen, co, uname);
  if (!gig && !isOwner) return json({ error: "You are not a member of this company" }, 403);
  if (!(rate > 0)) return json({ error: "No hourly rate is set for you at this company" }, 400);
  const day = utcDay();
  const amount = Math.round(hours * rate * 100) / 100;
  const items = await loadReports(env, co.id);
  const existing = items.find((r) => r.username === uname && r.day === day && r.status !== "rejected");
  if (existing && existing.paid) {
    return json({ error: "Today's UTC shift is already paid. Submit again after 00:00 UTC." }, 409);
  }
  const report = {
    id: existing?.id || crypto.randomUUID(),
    companyId: co.id,
    companyName: co.name,
    username: uname,
    displayName: citizen.displayName || citizen.username,
    hours,
    description,
    rate,
    amount,
    day,
    timezone: "UTC",
    status: "approved",
    paid: false,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const next = existing ? items.map((r) => (r.id === report.id ? report : r)) : [report, ...items];
  await saveReports(env, co.id, next);
  return json({ ok: true, report, payday: "00:00 UTC" });
}

async function myShiftReports(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const citizen = await loadCitizen(env, uname);
  const ids = new Set();
  for (const g of citizen?.gigs || []) if (g.companyId) ids.add(g.companyId);
  for (const c of citizen?.companies || []) if (c.id) ids.add(c.id);
  const items = [];
  for (const id of ids) {
    const list = await loadReports(env, id);
    items.push(...list.filter((r) => r.username === uname));
  }
  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return json({ items });
}

async function listCompanyReports(request, env, companyId) {
  await settleShiftPayroll(env);
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const co = await loadCompanyRecord(env, decodeURIComponent(companyId));
  if (!co) return json({ error: "Company not found" }, 404);
  const gate = await assertCompanyAccess(env, co, uname, { ownerOnly: true });
  const citizen = await loadCitizen(env, uname);
  const member = (citizen?.gigs || []).some((g) => g.companyId === co.id) || (citizen?.companies || []).some((c) => c.id === co.id);
  if (gate.error && !member) return gate.error;
  let items = await loadReports(env, co.id);
  if (gate.error) items = items.filter((r) => r.username === uname);
  return json({ items, payday: "00:00 UTC" });
}

async function rejectShiftReport(request, env, reportId) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));
  const reason = String(body.reason || "").trim().slice(0, 240);
  if (reason.length < 3) return json({ error: "A rejection reason is required" }, 400);
  const companyId = String(body.companyId || "").trim();
  const co = await loadCompanyRecord(env, companyId);
  if (!co) return json({ error: "Company not found" }, 404);
  const gate = await assertCompanyAccess(env, co, uname, { ownerOnly: true });
  if (gate.error) return gate.error;
  const items = await loadReports(env, co.id);
  const report = items.find((r) => r.id === decodeURIComponent(reportId));
  if (!report) return json({ error: "Report not found" }, 404);
  if (report.status === "rejected") return json({ ok: true, report, already: true });
  let debt = false;
  if (report.paid && report.amount > 0) {
    const citizen = await loadCitizen(env, report.username);
    if (!citizen) return json({ error: "Citizen not found" }, 404);
    if (typeof citizen.balance !== "number") citizen.balance = 0;
    citizen.balance = Math.round((Number(citizen.balance) - Number(report.amount)) * 100) / 100;
    debt = citizen.balance < 0;
    co.balance = Math.round((Number(co.balance || 0) + Number(report.amount)) * 100) / 100;
    await saveCitizen(env, citizen);
    await saveCompanyRecord(env, co);
    await appendTx(env, citizen.uuid, {
      type: "fraud_clawback",
      label: `Fraudulent hours clawed back · ${co.name}`,
      amount: -Number(report.amount),
      note: reason,
      counterparty: co.id,
    });
    await appendCompanyTx(env, co.id, {
      type: "clawback",
      label: `Rejected shift · ${citizen.displayName || citizen.username}`,
      amount: Number(report.amount),
      by: uname,
      counterparty: citizen.username,
    });
    report.clawedBack = true;
    report.balanceAfter = citizen.balance;
  }
  report.status = "rejected";
  report.rejectReason = reason;
  report.rejectedBy = uname;
  report.rejectedAt = new Date().toISOString();
  await saveReports(env, co.id, items);
  return json({ ok: true, report, debt });
}

async function settleShiftPayroll(env) {
  const today = utcDay();
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const paid = [];
  for (const row of dir) {
    const co = await loadCompanyRecord(env, row.id);
    if (!co) continue;
    if ((co.payrollMode || "weekly") !== "reports") continue;
    const items = await loadReports(env, co.id);
    let dirty = false;
    let companyDirty = false;
    for (const report of items) {
      if (report.status !== "approved" || report.paid) continue;
      if (!report.day || report.day >= today) continue;
      const amount = Number(report.amount) || 0;
      if (!(amount > 0)) continue;
      const citizen = await loadCitizen(env, report.username);
      if (!citizen) continue;
      if (!citizen.uuid) citizen.uuid = crypto.randomUUID();
      if (typeof citizen.balance !== "number") citizen.balance = 0;
      citizen.balance = Math.round((Number(citizen.balance) + amount) * 100) / 100;
      co.balance = Math.round((Number(co.balance || 0) - amount) * 100) / 100;
      report.paid = true;
      report.paidAt = new Date().toISOString();
      dirty = true;
      companyDirty = true;
      await saveCitizen(env, citizen);
      await appendTx(env, citizen.uuid, {
        type: "shift_pay",
        label: `Shift pay · ${co.name} · ${report.day}`,
        amount,
        note: `${report.hours}h @ ${report.rate}/h`,
        counterparty: co.id,
      });
      await appendCompanyTx(env, co.id, {
        type: "salary",
        label: `UTC payday · ${citizen.displayName || citizen.username} · ${report.day}`,
        amount: -amount,
        by: "payroll",
        counterparty: citizen.username,
      });
      paid.push({ id: report.id, username: report.username, amount, companyId: co.id });
    }
    if (dirty) await saveReports(env, co.id, items);
    if (companyDirty) await saveCompanyRecord(env, co);
  }
  await env.AUTH.put("payroll:last", JSON.stringify({ at: new Date().toISOString(), day: today, count: paid.length }));
  return { day: today, count: paid.length, paid };
}

async function runPayrollNow(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  if (!(await isAdminUser(env, uname))) return json({ error: "Forbidden" }, 403);
  const result = await settleShiftPayroll(env);
  return json({ ok: true, ...result });
}



function utcWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return d.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
}

function walkRoles(roles, visit) {
  for (const role of roles || []) {
    visit(role);
    if (Array.isArray(role.underlings)) walkRoles(role.underlings, visit);
  }
}

async function settleWeeklyBank(env) {
  if (new Date().getUTCDay() !== 5) return { skipped: true, reason: "not friday" };
  const week = utcWeekKey();
  const marker = (await env.AUTH.get("bank:weekly:last", "json")) || {};
  if (marker.week === week) return { week, skipped: true };
  const interest = await settleSavingsInterest(env, week);
  const loans = await settleLoanWpr(env, week);
  const autopay = await settleRoleAutopay(env, week);
  await env.AUTH.put("bank:weekly:last", JSON.stringify({ week, at: new Date().toISOString(), interest, loans, autopay }));
  return { week, interest, loans, autopay };
}

async function settleSavingsInterest(env, week) {
  const rates = await bankRateTable(env);
  const checkingWpy = Number(rates.checkingWpy || 0);
  const savingsWpy = Number(rates.savingsWpy || 0);
  const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
  let count = 0;
  let total = 0;
  for (const row of dir) {
    const uname = String(row.username || row.handle || "").toLowerCase();
    if (!uname) continue;
    const citizen = await loadCitizen(env, uname);
    if (!citizen) continue;
    const items = (await env.AUTH.get(`bank:accounts:${uname}`, "json")) || [];
    let dirty = false;
    for (const account of items) {
      if (account.status === "closed" || (account.type !== "savings" && account.type !== "checking")) continue;
      const wpy = account.type === "savings" ? savingsWpy : checkingWpy;
      const balance = Number(account.balance || 0);
      if (!(balance > 0) || !(wpy > 0)) continue;
      const interest = Math.round(balance * (wpy / 100) * 100) / 100;
      if (!(interest > 0)) continue;
      account.balance = Math.round((balance + interest) * 100) / 100;
      account.wpy = wpy;
      account.lastInterestWeek = week;
      dirty = true;
      count += 1;
      total += interest;
      if (citizen.uuid) {
        await appendTx(env, citizen.uuid, {
          type: "interest",
          label: `${account.type} yield · ${wpy}% WPY`,
          amount: interest,
          note: `${week} · Friday UTC`,
        });
      }
    }
    if (dirty) await env.AUTH.put(`bank:accounts:${uname}`, JSON.stringify(items));
  }
  return { count, total: Math.round(total * 100) / 100, checkingWpy, savingsWpy };
}


async function settleLoanWpr(env, week) {
  const rates = await bankRateTable(env);
  const wpr = Number(rates.loanWpr || 0);
  if (!(wpr > 0)) return { count: 0, total: 0, wpr };
  const dir = (await env.AUTH.get("directory:citizens", "json")) || [];
  let count = 0;
  let total = 0;
  for (const row of dir) {
    const uname = String(row.username || row.handle || "").toLowerCase();
    if (!uname) continue;
    const items = (await env.AUTH.get(`bank:loans:${uname}`, "json")) || [];
    let dirty = false;
    for (const loan of items) {
      if (loan.status === "closed") continue;
      const balance = Number(loan.balance || 0);
      if (!(balance > 0)) continue;
      const increase = Math.round(balance * (wpr / 100) * 100) / 100;
      if (!(increase > 0)) continue;
      loan.balance = Math.round((balance + increase) * 100) / 100;
      loan.wpr = wpr;
      loan.lastWprWeek = week;
      dirty = true;
      count += 1;
      total += increase;
    }
    if (dirty) await env.AUTH.put(`bank:loans:${uname}`, JSON.stringify(items));
  }
  return { count, total: Math.round(total * 100) / 100, wpr };
}

async function settleRoleAutopay(env, week) {
  const dir = (await env.AUTH.get("directory:companies", "json")) || [];
  const paid = [];
  for (const row of dir) {
    const co = await loadCompanyRecord(env, row.id);
    if (!co) continue;
    let dirty = false;
    for (const dept of co.departments || []) {
      walkRoles(dept.roles || dept.jobs || [], (role) => {
        role.__dept = dept.name || "General";
      });
      const roles = [];
      walkRoles(dept.roles || dept.jobs || [], (role) => roles.push(role));
      for (const role of roles) {
        const weekly = (co.payrollMode || "weekly") !== "reports";
        if (!weekly || role.autopay === false) continue;
        const hours = Number(role.autopayHours || 0);
        const rate = Number(role.salary ?? role.rate ?? 0);
        if (!(hours > 0) || !(rate > 0)) continue;
        const amount = Math.round(hours * rate * 100) / 100;
        for (const member of role.members || []) {
          const uname = String(member.username || member.handle || "").toLowerCase();
          if (!uname) continue;
          const citizen = await loadCitizen(env, uname);
          if (!citizen) continue;
          if (!citizen.uuid) citizen.uuid = crypto.randomUUID();
          if (typeof citizen.balance !== "number") citizen.balance = 0;
          citizen.balance = Math.round((Number(citizen.balance) + amount) * 100) / 100;
          co.balance = Math.round((Number(co.balance || 0) - amount) * 100) / 100;
          dirty = true;
          await saveCitizen(env, citizen);
          await appendTx(env, citizen.uuid, {
            type: "autopay",
            label: `Weekly autopay · ${co.name} · ${role.role || role.name || "Role"}`,
            amount,
            note: `${hours}h @ ${rate}/h · ${week}`,
            counterparty: co.id,
          });
          await appendCompanyTx(env, co.id, {
            type: "salary",
            label: `Autopay · ${citizen.displayName || uname} · ${role.role || role.name || "Role"}`,
            amount: -amount,
            by: "autopay",
            counterparty: uname,
          });
          paid.push({ companyId: co.id, username: uname, amount, role: role.role || role.name });
        }
      }
    }
    if (dirty) await saveCompanyRecord(env, co);
  }
  return { count: paid.length, paid };
}

async function createGovRequest(request, env, id) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  id = decodeURIComponent(id);
  const co = await loadCompanyRecord(env, id);
  if (!co) return json({ error: "Company not found" }, 404);
  const owners = [String(co.owner || "").toLowerCase(), ...coOwnerNames(co)];
  if (!owners.includes(uname)) return json({ error: "Only an owner or co-owner can request government funds" }, 403);
  const body = await request.json().catch(() => ({}));
  const amount = Math.round(Number(body.amount) * 100) / 100;
  const reason = String(body.reason || "").trim().slice(0, 500);
  if (!(amount > 0)) return json({ error: "Amount must be positive" }, 400);
  if (!reason) return json({ error: "A short reason is required" }, 400);
  const items = (await env.AUTH.get("gov:requests", "json")) || [];
  const req = {
    id: crypto.randomUUID(),
    companyId: co.id,
    companyName: co.name,
    owner: uname,
    amount,
    reason,
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  items.unshift(req);
  await env.AUTH.put("gov:requests", JSON.stringify(items.slice(0, 200)));
  return json({ ok: true, request: req });
}

const BANK_RATE_DEFAULTS = { checkingWpy: 0.5, savingsWpy: 2, loanWpr: 8, billingDays: 7 };

async function bankRateTable(env) {
  const stored = (await env.AUTH.get("bank:rates", "json")) || {};
  const checkingWpy = Number(stored.checkingWpy ?? stored.checkingApr ?? BANK_RATE_DEFAULTS.checkingWpy);
  const savingsWpy = Number(stored.savingsWpy ?? stored.savingsApr ?? BANK_RATE_DEFAULTS.savingsWpy);
  const loanWpr = Number(stored.loanWpr ?? stored.loanApr ?? BANK_RATE_DEFAULTS.loanWpr);
  return {
    checkingWpy, savingsWpy, loanWpr,
    checkingApr: checkingWpy, savingsApr: savingsWpy, loanApr: loanWpr,
    billingDays: Math.max(1, Number(stored.billingDays ?? BANK_RATE_DEFAULTS.billingDays) || 7),
  };
}

async function bankRates(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  return json({ rates: await bankRateTable(env), canEdit: await isAdminUser(env, uname) });
}

async function setBankRates(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  if (!(await isAdminUser(env, uname))) return json({ error: "Forbidden" }, 403);
  const body = await request.json().catch(() => ({}));
  const current = await bankRateTable(env);
  const next = {
    checkingWpy: Number(body.checkingWpy ?? body.checkingApr ?? current.checkingWpy),
    savingsWpy: Number(body.savingsWpy ?? body.savingsApr ?? current.savingsWpy),
    loanWpr: Number(body.loanWpr ?? body.loanApr ?? current.loanWpr),
    billingDays: Math.max(1, Number(body.billingDays ?? current.billingDays) || 7),
  };
  for (const k of ["checkingWpy", "savingsWpy", "loanWpr"]) {
    if (!Number.isFinite(next[k]) || next[k] < 0 || next[k] > 100) {
      return json({ error: "Rates must be between 0 and 100 percent" }, 400);
    }
  }
  next.updatedAt = new Date().toISOString();
  next.updatedBy = uname;
  await env.AUTH.put("bank:rates", JSON.stringify(next));
  return json({ ok: true, rates: next });
}

async function bankAccounts(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const items = (await env.AUTH.get(`bank:accounts:${uname}`, "json")) || [];
  return json({ items, rates: await bankRateTable(env) });
}

async function openBankAccount(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const body = await request.json().catch(() => ({}));
  const type = String(body.type || "").toLowerCase();
  if (type !== "checking" && type !== "savings") return json({ error: "type must be checking or savings" }, 400);
  const items = (await env.AUTH.get(`bank:accounts:${uname}`, "json")) || [];
  if (items.some((a) => a.type === type && a.status !== "closed")) {
    return json({ error: `You already have a ${type} account` }, 409);
  }
  const rates = await bankRateTable(env);
  const account = {
    id: crypto.randomUUID(),
    type,
    balance: 0,
    wpy: type === "savings" ? rates.savingsWpy : rates.checkingWpy,
    apr: type === "savings" ? rates.savingsWpy : rates.checkingWpy,
    billingDays: rates.billingDays,
    status: "open",
    openedAt: new Date().toISOString(),
  };
  items.unshift(account);
  await env.AUTH.put(`bank:accounts:${uname}`, JSON.stringify(items));
  return json({ ok: true, account });
}

async function bankTransfer(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const citizen = await loadCitizen(env, uname);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  const body = await request.json().catch(() => ({}));
  const amount = Math.round(Number(body.amount) * 100) / 100;
  const direction = String(body.direction || "deposit").toLowerCase();
  if (!(amount > 0)) return json({ error: "Amount must be positive" }, 400);
  const items = (await env.AUTH.get(`bank:accounts:${uname}`, "json")) || [];
  const account = items.find((a) => a.id === body.accountId);
  if (!account || account.status === "closed") return json({ error: "Account not found" }, 404);
  if (typeof citizen.balance !== "number") citizen.balance = 0;
  if (direction === "deposit") {
    if (citizen.balance < amount) return json({ error: "Insufficient vault balance" }, 400);
    citizen.balance = Math.round((citizen.balance - amount) * 100) / 100;
    account.balance = Math.round((Number(account.balance || 0) + amount) * 100) / 100;
  } else if (direction === "withdraw") {
    if (Number(account.balance || 0) < amount) return json({ error: "Insufficient account balance" }, 400);
    account.balance = Math.round((Number(account.balance || 0) - amount) * 100) / 100;
    citizen.balance = Math.round((citizen.balance + amount) * 100) / 100;
  } else return json({ error: "direction must be deposit or withdraw" }, 400);
  await saveCitizen(env, citizen);
  await env.AUTH.put(`bank:accounts:${uname}`, JSON.stringify(items));
  return json({ ok: true, account, vaultBalance: citizen.balance });
}

async function bankLoans(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const items = (await env.AUTH.get(`bank:loans:${uname}`, "json")) || [];
  return json({ items, rates: await bankRateTable(env) });
}

async function openBankLoan(request, env) {
  const s = await sessionFromRequest(request, env);
  if (!s) return json({ error: "Unauthorized" }, 401);
  const uname = String(s.session.discordUsername || "").toLowerCase();
  const citizen = await loadCitizen(env, uname);
  if (!citizen) return json({ error: "Citizen not found" }, 404);
  const body = await request.json().catch(() => ({}));
  const amount = Math.round(Number(body.amount) * 100) / 100;
  const purpose = String(body.purpose || "").trim().slice(0, 180);
  if (!(amount > 0) || amount > 1000000) return json({ error: "Loan amount must be between 1 and 1,000,000" }, 400);
  if (purpose.length < 4) return json({ error: "Add a short purpose" }, 400);
  const rates = await bankRateTable(env);
  const now = new Date();
  const next = new Date(now.getTime() + rates.billingDays * 86400000);
  const loan = {
    id: crypto.randomUUID(),
    principal: amount,
    balance: amount,
    wpr: rates.loanWpr,
    apr: rates.loanWpr,
    billingDays: rates.billingDays,
    purpose,
    status: "open",
    openedAt: now.toISOString(),
    nextBillAt: next.toISOString(),
    lender: "VAULT",
  };
  if (typeof citizen.balance !== "number") citizen.balance = 0;
  citizen.balance = Math.round((citizen.balance + amount) * 100) / 100;
  await saveCitizen(env, citizen);
  if (citizen.uuid) {
    await appendTx(env, citizen.uuid, {
      type: "loan",
      label: "VAULT bank loan",
      amount,
      note: `${rates.loanWpr}% WPR · applied every Friday 00:00 UTC`,
    });
  }
  const items = (await env.AUTH.get(`bank:loans:${uname}`, "json")) || [];
  items.unshift(loan);
  await env.AUTH.put(`bank:loans:${uname}`, JSON.stringify(items));
  return json({ ok: true, loan, vaultBalance: citizen.balance });
}
