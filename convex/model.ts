// Shared server-side helpers: authentication and authorization live here,
// so every query and mutation checks access the same way.
import { ConvexError } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";

export async function getCurrentUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError("You must be signed in.");
  return user;
}

export async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError("Admin only.");
  return user;
}

export function isValidDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

export function cleanText(value: string, max: number, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new ConvexError(`${field} is required.`);
  if (trimmed.length > max) throw new ConvexError(`${field} must be at most ${max} characters.`);
  return trimmed;
}

// True if an approved loan on this tool overlaps the given range.
export async function hasOverlap(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  ignore?: Id<"loans">,
): Promise<boolean> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .order("desc")
    .take(200);
  return loans.some(
    (l) =>
      l._id !== ignore &&
      l.status === "approved" &&
      l.startDate <= endDate &&
      startDate <= l.endDate,
  );
}

export async function queueRequestNotification(ctx: MutationCtx, loan: Doc<"loans">) {
  const idempotencyKey = `request:${loan._id}:${loan.status}`;
  const existing = await ctx.db
    .query("automationEvents")
    .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
    .unique();
  if (existing) return;
  const eventId = await ctx.db.insert("automationEvents", {
    loanId: loan._id,
    kind: "request_notification",
    status: "queued",
    idempotencyKey,
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliverRequestNotification, {
    eventId,
  });
}
