"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  IssueReport,
  IssueType,
  KPI_ISSUE_TYPES,
} from "@/lib/services/kpi-review";

interface ReportIssueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the report starts from: the KPI, the period and value selected. */
  initial: IssueReport;
  /** The KPI's name, shown instead of its key. */
  kpiLabel?: string;
  /** Replaces the title, as "Fact rejected: report an issue?". */
  title?: string;
  report: (report: IssueReport) => Promise<void>;
}

const PLACEHOLDERS: Record<IssueType, string> = {
  bad_value: "What is wrong with it, and the right figure if you know it",
  gap: "Which periods are missing, and where the company prints the value",
  missing: "The KPI, and a document that prints it",
  redundant: "Why it adds nothing (a duplicate of another KPI, noise)",
  other: "What is wrong",
};

function numberOrNull(text: string): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * Report a data issue rather than fix it here: it is stored in the
 * pipeline's issues list, where the fix (a mapping, a fact, a definition
 * removed) is made and the issue resolved.
 */
export function ReportIssueDialog(props: ReportIssueDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Mounted while open, so each opening starts from the selection. */}
        {props.open && <IssueForm {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function IssueForm({
  onOpenChange,
  initial,
  kpiLabel,
  report,
  title,
}: ReportIssueDialogProps) {
  const id = useId();
  const [type, setType] = useState<IssueType>(initial.issue_type);
  const [year, setYear] = useState(
    initial.fiscal_year ? String(initial.fiscal_year) : ""
  );
  const [quarter, setQuarter] = useState(
    initial.fiscal_quarter ? String(initial.fiscal_quarter) : ""
  );
  const [value, setValue] = useState(
    initial.value !== null && initial.value !== undefined
      ? String(initial.value)
      : ""
  );
  const [expected, setExpected] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const aboutKpi = type !== "missing";
  const aboutPeriod = type === "bad_value" || type === "gap";
  const needsNote = type === "missing" || type === "other";
  const canSubmit = !saving && (!needsNote || note.trim().length > 0);
  // A wrong value keeps where it was read; so does a gap a rejected fact
  // left, which leads back to that fact.
  const withSource =
    type === "bad_value" || (type === "gap" && Boolean(initial.source_ref));

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const fiscalQuarter = aboutPeriod ? numberOrNull(quarter) : null;
      await report({
        area: "kpi",
        issue_type: type,
        metric: aboutKpi ? (initial.metric ?? "") : "",
        axis: aboutKpi ? (initial.axis ?? "") : "",
        member: aboutKpi ? (initial.member ?? "") : "",
        fiscal_year: aboutPeriod ? numberOrNull(year) : null,
        fiscal_quarter: fiscalQuarter,
        kind: aboutKpi ? (initial.kind ?? "actual") : null,
        period_end: withSource ? (initial.period_end ?? null) : null,
        granularity: aboutPeriod
          ? fiscalQuarter
            ? "quarterly"
            : "yearly"
          : null,
        value: type === "bad_value" ? numberOrNull(value) : null,
        expected_value: type === "bad_value" ? numberOrNull(expected) : null,
        // What the reader saw stays with the report: the tables it came
        // from are rebuilt, and the fix changes them.
        source_kind: withSource ? (initial.source_kind ?? null) : null,
        source_url: withSource ? (initial.source_url ?? "") : "",
        source_quote: withSource ? (initial.source_quote ?? "") : "",
        source_ref: withSource ? (initial.source_ref ?? "") : "",
        note: note.trim(),
        detected_by: "reader",
      });
      onOpenChange(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // A KPI's own dialog offers what can be wrong with it; the page's offers a
  // missing KPI only.
  const types = initial.metric
    ? KPI_ISSUE_TYPES.filter(t => t.value !== "missing")
    : KPI_ISSUE_TYPES.filter(t => t.value === "missing" || t.value === "other");

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title ?? "Report a data issue"}</DialogTitle>
        <DialogDescription>
          {aboutKpi && kpiLabel
            ? `About ${kpiLabel}${initial.member ? ` (${initial.member})` : ""}.`
            : "About this company's KPIs."}{" "}
          It is added to the pipeline&apos;s list of open issues.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor={`${id}-issue-type`}>Issue</Label>
          <Select value={type} onValueChange={v => setType(v as IssueType)}>
            <SelectTrigger id={`${id}-issue-type`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {types.map(t => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {aboutPeriod && (
          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={`${id}-issue-year`}>Fiscal year</Label>
              <Input
                id={`${id}-issue-year`}
                inputMode="numeric"
                value={year}
                onChange={e => setYear(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-issue-quarter`}>Quarter</Label>
              <Input
                id={`${id}-issue-quarter`}
                inputMode="numeric"
                placeholder="blank = year"
                value={quarter}
                onChange={e => setQuarter(e.target.value)}
              />
            </div>
            {type === "bad_value" && (
              <div className="grid gap-2">
                <Label htmlFor={`${id}-issue-value`}>Value shown</Label>
                <Input
                  id={`${id}-issue-value`}
                  inputMode="decimal"
                  value={value}
                  onChange={e => setValue(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {type === "bad_value" && (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-issue-expected`}>
              Right value (optional)
            </Label>
            <Input
              id={`${id}-issue-expected`}
              inputMode="decimal"
              placeholder="In the same units as the value shown"
              value={expected}
              onChange={e => setExpected(e.target.value)}
            />
          </div>
        )}

        <div className="grid gap-2">
          <Label htmlFor={`${id}-issue-note`}>
            Note{needsNote ? "" : " (optional)"}
          </Label>
          <textarea
            id={`${id}-issue-note`}
            rows={3}
            className="rounded-md border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
            placeholder={PLACEHOLDERS[type]}
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </div>

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button disabled={!canSubmit} onClick={submit}>
          {saving ? "Reporting…" : "Report"}
        </Button>
      </DialogFooter>
    </>
  );
}
