"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { Modal } from "@/components/forms/modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  APPLICATION_STATUS_LABELS,
  BOARD_COLUMNS,
  BOARD_COLUMN_LABELS,
  CLOSED_STATUSES,
  columnOf,
  type ApplicationStatus,
  type BoardColumn,
} from "@/lib/opportunities/constants";
import { countdownLabel, daysUntil } from "@/lib/opportunities/dates";
import { cn } from "@/lib/utils";
import { moveAction } from "@/app/dashboard/opportunities/actions";

export type BoardCard = {
  id: string;
  opportunityId: string;
  title: string;
  institution: string | null;
  country: string | null;
  flag: string;
  status: ApplicationStatus;
  priority: string;
  nextDeadline: string | null;
  checklistDone: number;
  checklistTotal: number;
};

type Columns = Record<BoardColumn, string[]>;
type PendingMove = { id: string; column: BoardColumn; index: number; snapshot: Columns; statuses: Record<string, ApplicationStatus> };

function group(cards: BoardCard[]): Columns {
  const cols = Object.fromEntries(BOARD_COLUMNS.map((c) => [c, [] as string[]])) as Columns;
  for (const c of cards) cols[columnOf(c.status)].push(c.id);
  return cols;
}

/**
 * Applications Kanban (SPEC §F.8). Mouse, touch and keyboard (Space to pick up,
 * arrows to move, Space to drop, Esc to cancel), with screen-reader
 * announcements. Moves persist immediately and roll back if saving fails.
 */
export function Kanban({ cards, nowIso }: { cards: BoardCard[]; nowIso: string }) {
  const router = useRouter();
  const now = new Date(nowIso);
  const [columns, setColumns] = useState<Columns>(() => group(cards));
  const [statuses, setStatuses] = useState<Record<string, ApplicationStatus>>(() => Object.fromEntries(cards.map((c) => [c.id, c.status])));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const snapshot = useRef<{ columns: Columns; from: BoardColumn } | null>(null);
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const containerOf = (id: UniqueIdentifier): BoardColumn | null => {
    const s = String(id);
    if (s.startsWith("col:")) return s.slice(4) as BoardColumn;
    return (BOARD_COLUMNS.find((c) => columns[c].includes(s)) as BoardColumn | undefined) ?? null;
  };
  const titleOf = (id: UniqueIdentifier | undefined) => (id ? (byId.get(String(id))?.title ?? "card") : "card");
  const columnName = (id: UniqueIdentifier | undefined) => {
    if (!id) return "nowhere";
    const col = containerOf(id);
    return col ? BOARD_COLUMN_LABELS[col] : "nowhere";
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)} in ${columnName(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${titleOf(active.id)} is over ${columnName(over.id)}.` : `${titleOf(active.id)} is not over a column.`),
    onDragEnd: ({ active, over }) => (over ? `Dropped ${titleOf(active.id)} in ${columnName(over.id)}.` : `Dropped ${titleOf(active.id)}.`),
    onDragCancel: ({ active }) => `Moving ${titleOf(active.id)} was cancelled.`,
  };

  const persist = (id: string, status: ApplicationStatus, index: number, extra: Record<string, string>, rollback: Columns, prevStatuses: Record<string, ApplicationStatus>) => {
    setStatuses((s) => ({ ...s, [id]: status }));
    startTransition(async () => {
      const r = await moveAction(id, { status, ...extra }, index);
      if (!r.ok) {
        setColumns(rollback);
        setStatuses(prevStatuses);
        setError(r.error);
        return;
      }
      setError(null);
      router.refresh();
    });
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    const from = containerOf(active.id);
    if (!from) return;
    snapshot.current = { columns: structuredClone(columns), from };
    setActiveId(String(active.id));
    setError(null);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const from = containerOf(active.id);
    const to = containerOf(over.id);
    if (!from || !to || from === to) return;
    setColumns((cols) => {
      const fromList = cols[from].filter((x) => x !== active.id);
      const toList = [...cols[to]];
      const overIndex = String(over.id).startsWith("col:") ? toList.length : Math.max(0, toList.indexOf(String(over.id)));
      toList.splice(overIndex, 0, String(active.id));
      return { ...cols, [from]: fromList, [to]: toList };
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    const snap = snapshot.current;
    snapshot.current = null;
    if (!snap) return;
    if (!over) {
      setColumns(snap.columns);
      return;
    }
    const id = String(active.id);
    const to = containerOf(over.id);
    if (!to) {
      setColumns(snap.columns);
      return;
    }
    let list = columns[to];
    const oldIndex = list.indexOf(id);
    const overIndex = String(over.id).startsWith("col:") ? list.length - 1 : list.indexOf(String(over.id));
    if (oldIndex !== -1 && overIndex !== -1 && oldIndex !== overIndex) {
      list = arrayMove(list, oldIndex, overIndex);
      setColumns((cols) => ({ ...cols, [to]: list }));
    }
    const index = Math.max(0, list.indexOf(id));
    const current = statuses[id];
    if (to === snap.from) {
      if (snap.columns[to].indexOf(id) !== index) persist(id, current, index, {}, snap.columns, statuses);
      return;
    }
    if (to === "closed" || to === "applied" || to === "interview") {
      setPendingMove({ id, column: to, index, snapshot: snap.columns, statuses });
      return;
    }
    persist(id, to as ApplicationStatus, index, {}, snap.columns, statuses);
  };

  const onDragCancel = () => {
    setActiveId(null);
    if (snapshot.current) setColumns(snapshot.current.columns);
    snapshot.current = null;
  };

  const active = activeId ? byId.get(activeId) : null;
  return (
    <>
      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          {error} The card was moved back.
        </p>
      ) : null}
      <p id="board-help" className="sr-only">
        To move a card with the keyboard, focus its handle, press Space to pick it up, use the arrow keys to move it, Space to drop it, or Escape to cancel.
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
        accessibility={{ announcements, screenReaderInstructions: { draggable: "Press Space to pick up this card. Use the arrow keys to move it between columns, Space to drop it, Escape to cancel." } }}
      >
        <div className="flex gap-3 overflow-x-auto pb-2">
          {BOARD_COLUMNS.map((col) => (
            <Column key={col} column={col} ids={columns[col]}>
              {columns[col].map((id) => {
                const card = byId.get(id);
                return card ? <SortableCard key={id} card={{ ...card, status: statuses[id] ?? card.status }} now={now} /> : null;
              })}
            </Column>
          ))}
        </div>
        <DragOverlay>{active ? <CardBody card={{ ...active, status: statuses[active.id] ?? active.status }} now={now} overlay /> : null}</DragOverlay>
      </DndContext>
      {pendingMove ? (
        <MoveDialog
          move={pendingMove}
          title={titleOf(pendingMove.id)}
          onCancel={() => {
            setColumns(pendingMove.snapshot);
            setPendingMove(null);
          }}
          onConfirm={(status, extra) => {
            persist(pendingMove.id, status, pendingMove.index, extra, pendingMove.snapshot, pendingMove.statuses);
            setPendingMove(null);
          }}
        />
      ) : null}
    </>
  );
}

function Column({ column, ids, children }: { column: BoardColumn; ids: string[]; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${column}` });
  return (
    <section aria-labelledby={`col-${column}`} className={cn("flex w-72 shrink-0 flex-col rounded-xl border bg-muted/30", isOver && "border-primary")}>
      <h2 id={`col-${column}`} className="flex items-center justify-between px-3 pt-3 pb-2 text-sm font-medium">
        {BOARD_COLUMN_LABELS[column]}
        <span className="text-xs text-muted-foreground">{ids.length}</span>
      </h2>
      <SortableContext id={`col:${column}`} items={ids} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="grid min-h-24 content-start gap-2 px-2 pb-3">
          {children}
          {ids.length === 0 ? <li className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">Drop cards here</li> : null}
        </ul>
      </SortableContext>
    </section>
  );
}

function SortableCard({ card, now }: { card: BoardCard; now: Date }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: card.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn(isDragging && "opacity-40")}>
      <CardBody
        card={card}
        now={now}
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="cursor-grab rounded p-1 text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
            {...attributes}
            aria-label={`Move ${card.title}`}
            {...listeners}
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
        }
      />
    </li>
  );
}

function CardBody({ card, now, handle, overlay }: { card: BoardCard; now: Date; handle?: React.ReactNode; overlay?: boolean }) {
  const next = card.nextDeadline ? new Date(card.nextDeadline) : null;
  const urgent = next ? daysUntil(next, now) < 7 : false;
  return (
    <div className={cn("grid gap-1.5 rounded-lg border bg-background p-3 text-sm shadow-xs", overlay && "shadow-lg")}>
      <div className="flex items-start gap-1">
        {handle}
        <Link href={`/dashboard/opportunities/${card.opportunityId}`} className="min-w-0 flex-1 font-medium underline-offset-4 hover:underline">
          {card.title}
        </Link>
      </div>
      <p className="text-xs text-muted-foreground">
        {card.flag} {card.institution ?? ""}
      </p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {next ? <span className={urgent ? "font-medium text-destructive" : "text-muted-foreground"}>Due {countdownLabel(next, now)}</span> : null}
        {card.priority !== "normal" ? (
          <Badge variant={card.priority === "high" ? "default" : "outline"} className="capitalize">
            {card.priority}
          </Badge>
        ) : null}
        {card.checklistTotal ? (
          <span className="text-muted-foreground">
            {card.checklistDone}/{card.checklistTotal} docs
          </span>
        ) : null}
        {columnOf(card.status) === "closed" ? <Badge variant="outline">{APPLICATION_STATUS_LABELS[card.status]}</Badge> : null}
      </div>
    </div>
  );
}

function MoveDialog({
  move,
  title,
  onCancel,
  onConfirm,
}: {
  move: PendingMove;
  title: string;
  onCancel: () => void;
  onConfirm: (status: ApplicationStatus, extra: Record<string, string>) => void;
}) {
  const [closed, setClosed] = useState<ApplicationStatus>("rejected");
  const [submitted, setSubmitted] = useState(new Date().toISOString().slice(0, 10));
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [mode, setMode] = useState("");
  const heading = move.column === "closed" ? "Close this application" : move.column === "applied" ? "Mark as applied" : "Interview";
  return (
    <Modal open onOpenChange={(open) => (open ? undefined : onCancel())} title={heading} description={title}>
      <form
        className="grid gap-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (move.column === "closed") onConfirm(closed, {});
          else if (move.column === "applied") onConfirm("applied", { submittedAt: submitted });
          else onConfirm("interview", { interviewDate: date, interviewTime: time, interviewMode: mode });
        }}
      >
        {move.column === "closed" ? (
          <div className="grid gap-1.5">
            <label htmlFor="closed-status" className="text-sm font-medium">
              What happened?
            </label>
            <NativeSelect id="closed-status" value={closed} onChange={(ev) => setClosed(ev.target.value as ApplicationStatus)}>
              {CLOSED_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {APPLICATION_STATUS_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : move.column === "applied" ? (
          <div className="grid gap-1.5">
            <label htmlFor="submitted" className="text-sm font-medium">
              Submitted on
            </label>
            <Input id="submitted" type="date" value={submitted} onChange={(ev) => setSubmitted(ev.target.value)} />
          </div>
        ) : (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">Optional: add the interview time to get a reminder on your deadlines page.</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <label htmlFor="iv-date" className="text-sm font-medium">
                  Date
                </label>
                <Input id="iv-date" type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="iv-time" className="text-sm font-medium">
                  Time
                </label>
                <Input id="iv-time" type="time" value={time} onChange={(ev) => setTime(ev.target.value)} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="iv-mode" className="text-sm font-medium">
                Format
              </label>
              <NativeSelect id="iv-mode" value={mode} onChange={(ev) => setMode(ev.target.value)}>
                <option value="">Not sure yet</option>
                <option value="online">Online</option>
                <option value="in_person">In person</option>
              </NativeSelect>
            </div>
          </div>
        )}
        <div className="flex gap-2">
          <Button type="submit">Move</Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  );
}
