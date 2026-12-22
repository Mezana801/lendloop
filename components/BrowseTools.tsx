"use client";

import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { CATEGORIES, Category, today } from "@/lib/constants";
import { Badge, Button, Card, errorMessage, inputClass } from "@/components/ui";

export default function BrowseTools() {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, category ? { category } : {});

  return (
    <section>
      <div className="mb-4 flex items-center gap-2">
        <label htmlFor="category" className="text-sm font-medium">
          Category
        </label>
        <select
          id="category"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
          className={`${inputClass} max-w-xs`}
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="text-sm text-stone-500">No tools in this category yet.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {tools.map((t) => (
            <Card key={t._id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{t.name}</h3>
                  <p className="text-xs text-stone-500">
                    Lent by {t.ownerName} {t.ownerTrusted && <Badge tone="green">Trusted Lender</Badge>}
                  </p>
                </div>
                <Badge>{t.category}</Badge>
              </div>
              <p className="mt-2 text-sm text-stone-700">{t.description}</p>
              <p className="mt-1 text-xs text-stone-500">Condition: {t.condition}</p>
              {t.isMine ? (
                <p className="mt-3 text-xs text-stone-500">This is your tool.</p>
              ) : (
                <RequestForm toolId={t._id} />
              )}
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

function RequestForm({ toolId }: { toolId: Id<"tools"> }) {
  const request = useMutation(api.loans.request);
  const [open, setOpen] = useState(false);
  const [startDate, setStart] = useState(today());
  const [endDate, setEnd] = useState(today());
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await request({ toolId, startDate, endDate });
      setMessage("Request sent. You'll see it under My requests.");
      setOpen(false);
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mt-3">
        <Button onClick={() => setOpen(true)}>Request to borrow</Button>
        {message && <p className="mt-2 text-xs text-emerald-700">{message}</p>}
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-2">
      <div className="flex gap-2">
        <label className="flex-1 text-xs">
          From
          <input type="date" required min={today()} value={startDate} onChange={(e) => setStart(e.target.value)} className={inputClass} />
        </label>
        <label className="flex-1 text-xs">
          To
          <input type="date" required min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} className={inputClass} />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>Send request</Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {message && <p className="text-xs text-red-700">{message}</p>}
    </form>
  );
}
