"use client";

import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui";

export default function Home() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12">
      <header className="mb-10 text-center">
        <h1 className="text-4xl font-bold tracking-tight text-emerald-800">LendLoop</h1>
        <p className="mt-3 text-lg text-stone-600">
          Borrow a drill from your neighbor instead of buying one you&apos;ll use twice.
        </p>
        <div className="mt-6">
          <AuthLoading>
            <span className="text-sm text-stone-500">Loading…</span>
          </AuthLoading>
          <Unauthenticated>
            <SignInButton mode="modal" forceRedirectUrl="/dashboard">
              <button className="rounded-lg bg-emerald-700 px-5 py-2 font-medium text-white hover:bg-emerald-800">
                Sign in to borrow or lend
              </button>
            </SignInButton>
          </Unauthenticated>
          <Authenticated>
            <Link
              href="/dashboard"
              className="rounded-lg bg-emerald-700 px-5 py-2 font-medium text-white hover:bg-emerald-800"
            >
              Open my dashboard
            </Link>
          </Authenticated>
        </div>
      </header>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Tools on the board</h2>
        {tools === undefined ? (
          <p className="text-sm text-stone-500">Loading tools…</p>
        ) : tools.length === 0 ? (
          <p className="text-sm text-stone-500">No tools listed yet. Be the first to share one.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((t) => (
              <li key={t._id} className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="font-medium">{t.name}</p>
                <div className="mt-1">
                  <Badge>{t.category}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
