/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { hmacHex } from "./signing";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-inbound-secret";

const alice = { name: "Alice", email: "alice@example.com", tokenIdentifier: "test|alice", subject: "alice" };
const bob = { name: "Bob", email: "bob@example.com", tokenIdentifier: "test|bob", subject: "bob" };
const admin = { name: "Ada", email: "admin@example.com", tokenIdentifier: "test|ada", subject: "ada" };

beforeEach(() => {
  process.env.ADMIN_EMAILS = "admin@example.com";
  process.env.N8N_INBOUND_SECRET = SECRET;
  delete process.env.N8N_REQUEST_WEBHOOK_URL;
  delete process.env.N8N_OUTBOUND_SECRET;
});

async function setup() {
  const t = convexTest(schema, modules);
  const asAlice = t.withIdentity(alice);
  const asBob = t.withIdentity(bob);
  const asAdmin = t.withIdentity(admin);
  await asAlice.mutation(api.users.store, {});
  await asBob.mutation(api.users.store, {});
  await asAdmin.mutation(api.users.store, {});
  const toolId = await asAlice.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "Power tools",
    condition: "good",
    description: "18V drill with two batteries.",
  });
  return { t, asAlice, asBob, asAdmin, toolId };
}

async function signedFetch(
  t: ReturnType<typeof convexTest>,
  method: "GET" | "POST",
  path: string,
  body = "",
  opts: { secret?: string; skewSeconds?: number } = {},
) {
  const ts = Math.floor(Date.now() / 1000 - (opts.skewSeconds ?? 0)).toString();
  const sig = await hmacHex(opts.secret ?? SECRET, `${ts}.${method}.${path}.${body}`);
  return await t.fetch(path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-lendloop-timestamp": ts,
      "x-lendloop-signature": `sha256=${sig}`,
    },
    body: method === "POST" ? body : undefined,
  });
}

describe("roles and access control", () => {
  it("gives the admin role only to emails in ADMIN_EMAILS", async () => {
    const { asAlice, asAdmin } = await setup();
    expect((await asAlice.query(api.users.me))?.role).toBe("user");
    expect((await asAdmin.query(api.users.me))?.role).toBe("admin");
  });

  it("shows only name and category on the public page", async () => {
    const { t } = await setup();
    const tools = await t.query(api.tools.listPublic);
    expect(tools).toHaveLength(1);
    expect(Object.keys(tools[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  it("requires sign-in for the tool board", async () => {
    const { t } = await setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow(/signed in/);
  });

  it("lets only the owner or an admin remove a listing", async () => {
    const { asBob, asAdmin, toolId } = await setup();
    await expect(asBob.mutation(api.tools.remove, { toolId })).rejects.toThrow(/your own listings/);
    await asAdmin.mutation(api.tools.remove, { toolId });
    expect(await asAdmin.query(api.tools.list, {})).toHaveLength(0);
  });

  it("lets only the lender approve, and not the borrower", async () => {
    const { asAlice, asBob, toolId } = await setup();
    const loanId = await asBob.mutation(api.loans.request, { toolId, startDate: "2030-01-10", endDate: "2030-01-12" });
    await expect(asBob.mutation(api.loans.approve, { loanId })).rejects.toThrow(/not for one of your tools/);
    await asAlice.mutation(api.loans.approve, { loanId });
    const [loan] = await asBob.query(api.loans.myRequests);
    expect(loan.status).toBe("approved");
  });

  it("refuses borrowing your own tool and overlapping loans", async () => {
    const { t, asAlice, asBob, toolId } = await setup();
    await expect(
      asAlice.mutation(api.loans.request, { toolId, startDate: "2030-01-10", endDate: "2030-01-12" }),
    ).rejects.toThrow(/own tool/);
    const loanId = await asBob.mutation(api.loans.request, { toolId, startDate: "2030-01-10", endDate: "2030-01-12" });
    await asAlice.mutation(api.loans.approve, { loanId });
    const carol = t.withIdentity({ name: "Carol", email: "carol@example.com", tokenIdentifier: "test|carol" });
    await carol.mutation(api.users.store, {});
    await expect(
      carol.mutation(api.loans.request, { toolId, startDate: "2030-01-11", endDate: "2030-01-15" }),
    ).rejects.toThrow(/already lent out/);
  });

  it("lets only admins mark a Trusted Lender", async () => {
    const { asAlice, asBob, asAdmin } = await setup();
    const aliceId = (await asAlice.query(api.users.me))!._id;
    await expect(asBob.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true })).rejects.toThrow(/Admin only/);
    await asAdmin.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true });
    expect((await asAlice.query(api.users.me))?.trustedLender).toBe(true);
  });

  it("hides the all-loans view from non-admins", async () => {
    const { asBob } = await setup();
    await expect(
      asBob.query(api.loans.listAll, { paginationOpts: { numItems: 10, cursor: null } }),
    ).rejects.toThrow(/Admin only/);
  });
});

describe("n8n integration", () => {
  it("marks the notification as skipped when n8n is not configured", async () => {
    vi.useFakeTimers();
    const { t, asBob, toolId } = await setup();
    await asBob.mutation(api.loans.request, { toolId, startDate: "2030-01-10", endDate: "2030-01-12" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [loan] = await asBob.query(api.loans.myRequests);
    expect(loan.automation[0].status).toBe("skipped");
    vi.useRealTimers();
  });

  it("rejects unsigned, wrongly signed and stale calls", async () => {
    const { t } = await setup();
    expect((await t.fetch("/n8n/overdue-loans", { method: "GET" })).status).toBe(401);
    expect((await signedFetch(t, "GET", "/n8n/overdue-loans", "", { secret: "wrong" })).status).toBe(401);
    expect((await signedFetch(t, "GET", "/n8n/overdue-loans", "", { skewSeconds: 3600 })).status).toBe(401);
    expect((await signedFetch(t, "GET", "/n8n/overdue-loans")).status).toBe(200);
  });

  it("lists overdue loans with only the data needed, and accepts idempotent write-backs", async () => {
    const { t, asAlice, asBob, toolId } = await setup();
    const loanId = await asBob.mutation(api.loans.request, { toolId, startDate: "2020-01-01", endDate: "2020-01-03" });
    await asAlice.mutation(api.loans.approve, { loanId });

    const res = await signedFetch(t, "GET", "/n8n/overdue-loans");
    const { loans } = (await res.json()) as { loans: Array<Record<string, unknown>> };
    expect(loans).toHaveLength(1);
    expect(Object.keys(loans[0]).sort()).toEqual(
      ["borrowerEmail", "borrowerName", "endDate", "loanId", "reminderKey", "toolName"].sort(),
    );

    const body = JSON.stringify({ loanId, reminderKey: loans[0].reminderKey, status: "sent" });
    const first = await signedFetch(t, "POST", "/n8n/reminder-status", body);
    expect(await first.json()).toEqual({ result: "recorded" });
    const second = await signedFetch(t, "POST", "/n8n/reminder-status", body);
    expect(await second.json()).toEqual({ result: "duplicate" });

    // Already reminded today: not listed again.
    const again = await signedFetch(t, "GET", "/n8n/overdue-loans");
    expect(((await again.json()) as { loans: unknown[] }).loans).toHaveLength(0);

    const [loan] = await asBob.query(api.loans.myRequests);
    expect(loan.automation.filter((a) => a.kind === "overdue_reminder")).toHaveLength(1);
  });

  it("refuses a reminder key that belongs to another loan", async () => {
    const { t, asAlice, asBob, toolId } = await setup();
    const loanId = await asBob.mutation(api.loans.request, { toolId, startDate: "2020-01-01", endDate: "2020-01-03" });
    await asAlice.mutation(api.loans.approve, { loanId });
    const body = JSON.stringify({ loanId, reminderKey: "overdue:someoneelse:2020-01-05", status: "sent" });
    const res = await signedFetch(t, "POST", "/n8n/reminder-status", body);
    expect(await res.json()).toEqual({ result: "bad_key" });
  });

  it("records errors from the n8n error workflow for admins", async () => {
    const { t, asAdmin } = await setup();
    const body = JSON.stringify({ workflow: "Overdue reminders", message: "SMTP timeout" });
    expect((await signedFetch(t, "POST", "/n8n/automation-error", body)).status).toBe(200);
    const errors = await asAdmin.query(api.users.automationErrors);
    expect(errors[0].message).toBe("SMTP timeout");
  });
});

// Keep `internal` referenced so the generated type stays exercised.
void internal;
