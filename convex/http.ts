import { httpRouter } from "convex/server";
import { env, httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { verifyInbound } from "./signing";

const http = httpRouter();

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

// GET /n8n/overdue-loans — called by the daily n8n reminder workflow.
http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const check = await verifyInbound(request, "", env.N8N_INBOUND_SECRET);
    if (!check.ok) return json({ error: "unauthorized" }, 401);
    const today = new Date().toISOString().slice(0, 10); // UTC calendar day
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json({ today, loans });
  }),
});

// POST /n8n/reminder-status — n8n writes back what happened to each reminder.
http.route({
  path: "/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.text();
    const check = await verifyInbound(request, body, env.N8N_INBOUND_SECRET);
    if (!check.ok) return json({ error: "unauthorized" }, 401);

    let data: { loanId?: unknown; reminderKey?: unknown; status?: unknown; detail?: unknown };
    try {
      data = JSON.parse(body);
    } catch {
      return json({ error: "invalid json" }, 400);
    }
    if (
      typeof data.loanId !== "string" ||
      typeof data.reminderKey !== "string" ||
      (data.status !== "sent" && data.status !== "failed")
    ) {
      return json({ error: "invalid payload" }, 400);
    }
    const loanId = await ctx.runQuery(internal.http_helpers.normalizeLoanId, { id: data.loanId });
    if (!loanId) return json({ error: "unknown loan" }, 404);
    const result = await ctx.runMutation(internal.automation.recordReminder, {
      loanId,
      reminderKey: data.reminderKey,
      status: data.status,
      detail: typeof data.detail === "string" ? data.detail : undefined,
    });
    return json(result);
  }),
});

// POST /n8n/automation-error — called by the n8n error workflow.
http.route({
  path: "/n8n/automation-error",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.text();
    const check = await verifyInbound(request, body, env.N8N_INBOUND_SECRET);
    if (!check.ok) return json({ error: "unauthorized" }, 401);
    let data: { workflow?: unknown; message?: unknown; loanId?: unknown };
    try {
      data = JSON.parse(body);
    } catch {
      return json({ error: "invalid json" }, 400);
    }
    await ctx.runMutation(internal.automation.recordError, {
      workflow: typeof data.workflow === "string" ? data.workflow : "unknown",
      message: typeof data.message === "string" ? data.message : "unknown error",
      loanId: typeof data.loanId === "string" ? data.loanId : undefined,
    });
    return json({ ok: true });
  }),
});

export default http;
