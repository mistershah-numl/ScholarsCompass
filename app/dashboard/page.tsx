import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requireUser({ next: "/dashboard" });
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Welcome, {ctx.user.name.split(" ")[0]}</h1>
        <p className="text-muted-foreground">Your account is ready.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Nothing to show yet</h2>
          </CardTitle>
          <CardDescription>
            Profile onboarding, opportunity discovery, professor tracking and CV tailoring are not available on this
            instance yet. They will appear here as they are enabled. Nothing has been pre-filled for you.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {ctx.user.totpEnabled ? (
            <p className="text-muted-foreground">Two-factor authentication is on for your account.</p>
          ) : (
            <p>
              Protect your account:{" "}
              <Link href="/two-factor/setup" className="font-medium underline underline-offset-4">
                turn on two-factor authentication
              </Link>
              .
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
