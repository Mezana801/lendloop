"use client";

import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CATEGORIES, CONDITIONS, Category, Condition } from "@/lib/constants";
import { Badge, Button, Card, errorMessage, inputClass } from "@/components/ui";

export default function MyListings() {
  const tools = useQuery(api.tools.myListings);
  const remove = useMutation(api.tools.remove);
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="grid gap-6 md:grid-cols-[1fr_1.2fr]">
      <NewToolForm />
      <div className="space-y-3">
        <h2 className="font-semibold">Your tools</h2>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {tools === undefined ? (
          <p className="text-sm text-stone-500">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="text-sm text-stone-500">You haven&apos;t listed a tool yet.</p>
        ) : (
          tools.map((t) => (
            <Card key={t._id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-medium">{t.name}</h3>
                  <p className="text-xs text-stone-500">Condition: {t.condition}</p>
                </div>
                <Badge>{t.category}</Badge>
              </div>
              <p className="mt-2 text-sm text-stone-700">{t.description}</p>
              <div className="mt-3">
                <Button
                  variant="danger"
                  onClick={async () => {
                    setError(null);
                    try {
                      await remove({ toolId: t._id });
                    } catch (err) {
                      setError(errorMessage(err));
                    }
                  }}
                >
                  Remove listing
                </Button>
              </div>
            </Card>
          ))
        )}
      </div>
    </section>
  );
}

function NewToolForm() {
  const create = useMutation(api.tools.create);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("Power tools");
  const [condition, setCondition] = useState<Condition>("good");
  const [description, setDescription] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await create({ name, category, condition, description });
      setName("");
      setDescription("");
      setMessage({ ok: true, text: "Your tool is listed." });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="mb-3 font-semibold">List a tool</h2>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm">
          Name
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </label>
        <div className="flex gap-2">
          <label className="flex-1 text-sm">
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className={inputClass}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="flex-1 text-sm">
            Condition
            <select value={condition} onChange={(e) => setCondition(e.target.value as Condition)} className={inputClass}>
              {CONDITIONS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm">
          Description
          <textarea
            required
            maxLength={1000}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={inputClass}
          />
        </label>
        <Button type="submit" disabled={busy}>Add to the board</Button>
        {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-red-700"}`}>{message.text}</p>}
      </form>
    </Card>
  );
}
