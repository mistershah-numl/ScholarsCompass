import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { flag, formatDay } from "@/components/opportunities/bits";
import { SaveProfessorButton } from "@/components/professors/save-button";
import { StatusSelect } from "@/components/professors/status-select";
import type { ProfessorListRow } from "@/lib/professors";
import { ACTIVITY_LABELS, OUTREACH_STATUS_LABELS, PROFESSOR_TITLE_LABELS } from "@/lib/professors/constants";
import { countryName } from "@/lib/profile/reference";
import { cn } from "@/lib/utils";

/** Professor rows for the outreach tabs and the catalog. */
export function ProfessorList({ rows, now }: { rows: ProfessorListRow[]; now: Date }) {
  return (
    <ul className="grid gap-3">
      {rows.map((r) => {
        const p = r.prof;
        const due = r.followUpAt && r.status && ["contacted", "follow_up_due"].includes(r.status) ? r.followUpAt : null;
        const overdue = due ? due.getTime() <= now.getTime() : false;
        return (
          <li key={p.id} className="grid gap-2 rounded-xl border p-4 sm:grid-cols-[1fr_auto] sm:items-start">
            <div className="grid min-w-0 gap-1">
              <div className="flex flex-wrap items-center gap-2">
                {r.priority ? <Badge variant={r.priority === "A" ? "default" : "outline"}>Priority {r.priority}</Badge> : r.fit ? <Badge variant="outline">Fit {r.fit.grade}</Badge> : null}
                {p.recruiting ? <Badge variant="secondary">Taking students</Badge> : null}
                {p.movedFrom ? <Badge variant="outline">Moved from {p.movedFrom}</Badge> : null}
                {p.verificationStatus === "needs_review" ? <Badge variant="destructive">Needs review</Badge> : null}
                {p.doNotEmail ? <Badge variant="destructive">Asks not to be emailed</Badge> : null}
                {p.visibility === "private" ? <Badge variant="outline">Added by you</Badge> : null}
                {r.status ? <span className="text-xs text-muted-foreground">{OUTREACH_STATUS_LABELS[r.status]}</span> : null}
              </div>
              <h3 className="font-medium">
                <Link href={`/dashboard/professors/${p.id}`} className="underline-offset-4 hover:underline">
                  {p.fullName}
                </Link>
              </h3>
              <p className="text-sm text-muted-foreground">
                {[PROFESSOR_TITLE_LABELS[p.title], p.department, p.university, p.country ? `${flag(p.country)} ${countryName(p.country)}` : null].filter(Boolean).join(" · ")}
              </p>
              {p.researchAreas.length ? <p className="text-sm">{p.researchAreas.slice(0, 6).join(" · ")}</p> : null}
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>{ACTIVITY_LABELS[p.activityLevel]}</span>
                <span>{r.hasVerifiedEmail ? "Verified email" : "No verified email"}</span>
                {r.lastContactedAt ? <span>Last contacted {formatDay(r.lastContactedAt)}</span> : null}
                {due ? <span className={cn(overdue && "font-medium text-destructive")}>{overdue ? "Follow-up due" : `Follow up ${formatDay(due)}`}</span> : null}
                {r.similarity !== null ? <span>Similarity {Math.round(r.similarity * 100)}%</span> : null}
              </p>
              {r.fitReason || r.fit?.why ? <p className="text-sm text-muted-foreground">{r.fitReason || r.fit?.why}</p> : null}
            </div>
            <div className="flex items-center gap-2 sm:justify-end">
              {r.outreachId && r.status ? (
                <StatusSelect outreachId={r.outreachId} status={r.status} label={`Status for ${p.fullName}`} />
              ) : (
                <SaveProfessorButton professorId={p.id} />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
