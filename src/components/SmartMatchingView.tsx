import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  GitMerge,
  Handshake,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { formatUsd, GAP_TYPE_LABELS, ROLE_LABELS } from '../sdgCatalog';
import type {
  AppState,
  CoalitionAllocation,
  GapMatchPlan,
  MatchRecommendation,
  MatchRecord,
  MatchWeights,
  MultiPartnerMatchResult,
  PartnerCombination,
  ValidatedMatchItem,
} from '../types';
import { PartnerAvatar } from './ProjectImage';

interface SmartMatchingViewProps {
  state: AppState;
  initialProjectId?: string;
  initialGapId?: string;
  onRefreshState: (next: AppState) => void;
  onOpenMarketplaceListing?: (listingId: string) => void;
  onStartCollaborationFromMatch?: (projectId: string, rec: MatchRecommendation) => void;
  onSendCoalitionToCollaboration?: (
    projectId: string,
    items: ValidatedMatchItem[],
    summary?: string
  ) => void;
}

type ResultsTab = 'coalition' | 'individual' | 'excluded';

interface EditableAllocationValue {
  amountUsd: number;
  hours: number;
  quantity: number;
}

const PRESETS: { id: string; label: string; weights: MatchWeights }[] = [
  { id: 'balanced', label: 'Balanced', weights: { skills: 35, location: 25, trackRecord: 25, capacity: 15 } },
  { id: 'local', label: 'Local-First', weights: { skills: 25, location: 45, trackRecord: 15, capacity: 15 } },
  { id: 'proven', label: 'Track Record', weights: { skills: 25, location: 15, trackRecord: 45, capacity: 15 } },
  { id: 'rapid', label: 'Rapid Deploy', weights: { skills: 30, location: 20, trackRecord: 15, capacity: 35 } },
];

const MATCH_STATUS_STYLE: Record<MatchRecord['status'], string> = {
  proposed: 'text-[#475467]',
  approved: 'text-[#0f4c5c] font-semibold',
  allocated: 'text-[#15803d] font-semibold',
  declined: 'text-[#b91c1c]',
};

const FULFILMENT_STATUS_META: Record<
  'full' | 'partial' | 'unfulfilled',
  { label: string; textClass: string; barClass: string; bannerClass: string }
> = {
  full: {
    label: 'Fully Covered',
    textClass: 'text-[#15803d]',
    barClass: 'bg-[#15803d]',
    bannerClass: 'border-[#bbf7d0] bg-[#f0fdf4]',
  },
  partial: {
    label: 'Partially Fulfilled',
    textClass: 'text-[#b45309]',
    barClass: 'bg-[#d97706]',
    bannerClass: 'border-[#fde68a] bg-[#fffbeb]',
  },
  unfulfilled: {
    label: 'Unfulfilled',
    textClass: 'text-[#b91c1c]',
    barClass: 'bg-[#dc2626]',
    bannerClass: 'border-[#fecaca] bg-[#fef2f2]',
  },
};

function allocKey(gapId: string, partnerId: string) {
  return `${gapId}::${partnerId}`;
}

function getEffectiveAllocation(
  alloc: CoalitionAllocation,
  edits: Record<string, EditableAllocationValue>
): EditableAllocationValue {
  const edited = edits[allocKey(alloc.gapId, alloc.partnerId)];
  if (edited) return edited;
  return {
    amountUsd: alloc.allocatedUsd,
    hours: alloc.allocatedHours,
    quantity: alloc.allocatedQuantity,
  };
}

function formatQty(value: number, unit: string) {
  if (unit === 'USD') return formatUsd(value);
  return `${value.toLocaleString()} ${unit}`;
}

export function SmartMatchingView({
  state,
  initialProjectId,
  initialGapId,
  onRefreshState,
  onOpenMarketplaceListing,
  onStartCollaborationFromMatch,
  onSendCoalitionToCollaboration,
}: SmartMatchingViewProps) {
  const [projectId, setProjectId] = useState<string>(initialProjectId || state.projects[0]?.id || '');
  const [gapId, setGapId] = useState<string>(initialGapId || 'all');
  const [weights, setWeights] = useState<MatchWeights>(PRESETS[0].weights);
  const [maxPartnersPerGap, setMaxPartnersPerGap] = useState<number>(3);
  const [excludedPartnerIds, setExcludedPartnerIds] = useState<string[]>([]);
  const [excludePanelOpen, setExcludePanelOpen] = useState(false);
  const [useAiNarrative, setUseAiNarrative] = useState(false);

  const [pipelineFilter, setPipelineFilter] = useState<'all' | MatchRecord['status']>('all');
  const [activeTab, setActiveTab] = useState<ResultsTab>('coalition');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [batchNotice, setBatchNotice] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [matchResult, setMatchResult] = useState<MultiPartnerMatchResult | null>(null);

  // Per-gap selected combination ID (primary or alternative)
  const [selectedComboByGap, setSelectedComboByGap] = useState<Record<string, string>>({});
  const [expandedAlternatives, setExpandedAlternatives] = useState<Record<string, boolean>>({});
  // Selected partner-gap rows for batch Save / Allocate / Collaboration handoff
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});
  const [allocationEdits, setAllocationEdits] = useState<Record<string, EditableAllocationValue>>({});

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [batchBusyMode, setBatchBusyMode] = useState<
    null | 'save_matches' | 'allocate_matches' | 'validate_for_collaboration'
  >(null);

  useEffect(() => {
    if (initialProjectId && state.projects.some((p) => p.id === initialProjectId)) {
      setProjectId(initialProjectId);
    }
  }, [initialProjectId, state.projects]);

  useEffect(() => {
    if (initialGapId) {
      setGapId(initialGapId);
    }
  }, [initialGapId]);

  const activeProject = useMemo(
    () => state.projects.find((p) => p.id === projectId) || state.projects[0],
    [state.projects, projectId]
  );

  const openGaps = useMemo(
    () => activeProject?.gaps.filter((g) => g.status !== 'fulfilled') || [],
    [activeProject]
  );

  const totalWeight = weights.skills + weights.location + weights.trackRecord + weights.capacity || 1;
  const pct = (val: number) => Math.round((val / totalWeight) * 100);

  const normalizedDisplayWeights = matchResult?.weightsNormalized ?? {
    skills: pct(weights.skills),
    location: pct(weights.location),
    trackRecord: pct(weights.trackRecord),
    capacity: pct(weights.capacity),
  };

  const resetSelectionFromResult = (
    result: MultiPartnerMatchResult,
    comboOverrides: Record<string, string> = {}
  ) => {
    const nextCombos: Record<string, string> = {};
    const nextSelected: Record<string, boolean> = {};
    const nextEdits: Record<string, EditableAllocationValue> = {};

    for (const plan of result.gapPlans) {
      const overrideId = comboOverrides[plan.gapId];
      const chosen =
        [plan.primaryCombination, ...plan.alternatives].find((c) => c && c.id === overrideId) ||
        plan.primaryCombination;
      if (!chosen) continue;
      nextCombos[plan.gapId] = chosen.id;
      for (const alloc of chosen.allocations) {
        const key = allocKey(alloc.gapId, alloc.partnerId);
        nextSelected[key] = true;
        nextEdits[key] = {
          amountUsd: alloc.allocatedUsd,
          hours: alloc.allocatedHours,
          quantity: alloc.allocatedQuantity,
        };
      }
    }

    setSelectedComboByGap(nextCombos);
    setSelectedKeys(nextSelected);
    setAllocationEdits(nextEdits);
  };

  const handleRunMatch = async (overrideExcluded?: string[]) => {
    if (!activeProject) return;
    const excludedToSend = overrideExcluded ?? excludedPartnerIds;
    setLoading(true);
    setError('');
    setBatchNotice(null);
    try {
      const res = await fetch('/api/ai/smart-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          gapId: gapId === 'all' ? null : gapId,
          weights,
          excludedPartnerIds: excludedToSend,
          maxPartnersPerGap,
          useAiNarrative,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Smart matching failed.');
      }
      const typed = data as MultiPartnerMatchResult;
      setMatchResult(typed);
      setExpandedAlternatives({});
      resetSelectionFromResult(typed);
      if (typed.gapPlans.length > 0) {
        setActiveTab('coalition');
      } else if (typed.recommendations.length > 0) {
        setActiveTab('individual');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate matches right now.');
    } finally {
      setLoading(false);
    }
  };

  const toggleExcludedPartner = (partnerId: string) => {
    setExcludedPartnerIds((prev) =>
      prev.includes(partnerId) ? prev.filter((id) => id !== partnerId) : [...prev, partnerId]
    );
  };

  const getActiveCombo = (plan: GapMatchPlan): PartnerCombination | null => {
    const selectedId = selectedComboByGap[plan.gapId];
    if (selectedId) {
      if (plan.primaryCombination?.id === selectedId) return plan.primaryCombination;
      const alt = plan.alternatives.find((a) => a.id === selectedId);
      if (alt) return alt;
    }
    return plan.primaryCombination;
  };

  const handleChooseCombination = (plan: GapMatchPlan, combo: PartnerCombination) => {
    setSelectedComboByGap((prev) => ({ ...prev, [plan.gapId]: combo.id }));
    setBatchNotice(null);

    // Replace selected rows and edited values for this gap with the chosen combination
    setSelectedKeys((prev) => {
      const next = { ...prev };
      const prefix = `${plan.gapId}::`;
      for (const k of Object.keys(next)) {
        if (k.startsWith(prefix)) delete next[k];
      }
      for (const alloc of combo.allocations) {
        next[allocKey(alloc.gapId, alloc.partnerId)] = true;
      }
      return next;
    });
    setAllocationEdits((prev) => {
      const next = { ...prev };
      const prefix = `${plan.gapId}::`;
      for (const k of Object.keys(next)) {
        if (k.startsWith(prefix)) delete next[k];
      }
      for (const alloc of combo.allocations) {
        next[allocKey(alloc.gapId, alloc.partnerId)] = {
          amountUsd: alloc.allocatedUsd,
          hours: alloc.allocatedHours,
          quantity: alloc.allocatedQuantity,
        };
      }
      return next;
    });
  };

  const handleUpdateAllocationValue = (
    alloc: CoalitionAllocation,
    raw: string
  ) => {
    const parsed = Number(raw);
    const safeNum = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
    const key = allocKey(alloc.gapId, alloc.partnerId);

    if (alloc.gapType === 'funding') {
      const clampedUsd = Math.min(alloc.maxAvailableUsd, Math.round(safeNum));
      setAllocationEdits((prev) => ({
        ...prev,
        [key]: { amountUsd: clampedUsd, hours: 0, quantity: clampedUsd },
      }));
    } else if (alloc.gapType === 'expertise') {
      const clampedHours = Math.min(alloc.maxAvailableHours, Math.round(safeNum));
      const unitRate = alloc.allocatedHours > 0 ? alloc.allocatedUsd / alloc.allocatedHours : 0;
      const estUsd = Math.round(clampedHours * unitRate);
      setAllocationEdits((prev) => ({
        ...prev,
        [key]: { amountUsd: estUsd, hours: clampedHours, quantity: clampedHours },
      }));
    } else {
      const clampedQty = Math.min(alloc.maxAvailableQuantity, Math.round(safeNum));
      const unitRate = alloc.allocatedQuantity > 0 ? alloc.allocatedUsd / alloc.allocatedQuantity : 0;
      const estUsd = Math.round(clampedQty * unitRate);
      setAllocationEdits((prev) => ({
        ...prev,
        [key]: { amountUsd: estUsd, hours: 0, quantity: clampedQty },
      }));
    }
  };

  const activeCoalitionRows = useMemo(() => {
    if (!matchResult) return [] as CoalitionAllocation[];
    const rows: CoalitionAllocation[] = [];
    for (const plan of matchResult.gapPlans) {
      const combo = getActiveCombo(plan);
      if (combo) rows.push(...combo.allocations);
    }
    return rows;
  }, [matchResult, selectedComboByGap]);

  const selectedCoalitionRows = useMemo(
    () => activeCoalitionRows.filter((a) => selectedKeys[allocKey(a.gapId, a.partnerId)]),
    [activeCoalitionRows, selectedKeys]
  );

  const selectedTotals = useMemo(() => {
    let usd = 0;
    let hours = 0;
    for (const alloc of selectedCoalitionRows) {
      const eff = getEffectiveAllocation(alloc, allocationEdits);
      usd += eff.amountUsd;
      hours += eff.hours;
    }
    return { usd, hours };
  }, [selectedCoalitionRows, allocationEdits]);

  const handleBatchAction = async (
    mode: 'save_matches' | 'allocate_matches' | 'validate_for_collaboration'
  ) => {
    if (!activeProject || selectedCoalitionRows.length === 0) return;
    setBatchBusyMode(mode);
    setBatchNotice(null);

    try {
      const items = selectedCoalitionRows.map((alloc) => {
        const eff = getEffectiveAllocation(alloc, allocationEdits);
        return {
          partnerId: alloc.partnerId,
          gapId: alloc.gapId,
          listingId: alloc.listingId,
          requestedUsd: alloc.gapType === 'funding' ? eff.amountUsd : undefined,
          requestedHours: alloc.gapType === 'expertise' ? eff.hours : undefined,
          requestedQuantity:
            alloc.gapType === 'equipment' || alloc.gapType === 'logistics' ? eff.quantity : undefined,
        };
      });

      const res = await fetch('/api/matches/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          weights,
          items,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBatchNotice({ kind: 'error', message: data.error || 'Server validation rejected this selection.' });
        return;
      }

      if (mode === 'validate_for_collaboration') {
        const validatedItems = (data.validated || []) as ValidatedMatchItem[];
        if (onSendCoalitionToCollaboration) {
          onSendCoalitionToCollaboration(
            activeProject.id,
            validatedItems,
            matchResult?.algorithmSummary
          );
        } else {
          setBatchNotice({
            kind: 'success',
            message: `Validated ${validatedItems.length} partner contribution${validatedItems.length === 1 ? '' : 's'} for collaboration.`,
          });
        }
        return;
      }

      if (data.state) {
        onRefreshState(data.state);
      }
      const createdCount = Array.isArray(data.matches) ? data.matches.length : 0;
      const skippedCount = Array.isArray(data.skippedDuplicates) ? data.skippedDuplicates.length : 0;
      const actionVerb = mode === 'allocate_matches' ? 'Allocated' : 'Saved';
      const skipText =
        skippedCount > 0 ? ` (${skippedCount} already in pipeline skipped)` : '';
      setBatchNotice({
        kind: 'success',
        message: `${actionVerb} ${createdCount} server-validated match${createdCount === 1 ? '' : 'es'}${skipText}.`,
      });
    } catch (err) {
      setBatchNotice({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to submit coalition selection.',
      });
    } finally {
      setBatchBusyMode(null);
    }
  };

  const handleConnectPartner = async (rec: MatchRecommendation, status: 'approved' | 'allocated') => {
    if (!activeProject) return;
    const key = `${rec.partnerId}-${rec.targetGapId || 'any'}-${status}`;
    setActionBusyKey(key);
    setBatchNotice(null);
    try {
      const res = await fetch('/api/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          gapId: rec.targetGapId || (gapId !== 'all' ? gapId : undefined),
          listingId: rec.listingId,
          requestedUsd: rec.gapType === 'funding' ? rec.proposedAmountUsd : undefined,
          requestedHours: rec.gapType === 'expertise' ? rec.proposedHours : undefined,
          requestedQuantity:
            rec.gapType === 'equipment' || rec.gapType === 'logistics' ? rec.proposedQuantity : undefined,
          weights,
          status: 'proposed',
        }),
      });
      const created = await res.json();
      if (!res.ok) {
        setBatchNotice({ kind: 'error', message: created.error || 'Could not save match.' });
        return;
      }
      if (created.match) {
        const patchRes = await fetch(`/api/matches/${created.match.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        const patched = await patchRes.json();
        if (patchRes.ok && patched.state) {
          onRefreshState(patched.state);
          setBatchNotice({
            kind: 'success',
            message: `${rec.partnerName} marked as ${status} (server-validated score ${created.match.compositeScore}/100).`,
          });
        } else {
          setBatchNotice({ kind: 'error', message: patched.error || 'Could not update match status.' });
        }
      }
    } finally {
      setActionBusyKey(null);
    }
  };

  const handlePipelineStatus = async (matchId: string, status: MatchRecord['status']) => {
    const res = await fetch(`/api/matches/${matchId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok && data.state) {
      onRefreshState(data.state);
    }
  };

  const handleCopyOutreach = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  };

  const filteredPipeline = useMemo(
    () =>
      pipelineFilter === 'all'
        ? state.matches
        : state.matches.filter((m) => m.status === pipelineFilter),
    [state.matches, pipelineFilter]
  );

  const partnerMap = useMemo(
    () => new Map(state.partners.map((p) => [p.id, p])),
    [state.partners]
  );

  const availByListing = useMemo(
    () => new Map((state.resourceAvailability || []).map((a) => [a.listingId, a])),
    [state.resourceAvailability]
  );

  const activeListingsByPartner = useMemo(() => {
    const map = new Map<string, AppState['resourceListings']>();
    for (const l of state.resourceListings || []) {
      if (l.status !== 'active') continue;
      const arr = map.get(l.partnerId) || [];
      arr.push(l);
      map.set(l.partnerId, arr);
    }
    return map;
  }, [state.resourceListings]);

  const activeWeightPresetId = useMemo(() => {
    const found = PRESETS.find(
      (p) =>
        p.weights.skills === weights.skills &&
        p.weights.location === weights.location &&
        p.weights.trackRecord === weights.trackRecord &&
        p.weights.capacity === weights.capacity
    );
    return found?.id || null;
  }, [weights]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Control Panel */}
        <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 lg:col-span-4 lg:self-start">
          <div className="flex items-center gap-2 text-[#111827]">
            <SlidersHorizontal className="h-4 w-4 text-[#0f4c5c]" />
            <h2 className="font-display text-base font-semibold">Matching Parameters</h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#667085]">
            Deterministically filter eligible partners, respect live capacity, and optimize multi-partner coalitions for project gaps.
          </p>

          <div className="mt-5 space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Target NGO Project</span>
              <select
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setGapId('all');
                  setMatchResult(null);
                  setBatchNotice(null);
                }}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                {state.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.country})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Target Resource Gap</span>
              <select
                value={gapId}
                onChange={(e) => setGapId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                <option value="all">All open gaps ({openGaps.length})</option>
                {openGaps.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} — {GAP_TYPE_LABELS[g.type]} ({formatUsd(Math.max(0, g.estimatedValueUsd - g.fulfilledValueUsd))})
                  </option>
                ))}
              </select>
            </label>

            <div className="block">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#344054]">Max Partners per Gap</span>
                <span className="font-mono text-xs tabular-nums text-[#667085]">1–4 partners</span>
              </div>
              <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setMaxPartnersPerGap(count)}
                    className={`rounded-md border px-2 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                      maxPartnersPerGap === count
                        ? 'border-[#0f4c5c] bg-[#e6f0f2] text-[#0f4c5c]'
                        : 'border-[#e2e6ea] bg-[#f7f8f9] text-[#475467] hover:border-[#0f4c5c]'
                    }`}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-[#eef1f4] pt-4">
              <span className="text-xs font-medium text-[#344054]">Scoring Weight Presets</span>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setWeights(preset.weights)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      activeWeightPresetId === preset.id
                        ? 'border-[#0f4c5c] bg-[#e6f0f2] text-[#0f4c5c]'
                        : 'border-[#e2e6ea] bg-[#f7f8f9] text-[#344054] hover:border-[#0f4c5c] hover:text-[#0f4c5c]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-[#eef1f4] pt-4">
              {(
                [
                  { key: 'skills', label: 'Skills & Technical Fit' },
                  { key: 'location', label: 'Geographic Proximity' },
                  { key: 'trackRecord', label: 'Past Contributions' },
                  { key: 'capacity', label: 'Capacity & Availability' },
                ] as const
              ).map((item) => (
                <label key={item.key} className="block">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#475467]">{item.label}</span>
                    <span className="font-mono font-medium tabular-nums text-[#111827]">
                      {pct(weights[item.key])}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={5}
                    value={weights[item.key]}
                    onChange={(e) =>
                      setWeights((prev) => ({ ...prev, [item.key]: Number(e.target.value) }))
                    }
                    className="mt-1 w-full accent-[#0f4c5c]"
                  />
                </label>
              ))}
            </div>

            {/* Exclude Partners Panel */}
            <div className="border-t border-[#eef1f4] pt-4">
              <button
                type="button"
                onClick={() => setExcludePanelOpen((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-[#344054] hover:text-[#111827]"
              >
                <span>
                  Exclude Partners{' '}
                  {excludedPartnerIds.length > 0 ? (
                    <span className="font-mono text-[#b45309]">({excludedPartnerIds.length})</span>
                  ) : null}
                </span>
                {excludePanelOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[#667085]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[#667085]" />
                )}
              </button>
              {excludePanelOpen ? (
                <div className="mt-2 space-y-2 rounded-lg border border-[#e2e6ea] bg-[#fafbfc] p-3">
                  <div className="flex items-center justify-between text-[11px] text-[#667085]">
                    <span>Checked partners will be skipped on re-run</span>
                    {excludedPartnerIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setExcludedPartnerIds([])}
                        className="font-semibold text-[#0f4c5c] hover:underline"
                      >
                        Clear exclusions
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                    {state.partners.map((p) => {
                      const checked = excludedPartnerIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-white"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleExcludedPartner(p.id)}
                            className="h-3.5 w-3.5 accent-[#0f4c5c]"
                          />
                          <span className="min-w-0 flex-1 truncate text-[#111827]">
                            {p.name}
                          </span>
                          <span className="shrink-0 text-[10px] text-[#667085]">
                            {ROLE_LABELS[p.role]}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            <label className="flex cursor-pointer items-center gap-2 border-t border-[#eef1f4] pt-3 text-xs text-[#475467]">
              <input
                type="checkbox"
                checked={useAiNarrative}
                onChange={(e) => setUseAiNarrative(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#0f4c5c]"
              />
              <span>Add optional AI summary note (never alters capacity)</span>
            </label>

            <button
              type="button"
              onClick={() => handleRunMatch()}
              disabled={loading || !activeProject}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0f4c5c] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0a3642] disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Optimizing Coalitions...' : 'Run Smart Matching'}
            </button>
          </div>
        </section>

        {/* Right Recommendations Area */}
        <section className="space-y-4 lg:col-span-8">
          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {error}
            </div>
          ) : null}

          {batchNotice ? (
            <div
              className={`rounded-xl border px-4 py-3 text-sm ${
                batchNotice.kind === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
              }`}
            >
              {batchNotice.message}
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="h-44 animate-pulse rounded-xl border border-[#e2e6ea] bg-white p-6">
                  <div className="h-4 w-1/3 rounded bg-[#e6eaee]" />
                  <div className="mt-3 h-3 w-3/4 rounded bg-[#f1f3f5]" />
                  <div className="mt-5 grid grid-cols-4 gap-3">
                    <div className="h-8 rounded bg-[#f1f3f5]" />
                    <div className="h-8 rounded bg-[#f1f3f5]" />
                    <div className="h-8 rounded bg-[#f1f3f5]" />
                    <div className="h-8 rounded bg-[#f1f3f5]" />
                  </div>
                </div>
              ))}
            </div>
          ) : !matchResult ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-xl border border-[#e2e6ea] bg-white p-8 text-center">
              <GitMerge className="h-8 w-8 text-[#0f4c5c]" />
              <h3 className="mt-3 font-display text-lg font-semibold text-[#111827]">
                Ready to Optimize Multi-Partner Matches
              </h3>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[#667085]">
                Select a project and gap scope on the left, adjust the four-dimensional scoring weights or
                exclude partners, and run matching to find eligible partner combinations that fit real capacity.
              </p>
              <button
                type="button"
                onClick={() => handleRunMatch()}
                className="mt-5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0a3642]"
              >
                Evaluate {activeProject?.country || 'Selected'} Project
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary Banner */}
              {(() => {
                const s = matchResult.projectSummary;
                const statusMeta = FULFILMENT_STATUS_META[s.status];
                return (
                  <div className={`rounded-xl border px-5 py-4 ${statusMeta.bannerClass}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`font-semibold ${statusMeta.textClass}`}>
                            {statusMeta.label}
                          </span>
                          <span className="text-[#98a2b3]" aria-hidden="true">·</span>
                          <span className="font-medium text-[#344054]">
                            {matchResult.projectTitle}
                          </span>
                          {matchResult.aiEnhanced ? (
                            <>
                              <span className="text-[#98a2b3]" aria-hidden="true">·</span>
                              <span className="text-[#0f4c5c]">AI narrative added</span>
                            </>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#344054]">
                          {matchResult.algorithmSummary}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`font-display text-2xl font-semibold tabular-nums ${statusMeta.textClass}`}>
                          {s.fulfilmentPct}%
                        </div>
                        <div className="text-[11px] text-[#667085]">Target Fulfilment</div>
                      </div>
                    </div>

                    {/* 4-KPI Strip */}
                    <div className="mt-4 grid grid-cols-2 gap-3 border-t border-black/10 pt-3 sm:grid-cols-4">
                      <div>
                        <div className="text-[11px] text-[#667085]">Covered Value</div>
                        <div className="font-mono text-sm font-semibold tabular-nums text-[#111827]">
                          {formatUsd(s.totalCoveredUsd)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#667085]">Remaining Shortage</div>
                        <div
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            s.totalShortageUsd > 0 ? 'text-[#b45309]' : 'text-[#15803d]'
                          }`}
                        >
                          {s.totalShortageUsd > 0 ? formatUsd(s.totalShortageUsd) : '$0'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#667085]">Coalition Partners</div>
                        <div className="font-mono text-sm font-semibold tabular-nums text-[#111827]">
                          {s.uniquePartnerCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#667085]">Gaps Covered</div>
                        <div className="font-mono text-sm font-semibold tabular-nums text-[#111827]">
                          {s.gapsFullyCoveredCount}/{s.gapsEvaluatedCount}
                          {s.gapsPartiallyCoveredCount > 0 ? ` (${s.gapsPartiallyCoveredCount} partial)` : ''}
                        </div>
                      </div>
                    </div>

                    {matchResult.warnings.length > 0 ? (
                      <div className="mt-3 space-y-1 border-t border-black/10 pt-3">
                        {matchResult.warnings.map((w, i) => (
                          <div key={i} className="flex items-start gap-2 text-xs text-[#92400e]">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              {/* 3-Tab Segmented Switch */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg border border-[#e2e6ea] bg-[#f1f3f5] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('coalition')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      activeTab === 'coalition'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#667085] hover:text-[#111827]'
                    }`}
                  >
                    Recommended Coalition ({matchResult.gapPlans.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('individual')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      activeTab === 'individual'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#667085] hover:text-[#111827]'
                    }`}
                  >
                    Individual Rankings ({matchResult.recommendations.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('excluded')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      activeTab === 'excluded'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#667085] hover:text-[#111827]'
                    }`}
                  >
                    Filtered Out ({matchResult.excludedCandidates.length})
                  </button>
                </div>

                {activeTab === 'coalition' && activeCoalitionRows.length > 0 ? (
                  <div className="text-xs text-[#667085]">
                    Normalized weights:{' '}
                    <span className="font-mono text-[#111827]">
                      S {normalizedDisplayWeights.skills}% · L {normalizedDisplayWeights.location}% · T{' '}
                      {normalizedDisplayWeights.trackRecord}% · C {normalizedDisplayWeights.capacity}%
                    </span>
                  </div>
                ) : null}
              </div>

              {/* TAB 1: RECOMMENDED COALITION */}
              {activeTab === 'coalition' ? (
                <div className="space-y-4">
                  {/* Selection Action Bar */}
                  {selectedCoalitionRows.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0f4c5c]/30 bg-white px-5 py-3.5">
                      <div className="text-xs text-[#344054]">
                        <span className="font-semibold text-[#111827]">
                          {selectedCoalitionRows.length} partner contribution
                          {selectedCoalitionRows.length === 1 ? '' : 's'} selected
                        </span>{' '}
                        <span className="text-[#98a2b3]" aria-hidden="true">·</span>{' '}
                        <span className="font-mono tabular-nums text-[#0f4c5c]">
                          {formatUsd(selectedTotals.usd)}
                        </span>
                        {selectedTotals.hours > 0 ? (
                          <span className="font-mono tabular-nums text-[#667085]">
                            {' '}· {selectedTotals.hours} hrs
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={batchBusyMode !== null}
                          onClick={() => handleBatchAction('save_matches')}
                          className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#f7f8f9] disabled:opacity-50 whitespace-nowrap"
                        >
                          {batchBusyMode === 'save_matches' ? 'Saving...' : 'Save Selected Matches'}
                        </button>
                        <button
                          type="button"
                          disabled={batchBusyMode !== null}
                          onClick={() => handleBatchAction('allocate_matches')}
                          className="rounded-lg border border-[#0f4c5c] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f4c5c] hover:bg-[#f4f9fa] disabled:opacity-50 whitespace-nowrap"
                        >
                          {batchBusyMode === 'allocate_matches' ? 'Allocating...' : 'Allocate Selected'}
                        </button>
                        <button
                          type="button"
                          disabled={batchBusyMode !== null}
                          onClick={() => handleBatchAction('validate_for_collaboration')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap"
                        >
                          <Handshake className="h-3.5 w-3.5" />
                          {batchBusyMode === 'validate_for_collaboration'
                            ? 'Validating...'
                            : 'Send Selected to Collaboration Hub'}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {matchResult.gapPlans.length === 0 ? (
                    <div className="rounded-xl border border-[#e2e6ea] bg-white p-8 text-center text-sm text-[#667085]">
                      All gaps on this project are already fulfilled or none match the selected scope.
                    </div>
                  ) : (
                    matchResult.gapPlans.map((plan) => {
                      const activeCombo = getActiveCombo(plan);
                      const statusKey = activeCombo?.status ?? plan.status;
                      const meta = FULFILMENT_STATUS_META[statusKey];
                      const showAlts = Boolean(expandedAlternatives[plan.gapId]);
                      const allCombos = [
                        ...(plan.primaryCombination ? [plan.primaryCombination] : []),
                        ...plan.alternatives,
                      ];

                      return (
                        <article
                          key={plan.gapId}
                          className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white"
                        >
                          {/* Gap Header */}
                          <div className="border-b border-[#eef1f4] bg-[#fafbfc] px-6 py-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <div className="text-xs text-[#667085]">
                                  <span>{GAP_TYPE_LABELS[plan.gapType]}</span>
                                  <span className="mx-1.5 text-[#cbd2d9]" aria-hidden="true">·</span>
                                  <span className="capitalize">{plan.gapSeverity} priority</span>
                                  <span className="mx-1.5 text-[#cbd2d9]" aria-hidden="true">·</span>
                                  <span>{plan.eligibleCandidateCount} eligible</span>
                                </div>
                                <h3 className="mt-0.5 font-display text-base font-semibold text-[#111827]">
                                  {plan.gapTitle}
                                </h3>
                              </div>
                              <div className="text-right">
                                <div className={`text-xs font-semibold ${meta.textClass}`}>
                                  {meta.label} · {activeCombo?.fulfilmentPct ?? 0}%
                                </div>
                                <div className="mt-0.5 font-mono text-xs tabular-nums text-[#475467]">
                                  {activeCombo
                                    ? `${formatUsd(activeCombo.coveredUsd)} / ${formatUsd(plan.requiredUsd)}`
                                    : `$0 / ${formatUsd(plan.requiredUsd)}`}
                                  {plan.unit !== 'USD' && plan.requiredQty > 0 ? (
                                    <span className="text-[#667085]">
                                      {' '}({activeCombo?.coveredQty ?? 0}/{plan.requiredQty} {plan.unit})
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#e6eaee]">
                              <div
                                className={`h-full rounded-full transition-all ${meta.barClass}`}
                                style={{ width: `${Math.min(100, activeCombo?.fulfilmentPct ?? 0)}%` }}
                              />
                            </div>

                            {(activeCombo?.shortageUsd ?? plan.remainingShortageUsd) > 0 ? (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[#b45309]">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  Remaining shortage:{' '}
                                  <strong className="font-mono tabular-nums">
                                    {formatUsd(activeCombo?.shortageUsd ?? plan.remainingShortageUsd)}
                                  </strong>
                                  {plan.unit !== 'USD' &&
                                  (activeCombo?.shortageQty ?? plan.remainingShortageQty) > 0 ? (
                                    <>
                                      {' '}({activeCombo?.shortageQty ?? plan.remainingShortageQty} {plan.unit})
                                    </>
                                  ) : null}
                                  . Max achievable with current live capacity is{' '}
                                  {plan.maxAchievableFulfilmentPct}%.
                                </span>
                              </div>
                            ) : null}
                          </div>

                          {/* Allocations */}
                          {!activeCombo || activeCombo.allocations.length === 0 ? (
                            <div className="px-6 py-6 text-sm text-[#667085]">
                              No eligible partners have available real capacity to fulfil this gap right now.
                              Check the <strong>Filtered Out</strong> tab for exact eligibility reasons or exclude fewer partners.
                            </div>
                          ) : (
                            <div className="divide-y divide-[#eef1f4]">
                              {activeCombo.allocations.map((alloc) => {
                                const key = allocKey(alloc.gapId, alloc.partnerId);
                                const checked = Boolean(selectedKeys[key]);
                                const eff = getEffectiveAllocation(alloc, allocationEdits);
                                const partner = partnerMap.get(alloc.partnerId);
                                const maxCap =
                                  alloc.gapType === 'funding'
                                    ? alloc.maxAvailableUsd
                                    : alloc.gapType === 'expertise'
                                    ? alloc.maxAvailableHours
                                    : alloc.maxAvailableQuantity;
                                const editedPrimaryVal =
                                  alloc.gapType === 'funding'
                                    ? eff.amountUsd
                                    : alloc.gapType === 'expertise'
                                    ? eff.hours
                                    : eff.quantity;

                                return (
                                  <div
                                    key={key}
                                    className={`px-6 py-4 transition-colors ${
                                      checked ? 'bg-white' : 'bg-[#fafbfc]/70 opacity-75'
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-start justify-between gap-4">
                                      <div className="flex min-w-0 flex-1 items-start gap-3">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(e) =>
                                            setSelectedKeys((prev) => ({
                                              ...prev,
                                              [key]: e.target.checked,
                                            }))
                                          }
                                          aria-label={`Select ${alloc.partnerName} for ${plan.gapTitle}`}
                                          className="mt-1.5 h-4 w-4 shrink-0 accent-[#0f4c5c]"
                                        />
                                        <PartnerAvatar
                                          src={partner?.avatarUrl}
                                          name={alloc.partnerName}
                                          role={alloc.partnerRole}
                                          sizeClass="h-10 w-10"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <div className="text-xs text-[#667085]">
                                            {ROLE_LABELS[alloc.partnerRole] || alloc.partnerRole} ·{' '}
                                            {alloc.region} · {alloc.responseTimeDays}d response
                                          </div>
                                          <h4 className="font-display text-sm font-semibold text-[#111827]">
                                            {alloc.partnerName}
                                          </h4>
                                          <p className="text-xs text-[#475467]">{alloc.organization}</p>
                                        </div>
                                      </div>

                                      <div className="flex items-start gap-5 shrink-0">
                                        {/* Editable Contribution Input */}
                                        <label className="block text-right">
                                          <span className="text-[11px] font-medium text-[#667085]">
                                            Proposed ({alloc.unit})
                                          </span>
                                          <div className="mt-1 flex items-center gap-1.5">
                                            <input
                                              type="number"
                                              min={0}
                                              max={maxCap}
                                              step={alloc.gapType === 'funding' ? 500 : 1}
                                              value={editedPrimaryVal}
                                              onChange={(e) =>
                                                handleUpdateAllocationValue(alloc, e.target.value)
                                              }
                                              className="w-28 rounded-md border border-[#cbd2d9] bg-white px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                                            />
                                          </div>
                                          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#667085]">
                                            Max live: {formatQty(maxCap, alloc.unit)}
                                          </div>
                                        </label>

                                        <div className="text-right">
                                          <div className="font-display text-2xl font-semibold tabular-nums text-[#0f4c5c]">
                                            {alloc.compositeScore}
                                          </div>
                                          <div className="text-[10px] text-[#667085]">Fit / 100</div>
                                        </div>
                                      </div>
                                    </div>

                                    {/* 4-Factor Bars */}
                                    <div className="mt-3 grid grid-cols-2 gap-3 pl-7 sm:grid-cols-4">
                                      {[
                                        { label: 'Skills', score: alloc.skillsScore, w: normalizedDisplayWeights.skills },
                                        { label: 'Location', score: alloc.locationScore, w: normalizedDisplayWeights.location },
                                        { label: 'Track Record', score: alloc.trackRecordScore, w: normalizedDisplayWeights.trackRecord },
                                        { label: 'Capacity', score: alloc.capacityScore, w: normalizedDisplayWeights.capacity },
                                      ].map((m) => (
                                        <div key={m.label}>
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="text-[#667085]">{m.label} ({m.w}%)</span>
                                            <span className="font-mono font-semibold tabular-nums text-[#111827]">
                                              {m.score}
                                            </span>
                                          </div>
                                          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#edf0f3]">
                                            <div
                                              className="h-full rounded-full bg-[#0f4c5c]"
                                              style={{ width: `${m.score}%` }}
                                            />
                                          </div>
                                        </div>
                                      ))}
                                    </div>

                                    {/* Explainability Details */}
                                    <div className="mt-3 space-y-1.5 pl-7 text-xs text-[#475467]">
                                      <p>
                                        <span className="font-semibold text-[#111827]">Why selected:</span>{' '}
                                        {alloc.reasons.join(' · ')}
                                      </p>
                                      {alloc.pastEvidence ? (
                                        <p>
                                          <span className="font-semibold text-[#111827]">Past evidence:</span>{' '}
                                          {alloc.pastEvidence}
                                        </p>
                                      ) : null}
                                      {alloc.limitations.length > 0 ? (
                                        <p className="text-[#b45309]">
                                          <strong>Risks / limits:</strong> {alloc.limitations.join(' · ')}
                                        </p>
                                      ) : null}
                                      {alloc.concurrentCommitmentsCount > 0 ? (
                                        <p className="text-[#92400e]">
                                          <strong>Concurrent commitment:</strong> Partner currently holds{' '}
                                          {alloc.concurrentCommitmentsCount} active reserved collaboration
                                          {alloc.concurrentCommitmentsCount === 1 ? '' : 's'}; capacity shown above is already reduced.
                                        </p>
                                      ) : null}
                                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                        <div className="flex flex-wrap items-center gap-3">
                                          {alloc.listingId && alloc.listingTitle && onOpenMarketplaceListing ? (
                                            <button
                                              type="button"
                                              onClick={() => onOpenMarketplaceListing(alloc.listingId!)}
                                              className="font-semibold text-[#0f4c5c] hover:underline"
                                            >
                                              View offer: {alloc.listingTitle}
                                            </button>
                                          ) : null}
                                          <button
                                            type="button"
                                            onClick={() => handleCopyOutreach(key, alloc.outreachDraft)}
                                            className="inline-flex items-center gap-1 font-medium text-[#667085] hover:text-[#111827]"
                                          >
                                            {copiedId === key ? (
                                              <>
                                                <Check className="h-3 w-3 text-[#15803d]" /> Copied outreach
                                              </>
                                            ) : (
                                              <>
                                                <Copy className="h-3 w-3" /> Copy outreach draft
                                              </>
                                            )}
                                          </button>
                                        </div>
                                        <span className="font-mono text-[11px] text-[#667085]">
                                          Delivery complexity: {alloc.deliveryComplexityScore}/100
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Alternative Combinations Comparison */}
                          {plan.alternatives.length > 0 ? (
                            <div className="border-t border-[#eef1f4] bg-[#fafbfc] px-6 py-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAlternatives((prev) => ({
                                    ...prev,
                                    [plan.gapId]: !prev[plan.gapId],
                                  }))
                                }
                                className="flex items-center gap-1.5 text-xs font-semibold text-[#0f4c5c] hover:underline"
                              >
                                <Users className="h-3.5 w-3.5" />
                                {showAlts ? 'Hide' : 'Compare'} Alternative Combinations ({plan.alternatives.length})
                                {showAlts ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>

                              {showAlts ? (
                                <div className="mt-3 overflow-x-auto rounded-lg border border-[#e2e6ea] bg-white">
                                  <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                                    <thead>
                                      <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] text-[#667085]">
                                        <th className="px-3 py-2 font-medium">Combination</th>
                                        <th className="px-3 py-2 font-medium">Partners</th>
                                        <th className="px-3 py-2 text-right font-medium">Fulfilment</th>
                                        <th className="px-3 py-2 text-right font-medium">Shortage</th>
                                        <th className="px-3 py-2 text-right font-medium">Score</th>
                                        <th className="px-3 py-2 text-right font-medium">Complexity</th>
                                        <th className="px-3 py-2 text-right font-medium">Select</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#eef1f4]">
                                      {allCombos.map((combo, idx) => {
                                        const isCurrent = activeCombo?.id === combo.id;
                                        return (
                                          <tr
                                            key={combo.id}
                                            className={isCurrent ? 'bg-[#f4f9fa]' : 'hover:bg-[#fafbfc]'}
                                          >
                                            <td className="px-3 py-2.5">
                                              <div className="font-semibold text-[#111827]">
                                                {idx === 0 ? 'Primary' : `Alt #${idx}`}
                                              </div>
                                              <div className="text-[11px] text-[#667085]">
                                                {combo.tradeoffNote}
                                              </div>
                                            </td>
                                            <td className="px-3 py-2.5 text-[#344054]">
                                              {combo.allocations.map((a) => a.partnerName).join(', ')}
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#111827]">
                                              {combo.fulfilmentPct}%
                                            </td>
                                            <td
                                              className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                                                combo.shortageUsd > 0 ? 'text-[#b45309]' : 'text-[#15803d]'
                                              }`}
                                            >
                                              {combo.shortageUsd > 0 ? formatUsd(combo.shortageUsd) : '$0'}
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#0f4c5c]">
                                              {combo.weightedScore}
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#667085]">
                                              {combo.deliveryComplexityScore}
                                            </td>
                                            <td className="px-3 py-2.5 text-right">
                                              {isCurrent ? (
                                                <span className="font-semibold text-[#0f4c5c]">Active</span>
                                              ) : (
                                                <button
                                                  type="button"
                                                  onClick={() => handleChooseCombination(plan, combo)}
                                                  className="rounded border border-[#0f4c5c] px-2.5 py-1 text-[11px] font-semibold text-[#0f4c5c] hover:bg-[#e6f0f2] whitespace-nowrap"
                                                >
                                                  Use This Combination
                                                </button>
                                              )}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              ) : null}
                            </div>
                          ) : null}

                          {/* Compatible Marketplace Resources when Shortage Exists */}
                          {(activeCombo?.shortageUsd ?? plan.remainingShortageUsd) > 0 &&
                          plan.compatibleListings.length > 0 ? (
                            <div className="border-t border-[#eef1f4] bg-[#fffbeb]/50 px-6 py-3">
                              <div className="text-xs font-semibold text-[#92400e]">
                                Compatible Marketplace Resources
                              </div>
                              <div className="mt-1.5 space-y-1">
                                {plan.compatibleListings.map((res) => (
                                  <div
                                    key={res.listingId}
                                    className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475467]"
                                  >
                                    <span>
                                      <span className="font-medium text-[#111827]">{res.title}</span>{' '}
                                      — {res.partnerName} ·{' '}
                                      <span className="font-mono tabular-nums">
                                        {res.categoryId === 'funding'
                                          ? formatUsd(res.remainingCapacity)
                                          : `${res.remainingCapacity.toLocaleString()} ${res.unit}`}{' '}
                                        available
                                      </span>
                                    </span>
                                    {onOpenMarketplaceListing ? (
                                      <button
                                        type="button"
                                        onClick={() => onOpenMarketplaceListing(res.listingId)}
                                        className="font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
                                      >
                                        Open listing
                                      </button>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </article>
                      );
                    })
                  )}
                </div>
              ) : null}

              {/* TAB 2: INDIVIDUAL RANKINGS */}
              {activeTab === 'individual' ? (
                <div className="space-y-4">
                  {matchResult.recommendations.length === 0 ? (
                    <div className="rounded-xl border border-[#e2e6ea] bg-white p-8 text-center text-sm text-[#667085]">
                      No eligible individual partners matched this project scope.
                    </div>
                  ) : (
                    matchResult.recommendations.map((rec, idx) => {
                      const partner = partnerMap.get(rec.partnerId);
                      const alreadySaved = state.matches.find(
                        (m) =>
                          m.projectId === activeProject?.id &&
                          m.partnerId === rec.partnerId &&
                          (!rec.targetGapId || m.gapId === rec.targetGapId)
                      );

                      return (
                        <article
                          key={`${rec.partnerId}-${rec.targetGapId || idx}`}
                          className="rounded-xl border border-[#e2e6ea] bg-white p-6"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="flex items-start gap-3.5">
                              <PartnerAvatar
                                src={partner?.avatarUrl}
                                name={rec.partnerName}
                                role={rec.partnerRole}
                                sizeClass="h-12 w-12"
                              />
                              <div>
                                <div className="text-xs text-[#667085]">
                                  Rank #{idx + 1} · {ROLE_LABELS[rec.partnerRole] || rec.partnerRole} · {rec.region}
                                </div>
                                <h3 className="mt-0.5 font-display text-lg font-semibold text-[#111827]">
                                  {rec.partnerName}
                                </h3>
                                <p className="text-xs text-[#475467]">
                                  {rec.organization} · Target:{' '}
                                  <span className="font-medium">{rec.targetGapTitle}</span>
                                </p>
                              </div>
                            </div>

                            <div className="text-right">
                              <div className="font-display text-3xl font-semibold tabular-nums text-[#0f4c5c]">
                                {rec.compositeScore}
                              </div>
                              <div className="text-[11px] text-[#667085]">Weighted Fit / 100</div>
                            </div>
                          </div>

                          {/* 4-Factor Breakdown */}
                          <div className="mt-5 grid grid-cols-2 gap-4 border-y border-[#eef1f4] py-4 sm:grid-cols-4">
                            {[
                              { label: 'Skills Fit', score: rec.skillsScore, weight: normalizedDisplayWeights.skills },
                              { label: 'Location', score: rec.locationScore, weight: normalizedDisplayWeights.location },
                              { label: 'Track Record', score: rec.trackRecordScore, weight: normalizedDisplayWeights.trackRecord },
                              { label: 'Capacity', score: rec.capacityScore, weight: normalizedDisplayWeights.capacity },
                            ].map((metric) => (
                              <div key={metric.label}>
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-[#667085]">{metric.label}</span>
                                  <span className="font-mono font-semibold tabular-nums text-[#111827]">
                                    {metric.score}
                                  </span>
                                </div>
                                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#edf0f3]">
                                  <div
                                    className="h-full rounded-full bg-[#0f4c5c]"
                                    style={{ width: `${metric.score}%` }}
                                  />
                                </div>
                                <div className="mt-1 text-[10px] text-[#667085]">Weight {metric.weight}%</div>
                              </div>
                            ))}
                          </div>

                          <div className="mt-4 space-y-2 text-sm text-[#344054]">
                            <p>
                              <span className="font-semibold text-[#111827]">Proposed Support:</span>{' '}
                              {rec.proposedSupport}{' '}
                              {rec.estimatedCoverageUsd > 0 ? (
                                <span className="font-mono text-xs tabular-nums text-[#0f4c5c]">
                                  ({formatUsd(rec.estimatedCoverageUsd)})
                                </span>
                              ) : null}
                            </p>
                            <p className="text-xs leading-relaxed text-[#475467]">
                              <strong className="text-[#111827]">Rationale:</strong> {rec.rationale}
                            </p>
                            <p className="text-xs leading-relaxed text-[#475467]">
                              <strong className="text-[#111827]">Past Contribution Evidence:</strong>{' '}
                              {rec.pastEvidence}
                            </p>
                            {rec.riskFlag && rec.riskFlag.toLowerCase() !== 'none' ? (
                              <p className="text-xs text-[#b45309]">
                                <strong>Consideration:</strong> {rec.riskFlag}
                              </p>
                            ) : null}
                            {(() => {
                              const offers = activeListingsByPartner.get(rec.partnerId) || [];
                              if (offers.length === 0) return null;
                              return (
                                <div className="mt-2 border-t border-[#eef1f4] pt-2.5 text-xs">
                                  <span className="font-semibold text-[#111827]">
                                    Active Marketplace Offers:
                                  </span>
                                  <div className="mt-1 space-y-1">
                                    {offers.slice(0, 2).map((offer) => {
                                      const av = availByListing.get(offer.id);
                                      return (
                                        <div
                                          key={offer.id}
                                          className="flex flex-wrap items-center justify-between gap-2 text-[#475467]"
                                        >
                                          <span>
                                            {offer.title}{' '}
                                            {av ? (
                                              <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                                                ({offer.categoryId === 'funding'
                                                  ? formatUsd(av.remainingCapacity)
                                                  : `${av.remainingCapacity.toLocaleString()} ${av.unit}`}{' '}
                                                available)
                                              </span>
                                            ) : null}
                                          </span>
                                          {onOpenMarketplaceListing ? (
                                            <button
                                              type="button"
                                              onClick={() => onOpenMarketplaceListing(offer.id)}
                                              className="font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
                                            >
                                              Open listing
                                            </button>
                                          ) : null}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#eef1f4] pt-4">
                            <button
                              type="button"
                              onClick={() => handleCopyOutreach(`${rec.partnerId}-${idx}`, rec.outreachDraft)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475467] hover:text-[#111827]"
                            >
                              {copiedId === `${rec.partnerId}-${idx}` ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#15803d]" /> Copied outreach note
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" /> Copy outreach draft
                                </>
                              )}
                            </button>

                            {alreadySaved ? (
                              <div className="flex flex-wrap items-center gap-2">
                                {onStartCollaborationFromMatch && activeProject ? (
                                  <button
                                    type="button"
                                    onClick={() => onStartCollaborationFromMatch(activeProject.id, rec)}
                                    className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#f7f8f9] whitespace-nowrap"
                                  >
                                    Add to Collaboration
                                  </button>
                                ) : null}
                                <span className="text-xs font-semibold capitalize text-[#15803d]">
                                  Connected · {alreadySaved.status}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                {onStartCollaborationFromMatch && activeProject ? (
                                  <button
                                    type="button"
                                    onClick={() => onStartCollaborationFromMatch(activeProject.id, rec)}
                                    className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#f7f8f9] whitespace-nowrap"
                                  >
                                    Add to Collaboration
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={actionBusyKey !== null}
                                  onClick={() => handleConnectPartner(rec, 'approved')}
                                  className="rounded-lg border border-[#0f4c5c] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f4c5c] hover:bg-[#f4f9fa] disabled:opacity-50 whitespace-nowrap"
                                >
                                  Approve Connection
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusyKey !== null}
                                  onClick={() => handleConnectPartner(rec, 'allocated')}
                                  className="rounded-lg bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap"
                                >
                                  Allocate Now
                                </button>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              ) : null}

              {/* TAB 3: FILTERED OUT */}
              {activeTab === 'excluded' ? (
                <div className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
                  <div className="border-b border-[#e2e6ea] bg-[#fafbfc] px-6 py-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
                      <ShieldAlert className="h-4 w-4 text-[#b45309]" />
                      Eligibility-Filtered Candidates ({matchResult.excludedCandidates.length})
                    </div>
                    <p className="mt-0.5 text-xs text-[#667085]">
                      Partners disqualified before scoring due to category mismatch, missing specialization, geographic/SDG restrictions, zero live capacity, deadline conflicts, or manual exclusion.
                    </p>
                  </div>
                  {matchResult.excludedCandidates.length === 0 ? (
                    <div className="px-6 py-8 text-center text-xs text-[#667085]">
                      No partners were filtered out for this scope.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#e2e6ea] bg-white text-[#667085]">
                            <th className="px-6 py-3 font-medium">Partner</th>
                            <th className="px-4 py-3 font-medium">Role &amp; Region</th>
                            <th className="px-4 py-3 font-medium">Target Gap</th>
                            <th className="px-6 py-3 font-medium">Disqualification Reasons</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#eef1f4]">
                          {matchResult.excludedCandidates.map((ex, i) => (
                            <tr key={`${ex.partnerId}-${ex.gapId || i}`} className="hover:bg-[#fafbfc]">
                              <td className="px-6 py-3">
                                <div className="font-medium text-[#111827]">{ex.partnerName}</div>
                                <div className="text-[11px] text-[#667085]">{ex.organization}</div>
                              </td>
                              <td className="px-4 py-3 text-[#475467]">
                                <div>{ROLE_LABELS[ex.partnerRole] || ex.partnerRole}</div>
                                <div className="text-[11px] text-[#667085]">{ex.region}</div>
                              </td>
                              <td className="px-4 py-3 text-[#344054]">{ex.gapTitle}</td>
                              <td className="px-6 py-3 text-[#b45309]">
                                {ex.reasons.join(' · ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>

      {/* Saved Match Pipeline Table */}
      <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Collaboration Match Pipeline
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Track every recommended and approved NGO–partner connection.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[#f1f3f5] p-1">
            {(['all', 'proposed', 'approved', 'allocated', 'declined'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setPipelineFilter(st)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize whitespace-nowrap ${
                  pipelineFilter === st
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#667085] hover:text-[#111827]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] text-xs font-medium text-[#667085]">
                <th className="px-6 py-3">Partner</th>
                <th className="px-4 py-3">Project / Gap</th>
                <th className="px-4 py-3 text-right">Fit Score</th>
                <th className="px-4 py-3 text-right">Est. Value</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef1f4]">
              {filteredPipeline.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-xs text-[#667085]">
                    No match records in this stage yet.
                  </td>
                </tr>
              ) : (
                filteredPipeline.map((m) => (
                  <tr key={m.id} className="hover:bg-[#fafbfc]">
                    <td className="px-6 py-3">
                      <div className="font-medium text-[#111827]">{m.partnerName}</div>
                      <div className="text-xs text-[#667085]">{ROLE_LABELS[m.partnerRole]}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium text-[#111827]">{m.projectTitle}</div>
                      <div className="text-xs text-[#667085]">{m.gapTitle}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#0f4c5c]">
                      {m.compositeScore}/100
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#111827]">
                      {m.estimatedCoverageUsd > 0 ? formatUsd(m.estimatedCoverageUsd) : 'Pro-bono'}
                    </td>
                    <td className={`px-4 py-3 text-xs capitalize ${MATCH_STATUS_STYLE[m.status]}`}>
                      {m.status}
                    </td>
                    <td className="px-6 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {m.status === 'proposed' ? (
                          <button
                            type="button"
                            onClick={() => handlePipelineStatus(m.id, 'approved')}
                            className="text-xs font-semibold text-[#0f4c5c] hover:underline"
                          >
                            Approve
                          </button>
                        ) : null}
                        {m.status === 'approved' ? (
                          <button
                            type="button"
                            onClick={() => handlePipelineStatus(m.id, 'allocated')}
                            className="text-xs font-semibold text-[#15803d] hover:underline"
                          >
                            Mark Allocated
                          </button>
                        ) : null}
                        {m.status === 'proposed' || m.status === 'approved' ? (
                          <button
                            type="button"
                            onClick={() => handlePipelineStatus(m.id, 'declined')}
                            className="text-xs font-medium text-[#667085] hover:text-[#b91c1c]"
                          >
                            Decline
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
