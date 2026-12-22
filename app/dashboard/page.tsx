"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import BrowseTools from "@/components/BrowseTools";
import MyListings from "@/components/MyListings";
import { IncomingRequests, MyRequests } from "@/components/Requests";
import AdminPanel from "@/components/AdminPanel";
import { Badge } from "@/components/ui";

type Tab = "browse" | "listings" | "requests" | "incoming" | "admin";

export default function Dashboard() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6">
      <AuthLoading>
        <p className="text-sm text-stone-500">Loading…</p>
      </AuthLoading>
      <Authenticated>
        <DashboardContent />
      </Authenticated>
    </main>
  );
}

function DashboardContent() {
  const storeUser = useMutation(api.users.store);
  const me = useQuery(api.users.me);
  const [tab, setTab] = useState<Tab>("browse");

  // Make sure the signed-in Clerk user has a row in Convex.
  useEffect(() => {
    void storeUser();
  }, [storeUser]);

  if (me === undefined || me === null) {
    return <p className="text-sm text-stone-500">Setting up your account…</p>;
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "browse", label: "Browse tools" },
    { id: "listings", label: "My listings" },
    { id: "requests", label: "My requests" },
    { id: "incoming", label: "Incoming requests" },
    ...(me.role === "admin" ? [{ id: "admin" as const, label: "Admin" }] : []),
  ];

  return (
    <>
      <header className="mb-6 flex items-center justify-between">
        <Link href="/" className="text-2xl font-bold text-emerald-800">
          LendLoop
        </Link>
        <div className="flex items-center gap-3">
          <span className="text-sm text-stone-600">{me.name}</span>
          {me.trustedLender && <Badge tone="green">Trusted Lender</Badge>}
          {me.role === "admin" && <Badge tone="blue">Admin</Badge>}
          <UserButton />
        </div>
      </header>

      <nav className="mb-6 flex flex-wrap gap-2 border-b border-stone-200 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
              tab === t.id ? "bg-emerald-700 text-white" : "text-stone-700 hover:bg-stone-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "browse" && <BrowseTools />}
      {tab === "listings" && <MyListings />}
      {tab === "requests" && <MyRequests />}
      {tab === "incoming" && <IncomingRequests />}
      {tab === "admin" && me.role === "admin" && <AdminPanel />}
    </>
  );
}
