import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query, QueryCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import {
  hasOverlap,
  isValidDay,
  queueRequestNotification,
  requireAdmin,
  requireUser,
} from "./model";

async function describe(ctx: QueryCtx, loans: Doc<"loans">[]) {
  return await Promise.all(
    loans.map(async (l) => {
      const [tool, borrower, lender, events] = await Promise.all([
        ctx.db.get("tools", l.toolId),
        ctx.db.get("users", l.borrowerId),
        ctx.db.get("users", l.lenderId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_loan", (q) => q.eq("loanId", l._id))
          .order("desc")
          .take(5),
      ]);
      return {
        ...l,
        toolName: tool?.name ?? "Removed tool",
        borrowerName: borrower?.name ?? "Unknown",
        lenderName: lender?.name ?? "Unknown",
        lenderTrusted: lender?.trustedLender ?? false,
        automation: events.map((e) => ({
          _id: e._id,
          kind: e.kind,
          status: e.status,
          at: e._creationTime,
          detail: e.detail,
        })),
      };
    }),
  );
}

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(100);
    return await describe(ctx, loans);
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", me._id))
      .order("desc")
      .take(100);
    return await describe(ctx, loans);
  },
});

export const listAll = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const page = await ctx.db.query("loans").order("desc").paginate(paginationOpts);
    return { ...page, page: await describe(ctx, page.page) };
  },
});

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    if (!isValidDay(startDate) || !isValidDay(endDate)) {
      throw new ConvexError("Dates must be valid days (YYYY-MM-DD).");
    }
    if (endDate < startDate) throw new ConvexError("The end date is before the start date.");
    const tool = await ctx.db.get("tools", toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    if (tool.ownerId === me._id) throw new ConvexError("You can't borrow your own tool.");

    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(200);
    if (mine.some((l) => l.toolId === toolId && l.status === "pending")) {
      throw new ConvexError("You already have a pending request for this tool.");
    }
    if (await hasOverlap(ctx, toolId, startDate, endDate)) {
      throw new ConvexError("The tool is already lent out on those dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: me._id,
      lenderId: tool.ownerId,
      startDate,
      endDate,
      status: "pending",
    });
    const loan = (await ctx.db.get("loans", loanId))!;
    await queueRequestNotification(ctx, loan);
    return loanId;
  },
});

async function loadForLender(ctx: QueryCtx, loanId: Id<"loans">) {
  const me = await requireUser(ctx);
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) throw new ConvexError("Request not found.");
  // Only the owner of the tool can act on its requests.
  if (loan.lenderId !== me._id) throw new ConvexError("This request is not for one of your tools.");
  return loan;
}

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadForLender(ctx, loanId);
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be approved.");
    if (await hasOverlap(ctx, loan.toolId, loan.startDate, loan.endDate, loan._id)) {
      throw new ConvexError("Another loan already covers these dates.");
    }
    await ctx.db.patch("loans", loanId, { status: "approved" });
    await queueRequestNotification(ctx, { ...loan, status: "approved" });
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadForLender(ctx, loanId);
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be declined.");
    await ctx.db.patch("loans", loanId, { status: "declined" });
    await queueRequestNotification(ctx, { ...loan, status: "declined" });
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadForLender(ctx, loanId);
    if (loan.status !== "approved") throw new ConvexError("Only active loans can be marked returned.");
    await ctx.db.patch("loans", loanId, { status: "returned", returnedAt: Date.now() });
    await queueRequestNotification(ctx, { ...loan, status: "returned" });
  },
});

// Borrowers can withdraw a request that hasn't been answered yet.
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get("loans", loanId);
    if (!loan || loan.borrowerId !== me._id) throw new ConvexError("Request not found.");
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be cancelled.");
    await ctx.db.patch("loans", loanId, { status: "cancelled" });
    await queueRequestNotification(ctx, { ...loan, status: "cancelled" });
  },
});
