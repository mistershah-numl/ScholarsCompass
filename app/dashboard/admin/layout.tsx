import { headers } from "next/headers";
import { requireAdmin } from "@/lib/auth/guards";

/** Admin area. Non-admins get a 404 from requireAdmin (BP §8.3). Navigation lives in the sidebar. */
export default async function AdminLayout({ children }: LayoutProps<"/dashboard/admin">) {
  const pathname = (await headers()).get("x-pathname") ?? "";
  await requireAdmin({ next: pathname });
  return <div className="grid gap-6">{children}</div>;
}
