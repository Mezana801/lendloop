import { ConvexError, v } from "convex/values";
import { mutation, query, QueryCtx } from "./_generated/server";
import { Doc } from "./_generated/dataModel";
import { category, condition } from "./schema";
import { cleanText, requireUser } from "./model";

// Public page: name and category only. No owner, no description.
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(50);
    return tools.map((t) => ({ _id: t._id, name: t.name, category: t.category }));
  },
});

async function withOwner(ctx: QueryCtx, tools: Doc<"tools">[]) {
  return await Promise.all(
    tools.map(async (t) => {
      const owner = await ctx.db.get("users", t.ownerId);
      return {
        ...t,
        ownerName: owner?.name ?? "Unknown",
        ownerTrusted: owner?.trustedLender ?? false,
      };
    }),
  );
}

export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .order("desc")
          .take(100)
      : await ctx.db.query("tools").order("desc").take(100);
    const rows = await withOwner(ctx, tools);
    return rows.map((t) => ({ ...t, isMine: t.ownerId === me._id }));
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    return await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(100);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category,
    condition,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: me._id,
      name: cleanText(args.name, 80, "Name"),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, 1000, "Description"),
    });
  },
});

// Owners can remove their own listings; admins can remove any listing.
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    if (tool.ownerId !== me._id && me.role !== "admin") {
      throw new ConvexError("You can only remove your own listings.");
    }
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .take(200);
    if (loans.some((l) => l.status === "approved")) {
      throw new ConvexError("This tool is currently lent out. Mark it returned first.");
    }
    for (const loan of loans) {
      if (loan.status === "pending") {
        await ctx.db.patch("loans", loan._id, { status: "cancelled" });
      }
    }
    await ctx.db.delete("tools", toolId);
  },
});
