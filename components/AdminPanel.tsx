"use client";

import { useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Badge, Button, Card, errorMessage } from "@/components/ui";
import { AutomationActivity, LoanSummary } from "@/components/Requests";

export default function AdminPanel() {
  const tools = useQuery(api.tools.list, {});
  const users = useQuery(api.users.listForAdmin);
  const errors = useQuery(api.users.automationErrors);
  const { results: loans, status, loadMore } = usePaginatedQuery(api.loans.listAll, {}, { initialNumItems: 20 });
  const removeTool = useMutation(api.tools.remove);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => Promise<unknown>) => async () => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="space-y-8">
      {error && <p className="text-sm text-red-700">{error}</p>}

      <section>
        <h2 className="mb-2 font-semibold">Neighbors</h2>
        <div className="space-y-2">
          {users?.map((u) => (
            <Card key={u._id}>
              <div className="flex items-center justify-between">
                <span className="text-sm">
                  {u.name} {u.role === "admin" && <Badge tone="blue">Admin</Badge>}{" "}
                  {u.trustedLender && <Badge tone="green">Trusted Lender</Badge>}
                </span>
                <Button variant="secondary" onClick={run(() => setTrusted({ userId: u._id, trusted: !u.trustedLender }))}>
                  {u.trustedLender ? "Remove Trusted Lender" : "Mark as Trusted Lender"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">All listings</h2>
        <div className="space-y-2">
          {tools?.map((t) => (
            <Card key={t._id}>
              <div className="flex items-center justify-between">
                <span className="text-sm">
                  {t.name} <span className="text-stone-500">by {t.ownerName}</span>
                </span>
                <Button variant="danger" onClick={run(() => removeTool({ toolId: t._id }))}>
                  Remove
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">All loans</h2>
        <div className="space-y-2">
          {loans.map((l) => (
            <Card key={l._id}>
              <LoanSummary loan={l} counterpart={`${l.borrowerName} borrows from ${l.lenderName}`} />
              <AutomationActivity loan={l} />
            </Card>
          ))}
        </div>
        {status === "CanLoadMore" && (
          <div className="mt-3">
            <Button variant="secondary" onClick={() => loadMore(20)}>
              Load more
            </Button>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Automation errors</h2>
        {errors?.length === 0 && <p className="text-sm text-stone-500">No automation errors reported.</p>}
        <ul className="space-y-1 text-sm">
          {errors?.map((e) => (
            <li key={e._id} className="rounded-lg bg-red-50 px-3 py-2 text-red-800">
              {new Date(e._creationTime).toLocaleString()} · {e.workflow}: {e.message}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
