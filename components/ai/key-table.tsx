"use client";

import { useState, useTransition } from "react";
import { ActionButton } from "@/components/actions/action-button";
import { FormAlert } from "@/components/forms/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { KEY_STATUS_LABELS, PROVIDER_INFO, type KeyProvider, type KeyStatus } from "@/lib/ai/constants";
import type { ActionResult } from "@/lib/forms/result";
import { useRouter } from "next/navigation";

export type KeyRow = {
  id: string;
  provider: KeyProvider;
  label: string;
  last4: string;
  status: KeyStatus;
  statusMessage: string | null;
  isDefault: boolean;
  monthlyCapUsd: number | null;
  preferredModel: string | null;
  monthSpendUsd: number;
  lastUsedAt: string | null;
  lastTestedAt: string | null;
  needsAcknowledgement?: boolean;
};

export type KeyActions = {
  test: (id: string) => Promise<ActionResult<{ message: string }>>;
  makeDefault: (id: string) => Promise<ActionResult>;
  remove: (id: string) => Promise<ActionResult>;
  update?: (id: string, input: unknown) => Promise<ActionResult>;
  acknowledge?: (id: string) => Promise<ActionResult>;
};

const STATUS_VARIANT: Record<KeyStatus, "secondary" | "destructive" | "outline"> = {
  active: "secondary",
  invalid: "destructive",
  quota_exceeded: "destructive",
  revoked: "outline",
};

const money = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");

function EditKey({ row, actions, approvedModels, showCap }: { row: KeyRow; actions: KeyActions; approvedModels: string[]; showCap: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!actions.update) return null;
  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        Edit
      </Button>
    );
  }
  return (
    <form
      className="mt-2 grid w-full gap-3 rounded-lg border p-3 sm:grid-cols-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setError(null);
        startTransition(async () => {
          const result = await actions.update!(row.id, {
            label: String(data.get("label") ?? ""),
            ...(showCap ? { monthlyCapUsd: String(data.get("cap") ?? "") } : {}),
            ...(approvedModels.length ? { preferredModel: String(data.get("model") ?? "") || null } : {}),
          });
          if (!result.ok) return setError(result.error);
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <div className="sm:col-span-3">
        <FormAlert error={error} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`label-${row.id}`}>Label</Label>
        <Input id={`label-${row.id}`} name="label" defaultValue={row.label} maxLength={80} required />
      </div>
      {showCap ? (
        <div className="grid gap-1.5">
          <Label htmlFor={`cap-${row.id}`}>Monthly cap (USD)</Label>
          <Input id={`cap-${row.id}`} name="cap" type="number" min={0} step="0.01" defaultValue={row.monthlyCapUsd ?? ""} placeholder="No cap" />
        </div>
      ) : null}
      {approvedModels.length ? (
        <div className="grid gap-1.5">
          <Label htmlFor={`model-${row.id}`}>Preferred model</Label>
          <NativeSelect id={`model-${row.id}`} name="model" defaultValue={row.preferredModel ?? ""}>
            <option value="">Administrator&apos;s choice</option>
            {approvedModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : null}
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" size="sm" disabled={pending}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TestButton({ id, test }: { id: string; test: KeyActions["test"] }) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <ActionButton size="sm" variant="outline" action={() => test(id)} onDone={(r) => setNote((r as { data: { message: string } }).data.message)}>
        Test
      </ActionButton>
      {note ? (
        <span role="status" className="text-xs text-muted-foreground">
          {note}
        </span>
      ) : null}
    </span>
  );
}

export function KeyTable({
  rows,
  actions,
  approvedModels = {},
  showCap = false,
  emptyText,
}: {
  rows: KeyRow[];
  actions: KeyActions;
  approvedModels?: Partial<Record<KeyProvider, string[]>>;
  showCap?: boolean;
  emptyText: string;
}) {
  if (!rows.length) return <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="grid gap-3" data-testid="key-list">
      {rows.map((row) => (
        <li key={row.id} className="rounded-lg border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {PROVIDER_INFO[row.provider].label}
                <span className="text-muted-foreground">•</span>
                {row.label}
                <span className="text-muted-foreground">•</span>
                <span className="font-mono">••••{row.last4}</span>
                <Badge variant={STATUS_VARIANT[row.status]}>{KEY_STATUS_LABELS[row.status]}</Badge>
                {row.isDefault ? <Badge variant="outline">Default</Badge> : null}
              </p>
              {row.statusMessage ? <p className="text-xs text-destructive">{row.statusMessage}</p> : null}
              <p className="text-xs text-muted-foreground">
                This month: {money(row.monthSpendUsd)}
                {showCap ? ` of ${row.monthlyCapUsd === null ? "no cap" : `${money(row.monthlyCapUsd)} cap`}` : ""}
                {row.preferredModel ? ` · Model: ${row.preferredModel}` : ""} · Last used: {when(row.lastUsedAt)} · Last tested: {when(row.lastTestedAt)}
              </p>
              {row.needsAcknowledgement && actions.acknowledge ? (
                <div className="mt-1 flex flex-wrap items-center gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                  Visible to administrators: the platform now lets administrators view stored keys.
                  <ActionButton size="sm" variant="outline" action={() => actions.acknowledge!(row.id)}>
                    I understand
                  </ActionButton>
                </div>
              ) : null}
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <TestButton id={row.id} test={actions.test} />
              {!row.isDefault ? (
                <ActionButton size="sm" variant="outline" action={() => actions.makeDefault(row.id)}>
                  Make default
                </ActionButton>
              ) : null}
              <EditKey row={row} actions={actions} approvedModels={approvedModels[row.provider] ?? []} showCap={showCap} />
              <ActionButton
                size="sm"
                variant="destructive"
                action={() => actions.remove(row.id)}
                confirm={`Delete the ${PROVIDER_INFO[row.provider].label} key “${row.label}”? It is erased permanently.`}
              >
                Delete
              </ActionButton>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
