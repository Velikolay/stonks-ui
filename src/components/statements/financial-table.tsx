"use client";

import { endLabel, labelDates, periodLabel } from "@/lib/fiscal-period";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  FinancialData,
  FinancialDataPoint,
  StatementData,
  FinancialDataService,
  FinancialFiling,
} from "@/lib/services/financial-data";
import { basisLine, basisNote, hasLaterPrint, isRestated } from "@/lib/basis";
import {
  AdminService,
  ConceptNormalizationOverride,
} from "@/lib/services/admin";
import { StatementType } from "@/lib/services/protocol";
import {
  formatChartAmount,
  formatStatementAmount,
} from "@/lib/format-financial-amount";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MiniTrendChart } from "./mini-trend-chart";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FinancialChart } from "../charts/financial-chart";
import { Button } from "@/components/ui/button";
import { Plus, Pencil } from "lucide-react";
import {
  ConceptNormalizationForm,
  OverrideFormData,
  WeightOption,
  UnitOption,
} from "@/components/admin/concept-normalization-form";

// Memoized placeholder constants - defined outside component to prevent recreation
const PARENT_PLACEHOLDER = "e.g., us-gaap:OperatingExpenses";
const ABSTRACT_PLACEHOLDER = "e.g., us-gaap:OperatingExpensesAbstract";

// Extract OverrideDialog as a separate component to prevent recreation
interface OverrideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  title: string;
  description: string;
  onSubmit: () => void;
  onCancel: () => void;
  submitLabel: string;
  submitDisabled: boolean;
  formData: OverrideFormData;
  setFormData: React.Dispatch<React.SetStateAction<OverrideFormData>>;
  error: string | null;
}

const OverrideDialogComponent = React.memo(function OverrideDialog({
  open,
  onOpenChange,
  mode,
  title,
  description,
  onSubmit,
  onCancel,
  submitLabel,
  submitDisabled,
  formData,
  setFormData,
  error,
}: OverrideDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && (
          <div className="p-3 bg-destructive/10 text-destructive text-sm rounded">
            {error}
          </div>
        )}
        <ConceptNormalizationForm
          mode={mode}
          formData={formData}
          setFormData={setFormData}
          parentConceptPlaceholder={PARENT_PLACEHOLDER}
          abstractConceptPlaceholder={ABSTRACT_PLACEHOLDER}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={submitDisabled}>
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

interface HeaderRowProps {
  item: {
    abstractId?: string;
    text: string;
    level: number;
    concept?: string;
  };
  sortedDates: string[];
  collapsedAbstracts: Set<string>;
  adminMode: boolean;
  globalOverride: ConceptNormalizationOverride | null;
  companyOverride: ConceptNormalizationOverride | null;
  companyId: number;
  onToggleAbstract: (abstractId: string) => void;
  onEditClick: (override: ConceptNormalizationOverride) => void;
  onCreateClick: (
    companyId: number,
    concept: string,
    normalizedLabel: string
  ) => void;
}

const HeaderRow = React.memo(function HeaderRow({
  item,
  sortedDates,
  collapsedAbstracts,
  adminMode,
  globalOverride,
  companyOverride,
  companyId,
  onToggleAbstract,
  onEditClick,
  onCreateClick,
}: HeaderRowProps) {
  return (
    <TableRow className="bg-muted/50">
      <TableCell
        className="font-semibold text-base whitespace-normal cursor-pointer hover:bg-muted/70"
        style={{
          paddingLeft: `${item.level * 16 + 8}px`,
          position: "relative",
          zIndex: 1,
        }}
        colSpan={sortedDates.length + 2}
        onClick={() => item.abstractId && onToggleAbstract(item.abstractId)}
      >
        <div className="flex gap-2">
          <span
            className={`text-sm transition-transform self-start ${collapsedAbstracts.has(item.abstractId || "") ? "rotate-0" : "rotate-90"}`}
          >
            ▶
          </span>
          <div className="flex flex-col flex-1">
            <div className="flex items-center gap-2">
              <span>{item.text}</span>
              {adminMode && item.concept && (
                <div
                  className="flex items-center gap-1"
                  onClick={e => e.stopPropagation()}
                >
                  {/* Global override (company_id=0) */}
                  {globalOverride ? (
                    <Button
                      title="Edit global override"
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      onClick={() => onEditClick(globalOverride)}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                  ) : (
                    <Button
                      title="Create global override"
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      onClick={() => onCreateClick(0, item.concept!, item.text)}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  )}

                  {/* Company override */}
                  {companyOverride ? (
                    <Button
                      title="Edit company override"
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      onClick={() => onEditClick(companyOverride)}
                      disabled={companyId === 0}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                  ) : (
                    <Button
                      title="Create company override"
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      onClick={() =>
                        onCreateClick(companyId, item.concept!, item.text)
                      }
                      disabled={companyId === 0}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              )}
            </div>
            {adminMode && item.concept && (
              <span className="text-xs text-muted-foreground/60 font-normal mt-0.5">
                {item.concept}
              </span>
            )}
          </div>
        </div>
      </TableCell>
    </TableRow>
  );
});

interface MetricRowProps {
  item: {
    text: string;
    level: number;
    concept?: string;
    metric?: {
      normalized_label: string;
      data: FinancialDataPoint[];
    };
  };
  sortedDates: string[];
  adminMode: boolean;
  globalOverride: ConceptNormalizationOverride | null;
  companyOverride: ConceptNormalizationOverride | null;
  companyId: number;
  formatValue: (value: number) => string;
  /** Two decimals, for a hover whose two figures the cell rounds alike. */
  preciseValue: (value: number) => string;
  onEditClick: (override: ConceptNormalizationOverride) => void;
  onCreateClick: (
    companyId: number,
    concept: string,
    normalizedLabel: string
  ) => void;
  onChartClick: (metric: {
    normalized_label: string;
    axis?: string;
    data: Array<{
      date: string;
      value: number;
    }>;
  }) => void;
}

const MetricRow = React.memo(function MetricRow({
  item,
  sortedDates,
  adminMode,
  globalOverride,
  companyOverride,
  companyId,
  formatValue,
  preciseValue,
  onEditClick,
  onCreateClick,
  onChartClick,
}: MetricRowProps) {
  return (
    <TableRow>
      <TableCell
        className="min-w-[300px] max-w-[300px] font-medium whitespace-normal"
        style={{
          paddingLeft: `${item.level * 16 + 8}px`,
        }}
      >
        <div className="flex flex-col break-words">
          <div className="flex items-center">
            <span>{item.text}</span>
            {adminMode && item.concept && (
              <div className="flex items-center gap-1">
                {/* Global override (company_id=0) */}
                {globalOverride ? (
                  <Button
                    title="Edit global override"
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    onClick={() => onEditClick(globalOverride)}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                ) : (
                  <Button
                    title="Create global override"
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    onClick={() =>
                      onCreateClick(
                        0,
                        item.concept!,
                        item.metric?.normalized_label || item.text
                      )
                    }
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                )}

                {/* Company override */}
                {companyOverride ? (
                  <Button
                    title="Edit company override"
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    onClick={() => onEditClick(companyOverride)}
                    disabled={companyId === 0}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                ) : (
                  <Button
                    title="Create company override"
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    onClick={() =>
                      onCreateClick(
                        companyId,
                        item.concept!,
                        item.metric?.normalized_label || item.text
                      )
                    }
                    disabled={companyId === 0}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                )}
              </div>
            )}
          </div>
          {adminMode && item.concept && (
            <span className="text-xs text-muted-foreground/60 font-normal mt-0.5">
              {item.concept}
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className="text-center">
        {item.metric && (
          <MiniTrendChart
            data={item.metric.data}
            onClick={() => item.metric && onChartClick(item.metric)}
          />
        )}
      </TableCell>
      {sortedDates.map(date => {
        const dataPoint = item.metric?.data.find(d => d.date === date);
        const value = dataPoint ? dataPoint.value : 0;
        const note = basisNote(dataPoint, formatValue, preciseValue);
        return (
          <TableCell
            key={date}
            className="text-right"
            title={note ?? undefined}
          >
            {isRestated(dataPoint) && (
              <span
                aria-hidden
                data-basis="restated"
                className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle"
              />
            )}
            <span
              className={cn(
                hasLaterPrint(dataPoint) &&
                  "underline decoration-dotted decoration-muted-foreground/50 underline-offset-4"
              )}
            >
              {formatValue(value)}
            </span>
            {note && <span className="sr-only">{` (${note})`}</span>}
          </TableCell>
        );
      })}
    </TableRow>
  );
});

interface FinancialTableProps {
  data: StatementData | null;
  loading: boolean;
  filings?: FinancialFiling[];
  companyId?: number;
  adminMode?: boolean;
  statement?: StatementType;
  showAllMetrics?: boolean;
  currency?: "usd";
}

export function FinancialTable({
  data,
  loading,
  filings = [],
  companyId: companyIdProp,
  adminMode = false,
  statement,
  showAllMetrics = false,
  currency,
}: FinancialTableProps) {
  const companyId = useMemo(() => {
    if (typeof companyIdProp === "number") return companyIdProp;
    return filings[0]?.company_id ?? 0;
  }, [companyIdProp, filings]);

  const [selectedMetric, setSelectedMetric] = useState<{
    metric: string;
    axis?: string;
    ticker: string;
    granularity: "yearly" | "quarterly";
    statement?: StatementType;
  } | null>(null);
  const [availableDimensions, setAvailableDimensions] = useState<string[]>([]);
  const [selectedDimension, setSelectedDimension] = useState<string | null>(
    null
  );
  const [chartData, setChartData] = useState<FinancialData | null>(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [selectedSeries, setSelectedSeries] = useState<string[]>([]);
  const [showGrowthLine, setShowGrowthLine] = useState<boolean>(false);
  const [collapsedAbstracts, setCollapsedAbstracts] = useState<Set<string>>(
    new Set()
  );

  // Admin mode state
  const [globalOverrides, setGlobalOverrides] = useState<
    ConceptNormalizationOverride[]
  >([]);
  const [companyOverrides, setCompanyOverrides] = useState<
    ConceptNormalizationOverride[]
  >([]);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingOverride, setEditingOverride] =
    useState<ConceptNormalizationOverride | null>(null);
  const [editingCompanyId, setEditingCompanyId] = useState<number>(0);
  const [editingConcept, setEditingConcept] = useState<{
    concept: string;
    normalizedLabel: string;
  } | null>(null);
  const [formData, setFormData] = useState<OverrideFormData>({
    concept: "",
    statement: (statement || "Income Statement") as StatementType,
    normalized_label: "",
    is_abstract: false,
    parent_concept: "",
    abstract_concept: "",
    weight: "__none__" as WeightOption,
    unit: "usd" as UnitOption,
    description: "",
  });
  const [error, setError] = useState<string | null>(null);

  // Fetch overrides when in admin mode
  const fetchOverrides = useCallback(async () => {
    if (!adminMode || !statement) return;
    try {
      const [global, companySpecific] = await Promise.all([
        AdminService.listConceptOverrides(0, statement),
        companyId
          ? AdminService.listConceptOverrides(companyId, statement)
          : Promise.resolve([] as ConceptNormalizationOverride[]),
      ]);
      setGlobalOverrides(global);
      setCompanyOverrides(companyId ? companySpecific : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch overrides"
      );
    }
  }, [adminMode, companyId, statement]);

  useEffect(() => {
    if (adminMode && statement) {
      fetchOverrides();
    }
  }, [adminMode, statement, fetchOverrides]);

  // Check if an override exists for a concept
  const getOverrideForConcept = (
    list: ConceptNormalizationOverride[],
    concept: string | undefined
  ): ConceptNormalizationOverride | null => {
    if (!concept || !statement) return null;
    return (
      list.find(o => o.concept === concept && o.statement === statement) || null
    );
  };

  // Handle create button click
  const handleCreateClick = useCallback(
    (
      targetCompanyId: number,
      concept: string | undefined,
      normalizedLabel: string
    ) => {
      if (!concept || !statement) return;
      setEditingCompanyId(targetCompanyId);
      setEditingConcept({ concept, normalizedLabel });
      setFormData({
        concept,
        statement,
        normalized_label: normalizedLabel,
        is_abstract: false,
        parent_concept: "",
        abstract_concept: "",
        weight: "__none__" as WeightOption,
        unit: "usd" as UnitOption,
        description: "",
      });
      setIsCreateDialogOpen(true);
    },
    [statement]
  );

  // Handle edit button click
  const handleEditClick = useCallback(
    (override: ConceptNormalizationOverride) => {
      setEditingOverride(override);
      setEditingCompanyId(override.company_id ?? 0);
      const isAbstract = override.is_abstract;
      setFormData({
        concept: override.concept,
        statement: override.statement,
        normalized_label: override.normalized_label,
        is_abstract: isAbstract,
        parent_concept: override.parent_concept || "",
        abstract_concept: override.abstract_concept || "",
        weight: (isAbstract
          ? "__none__"
          : override.weight === -1
            ? "-1"
            : override.weight === 1
              ? "1"
              : "__none__") as WeightOption,
        unit: (isAbstract
          ? "__none__"
          : override.unit === "usd" || override.unit === "usdPerShare"
            ? override.unit
            : override.unit === null ||
                override.unit === undefined ||
                override.unit === ""
              ? "usd"
              : "__none__") as UnitOption,
        description: override.description || "",
      });
      setIsEditDialogOpen(true);
    },
    []
  );

  // Handle create submit
  const handleCreateSubmit = async () => {
    if (!editingConcept || !statement) return;
    try {
      const weight =
        formData.weight === "__none__" ? null : parseFloat(formData.weight);
      const unit = formData.unit === "__none__" ? null : formData.unit;

      await AdminService.createConceptOverride({
        company_id: editingCompanyId,
        concept: formData.concept,
        statement: formData.statement,
        normalized_label: formData.normalized_label,
        is_abstract: formData.is_abstract,
        parent_concept: formData.parent_concept || null,
        abstract_concept: formData.abstract_concept || null,
        weight,
        unit,
        description: formData.description || null,
      });
      setIsCreateDialogOpen(false);
      setEditingConcept(null);
      fetchOverrides();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create override"
      );
    }
  };

  // Handle edit submit
  const handleEditSubmit = async () => {
    if (!editingOverride || !statement) return;
    try {
      const weight =
        formData.weight === "__none__" ? null : parseFloat(formData.weight);
      const unit = formData.unit === "__none__" ? null : formData.unit;

      await AdminService.updateConceptOverride(
        editingCompanyId,
        editingOverride.concept,
        editingOverride.statement,
        {
          normalized_label: formData.normalized_label,
          is_abstract: formData.is_abstract,
          parent_concept: formData.parent_concept || null,
          abstract_concept: formData.abstract_concept || null,
          weight,
          unit,
          description: formData.description || null,
        }
      );
      setIsEditDialogOpen(false);
      setEditingOverride(null);
      fetchOverrides();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update override"
      );
    }
  };

  const handleChartClick = useCallback(
    async (metric: {
      normalized_label: string;
      axis?: string;
      data: Array<{
        date: string;
        value: number;
      }>;
    }) => {
      if (!data) return;

      setSelectedMetric({
        metric: metric.normalized_label,
        // Don't preselect a dimension/axis on open; user can choose.
        axis: undefined,
        ticker: data.ticker,
        granularity: data.granularity,
        statement: data.statement,
      });

      // Fetch available metrics to extract dimensions
      try {
        const metrics = await FinancialDataService.getAvailableMetrics(
          data.ticker,
          data.granularity,
          data.statement
        );

        // Find all metrics with the same normalized_label and statement
        const matchingMetrics = metrics.filter(
          m =>
            m.normalized_label === metric.normalized_label &&
            m.statement === data.statement
        );

        // Extract unique axes/dimensions
        const dimensions = matchingMetrics
          .map(m => m.axis)
          .filter((axis): axis is string => !!axis && axis.trim() !== "")
          .filter((axis, index, self) => self.indexOf(axis) === index)
          .sort();

        setAvailableDimensions(dimensions);
        // Start with no dimension selected (total), even if dimensions are available.
        setSelectedDimension(null);
      } catch {
        // Handle error silently
        setAvailableDimensions([]);
        setSelectedDimension(null);
      }
    },
    [data]
  );

  // Fetch chart data when dimension changes
  useEffect(() => {
    const fetchChartData = async () => {
      if (!selectedMetric || !data) return;

      setChartLoading(true);
      try {
        const financialData = await FinancialDataService.getFinancialData(
          selectedMetric.ticker,
          selectedMetric.metric,
          selectedMetric.granularity,
          selectedDimension || undefined,
          selectedMetric.statement,
          currency
        );
        setChartData(financialData);
      } catch {
        // Handle error silently
      } finally {
        setChartLoading(false);
      }
    };

    if (selectedMetric) {
      fetchChartData();
    }
  }, [selectedMetric, selectedDimension, data, currency]);

  const handleCloseDialog = () => {
    setSelectedMetric(null);
    setChartData(null);
    setAvailableDimensions([]);
    setSelectedDimension(null);
  };

  // Get all unique dates from all metrics for table headers
  // This ensures all periods are shown in column headers even if metrics are filtered
  const allDates = useMemo(() => {
    const dates = new Set<string>();
    if (data) {
      data.metrics.forEach(metric => {
        metric.data.forEach(point => {
          dates.add(point.date);
        });
      });
    }
    return dates;
  }, [data]);

  const sortedDates = useMemo(() => {
    return Array.from(allDates).sort(
      (a, b) => new Date(b).getTime() - new Date(a).getTime()
    );
  }, [allDates]);

  // Filter metrics based on sparseness and recency (compute before early returns)
  const filteredMetrics = useMemo(() => {
    if (!data || !data.metrics.length) {
      return [];
    }

    if (showAllMetrics) {
      return data.metrics;
    }

    const totalPeriods = sortedDates.length;
    if (totalPeriods === 0) {
      return data.metrics;
    }

    // Consider recent periods (last 3 periods or last 2 years for yearly data)
    const recentPeriodCount = data.granularity === "yearly" ? 2 : 4;
    const recentDates = sortedDates.slice(0, recentPeriodCount);
    const recentDatesSet = new Set(recentDates);

    // A metric is considered sparse if it has data in less than 30% of periods
    const sparsenessThreshold = 0.3;

    return data.metrics.filter(metric => {
      // Always include metrics that have data in at least one recent period
      const hasRecentData = metric.data.some(point =>
        recentDatesSet.has(point.date)
      );
      if (hasRecentData) {
        return true;
      }

      // For non-recent metrics, only include if they're not sparse
      const metricDates = new Set(metric.data.map(point => point.date));
      const dataCoverage = metricDates.size / totalPeriods;
      return dataCoverage >= sparsenessThreshold;
    });
  }, [data, showAllMetrics, sortedDates]);

  // Handle abstract collapse/expand - must be before early returns
  const toggleAbstract = useCallback((abstractId: string) => {
    setCollapsedAbstracts(prev => {
      const newSet = new Set(prev);
      if (newSet.has(abstractId)) {
        newSet.delete(abstractId);
      } else {
        newSet.add(abstractId);
      }
      return newSet;
    });
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-lg">Loading...</div>
      </div>
    );
  }

  if (!data || !data.metrics.length) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-lg text-muted-foreground">No data available</div>
      </div>
    );
  }

  // Create a map from fiscal_period_end to public_url for quick lookup
  const filingUrlMap = new Map<string, string>();
  filings.forEach(filing => {
    if (filing.public_url && filing.fiscal_period_end) {
      filingUrlMap.set(filing.fiscal_period_end, filing.public_url);
    }
  });
  // The fiscal period names the column: the filings give it, and their
  // calendar gives it for a period no filing covers (one only a later
  // filing's comparatives report).
  const fiscalByDate = labelDates(
    [
      ...filings.map(filing => ({
        fiscal_year: filing.fiscal_year ?? 0,
        fiscal_quarter: filing.fiscal_quarter,
        period_end: filing.fiscal_period_end,
      })),
      ...sortedDates.map(date => ({ fiscal_year: 0, period_end: date })),
    ],
    data?.granularity === "quarterly"
  );

  // Helper function to get filing URL for a date
  const getFilingUrl = (date: string): string | null => {
    if (filingUrlMap.has(date)) {
      return filingUrlMap.get(date) || null;
    }
    return null;
  };

  // A column is named by its fiscal period ("Q1 FY27"); hovering it shows the
  // month it ends in.
  const formatDate = (dateString: string) => {
    const fiscal = fiscalByDate.get(dateString);
    const end = endLabel(dateString) ?? dateString;
    if (!fiscal || fiscal === end) return end;
    return <span title={periodLabel(fiscal, end)}>{fiscal}</span>;
  };

  // Create a hierarchical structure from the abstracts array
  const createHierarchicalStructure = () => {
    const structure: Array<{
      type: "header" | "metric";
      level: number;
      text: string;
      metric?: (typeof data.metrics)[0];
      abstractId?: string;
      parentAbstractId?: string;
      concept?: string;
    }> = [];

    // Define tree node type
    type TreeNode = {
      children: Map<string, TreeNode>;
      metrics: Array<(typeof data.metrics)[0]>;
      concept?: string;
    };

    // Build a tree structure to avoid duplicate headers
    const tree = new Map<string, TreeNode>();

    // Build the tree structure using filtered metrics
    filteredMetrics.forEach(metric => {
      const abstracts = metric.abstracts || [];

      // Navigate to the deepest level and add the metric
      let current = tree;
      for (let i = 0; i < abstracts.length; i++) {
        const segment = abstracts[i];
        if (!current.has(segment)) {
          current.set(segment, {
            concept: metric.abstract_concepts?.[i],
            metrics: [],
            children: new Map(),
          });
        }
        current = current.get(segment)!.children;
      }

      // Add metric to the deepest level
      if (current.has("__metrics__")) {
        current.get("__metrics__")!.metrics.push(metric);
      } else {
        current.set("__metrics__", {
          metrics: [metric],
          children: new Map(),
        });
      }
    });

    // Flatten the tree structure into a flat array
    const flattenTree = (
      node: Map<string, TreeNode>,
      level: number = 0,
      parentAbstractId?: string
    ) => {
      for (const [key, value] of node) {
        if (key === "__metrics__") {
          // Add all metrics at this level
          value.metrics.forEach((metric: (typeof data.metrics)[0]) => {
            structure.push({
              type: "metric",
              level: level,
              text: metric.normalized_label,
              metric,
              parentAbstractId,
              concept: metric.concept,
            });
          });
        } else {
          const abstractId = `${parentAbstractId ? parentAbstractId + "|" : ""}${key}`;

          // Add header for this level
          structure.push({
            type: "header",
            level: level,
            text: key,
            abstractId,
            parentAbstractId,
            concept: value.concept,
          });

          // Recursively process children
          flattenTree(value.children, level + 1, abstractId);
        }
      }
    };

    flattenTree(tree);
    return structure;
  };

  const hierarchicalStructure = createHierarchicalStructure();

  // Check if an item should be visible (not collapsed)
  const isItemVisible = (item: (typeof hierarchicalStructure)[0]) => {
    if (item.type === "metric") {
      // Check if any parent abstract is collapsed
      let currentParentId = item.parentAbstractId;
      while (currentParentId) {
        if (collapsedAbstracts.has(currentParentId)) {
          return false;
        }
        // Find the parent's parent
        const parentItem = hierarchicalStructure.find(
          h => h.abstractId === currentParentId
        );
        currentParentId = parentItem?.parentAbstractId;
      }
      return true;
    }
    return true; // Headers are always visible
  };

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[300px]">Metric</TableHead>
            <TableHead className="w-[80px] text-center">Trend</TableHead>
            {sortedDates.map(date => {
              const filingUrl = getFilingUrl(date);
              return (
                <TableHead key={date} className="text-right min-w-[100px]">
                  {filingUrl ? (
                    <a
                      href={filingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:text-blue-800 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                      onClick={e => e.stopPropagation()}
                    >
                      {formatDate(date)}
                    </a>
                  ) : (
                    formatDate(date)
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {hierarchicalStructure.filter(isItemVisible).map(item => {
            if (item.type === "header") {
              const globalOverride = item.concept
                ? getOverrideForConcept(globalOverrides, item.concept)
                : null;
              const companyOverride =
                item.concept && companyId
                  ? getOverrideForConcept(companyOverrides, item.concept)
                  : null;
              return (
                <HeaderRow
                  key={`header-${item.abstractId}`}
                  item={item}
                  sortedDates={sortedDates}
                  collapsedAbstracts={collapsedAbstracts}
                  adminMode={adminMode}
                  globalOverride={globalOverride}
                  companyOverride={companyOverride}
                  companyId={companyId}
                  onToggleAbstract={toggleAbstract}
                  onEditClick={handleEditClick}
                  onCreateClick={handleCreateClick}
                />
              );
            } else {
              const globalOverride = item.concept
                ? getOverrideForConcept(globalOverrides, item.concept)
                : null;
              const companyOverride =
                item.concept && companyId
                  ? getOverrideForConcept(companyOverrides, item.concept)
                  : null;
              // Use concept as key, fallback to normalized_label if concept is not available
              const stableKey =
                item.concept || item.metric?.normalized_label || item.text;
              return (
                <MetricRow
                  key={`metric-${stableKey}`}
                  item={item}
                  sortedDates={sortedDates}
                  adminMode={adminMode}
                  globalOverride={globalOverride}
                  companyOverride={companyOverride}
                  companyId={companyId}
                  formatValue={value =>
                    formatStatementAmount(value, item.metric?.unit)
                  }
                  preciseValue={value =>
                    formatChartAmount(value, item.metric?.unit)
                  }
                  onEditClick={handleEditClick}
                  onCreateClick={handleCreateClick}
                  onChartClick={handleChartClick}
                />
              );
            }
          })}
        </TableBody>
      </Table>
      <p className="mt-3 px-2 text-xs text-muted-foreground">
        {basisLine(
          filteredMetrics.flatMap(metric => metric.data),
          {
            restated: "cells marked with a dot",
            laterPrint: "underlined figures",
          }
        )}
      </p>

      <Dialog open={!!selectedMetric} onOpenChange={handleCloseDialog}>
        <DialogContent className="!max-w-[95vw] w-full">
          <DialogHeader>
            <DialogTitle className="sr-only">
              {selectedMetric?.metric}
              {selectedDimension
                ? ` (${selectedDimension})`
                : selectedMetric?.axis
                  ? ` (${selectedMetric.axis})`
                  : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="mt-6 max-h-[80vh] overflow-y-auto">
            {chartLoading ? (
              <div className="flex items-center justify-center h-full">
                <div className="text-lg">Loading chart...</div>
              </div>
            ) : chartData ? (
              <FinancialChart
                data={chartData}
                selectedSeries={selectedSeries}
                onSeriesChange={setSelectedSeries}
                showGrowthLine={showGrowthLine}
                onGrowthLineToggle={setShowGrowthLine}
                title={`${selectedMetric?.metric}${selectedDimension ? ` (${selectedDimension})` : selectedMetric?.axis ? ` (${selectedMetric.axis})` : ""}`}
                availableDimensions={availableDimensions}
                selectedDimension={selectedDimension}
                onDimensionChange={setSelectedDimension}
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Create Override Dialog */}
      <OverrideDialogComponent
        open={isCreateDialogOpen}
        onOpenChange={setIsCreateDialogOpen}
        mode="create"
        title={`Create Concept Normalization Override (${editingCompanyId === 0 ? "Global" : "Company"})`}
        description="Create a new override to map a financial concept to a normalized label."
        onSubmit={handleCreateSubmit}
        onCancel={() => {
          setIsCreateDialogOpen(false);
          setEditingConcept(null);
          setEditingCompanyId(0);
          setError(null);
        }}
        submitLabel="Create"
        submitDisabled={
          !formData.concept || !formData.normalized_label || !formData.statement
        }
        formData={formData}
        setFormData={setFormData}
        error={error}
      />

      {/* Edit Override Dialog */}
      <OverrideDialogComponent
        open={isEditDialogOpen}
        onOpenChange={setIsEditDialogOpen}
        mode="edit"
        title={`Edit Concept Normalization Override (${editingCompanyId === 0 ? "Global" : "Company"})`}
        description={`Update the override for ${editingOverride?.concept} in ${editingOverride?.statement}.`}
        onSubmit={handleEditSubmit}
        onCancel={() => {
          setIsEditDialogOpen(false);
          setEditingOverride(null);
          setEditingCompanyId(0);
          setError(null);
        }}
        submitLabel="Save Changes"
        submitDisabled={!formData.normalized_label}
        formData={formData}
        setFormData={setFormData}
        error={error}
      />
    </>
  );
}
