import { v } from "convex/values";
import { internalQuery } from "./_generated/server";

export const normalizeLoanId = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, { id }) => ctx.db.normalizeId("loans", id),
});
