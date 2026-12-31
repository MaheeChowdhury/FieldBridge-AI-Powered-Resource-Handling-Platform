import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Check, RefreshCw } from 'lucide-react';
import { formatNumber, formatRelativeDate, formatUsd, GAP_TYPE_LABELS, SDG_BY_ID } from '../sdgCatalog';
import type { AllocationPlan, AppState } from '../types';

interface AutoAllocationViewProps {
  state: AppState;
  onRefreshState: (next: AppState) => void;
  onCreateCollaborationFromPlan?: (summary: string, items: AllocationPlan['items']) => void;
}

export function AutoAllocationView({
  state,
  onRefreshState,
  onCreateCollaborationFromPlan,
}: AutoAllocationViewProps) {
  const [focusSdg, setFocusSdg] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [commitSuccess, setCommitSuccess] = useState('');
  const [plan, setPlan] = useState<AllocationPlan | null>(null);

  const poolStats = useMemo(() => {
    const donorUsd = state.partners
      .filter((p) => p.role === 'donor')
      .reduce((s, p) => s + p.availableUsd, 0);
    const providerUsd = state.partners
      .filter((p) => p.role === 'provider')
      .reduce((s, p) => s + p.availableUsd, 0);
    const expertHours = state.partners.reduce((s, p) => s + p.availableHours, 0);
    const openGaps = state.projects.flatMap((p) => p.gaps).filter((g) => g.status !== 'fulfilled');
    const openValueUsd = openGaps.reduce(
      (s, g) => s + Math.max(0, g.estimatedValueUsd - g.fulfilledValueUsd),
      0
    );
    const activeSdgs = Array.from(new Set(state.projects.flatMap((p) => p.sdgGoals))).sort((a, b) => a - b);
    return { donorUsd, providerUsd, expertHours, openGapsCount: openGaps.length, openValueUsd, activeSdgs };
  }, [state]);

  const comparisonData = useMemo(() => {
    if (!plan) return [];
    const addedByProject = new Map<string, number>();
    for (const item of plan.items) {
      addedByProject.set(item.projectId, (addedByProject.get(item.projectId) || 0) + item.allocatedUsd);
    }
    return state.projects.map((p) => {
      const beforePct = Math.round((p.fundedUsd / Math.max(1, p.budgetUsd)) * 100);
      const afterPct = Math.min(
        100,
        Math.round(((p.fundedUsd + (addedByProject.get(p.id) || 0)) / Math.max(1, p.budgetUsd)) * 100)
      );
      return {
        name: p.country,
        beforePct,
        afterPct,
      };
    });
  }, [plan, state.projects]);

  const handleGenerate = async () => {
    setLoading(true);
    setError('');
    setCommitSuccess('');
    setPlan(null);
    try {
      const res = await fetch('/api/ai/auto-allocate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          focusSdg: focusSdg === 'all' ? null : Number(focusSdg),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Allocation optimizer failed.');
      }
      setPlan(data as AllocationPlan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate allocation plan.');
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = async () => {
    if (!plan || plan.items.length === 0) return;
    setCommitting(true);
    setError('');
    try {
      const res = await fetch('/api/allocations/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to commit allocation plan.');
      }
      if (data.state) {
        onRefreshState(data.state);
      }
      setCommitSuccess(
        `Committed ${data.batch.itemsCount} resource transfers (${formatUsd(data.batch.totalAllocatedUsd)} + ${data.batch.totalAllocatedHours} expert hours). Dashboard metrics updated.`
      );
      setPlan(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to commit allocation batch.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Available Resource Pool Strip */}
      <section className="grid grid-cols-2 divide-y divide-[#e2e6ea] rounded-xl border border-[#e2e6ea] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Unallocated Donor Capital</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-[#111827]">
            {formatUsd(poolStats.donorUsd, true)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Provider Equipment & Freight</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-[#111827]">
            {formatUsd(poolStats.providerUsd, true)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Expert Hours Available</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-[#111827]">
            {poolStats.expertHours} hrs
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Open Gap Demand</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-[#b91c1c]">
            {formatUsd(poolStats.openValueUsd, true)}
          </p>
          <p className="mt-0.5 text-xs text-[#667085]">{poolStats.openGapsCount} active resource gaps</p>
        </div>
      </section>

      {/* Optimizer Controls */}
      <section className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-[#e2e6ea] bg-white p-6">
        <div className="max-w-xl">
          <h2 className="font-display text-lg font-semibold text-[#111827]">
            Automated Multi-Project Resource Allocator
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-[#475467]">
            Matches scarce capital, equipment inventory, and technical specialist hours to the highest-impact
            resource gaps while strictly enforcing donor SDG mandates and partner capacity limits.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-xs font-medium text-[#344054]">Priority Focus</span>
            <select
              value={focusSdg}
              onChange={(e) => setFocusSdg(e.target.value)}
              className="mt-1 block rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            >
              <option value="all">All Active SDGs (Global Optimum)</option>
              {poolStats.activeSdgs.map((id) => (
                <option key={id} value={String(id)}>
                  SDG {id}: {SDG_BY_ID[id]?.shortName}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0f4c5c] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Optimizing Plan...' : 'Generate Allocation Plan'}
          </button>
        </div>
      </section>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {commitSuccess ? (
        <div className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-5 py-3.5 text-sm text-green-900">
          <Check className="h-4 w-4 shrink-0 text-[#15803d]" />
          <span>{commitSuccess}</span>
        </div>
      ) : null}

      {/* Generated Allocation Preview */}
      {plan ? (
        <div className="space-y-5">
          <section className="rounded-xl border border-[#0f4c5c]/40 bg-[#f4f9fa] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold text-[#0f4c5c]">
                  Draft Allocation Plan Ready for Review
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#1f2937]">{plan.strategySummary}</p>
                <p className="mt-2 text-xs text-[#475467]">
                  <strong>Fairness & Constraint Check:</strong> {plan.fairnessNotes}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onCreateCollaborationFromPlan && plan.items.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onCreateCollaborationFromPlan(plan.strategySummary, plan.items)}
                    className="rounded-lg border border-[#0f4c5c] bg-white px-4 py-2.5 text-sm font-semibold text-[#0f4c5c] hover:bg-[#e6f0f2] whitespace-nowrap"
                  >
                    Create Collaboration from Plan
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleCommit}
                  disabled={committing || plan.items.length === 0}
                  className="rounded-lg bg-[#0f4c5c] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap"
                >
                  {committing ? 'Committing...' : 'Commit Allocation Plan'}
                </button>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#d8e5e8] pt-4 sm:grid-cols-4">
              <div>
                <p className="text-[11px] text-[#475467]">Proposed Capital/Stock</p>
                <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#111827]">
                  {formatUsd(plan.totalAllocatedUsd)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#475467]">Expert Hours Committed</p>
                <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#111827]">
                  {plan.totalAllocatedHours} hrs
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#475467]">Resource Gaps Addressed</p>
                <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#111827]">
                  {plan.gapsAddressedCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#475467]">Est. Additional Reach</p>
                <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#15803d]">
                  +{formatNumber(plan.estimatedAdditionalBeneficiaries)}
                </p>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Before vs After Coverage Chart */}
            <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 xl:col-span-5">
              <h3 className="font-display text-base font-semibold text-[#111827]">
                Projected Coverage Shift
              </h3>
              <p className="mt-0.5 text-xs text-[#667085]">
                Before vs after funding percentage by country if committed.
              </p>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475467' }} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#667085' }}
                      axisLine={false}
                      tickLine={false}
                      domain={[0, 100]}
                      unit="%"
                    />
                    <Tooltip
                      formatter={(val: unknown) => [`${val}%`, '']}
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #e2e6ea',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="beforePct" name="Current %" fill="#cbd5e1" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="afterPct" name="Projected %" fill="#0f4c5c" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Proposed Transfers Table */}
            <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white xl:col-span-7">
              <div className="border-b border-[#e2e6ea] px-6 py-4">
                <h3 className="font-display text-base font-semibold text-[#111827]">
                  Proposed Resource Transfers
                </h3>
                <p className="mt-0.5 text-xs text-[#667085]">
                  Every transfer is bounded server-side to available partner capacity.
                </p>
              </div>
              <div className="divide-y divide-[#eef1f4]">
                {plan.items.map((item) => (
                  <div key={item.id} className="px-6 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-[#667085]">
                          {GAP_TYPE_LABELS[item.allocationType]} · {item.gapSeverity} · SDG{' '}
                          {item.sdgGoals.join(', ')}
                        </div>
                        <p className="mt-0.5 text-sm font-semibold text-[#111827]">
                          {item.partnerName} <span className="font-normal text-[#667085]">→</span>{' '}
                          {item.projectTitle}
                        </p>
                        <p className="mt-0.5 text-xs text-[#475467]">
                          Gap: <span className="font-medium">{item.gapTitle}</span> — {item.resourceSummary}
                        </p>
                        <p className="mt-1 text-xs text-[#667085]">{item.rationale}</p>
                      </div>
                      <div className="text-right font-mono text-xs tabular-nums shrink-0">
                        <div className="font-semibold text-[#0f4c5c]">
                          {item.allocatedUsd > 0 ? formatUsd(item.allocatedUsd) : `${item.allocatedHours} hrs`}
                        </div>
                        <div className="text-[11px] text-[#667085]">
                          Eff. {item.impactEfficiencyScore}/100
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : null}

      {/* Committed Allocation History Ledger */}
      <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
        <div className="border-b border-[#e2e6ea] px-6 py-4">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Committed Allocation Batches
          </h2>
          <p className="mt-0.5 text-xs text-[#667085]">
            Immutable record of previously executed resource allocations.
          </p>
        </div>

        <div className="divide-y divide-[#eef1f4]">
          {state.allocations.map((batch) => (
            <div key={batch.id} className="px-6 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-[#111827]">{batch.strategySummary}</p>
                <span className="font-mono text-xs tabular-nums text-[#667085]">
                  {formatRelativeDate(batch.committedAt)} · {batch.itemsCount} transfers
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-4 font-mono text-xs tabular-nums text-[#0f4c5c]">
                  <span>{formatUsd(batch.totalAllocatedUsd)} allocated</span>
                  <span>{batch.totalAllocatedHours} expert hours</span>
                </div>
                {onCreateCollaborationFromPlan && batch.items.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onCreateCollaborationFromPlan(batch.strategySummary, batch.items)}
                    className="text-xs font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
                  >
                    Create collaboration from batch
                  </button>
                ) : null}
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {batch.items.map((it) => (
                  <div key={it.id} className="rounded-lg bg-[#f7f8f9] px-3 py-2 text-xs">
                    <div className="font-medium text-[#111827] truncate">{it.partnerName}</div>
                    <div className="mt-0.5 text-[#667085] truncate">→ {it.projectTitle}</div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-[#344054]">
                      {it.allocatedUsd > 0 ? formatUsd(it.allocatedUsd) : `${it.allocatedHours} hrs`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
