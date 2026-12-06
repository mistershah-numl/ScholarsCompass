import { Badge } from "@/components/ui/badge";
import { countryName } from "@/lib/profile/reference";
import { countdownLabel, daysUntil } from "@/lib/opportunities/dates";
import { OPEN_STATE_LABELS, VERIFICATION_LABELS, type OpenState, type VerificationStatus } from "@/lib/opportunities/constants";
import { cn } from "@/lib/utils";

export function OpenStateBadge({ state }: { state: OpenState }) {
  const variant = state === "open" ? "secondary" : state === "closing_soon" ? "default" : state === "closed" ? "destructive" : "outline";
  return <Badge variant={variant}>{OPEN_STATE_LABELS[state]}</Badge>;
}

export function FitBadge({ grade, score }: { grade: "A" | "B" | "C"; score?: number }) {
  return (
    <Badge variant={grade === "A" ? "default" : "outline"} title={score !== undefined ? `Fit score ${score}/100` : undefined}>
      Fit {grade}
    </Badge>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  if (status === "verified") return null;
  return <Badge variant={status === "needs_review" || status === "closed" ? "destructive" : "outline"}>{VERIFICATION_LABELS[status]}</Badge>;
}

/** Countdown to a deadline; red under 7 days (SPEC §F.8). */
export function Countdown({ when, now, className }: { when: Date | null; now: Date; className?: string }) {
  if (!when) return <span className={cn("text-muted-foreground", className)}>No upcoming deadline</span>;
  const days = daysUntil(when, now);
  const urgent = days < 7;
  return (
    <time dateTime={when.toISOString()} className={cn(urgent ? "font-medium text-destructive" : "text-muted-foreground", className)} title={formatInstant(when)}>
      Deadline {countdownLabel(when, now)}
    </time>
  );
}

export function formatInstant(d: Date, tz?: string | null): string {
  // dateStyle/timeStyle cannot be combined with timeZoneName, so spell the fields out.
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz || "UTC",
    timeZoneName: "short",
  }).format(d);
}

export function formatDay(d: Date, tz?: string | null): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz || undefined }).format(d);
}

export function place(country: string | null, city?: string | null): string | null {
  const c = country ? countryName(country) : null;
  return [city, c].filter(Boolean).join(", ") || null;
}

export function flag(country: string | null): string {
  if (!country || !/^[A-Z]{2}$/.test(country)) return "";
  return String.fromCodePoint(...[...country].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

export function money(amount: number | null, currency: string | null, period: string | null): string | null {
  if (amount === null || amount === undefined) return null;
  const n = new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(amount);
  return `${currency ? `${currency} ` : ""}${n}${period ? ` per ${period}` : ""}`;
}
