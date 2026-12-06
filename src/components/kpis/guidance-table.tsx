"use client";

import { ExternalLink } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatChange, formatKpi } from "@/lib/format-kpi";
import type { GuidanceIssue } from "@/lib/services/kpis";

function target(issue: GuidanceIssue): string {
  return issue.fiscal_quarter
    ? `Q${issue.fiscal_quarter} ${issue.fiscal_year}`
    : `FY${issue.fiscal_year}`;
}

function guided(issue: GuidanceIssue): string {
  if (issue.low !== null && issue.high !== null) {
    return `${formatKpi(issue.low, issue.unit)} to ${formatKpi(issue.high, issue.unit)}`;
  }
  const value = issue.point ?? issue.low ?? issue.high;
  return value === null ? "—" : formatKpi(value, issue.unit);
}

/** How the result compares with what was guided, in words a table can hold. */
function outcome(issue: GuidanceIssue): string {
  if (issue.actual === null) return "Not reported yet";
  if (issue.low !== null && issue.high !== null) {
    if (issue.actual > issue.high) {
      const over = formatChange(issue.actual, issue.high, issue.unit);
      return over ? `${over} above the range` : "Above the range";
    }
    if (issue.actual < issue.low) {
      const under = formatChange(issue.actual, issue.low, issue.unit);
      return under ? `${under} below the range` : "Below the range";
    }
    return "Within the range";
  }
  const value = issue.point ?? issue.low ?? issue.high;
  if (value === null) return "—";
  return formatChange(issue.actual, value, issue.unit) ?? "—";
}

/** Most recent target first, and within a target its latest issue first. */
function ordered(issues: GuidanceIssue[]): GuidanceIssue[] {
  return [...issues].sort(
    (a, b) =>
      a.label.localeCompare(b.label) ||
      b.fiscal_year - a.fiscal_year ||
      (b.fiscal_quarter ?? 5) - (a.fiscal_quarter ?? 5) ||
      b.issued_date.localeCompare(a.issued_date)
  );
}

export function GuidanceTable({ issues }: { issues: GuidanceIssue[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Measure</TableHead>
          <TableHead>For</TableHead>
          <TableHead>Issued</TableHead>
          <TableHead className="text-right">Guided</TableHead>
          <TableHead className="text-right">Actual</TableHead>
          <TableHead>Actual vs guided</TableHead>
          <TableHead>Source</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {/* Two documents can issue the same figure on one day (a letter
            and its forecast table), so the position keeps keys apart. */}
        {ordered(issues).map((issue, index) => (
          <TableRow
            key={`${issue.kpi}-${issue.member}-${target(issue)}-${issue.issued_date}-${index}`}
          >
            <TableCell className="font-medium">
              {issue.label}
              {issue.member ? ` (${issue.member})` : ""}
            </TableCell>
            <TableCell>{target(issue)}</TableCell>
            <TableCell className="tabular-nums">{issue.issued_date}</TableCell>
            <TableCell className="text-right tabular-nums">
              {guided(issue)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {issue.actual === null
                ? "—"
                : formatKpi(issue.actual, issue.unit)}
            </TableCell>
            <TableCell>{outcome(issue)}</TableCell>
            <TableCell>
              <a
                href={issue.source_link}
                target="_blank"
                rel="noopener noreferrer"
                title={issue.source_quote}
                className="inline-flex items-center gap-1 underline underline-offset-2 hover:no-underline"
              >
                Open
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
