import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { OpportunityListRow } from "@/lib/opportunities";
import { APPLICATION_STATUS_LABELS, FUNDING_TYPE_LABELS, OPPORTUNITY_TYPE_LABELS } from "@/lib/opportunities/constants";
import { Countdown, FitBadge, OpenStateBadge, VerificationBadge, flag, money, place } from "./bits";

/** Catalog and saved lists as cards or a table (SPEC §F.6). */
export function OpportunityList({ rows, view, now }: { rows: OpportunityListRow[]; view: "cards" | "table"; now: Date }) {
  if (view === "table") {
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Opportunity</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Where</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Deadline</TableHead>
            <TableHead>Funding</TableHead>
            <TableHead>Fit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ opp, openState, nextDeadline, savedStatus, fit }) => (
            <TableRow key={opp.id} className="align-top">
              <TableCell className="max-w-80">
                <Link href={`/dashboard/opportunities/${opp.id}`} className="font-medium underline-offset-4 hover:underline">
                  {opp.title}
                </Link>
                <span className="block text-xs text-muted-foreground">{opp.institution ?? opp.provider ?? ""}</span>
                {savedStatus ? <span className="block text-xs text-primary">{APPLICATION_STATUS_LABELS[savedStatus]}</span> : null}
              </TableCell>
              <TableCell>{OPPORTUNITY_TYPE_LABELS[opp.type]}</TableCell>
              <TableCell>
                {flag(opp.country)} {place(opp.country, opp.city) ?? "—"}
              </TableCell>
              <TableCell>
                <OpenStateBadge state={openState} />
              </TableCell>
              <TableCell>
                <Countdown when={nextDeadline} now={now} className="text-xs" />
              </TableCell>
              <TableCell className="text-xs">{money(opp.stipendAmount, opp.stipendCurrency, opp.stipendPeriod) ?? FUNDING_TYPE_LABELS[opp.fundingType]}</TableCell>
              <TableCell>{fit ? <FitBadge grade={fit.grade} score={fit.score} /> : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {rows.map(({ opp, openState, nextDeadline, savedStatus, fit }) => (
        <li key={opp.id} className="grid gap-2 rounded-xl border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <OpenStateBadge state={openState} />
            {fit ? <FitBadge grade={fit.grade} score={fit.score} /> : null}
            <VerificationBadge status={opp.verificationStatus} />
            {opp.visibility === "private" ? <Badge variant="outline">Added by you</Badge> : null}
            {savedStatus ? <Badge variant="secondary">{APPLICATION_STATUS_LABELS[savedStatus]}</Badge> : null}
          </div>
          <h3 className="font-medium">
            <Link href={`/dashboard/opportunities/${opp.id}`} className="underline-offset-4 hover:underline">
              {opp.title}
            </Link>
          </h3>
          <p className="text-sm text-muted-foreground">
            {[OPPORTUNITY_TYPE_LABELS[opp.type], opp.institution ?? opp.provider, `${flag(opp.country)} ${place(opp.country, opp.city) ?? ""}`.trim()].filter(Boolean).join(" · ")}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <Countdown when={nextDeadline} now={now} />
            <span>{money(opp.stipendAmount, opp.stipendCurrency, opp.stipendPeriod) ?? FUNDING_TYPE_LABELS[opp.fundingType]}</span>
          </div>
          {fit?.reasons.length ? <p className="text-xs text-muted-foreground">{fit.reasons.slice(0, 2).join("; ")}</p> : null}
        </li>
      ))}
    </ul>
  );
}
