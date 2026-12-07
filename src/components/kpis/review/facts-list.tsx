"use client";

import { useState } from "react";
import { Check, ExternalLink, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  REJECT_REASONS,
  ReviewFact,
  ReviewStatus,
} from "@/lib/services/kpi-review";
import type { LastDecision } from "./use-kpi-review";
import { factAmount, factPeriod, type Placement } from "./review-format";

const SECONDARY = "text-slate-600 dark:text-slate-400";

type KindFilter = "all" | "actual" | "guidance";

const STATUSES: Array<{ value: ReviewStatus; label: string }> = [
  { value: "proposed", label: "Proposed" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
];

interface FactsListProps {
  /** The KPI's facts read from prose, whatever their status. */
  facts: ReviewFact[];
  /** The KPI's unit, for facts whose catalog row did not carry one. */
  unit: string;
  decide: (
    ids: number[],
    status: ReviewStatus,
    reason?: string
  ) => Promise<void>;
  /** Called once a fact is rejected, to offer an issue for it. */
  onRejected?: (fact: ReviewFact) => void;
  /** The last decision on these facts, kept by the review, for Undo. */
  last?: LastDecision | null;
  onLast?: (last: LastDecision | null) => void;
  /**
   * Whether the card's chart draws a fact in the view shown. The facts it
   * draws are listed first; the rest follow, each with why it is not drawn
   * and the switch that shows it. Absent where there is no chart.
   */
  placement?: (fact: ReviewFact) => Placement;
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      className="flex rounded-md border border-slate-200 p-0.5 dark:border-slate-700"
      role="group"
      aria-label={label}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={option.value === value}
          className={cn(
            "rounded px-2 py-0.5 text-xs",
            option.value === value
              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
              : SECONDARY
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Who decided a fact, when, and why a rejected one was rejected. */
function decisionLine(fact: ReviewFact): string {
  const by =
    fact.decided_by === "reader"
      ? "you"
      : fact.decided_by?.startsWith("rule:")
        ? `the rule ${fact.decided_by.slice(5)}`
        : (fact.decided_by ?? "");
  const when = fact.decided_at ? ` on ${fact.decided_at.slice(0, 10)}` : "";
  const reason = REJECT_REASONS.find(r => r.value === fact.reason)?.label;
  const verb = fact.status === "accepted" ? "Accepted" : "Rejected";
  return `${verb}${by ? ` by ${by}` : ""}${when}${reason ? `: ${reason}` : ""}`;
}

function FactRow({
  fact,
  unit,
  busy,
  onDecide,
  offChart,
}: {
  fact: ReviewFact;
  unit: string;
  busy: boolean;
  onDecide: (status: ReviewStatus, reason?: string) => void;
  /** Why the chart does not draw this fact, and what shows it. */
  offChart?: Exclude<Placement, { onChart: true }>;
}) {
  // Rejecting asks why: the reasons are counted to find the next fix to the
  // extraction, and a reader can skip it.
  const [rejecting, setRejecting] = useState(false);
  // A segment's fact names its segment: one release can state the same KPI
  // and period for several (Walmart U.S. and Sam's Club comparable sales).
  const period = fact.member
    ? `${factPeriod(fact)} · ${fact.member}`
    : factPeriod(fact);
  const which = `${period} from the ${fact.document_type ?? "document"} of ${fact.issued_date}`;
  return (
    <li className="space-y-1 border-t border-slate-100 py-2 first:border-t-0 dark:border-slate-800">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-medium">{period}</span>
        <span
          className={cn(
            "rounded px-1.5 py-0.5 text-xs",
            fact.kind === "guidance"
              ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
          )}
        >
          {fact.kind === "guidance" ? "Guidance" : "Result"}
        </span>
        <span className="text-sm font-semibold tabular-nums">
          {factAmount(fact, fact.unit ?? unit)}
        </span>
        <span className={cn("text-xs", SECONDARY)}>
          {fact.document_type ?? "document"} · {fact.issued_date}
        </span>
        <a
          href={fact.source_link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs underline underline-offset-2 hover:no-underline"
        >
          Open source
          <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
        {/* A decided fact can be turned the other way or reopened. */}
        <span className="ml-auto flex gap-1">
          {fact.status !== "accepted" && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onDecide("accepted")}
              aria-label={`Accept ${which}`}
            >
              <Check aria-hidden />
              Accept
            </Button>
          )}
          {fact.status !== "rejected" && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setRejecting(open => !open)}
              aria-expanded={rejecting}
              aria-label={`Reject ${which}`}
            >
              <X aria-hidden />
              Reject
            </Button>
          )}
          {fact.status !== "proposed" && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => onDecide("proposed")}
              aria-label={`Reopen ${which}`}
              title="Remove the decision: the fact is a proposal again"
            >
              <RotateCcw aria-hidden />
              Reopen
            </Button>
          )}
        </span>
      </div>
      {offChart && (
        <p
          className={cn(
            "flex flex-wrap items-center gap-x-2 text-xs",
            SECONDARY
          )}
        >
          <span>Not drawn here: {offChart.reason}</span>
          {offChart.action && (
            <button
              type="button"
              onClick={offChart.action.run}
              className="underline underline-offset-2"
            >
              {offChart.action.label}
            </button>
          )}
        </p>
      )}
      {fact.status !== "proposed" && (
        <p className={cn("text-xs", SECONDARY)}>{decisionLine(fact)}</p>
      )}
      {rejecting && (
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Why reject it"
        >
          <span className={cn("text-xs", SECONDARY)}>Why?</span>
          {REJECT_REASONS.map(reason => (
            <button
              key={reason.value}
              type="button"
              disabled={busy}
              onClick={() => {
                setRejecting(false);
                onDecide("rejected", reason.value);
              }}
              className="rounded border border-slate-200 px-1.5 py-0.5 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {reason.label}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRejecting(false);
              onDecide("rejected");
            }}
            className={cn("px-1.5 py-0.5 text-xs underline", SECONDARY)}
          >
            No reason
          </button>
        </div>
      )}
      <p
        className={cn(
          "break-words rounded bg-slate-50 px-2 py-1 text-xs dark:bg-slate-900",
          SECONDARY
        )}
      >
        {fact.quote}
      </p>
    </li>
  );
}

/**
 * Facts the model read from prose for one KPI, by status. A reader opens
 * the source, finds the sentence, and accepts or rejects; a decided fact
 * can be turned the other way or reopened. Accepting all shown is for a list
 * of proposals the reader has read through.
 */
export function FactsList({
  facts,
  unit,
  decide,
  onRejected,
  placement,
  last = null,
  onLast = () => {},
}: FactsListProps) {
  const counts = new Map<ReviewStatus, number>();
  for (const f of facts) counts.set(f.status, (counts.get(f.status) ?? 0) + 1);
  // Open on what is left to decide; on what was decided when nothing is.
  const [status, setStatus] = useState<ReviewStatus>(
    () =>
      STATUSES.find(s => counts.get(s.value))?.value ?? ("proposed" as const)
  );
  const [kind, setKind] = useState<KindFilter>("all");
  const [busy, setBusy] = useState(false);
  const ofStatus = facts.filter(f => f.status === status);
  const shown = ofStatus.filter(f => kind === "all" || f.kind === kind);
  const kinds = new Set(ofStatus.map(f => f.kind));
  // The facts this view draws first; the others keep why and what shows them.
  const onChart: ReviewFact[] = [];
  const offChart: Array<{
    fact: ReviewFact;
    where: Exclude<Placement, { onChart: true }>;
  }> = [];
  for (const fact of shown) {
    const where = placement?.(fact);
    if (!where || where.onChart) onChart.push(fact);
    else offChart.push({ fact, where });
  }

  const run = async (ids: number[], next: ReviewStatus, reason = "") => {
    setBusy(true);
    try {
      const before = ids.map(id => {
        const fact = facts.find(f => f.id === id);
        return {
          id,
          status: fact?.status ?? ("proposed" as const),
          reason: fact?.reason ?? "",
        };
      });
      await decide(ids, next, reason);
      onLast({ status: next, before });
      if (next === "rejected" && ids.length === 1 && onRejected) {
        const fact = facts.find(f => f.id === ids[0]);
        if (fact) onRejected(fact);
      }
    } catch {
      // The review hook shows the error on the page.
    } finally {
      setBusy(false);
    }
  };

  // Undo puts each fact back as it was, reason included, without offering
  // an issue again; a failed undo keeps the note to try once more.
  const undo = async (taken: LastDecision) => {
    setBusy(true);
    try {
      const groups = new Map<
        string,
        { status: ReviewStatus; reason: string; ids: number[] }
      >();
      for (const b of taken.before) {
        const key = `${b.status}|${b.reason}`;
        const group = groups.get(key) ?? {
          status: b.status,
          reason: b.reason,
          ids: [],
        };
        group.ids.push(b.id);
        groups.set(key, group);
      }
      for (const g of groups.values()) await decide(g.ids, g.status, g.reason);
      onLast(null);
    } catch {
      // The review hook shows the error on the page.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Status"
          value={status}
          onChange={setStatus}
          options={STATUSES.map(s => ({
            value: s.value,
            label: `${s.label} ${counts.get(s.value) ?? 0}`,
          }))}
        />
        {kinds.size > 1 && (
          <Segmented
            label="Kind"
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "All" },
              { value: "actual", label: "Results" },
              { value: "guidance", label: "Guidance" },
            ]}
          />
        )}
        {status === "proposed" && shown.length > 1 && (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            disabled={busy}
            onClick={() =>
              run(
                shown.map(f => f.id),
                "accepted"
              )
            }
          >
            Accept all {shown.length}
          </Button>
        )}
      </div>
      {last && last.status !== status && (
        <p
          className={cn(
            "flex flex-wrap items-center gap-x-2 text-xs",
            SECONDARY
          )}
        >
          <span>
            {last.before.length === 1
              ? "1 fact"
              : `${last.before.length} facts`}{" "}
            {last.status === "proposed" ? "reopened" : last.status}
            {last.status === "proposed"
              ? ", back among the proposals"
              : `, now under ${last.status === "accepted" ? "Accepted" : "Rejected"}`}
            . Charts take decisions in on Apply; until then an accepted fact is
            drawn as accepted, not applied.
          </span>
          <button
            type="button"
            className="underline underline-offset-2"
            disabled={busy}
            onClick={() => undo(last)}
          >
            Undo
          </button>
        </p>
      )}
      {shown.length ? (
        <ul className="max-h-[320px] overflow-auto pr-1">
          {onChart.map(fact => (
            <FactRow
              key={fact.id}
              fact={fact}
              unit={unit}
              busy={busy}
              onDecide={(next, reason) => run([fact.id], next, reason)}
            />
          ))}
          {offChart.length > 0 && (
            <li
              className={cn(
                "border-t border-slate-200 pt-2 text-xs font-medium dark:border-slate-700",
                SECONDARY
              )}
            >
              {onChart.length ? "Not on this chart" : "None on this chart"} (
              {offChart.length})
            </li>
          )}
          {offChart.map(({ fact, where }) => (
            <FactRow
              key={fact.id}
              fact={fact}
              unit={unit}
              busy={busy}
              onDecide={(next, reason) => run([fact.id], next, reason)}
              offChart={where}
            />
          ))}
        </ul>
      ) : (
        <p className={cn("text-xs", SECONDARY)}>
          No {status} facts{kind === "all" ? "" : ` of this kind`}.
        </p>
      )}
    </div>
  );
}
