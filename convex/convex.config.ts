import { defineApp } from "convex/server";
import { v } from "convex/values";

// Typed environment variables. Set them with `npx convex env set NAME value`.
// Nothing secret is stored in the repository.
const app = defineApp({
  env: {
    // Clerk Frontend API URL, e.g. https://verb-noun-00.clerk.accounts.dev
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    // Comma-separated list of emails that get the admin role on first sign-in.
    ADMIN_EMAILS: v.optional(v.string()),
    // n8n webhook that receives borrow-request notifications.
    N8N_REQUEST_WEBHOOK_URL: v.optional(v.string()),
    // Shared secret used to sign Convex -> n8n payloads.
    N8N_OUTBOUND_SECRET: v.optional(v.string()),
    // Shared secret used to verify n8n -> Convex calls.
    N8N_INBOUND_SECRET: v.optional(v.string()),
  },
});

export default app;
