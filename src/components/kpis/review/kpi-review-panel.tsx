"use client";

import { useState } from "react";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { IssueReport, ReviewFact } from "@/lib/services/kpi-review";
import { IssuesList } from "./issues-list";
import { FactsList } from "./facts-list";
import { ReportIssueDialog } from "./report-issue-dialog";
import { issueFromFact, type Placement } from "./review-format";
import type { KpiReview } from "./use-kpi-review";

export type Selection = Omit<IssueReport, "area" | "issue_type" | "metric">;

interface KpiReviewPanelProps {
  review: KpiReview;
  kpi: string;
  label: string;
  unit: string;
  /** The value a report starts from: the one flagged, else the selected one. */
  selection?: Selection;
  /** The report dialog, open from here or from a flagged value of the card. */
  reporting?: boolean;
  onReportingChange?: (open: boolean) => void;
  /** Whether the KPI keeps a value for a fact's period once it is rejected. */
  periodHasValue?: (fact: ReviewFact) => boolean;
  /** Whether the card's chart draws a fact; absent where there is no chart. */
  placement?: (fact: ReviewFact) => Placement;
}

/** A KPI's review: its open issues, a way to report one, its proposals. */
export function KpiReviewPanel({
  review,
  kpi,
  label,
  unit,
  selection,
  reporting: controlled,
  onReportingChange,
  periodHasValue,
  placement,
}: KpiReviewPanelProps) {
  const [own, setOwn] = useState(false);
  const reporting = controlled ?? own;
  const setReporting = onReportingChange ?? setOwn;
  const facts = review.factsByKpi.get(kpi) ?? [];
  const issues = review.issuesByKpi.get(kpi) ?? [];

  return (
    <div className="space-y-3 rounded-md border border-dashed border-amber-300 p-3 dark:border-amber-800">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-amber-800 dark:text-amber-300">
          Review
        </span>
        <Button size="sm" variant="outline" onClick={() => setReporting(true)}>
          <Flag aria-hidden />
          Report issue
        </Button>
      </div>
      {issues.length > 0 && (
        <IssuesList
          issues={issues}
          unit={unit}
          setIssueStatus={review.setIssueStatus}
        />
      )}
      {facts.length > 0 ? (
        <FactsList
          facts={facts}
          unit={unit}
          decide={review.decide}
          onRejected={fact =>
            review.offerIssue({
              label,
              initial: issueFromFact(
                fact,
                periodHasValue ? periodHasValue(fact) : false
              ),
            })
          }
          last={review.lastDecision.get(kpi) ?? null}
          onLast={last => review.setLastDecision(kpi, last)}
          placement={placement}
        />
      ) : (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          No facts read from prose for this KPI.
        </p>
      )}
      <ReportIssueDialog
        open={reporting}
        onOpenChange={setReporting}
        kpiLabel={label}
        report={review.report}
        initial={{
          area: "kpi",
          issue_type: selection?.value !== undefined ? "bad_value" : "gap",
          metric: kpi,
          ...selection,
        }}
      />
    </div>
  );
}
