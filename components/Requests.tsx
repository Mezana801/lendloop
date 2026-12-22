"use client";

import { useState } from "react";
import { FunctionReturnType } from "convex/server";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Badge, Button, Card, errorMessage } from "@/components/ui";
import { today } from "@/lib/constants";

export type LoanRow = FunctionReturnType<typeof api.loans.myRequests>[number];

const statusTone = {
  pending: "amber",
  approved: "green",
  declined: "red",
  cancelled: "stone",
  returned: "blue",
} as const;

export function StatusBadge({ loan }: { loan: LoanRow }) {
  const overdue = loan.status === "approved" && loan.endDate < today();
  return (
    <span className="flex gap-1">
      <Badge tone={statusTone[loan.status]}>{loan.status}</Badge>
      {overdue && <Badge tone="red">overdue</Badge>}
    </span>
  );
}

export function AutomationActivity({ loan }: { loan: LoanRow }) {
  if (loan.automation.length === 0) return null;
  return (
    <details className="mt-3 text-xs text-stone-600">
      <summary className="cursor-pointer">Automation activity</summary>
      <ul className="mt-1 space-y-0.5">
        {loan.automation.map((a) => (
          <li key={a._id}>
            {new Date(a.at).toLocaleString()} · {a.kind === "overdue_reminder" ? "Overdue reminder" : "Notification"} ·{" "}
            <strong>{a.status}</strong>
            {a.detail ? ` (${a.detail})` : ""}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function LoanSummary({ loan, counterpart }: { loan: LoanRow; counterpart: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div>
        <h3 className="font-medium">{loan.toolName}</h3>
        <p className="text-xs text-stone-500">
          {counterpart} · {loan.startDate} → {loan.endDate}
        </p>
      </div>
      <StatusBadge loan={loan} />
    </div>
  );
}

export function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  const [error, setError] = useState<string | null>(null);

  if (loans === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (loans.length === 0) return <p className="text-sm text-stone-500">You haven&apos;t asked to borrow anything yet.</p>;
  return (
    <section className="space-y-3">
      {error && <p className="text-sm text-red-700">{error}</p>}
      {loans.map((l) => (
        <Card key={l._id}>
          <LoanSummary loan={l} counterpart={`from ${l.lenderName}${l.lenderTrusted ? " (Trusted Lender)" : ""}`} />
          {l.status === "pending" && (
            <div className="mt-3">
              <Button
                variant="secondary"
                onClick={async () => {
                  setError(null);
                  try {
                    await cancel({ loanId: l._id });
                  } catch (err) {
                    setError(errorMessage(err));
                  }
                }}
              >
                Withdraw request
              </Button>
            </div>
          )}
          <AutomationActivity loan={l} />
        </Card>
      ))}
    </section>
  );
}

export function IncomingRequests() {
  const loans = useQuery(api.loans.incoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => Promise<unknown>) => async () => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (loans === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (loans.length === 0) return <p className="text-sm text-stone-500">Nobody has asked for your tools yet.</p>;
  return (
    <section className="space-y-3">
      {error && <p className="text-sm text-red-700">{error}</p>}
      {loans.map((l) => (
        <Card key={l._id}>
          <LoanSummary loan={l} counterpart={`requested by ${l.borrowerName}`} />
          <div className="mt-3 flex gap-2">
            {l.status === "pending" && (
              <>
                <Button onClick={run(() => approve({ loanId: l._id }))}>Approve</Button>
                <Button variant="danger" onClick={run(() => decline({ loanId: l._id }))}>
                  Decline
                </Button>
              </>
            )}
            {l.status === "approved" && (
              <Button variant="secondary" onClick={run(() => markReturned({ loanId: l._id }))}>
                Mark as returned
              </Button>
            )}
          </div>
          <AutomationActivity loan={l} />
        </Card>
      ))}
    </section>
  );
}
