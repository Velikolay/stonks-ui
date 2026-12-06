"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  IssueReport,
  IssueStatus,
  DataIssue,
  IssuesService,
  KpiReviewService,
  ReviewFact,
  ReviewStatus,
} from "@/lib/services/kpi-review";

/** A decision as it can be undone: each fact's status and reason before it. */
export interface LastDecision {
  status: ReviewStatus;
  before: Array<{ id: number; status: ReviewStatus; reason: string }>;
}

/** An issue offered after a rejection, filed or dismissed by the reader. */
export interface OfferedIssue {
  label: string;
  initial: IssueReport;
}

/** What review mode offers the page and its cards. */
export interface KpiReview {
  /** Every fact awaiting a decision, drawn on the charts. */
  proposals: ReviewFact[];
  /** Accepted facts; the chart draws those the tables do not hold yet. */
  accepted: ReviewFact[];
  /** Every fact, whatever its status, by KPI key: a decision can be undone. */
  factsByKpi: Map<string, ReviewFact[]>;
  proposalCount: number;
  /** Open issues, by KPI key; a missing KPI's report has the key "". */
  issuesByKpi: Map<string, DataIssue[]>;
  issueCount: number;
  /** Decisions taken since the KPI tables were last rebuilt. */
  pendingDecisions: number;
  applying: boolean;
  error: string | null;
  decide: (
    ids: number[],
    status: ReviewStatus,
    reason?: string
  ) => Promise<void>;
  report: (report: IssueReport) => Promise<void>;
  setIssueStatus: (id: number, status: IssueStatus) => Promise<void>;
  /** Rebuild the KPI tables; resolves once the page can reload them. */
  apply: () => Promise<void>;
  /**
   * The last decision on each KPI's facts, for its Undo, and the issue form
   * a rejection offers. Both live here, not in a card: a decision can
   * remove the card it was taken on (its last proposal accepted or rejected).
   */
  lastDecision: Map<string, LastDecision>;
  setLastDecision: (kpi: string, last: LastDecision | null) => void;
  offeredIssue: OfferedIssue | null;
  offerIssue: (issue: OfferedIssue | null) => void;
}

function byKey<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    out.set(key(row), [...(out.get(key(row)) ?? []), row]);
  }
  return out;
}

/**
 * A company's prose facts, decided or not, and its open issues, loaded only
 * when review mode is on. A decision changes a fact's status at once, and
 * reopening one makes it a proposal again; either reaches the charts when
 * the reader applies the decisions, which rebuilds the KPI tables.
 */
export function useKpiReview(
  ticker: string,
  enabled: boolean
): KpiReview | null {
  const [facts, setFacts] = useState<ReviewFact[]>([]);
  const [issues, setIssues] = useState<DataIssue[]>([]);
  const [pendingDecisions, setPendingDecisions] = useState(0);
  const [applying, setApplying] = useState(false);
  const [lastDecision, setLastDecisions] = useState<Map<string, LastDecision>>(
    new Map()
  );
  const [offeredIssue, offerIssue] = useState<OfferedIssue | null>(null);
  const setLastDecision = useCallback(
    (kpi: string, last: LastDecision | null) =>
      setLastDecisions(previous => {
        const next = new Map(previous);
        if (last) next.set(kpi, last);
        else next.delete(kpi);
        return next;
      }),
    []
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.all([
      KpiReviewService.listFacts(ticker, "all"),
      IssuesService.list(ticker, { status: "open", area: "kpi" }),
    ])
      .then(([loadedFacts, loadedIssues]) => {
        if (cancelled) return;
        setFacts(loadedFacts);
        setIssues(loadedIssues);
      })
      .catch(e => {
        if (!cancelled) setError(`Failed to load the review: ${e.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, enabled]);

  const fail = (what: string) => (e: Error) => {
    setError(`${what}: ${e.message}`);
    throw e;
  };

  const decide = useCallback(
    async (ids: number[], status: ReviewStatus, reason = "") => {
      setError(null);
      await KpiReviewService.decide(ticker, ids, status, reason).catch(
        fail("Could not save the decision")
      );
      const decided = new Set(ids);
      const reopened = status === "proposed";
      const now = new Date().toISOString();
      setFacts(list =>
        list.map(f =>
          decided.has(f.id)
            ? {
                ...f,
                status,
                decided_by: reopened ? null : "reader",
                reason: status === "rejected" ? reason : null,
                decided_at: reopened ? null : now,
              }
            : f
        )
      );
      setPendingDecisions(n => n + ids.length);
    },
    [ticker]
  );

  const report = useCallback(
    async (issue: IssueReport) => {
      setError(null);
      const stored = await IssuesService.report(ticker, issue).catch(
        fail("Could not report the issue")
      );
      setIssues(list => [...list, stored]);
    },
    [ticker]
  );

  const setIssueStatus = useCallback(
    async (id: number, status: IssueStatus) => {
      setError(null);
      await IssuesService.setStatus(ticker, id, status).catch(
        fail("Could not update the issue")
      );
      setIssues(list => list.filter(i => i.id !== id));
    },
    [ticker]
  );

  const apply = useCallback(async () => {
    setError(null);
    setApplying(true);
    try {
      await KpiReviewService.apply(ticker).catch(
        fail("Could not apply the decisions")
      );
      setPendingDecisions(0);
    } finally {
      setApplying(false);
    }
  }, [ticker]);

  const proposals = useMemo(
    () => facts.filter(f => f.status === "proposed"),
    [facts]
  );
  const factsByKpi = useMemo(() => byKey(facts, f => f.kpi), [facts]);
  const accepted = useMemo(
    () => facts.filter(f => f.status === "accepted"),
    [facts]
  );
  const issuesByKpi = useMemo(() => byKey(issues, i => i.metric), [issues]);

  if (!enabled) return null;
  return {
    proposals,
    accepted,
    factsByKpi,
    proposalCount: proposals.length,
    issuesByKpi,
    issueCount: issues.length,
    pendingDecisions,
    applying,
    error,
    decide,
    report,
    setIssueStatus,
    apply,
    lastDecision,
    setLastDecision,
    offeredIssue,
    offerIssue,
  };
}
