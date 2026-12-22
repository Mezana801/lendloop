import { v } from "convex/values";
import { env, mutation, query } from "./_generated/server";
import { getCurrentUser, requireAdmin } from "./model";

// Called by the client after sign-in. Creates or refreshes the user row.
// The role comes from the ADMIN_EMAILS environment variable, never from the client.
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not signed in.");
    const name = (identity.name ?? identity.nickname ?? "Neighbor").slice(0, 80);
    const email = identity.email?.toLowerCase();
    const admins = (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const isAdmin = !!email && admins.includes(email);

    const existing = await getCurrentUser(ctx);
    if (existing) {
      await ctx.db.patch("users", existing._id, {
        name,
        email,
        role: isAdmin ? "admin" : existing.role,
      });
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: isAdmin ? "admin" : "user",
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});

export const listForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(500);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get("users", userId);
    if (!target) throw new Error("User not found.");
    await ctx.db.patch("users", userId, { trustedLender: trusted });
  },
});

export const automationErrors = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("automationErrors").order("desc").take(20);
  },
});
