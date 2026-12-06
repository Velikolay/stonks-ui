"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatKpi } from "@/lib/format-kpi";
import {
  DataIssue,
  IssueStatus,
  KPI_ISSUE_TYPES,
} from "@/lib/services/kpi-review";

const SECONDARY = "text-slate-600 dark:text-slate-400";

function period(issue: DataIssue): string | null {
  if (!issue.fiscal_year) return null;
  return issue.fiscal_quarter
    ? `Q${issue.fiscal_quarter} ${issue.fiscal_year}`
    : `FY${issue.fiscal_year}`;
}

/** Open issues, each with a way to close it once fixed or judged wrong. */
export function IssuesList({
  issues,
  unit,
  setIssueStatus,
}: {
  issues: DataIssue[];
  unit?: string;
  setIssueStatus: (id: number, status: IssueStatus) => Promise<void>;
}) {
  const close = (id: number, status: IssueStatus) =>
    setIssueStatus(id, status).catch(() => {
      // The review hook shows the error on the page.
    });

  return (
    <ul className="space-y-1">
      {issues.map(issue => {
        const when = period(issue);
        return (
          <li
            key={issue.id}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded bg-red-50 px-2 py-1 text-sm dark:bg-red-950/40"
          >
            <span className="font-medium">
              {KPI_ISSUE_TYPES.find(t => t.value === issue.issue_type)?.label}
            </span>
            {issue.member && <span className={SECONDARY}>{issue.member}</span>}
            {when && <span>{when}</span>}
            {issue.value !== null && unit && (
              <span className="tabular-nums">
                {formatKpi(issue.value, unit)}
              </span>
            )}
            {issue.kind === "guidance" && (
              <span className={SECONDARY}>guidance</span>
            )}
            {issue.note && (
              <span className={cn("basis-full text-xs", SECONDARY)}>
                {issue.note}
              </span>
            )}
            {issue.source_quote && (
              <span
                className={cn(
                  "basis-full break-words font-mono text-xs",
                  SECONDARY
                )}
              >
                {issue.source_quote}
              </span>
            )}
            <span className="ml-auto flex gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => close(issue.id, "resolved")}
                aria-label={`Mark issue ${issue.id} resolved`}
              >
                Resolved
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => close(issue.id, "dismissed")}
                aria-label={`Dismiss issue ${issue.id}`}
              >
                Dismiss
              </Button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
