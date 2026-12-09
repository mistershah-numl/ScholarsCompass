import { and, eq, isNotNull, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuditTable } from "@/components/admin/audit-table";
import { UsageTable } from "@/components/ai/usage-table";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canAdminister } from "@/lib/admin/user-policy";
import { KEY_STATUS_LABELS, PROVIDER_INFO, USER_AI_OVERRIDE_LABELS, type UserAiOverride } from "@/lib/ai/constants";
import { listKeys, monthSpendByKey } from "@/lib/ai/keys";
import { parseAiSettings } from "@/lib/ai/settings";
import { listUsage } from "@/lib/ai/usage";
import { listAudit } from "@/lib/audit/query";
import { requireAdmin } from "@/lib/auth/guards";
import { listUserSessions } from "@/lib/auth/sessions";
import { db } from "@/lib/db";
import { aiUsage, recoveryCodes, userRoles, users, userTotp } from "@/lib/db/schema";
import { describeUserAgent, formatDate, formatDateTime } from "@/lib/format";
import { getProfile, profileCompleteness } from "@/lib/profile";
import { CURRENT_STATUS_LABELS, DEGREE_TYPE_LABELS, FUNDING_LABELS, type CurrentStatus, type DegreeType, type FundingRequirement } from "@/lib/profile/constants";
import { countryName } from "@/lib/profile/reference";
import { adminCanViewMail, adminMailboxSummary } from "@/lib/mailbox";
import { MAIL_PROVIDER_LABELS } from "@/lib/mailbox/constants";
import { AdjustCreditsForm, AiOverrideSelect, AssignPlanForm, UserKeyActions, ViewAsForm } from "./user-detail-client";
import { adminUserData } from "@/lib/admin/user-data";
import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from "@/lib/opportunities/constants";
import { OUTREACH_STATUS_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import { DOC_CATEGORY_LABELS, formatBytes } from "@/lib/documents/constants";
import { COMPILE_STATUS_LABELS } from "@/lib/cv/constants";
import { PAYMENT_STATUS_LABELS, formatMoney } from "@/lib/plans/constants";
import { currentPlan, listPlans } from "@/lib/plans";
import { getBalances, listLedger } from "@/lib/credits";
import { CREDIT_POOLS, CREDIT_POOL_LABELS, LEDGER_REASON_LABELS, formatCredits } from "@/lib/credits/constants";

export const metadata = { title: "User · Admin" };

const usd = (n: number) => `$${n.toFixed(2)}`;

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

export default async function AdminUserPage({ params }: PageProps<"/dashboard/admin/users/[id]">) {
  const { id } = await params;
  const ctx = await requireAdmin({ next: `/dashboard/admin/users/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      status: users.status,
      statusReason: users.statusReason,
      aiOverride: users.aiOverride,
      lastActiveAt: users.lastActiveAt,
      createdAt: users.createdAt,
      hasPassword: sql<boolean>`${users.passwordHash} is not null`,
      role: userRoles.role,
      totpEnabledAt: userTotp.enabledAt,
    })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(userTotp, and(eq(userTotp.userId, users.id), isNotNull(userTotp.enabledAt)))
    .where(eq(users.id, id));
  if (!user) notFound();

  const ai = parseAiSettings(ctx.settings.ai);
  const [keys, usage, totals, sessions, audit, [codes]] = await Promise.all([
    listKeys({ type: "user", userId: id }),
    listUsage({ userId: id }, { limit: 25 }),
    db
      .select({
        requests: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${aiUsage.status} = 'error')::int`,
        platformSpend: sql<number>`coalesce(sum(${aiUsage.estCostUsd}) filter (where ${aiUsage.keySource} = 'platform'), 0)::float8`,
        ownSpend: sql<number>`coalesce(sum(${aiUsage.estCostUsd}) filter (where ${aiUsage.keySource} = 'user'), 0)::float8`,
      })
      .from(aiUsage)
      .where(eq(aiUsage.userId, id))
      .then((r) => r[0]),
    listUserSessions(id),
    listAudit({ userId: id }, { limit: 50 }),
    db
      .select({ left: sql<number>`count(*) filter (where ${recoveryCodes.usedAt} is null)::int` })
      .from(recoveryCodes)
      .where(eq(recoveryCodes.userId, id)),
  ]);
  const [spend, profile, mailboxes, balances, ledger, plan, allPlans, data] = await Promise.all([monthSpendByKey(keys.map((k) => k.id)), getProfile(id), adminMailboxSummary(id), getBalances(id), listLedger(id, 20), currentPlan(id), listPlans(), adminUserData(id)]);
  const strength = profileCompleteness(profile);
  const actor = { id: ctx.user.id, role: ctx.user.role };
  const target = { id: user.id, role: user.role ?? null };
  const canManageKeys = canAdminister(actor, target, "manage_keys").ok;
  const canReveal = ai.allowAdminKeyReveal && canAdminister(actor, target, "view_key").ok;
  const canOverride = canAdminister(actor, target, "set_ai_override").ok;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/dashboard/admin/users" className="text-sm text-muted-foreground hover:text-foreground">
            ← Users
          </Link>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{user.name}</h1>
          <p className="text-sm text-muted-foreground">{user.email}</p>
        </div>
        <div className="flex gap-2">
          <Badge variant="secondary" className="capitalize">
            {user.role ?? "user"}
          </Badge>
          <Badge variant={user.status === "active" ? "secondary" : "destructive"} className="capitalize">
            {user.status}
          </Badge>
        </div>
      </div>
      <nav aria-label="Sections" className="flex flex-wrap gap-1 text-sm">
        {[
          ["profile", "Profile"],
          ["tracking", "Tracking"],
          ["documents", "Documents"],
          ["work", "Projects and CVs"],
          ["ai", "AI"],
          ["keys", "API keys"],
          ["billing", "Billing"],
          ["mail", "Mailboxes"],
          ["sessions", "Sessions"],
          ["audit", "Audit"],
        ].map(([k, l]) => (
          <a key={k} href={`#${k}`} className="rounded-full border px-3 py-1 text-muted-foreground hover:text-foreground">
            {l}
          </a>
        ))}
      </nav>
      {canAdminister(actor, target, "impersonate").ok ? (
        <Card>
          <CardContent className="pt-6">
            <ViewAsForm userId={user.id} />
          </CardContent>
        </Card>
      ) : null}

      <Card id="tracking">
        <CardHeader>
          <CardTitle>
            <h2>Tracking</h2>
          </CardTitle>
          <CardDescription>
            {data.saved.length} saved opportunities · {data.outreach.length} professors
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm md:grid-cols-2">
          <ul className="grid content-start gap-1">
            {data.saved.map((o) => (
              <li key={o.id} className="flex justify-between gap-2">
                <Link href={`/dashboard/opportunities/${o.id}`} className="truncate underline-offset-4 hover:underline">
                  {o.title}
                </Link>
                <span className="shrink-0 text-muted-foreground">{APPLICATION_STATUS_LABELS[o.status as ApplicationStatus] ?? o.status}</span>
              </li>
            ))}
            {data.saved.length ? null : <li className="text-muted-foreground">No saved opportunities.</li>}
          </ul>
          <ul className="grid content-start gap-1">
            {data.outreach.map((o) => (
              <li key={o.id} className="flex justify-between gap-2">
                <span className="truncate">
                  {o.name} <span className="text-muted-foreground">· {o.university}</span>
                </span>
                <span className="shrink-0 text-muted-foreground">{OUTREACH_STATUS_LABELS[o.status as OutreachStatus] ?? o.status}</span>
              </li>
            ))}
            {data.outreach.length ? null : <li className="text-muted-foreground">No professors tracked.</li>}
          </ul>
        </CardContent>
      </Card>

      <Card id="documents">
        <CardHeader>
          <CardTitle>
            <h2>Documents</h2>
          </CardTitle>
          <CardDescription>Opening a document is recorded in the audit log.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {data.docs.length ? (
            <ul className="grid gap-2">
              {data.docs.map((d) => (
                <li key={d.id} className="grid gap-0.5">
                  <span>
                    <a href={`/api/admin/documents/${d.id}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                      {d.name}
                    </a>{" "}
                    <span className="text-muted-foreground">
                      · {DOC_CATEGORY_LABELS[d.category]} · {formatBytes(d.sizeBytes)} · {d.status} · {formatDate(d.createdAt)}
                    </span>
                  </span>
                  {d.text ? (
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-foreground">Extracted text</summary>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 text-xs whitespace-pre-wrap">{d.text.slice(0, 5000)}</pre>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No documents.</p>
          )}
        </CardContent>
      </Card>

      <Card id="work">
        <CardHeader>
          <CardTitle>
            <h2>Projects and CVs</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm md:grid-cols-2">
          <div className="grid content-start gap-1">
            <h3 className="font-medium">Projects</h3>
            {data.projects.map((p) => (
              <p key={p.id}>
                {p.title} {p.summary ? <span className="text-muted-foreground">· {p.summary}</span> : null}
              </p>
            ))}
            {data.projects.length ? null : <p className="text-muted-foreground">None.</p>}
            <h3 className="mt-3 font-medium">Statements and email drafts</h3>
            {data.statements.map((s2) => (
              <p key={s2.id}>
                {s2.title} <span className="text-muted-foreground">· {s2.type}</span>
              </p>
            ))}
            {data.drafts.map((d) => (
              <p key={d.id}>
                {d.subject || "(no subject)"} <span className="text-muted-foreground">· {d.sentAt ? "sent" : "draft"}</span>
              </p>
            ))}
            {data.statements.length || data.drafts.length ? null : <p className="text-muted-foreground">None.</p>}
          </div>
          <div className="grid content-start gap-1">
            <h3 className="font-medium">CV versions</h3>
            {data.versions.map((v) => (
              <p key={v.id}>
                {v.cvName} v{v.number} {v.name} <span className="text-muted-foreground">· {COMPILE_STATUS_LABELS[v.status]}</span>{" "}
                {v.pdfKey ? (
                  <a href={`/api/admin/cv-versions/${v.id}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                    PDF
                  </a>
                ) : null}{" "}
                <a href={`/api/admin/cv-versions/${v.id}?source=1`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                  Source
                </a>
              </p>
            ))}
            {data.versions.length ? null : <p className="text-muted-foreground">None.</p>}
          </div>
        </CardContent>
      </Card>

      <Card id="billing">
        <CardHeader>
          <CardTitle>
            <h2>Payments</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {data.payments.length ? (
            <ul className="grid gap-1">
              {data.payments.map((p) => (
                <li key={p.id}>
                  <Link href={`/dashboard/admin/payments/${p.id}`} className="font-mono underline underline-offset-4">
                    {p.reference}
                  </Link>{" "}
                  · {p.plan} · {formatMoney(p.amount, p.currency)} · {PAYMENT_STATUS_LABELS[p.status]} · {formatDate(p.createdAt)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No payments.</p>
          )}
        </CardContent>
      </Card>

      <Card id="profile">
        <CardHeader>
          <CardTitle>
            <h2>Profile</h2>
          </CardTitle>
          {user.statusReason ? <CardDescription>Status reason: {user.statusReason}</CardDescription> : null}
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
            <Stat label="Joined" value={formatDate(user.createdAt)} />
            <Stat label="Last active" value={formatDateTime(user.lastActiveAt)} />
            <Stat label="Email verified" value={user.emailVerifiedAt ? formatDate(user.emailVerifiedAt) : "No"} />
            <Stat label="Sign-in" value={user.hasPassword ? "Password" : "Google only"} />
            <Stat label="Two-factor" value={user.totpEnabledAt ? `On since ${formatDate(user.totpEnabledAt)}` : "Off"} />
            <Stat label="Recovery codes left" value={user.totpEnabledAt ? (codes?.left ?? 0) : "—"} />
            <Stat label="Active sessions" value={sessions.length} />
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">
            Suspend, ban, revoke sessions and role changes are on the <Link href={`/dashboard/admin/users?q=${encodeURIComponent(user.email)}`} className="underline underline-offset-4">users list</Link>.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Profile and onboarding</h2>
          </CardTitle>
          <CardDescription>
            {profile.onboardedAt ? `Onboarded ${formatDate(profile.onboardedAt)}` : `Onboarding not finished (step ${Math.min(profile.onboardingStep, 4)} of 4)`} · profile
            strength {strength.percent}%
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Stat label="Status" value={profile.currentStatus ? CURRENT_STATUS_LABELS[profile.currentStatus as CurrentStatus] : "—"} />
            <Stat label="Citizenship" value={profile.citizenships.map(countryName).join(", ") || "—"} />
            <Stat label="Lives in" value={[profile.city, profile.residenceCountry ? countryName(profile.residenceCountry) : null].filter(Boolean).join(", ") || "—"} />
            <Stat label="Time zone" value={profile.timezone ?? "—"} />
            <Stat label="Looking for" value={profile.degreeTypes.map((d) => DEGREE_TYPE_LABELS[d as DegreeType] ?? d).join(", ") || "—"} />
            <Stat label="Target countries" value={profile.targetCountries.map(countryName).join(", ") || "—"} />
            <Stat label="Topics" value={profile.topics.join(", ") || "—"} />
            <Stat label="Funding" value={profile.fundingRequirement ? FUNDING_LABELS[profile.fundingRequirement as FundingRequirement] : "—"} />
            <Stat label="Degrees / tests / skills" value={`${profile.education.length} / ${profile.testScores.length} / ${profile.skills.length}`} />
            <Stat label="Experience / publications / awards" value={`${profile.experiences.length} / ${profile.publications.length} / ${profile.awards.length}`} />
          </dl>
          {profile.education.length ? (
            <ul className="mt-4 grid gap-1 text-sm">
              {profile.education.map((d, i) => (
                <li key={i}>
                  {d.field}, {d.institution}
                  {d.end ? ` (${d.end})` : ""}
                  {d.gpa ? ` · GPA ${d.gpa}${d.gpaScale === "percent" ? "%" : `/${d.gpaScale}`}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>AI</h2>
          </CardTitle>
          <CardDescription>All-time totals. Costs are estimates.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <dl className="grid gap-4 sm:grid-cols-4">
            <Stat label="Requests" value={totals?.requests ?? 0} />
            <Stat label="Failed" value={totals?.errors ?? 0} />
            <Stat label="Paid by platform" value={usd(totals?.platformSpend ?? 0)} />
            <Stat label="Paid with own keys" value={usd(totals?.ownSpend ?? 0)} />
          </dl>
          <div className="max-w-sm">
            {canOverride ? (
              <AiOverrideSelect userId={user.id} value={user.aiOverride as UserAiOverride} />
            ) : (
              <p className="text-sm">
                AI access: <strong>{USER_AI_OVERRIDE_LABELS[user.aiOverride as UserAiOverride]}</strong>
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card id="keys">
        <CardHeader>
          <CardTitle>
            <h2>API keys</h2>
          </CardTitle>
          <CardDescription>
            {ai.allowAdminKeyReveal
              ? "Revealing a key needs your password, a two-factor code and a reason. The user sees every view."
              : "Only the last 4 characters are shown. The owner can allow viewing keys in AI → Policy."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {keys.length ? (
            <Table data-testid="admin-user-keys">
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">This month</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead>Added</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((k) => (
                  <TableRow key={k.id} className="align-top">
                    <TableCell>
                      <span className="block font-medium">
                        {PROVIDER_INFO[k.provider].label} {k.isDefault ? <Badge variant="outline">Default</Badge> : null}
                      </span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {k.label} · ••••{k.last4}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={k.status === "active" ? "secondary" : "destructive"}>{KEY_STATUS_LABELS[k.status]}</Badge>
                      {k.statusMessage ? <span className="mt-1 block max-w-xs text-xs text-muted-foreground">{k.statusMessage}</span> : null}
                    </TableCell>
                    <TableCell className="text-right">
                      {usd(spend.get(k.id) ?? 0)}
                      {k.monthlyCapUsd !== null ? <span className="block text-xs text-muted-foreground">cap {usd(k.monthlyCapUsd)}</span> : null}
                    </TableCell>
                    <TableCell>{formatDateTime(k.lastUsedAt)}</TableCell>
                    <TableCell>{formatDate(k.createdAt)}</TableCell>
                    <TableCell className="min-w-64 text-right">
                      {canManageKeys ? <UserKeyActions keyId={k.id} status={k.status} canReveal={canReveal} /> : <span className="text-xs text-muted-foreground">Owner only</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">This user has not added any API keys.</p>
          )}
        </CardContent>
      </Card>

      <Card id="credits">
        <CardHeader>
          <CardTitle>
            <h2>Credits</h2>
          </CardTitle>
          <CardDescription>
            {CREDIT_POOLS.map((p) => `${CREDIT_POOL_LABELS[p]}: ${formatCredits(balances[p])}`).join(" · ")} · Plan: {plan ? `${plan.plan.name}${plan.assignment.endsAt ? ` until ${formatDate(plan.assignment.endsAt)}` : ""}` : "none"}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {user.role === null ? <AssignPlanForm userId={user.id} plans={allPlans.map((p) => ({ id: p.id, name: p.name }))} current={plan?.plan.id ?? ""} /> : null}
          {user.role === null ? <AdjustCreditsForm userId={user.id} /> : <p className="text-sm text-muted-foreground">Administrators&apos; credits are not adjusted here.</p>}
          {ledger.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Pool</TableHead>
                  <TableHead>Change</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{formatDateTime(l.createdAt)}</TableCell>
                    <TableCell>{CREDIT_POOL_LABELS[l.pool]}</TableCell>
                    <TableCell>{l.delta > 0 ? `+${formatCredits(l.delta)}` : formatCredits(l.delta)}</TableCell>
                    <TableCell>
                      {LEDGER_REASON_LABELS[l.reason]}
                      {l.note ? <span className="block text-xs text-muted-foreground">{l.note}</span> : null}
                    </TableCell>
                    <TableCell>{formatCredits(l.balanceAfter)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No credit activity.</p>
          )}
        </CardContent>
      </Card>

      <Card id="mail">
        <CardHeader>
          <CardTitle>
            <h2>Connected mailboxes</h2>
          </CardTitle>
          <CardDescription>
            {ctx.settings.adminMailVisibility
              ? "Imported mail can be viewed for mailboxes connected while administrator visibility was on. Each view is audited."
              : "Imported mail is private to the user on this site. Only the connection details are shown."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mailboxes.length ? (
            <ul className="grid gap-2 text-sm">
              {mailboxes.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{m.label}</span>
                  <span className="text-muted-foreground">
                    {MAIL_PROVIDER_LABELS[m.provider]} · {m.status} · {m.threads} thread{m.threads === 1 ? "" : "s"} · last sync {m.lastSyncedAt ? formatDateTime(m.lastSyncedAt) : "never"}
                  </span>
                  {adminCanViewMail(ctx.settings.adminMailVisibility, m) ? (
                    <Link href={`/dashboard/admin/users/${user.id}/mail?connection=${m.id}`} className="underline underline-offset-4">
                      View imported mail
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No mailbox connected.</p>
          )}
        </CardContent>
      </Card>

      <Card id="ai">
        <CardHeader>
          <CardTitle>
            <h2>AI activity</h2>
          </CardTitle>
          <CardDescription>The 25 most recent requests ({usage.total} in total).</CardDescription>
        </CardHeader>
        <CardContent>
          <UsageTable rows={usage.rows} emptyText="No AI requests yet." />
        </CardContent>
      </Card>

      <Card id="sessions">
        <CardHeader>
          <CardTitle>
            <h2>Sessions</h2>
          </CardTitle>
          <CardDescription>Signed-in devices that have not expired.</CardDescription>
        </CardHeader>
        <CardContent>
          {sessions.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Device</TableHead>
                  <TableHead>IP</TableHead>
                  <TableHead>Signed in</TableHead>
                  <TableHead>Last seen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>{describeUserAgent(s.userAgent)}</TableCell>
                    <TableCell>{s.ip ?? "Unknown"}</TableCell>
                    <TableCell>{formatDateTime(s.createdAt)}</TableCell>
                    <TableCell>{formatDateTime(s.lastSeenAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Not signed in anywhere.</p>
          )}
        </CardContent>
      </Card>

      <Card id="audit">
        <CardHeader>
          <CardTitle>
            <h2>Audit trail</h2>
          </CardTitle>
          <CardDescription>
            Things this user did and things done to their account. {audit.total > 50 ? `Showing 50 of ${audit.total}.` : null}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <AuditTable rows={audit.rows} emptyText="No recorded events." />
          {audit.total > 50 ? (
            <Link href={`/dashboard/admin/audit?user=${user.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              See all events
            </Link>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
