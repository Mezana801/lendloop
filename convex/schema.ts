import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const CATEGORIES = [
  "Power tools",
  "Hand tools",
  "Garden",
  "Ladders & access",
  "Cleaning",
  "Other",
] as const;

export const category = v.union(...CATEGORIES.map((c) => v.literal(c)));

export const condition = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export default defineSchema({
  // One row per Clerk user. The role is decided on the server, never by the client.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    // Only used for reminders sent by n8n. Never exposed to other users.
    email: v.optional(v.string()),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  // A borrow request and, once approved, the loan itself.
  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"),
    // Dates are calendar days, "YYYY-MM-DD".
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    returnedAt: v.optional(v.number()),
    // Last day an overdue reminder was confirmed by n8n.
    lastReminderDay: v.optional(v.string()),
  })
    .index("by_tool", ["toolId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_status_end", ["status", "endDate"]),

  // What the automations did for each loan. idempotencyKey makes write-backs safe to retry.
  automationEvents: defineTable({
    loanId: v.id("loans"),
    kind: v.union(v.literal("request_notification"), v.literal("overdue_reminder")),
    status: v.union(
      v.literal("queued"),
      v.literal("delivered"),
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    idempotencyKey: v.string(),
    attempts: v.number(),
    detail: v.optional(v.string()),
  })
    .index("by_loan", ["loanId"])
    .index("by_key", ["idempotencyKey"]),

  // Failures reported by the n8n error workflow, shown to admins.
  automationErrors: defineTable({
    workflow: v.string(),
    message: v.string(),
    loanId: v.optional(v.id("loans")),
  }),
});
