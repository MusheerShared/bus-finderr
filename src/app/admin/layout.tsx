import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Admin · Mangaluru Bus Finder",
  description: "Authority dashboard for bus usage and network coverage.",
};

const links = [
  ["/admin", "Overview"],
  ["/admin/searches", "User searches"],
  ["/admin/places", "Places"],
  ["/admin/routes", "Routes"],
  ["/admin/map", "Map"],
  ["/admin/flows", "Flows"],
  ["/admin/unmet", "Unmet demand"],
  ["/admin/stops", "Stops"],
  ["/admin/stops-usage", "Stop usage"],
  ["/admin/proposals", "Proposals"],
  ["/admin/audit", "Audit log"],
  ["/admin/publish", "Publish"],
] as const;

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh bg-app-bg font-ui text-app-fg">
      <nav
        aria-label="Admin navigation"
        className="w-56 shrink-0 border-r border-line bg-surface p-4"
      >
        <p className="font-display text-lg font-bold">Bus Finder Admin</p>
        <ul className="mt-4 space-y-1">
          {links.map(([href, label]) => (
            <li key={href}>
              <Link
                href={href}
                className="block min-h-11 rounded-md px-3 py-2 text-sm hover:bg-muted-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <Link
          href="/"
          className="mt-6 block min-h-11 rounded-md px-3 py-2 text-sm text-muted-ink hover:bg-muted-surface"
        >
          ← Public app
        </Link>
      </nav>
      <main className="min-w-0 flex-1 p-6">{children}</main>
    </div>
  );
}
