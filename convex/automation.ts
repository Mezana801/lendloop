import { v } from "convex/values";
import { env, internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { hmacHex } from "./signing";

const MAX_ATTEMPTS = 5;

// Builds the smallest payload n8n needs: who to notify and what happened.
// The other party's email is never included.
export const requestPayload = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get("automationEvents", eventId);
    if (!event) return null;
    const loan = await ctx.db.get("loans", event.loanId);
    if (!loan) return null;
    const tool = await ctx.db.get("tools", loan.toolId);
    const notifyLender = loan.status === "pending" || loan.status === "cancelled";
    const recipient = await ctx.db.get("users", notifyLender ? loan.lenderId : loan.borrowerId);
    return {
      event: "loan.status_changed",
      idempotencyKey: event.idempotencyKey,
      loanId: loan._id,
      status: loan.status,
      toolName: tool?.name ?? "Removed tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientRole: notifyLender ? "lender" : "borrower",
      recipientName: recipient?.name ?? "Neighbor",
      recipientEmail: recipient?.email ?? null,
    };
  },
});

export const recordAttempt = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    status: v.union(
      v.literal("queued"),
      v.literal("delivered"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    attempts: v.number(),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, ...patch }) => {
    await ctx.db.patch("automationEvents", eventId, patch);
  },
});

// Sends a signed webhook to n8n, retrying with exponential backoff.
export const deliverRequestNotification = internalAction({
  args: { eventId: v.id("automationEvents"), attempt: v.optional(v.number()) },
  handler: async (ctx, { eventId, attempt = 1 }) => {
    const url = env.N8N_REQUEST_WEBHOOK_URL;
    const secret = env.N8N_OUTBOUND_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.automation.recordAttempt, {
        eventId,
        status: "skipped",
        attempts: attempt,
        detail: "n8n webhook not configured",
      });
      return;
    }
    const payload = await ctx.runQuery(internal.automation.requestPayload, { eventId });
    if (!payload) return;

    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await hmacHex(secret, `${timestamp}.${body}`);
    let error: string | undefined;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": `sha256=${signature}`,
          "x-idempotency-key": payload.idempotencyKey,
        },
        body,
      });
      if (!res.ok) error = `n8n answered ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : "network error";
    }

    if (!error) {
      await ctx.runMutation(internal.automation.recordAttempt, {
        eventId,
        status: "delivered",
        attempts: attempt,
      });
      return;
    }
    if (attempt >= MAX_ATTEMPTS) {
      await ctx.runMutation(internal.automation.recordAttempt, {
        eventId,
        status: "failed",
        attempts: attempt,
        detail: error.slice(0, 200),
      });
      return;
    }
    await ctx.runMutation(internal.automation.recordAttempt, {
      eventId,
      status: "queued",
      attempts: attempt,
      detail: `retrying: ${error.slice(0, 180)}`,
    });
    // 2s, 4s, 8s, 16s
    await ctx.scheduler.runAfter(1000 * 2 ** attempt, internal.automation.deliverRequestNotification, {
      eventId,
      attempt: attempt + 1,
    });
  },
});

// Approved loans whose end date is before `today`, minus those already reminded today.
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(100);
    const due = loans.filter((l) => l.lastReminderDay !== today);
    return await Promise.all(
      due.map(async (l) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get("tools", l.toolId),
          ctx.db.get("users", l.borrowerId),
        ]);
        return {
          loanId: l._id,
          reminderKey: `overdue:${l._id}:${today}`,
          toolName: tool?.name ?? "Removed tool",
          endDate: l.endDate,
          borrowerName: borrower?.name ?? "Neighbor",
          borrowerEmail: borrower?.email ?? null,
        };
      }),
    );
  },
});

// Idempotent write-back from n8n: the same reminderKey can be posted many times.
export const recordReminder = internalMutation({
  args: {
    loanId: v.id("loans"),
    reminderKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, { loanId, reminderKey, status, detail }) => {
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) return { result: "unknown_loan" as const };
    if (!reminderKey.startsWith(`overdue:${loanId}:`)) return { result: "bad_key" as const };
    const day = reminderKey.slice(`overdue:${loanId}:`.length);

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", reminderKey))
      .unique();
    if (existing && existing.status === "sent") return { result: "duplicate" as const };

    if (existing) {
      await ctx.db.patch("automationEvents", existing._id, {
        status,
        attempts: existing.attempts + 1,
        detail: detail?.slice(0, 200),
      });
    } else {
      await ctx.db.insert("automationEvents", {
        loanId,
        kind: "overdue_reminder",
        status,
        idempotencyKey: reminderKey,
        attempts: 1,
        detail: detail?.slice(0, 200),
      });
    }
    if (status === "sent") await ctx.db.patch("loans", loanId, { lastReminderDay: day });
    return { result: "recorded" as const };
  },
});

export const recordError = internalMutation({
  args: { workflow: v.string(), message: v.string(), loanId: v.optional(v.string()) },
  handler: async (ctx, { workflow, message, loanId }) => {
    const id = loanId ? ctx.db.normalizeId("loans", loanId) : null;
    await ctx.db.insert("automationErrors", {
      workflow: workflow.slice(0, 120),
      message: message.slice(0, 500),
      loanId: id ?? undefined,
    });
  },
});
