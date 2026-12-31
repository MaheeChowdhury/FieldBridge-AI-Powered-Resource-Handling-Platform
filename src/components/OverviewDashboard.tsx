import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, FileText, RefreshCw } from 'lucide-react';
import { formatNumber, formatRelativeDate, formatUsd, GAP_TYPE_LABELS, SDG_BY_ID } from '../sdgCatalog';
import type { AppState, NavSection, PerspectiveRole } from '../types';
import { ProjectImage } from './ProjectImage';

interface OverviewDashboardProps {
  state: AppState;
  perspective: PerspectiveRole;
  onNavigate: (section: NavSection, context?: { projectId?: string; gapId?: string; sdgId?: number }) => void;
  onGenerateBrief: () => Promise<void>;
  briefLoading: boolean;
  briefError: string;
}

const STATUS_LABELS: Record<string, { text: string; tone: string }> = {
  at_risk: { text: 'At Risk', tone: 'text-[#b91c1c]' },
  active: { text: 'Active', tone: 'text-[#0f4c5c]' },
  on_track: { text: 'On Track', tone: 'text-[#15803d]' },
  completed: { text: 'Completed', tone: 'text-[#15803d]' },
};

export function OverviewDashboard({
  state,
  perspective,
  onNavigate,
  onGenerateBrief,
  briefLoading,
  briefError,
}: OverviewDashboardProps) {
  const [chartMetric, setChartMetric] = useState<'coverage' | 'allocation'>('coverage');

  const analytics = useMemo(() => {
    const totalBudget = state.projects.reduce((s, p) => s + p.budgetUsd, 0);
    const totalFunded = state.projects.reduce((s, p) => s + p.fundedUsd, 0);
    const fundingCoveragePct = totalBudget > 0 ? Math.round((totalFunded / totalBudget) * 100) : 0;

    const allGaps = state.projects.flatMap((p) => p.gaps);
    const openGaps = allGaps.filter((g) => g.status !== 'fulfilled');
    const criticalGaps = openGaps.filter((g) => g.severity === 'critical');
    const gapRemainingUsd = openGaps.reduce((s, g) => s + Math.max(0, g.estimatedValueUsd - g.fulfilledValueUsd), 0);

    const availableUsd = state.partners.reduce((s, p) => s + p.availableUsd, 0);
    const availableHours = state.partners.reduce((s, p) => s + p.availableHours, 0);

    const totalBeneficiaries = state.projects.reduce((s, p) => s + p.beneficiariesReached, 0);
    const targetBeneficiaries = state.projects.reduce((s, p) => s + p.beneficiariesTarget, 0);

    const gapByType = (['funding', 'equipment', 'expertise', 'logistics'] as const).map((t) => {
      const items = allGaps.filter((g) => g.type === t);
      return {
        category: GAP_TYPE_LABELS[t],
        openK: Math.round(
          items.reduce((s, g) => s + Math.max(0, g.estimatedValueUsd - g.fulfilledValueUsd), 0) / 1000
        ),
        fulfilledK: Math.round(items.reduce((s, g) => s + g.fulfilledValueUsd, 0) / 1000),
      };
    });

    const sdgMap = new Map<number, { sdgId: number; label: string; color: string; fundedK: number; gapK: number; count: number }>();
    for (const proj of state.projects) {
      const shareFunded = proj.fundedUsd / Math.max(1, proj.sdgGoals.length);
      const shareGap = Math.max(0, proj.budgetUsd - proj.fundedUsd) / Math.max(1, proj.sdgGoals.length);
      for (const sdgId of proj.sdgGoals) {
        const meta = SDG_BY_ID[sdgId];
        if (!meta) continue;
        const curr = sdgMap.get(sdgId) || {
          sdgId,
          label: `SDG ${sdgId}`,
          color: meta.color,
          fundedK: 0,
          gapK: 0,
          count: 0,
        };
        curr.fundedK += Math.round(shareFunded / 1000);
        curr.gapK += Math.round(shareGap / 1000);
        curr.count += 1;
        sdgMap.set(sdgId, curr);
      }
    }

    const sdgData = Array.from(sdgMap.values())
      .sort((a, b) => b.fundedK + b.gapK - (a.fundedK + a.gapK))
      .slice(0, 7);

    const committedUsd = state.allocations.reduce((s, b) => s + b.totalAllocatedUsd, 0);
    const committedHours = state.allocations.reduce((s, b) => s + b.totalAllocatedHours, 0);

    const verifs = state.verifications || [];
    const verifiedUsd = verifs.reduce((s, v) => s + v.verifiedAmountUsd, 0);
    const committedVerifUsd = verifs.reduce((s, v) => s + v.committedAmountUsd, 0);
    const verifiedBenItems = verifs.filter(
      (v) =>
        (v.status === 'verified' || v.status === 'partially_verified') &&
        typeof v.beneficiariesSupportedVerified === 'number' &&
        v.beneficiariesSupportedVerified > 0 &&
        v.evidence.length > 0
    );
    const verifiedBeneficiaries =
      verifiedBenItems.length > 0
        ? verifiedBenItems.reduce((s, v) => s + (v.beneficiariesSupportedVerified || 0), 0)
        : null;

    return {
      totalBudget,
      totalFunded,
      fundingCoveragePct,
      openGapCount: openGaps.length,
      criticalGapCount: criticalGaps.length,
      gapRemainingUsd,
      availableUsd,
      availableHours,
      totalBeneficiaries,
      targetBeneficiaries,
      gapByType,
      sdgData,
      committedUsd,
      committedHours,
      verifiedUsd,
      committedVerifUsd,
      verifiedBeneficiaries,
    };
  }, [state]);

  const spotlightProject =
    state.projects.find((p) => p.status === 'at_risk' && p.imageUrl) ||
    state.projects.find((p) => p.imageUrl) ||
    state.projects[0];

  const brief = state.lastBrief;

  return (
    <div className="space-y-6">
      {/* Top 2-column split: Featured Field Initiative + Executive Intelligence Brief */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <div className="relative overflow-hidden rounded-xl border border-[#e2e6ea] bg-white lg:col-span-7">
          {spotlightProject ? (
            <div className="relative h-full min-h-[260px]">
              <ProjectImage
                src={spotlightProject.imageUrl}
                alt={spotlightProject.title}
                title={spotlightProject.title}
                subtitle={`${spotlightProject.ngoName} · ${spotlightProject.country}`}
                className="h-full w-full lg:absolute lg:inset-0"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0b151a]/88 via-[#0b151a]/40 to-transparent" />
              <div className="relative flex h-full flex-col justify-end p-6 text-white lg:absolute lg:inset-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-white/80">
                  <span>Priority Field Operation</span>
                  <span aria-hidden="true">·</span>
                  <span>{spotlightProject.country}</span>
                  <span aria-hidden="true">·</span>
                  <span>SDG {spotlightProject.sdgGoals.join(', ')}</span>
                </div>
                <h1 className="headline-balance mt-2 max-w-xl font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {spotlightProject.title}
                </h1>
                <p className="mt-2 max-w-lg text-sm leading-relaxed text-white/85">
                  {formatUsd(spotlightProject.budgetUsd - spotlightProject.fundedUsd)} remaining to reach{' '}
                  {formatNumber(spotlightProject.beneficiariesTarget)} residents with clean solar infrastructure.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('matching', { projectId: spotlightProject.id })}
                    className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0f4c5c] transition-colors hover:bg-[#f1f5f9] whitespace-nowrap shrink-0"
                  >
                    Match Partners
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('projects', { projectId: spotlightProject.id })}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/35 bg-white/10 px-4 py-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    Inspect Resource Gaps
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <section className="flex flex-col justify-between rounded-xl border border-[#e2e6ea] bg-white p-6 lg:col-span-5">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#667085]">
                  Live Network Brief {perspective !== 'all' ? `· ${perspective.toUpperCase()} view` : ''}
                </p>
                <h2 className="mt-1 font-display text-lg font-semibold leading-snug text-[#111827]">
                  {brief ? brief.headline : 'Network Allocation Snapshot'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onGenerateBrief}
                disabled={briefLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-[#f7f8f9] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${briefLoading ? 'animate-spin' : ''}`} />
                {briefLoading ? 'Analyzing...' : brief ? 'Refresh Brief' : 'Generate Brief'}
              </button>
            </div>

            {briefError ? (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {briefError}
              </div>
            ) : null}

            {brief ? (
              <div className="mt-3 space-y-3">
                <p className="text-sm leading-relaxed text-[#475467]">{brief.summary}</p>
                {brief.verifiedOutcomes && brief.verifiedOutcomes.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 border-t border-[#e2e6ea] pt-3 text-[11px] sm:grid-cols-2">
                    <div>
                      <p className="font-semibold text-[#15803d]">Verified Outcomes</p>
                      <p className="mt-0.5 text-[#344054]">{brief.verifiedOutcomes[0]}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-[#0f4c5c]">Committed (Awaiting Verification)</p>
                      <p className="mt-0.5 text-[#344054]">
                        {brief.committedContributions?.[0] || 'None pending.'}
                      </p>
                    </div>
                  </div>
                ) : null}
                <div className="border-t border-[#e2e6ea] pt-3">
                  <p className="text-xs font-medium text-[#667085]">Recommended Next Steps</p>
                  <ul className="mt-2 space-y-2">
                    {brief.recommendedActions.slice(0, 2).map((act, idx) => (
                      <li key={idx} className="text-xs leading-relaxed text-[#344054]">
                        <span className="font-semibold text-[#111827]">
                          {idx + 1}. {act.priority === 'high' ? 'Priority:' : 'Action:'}
                        </span>{' '}
                        {act.action}
                      </li>
                    ))}
                  </ul>
                </div>
                {brief.verificationDataNotice ? (
                  <p className="text-[11px] text-[#b45309]">{brief.verificationDataNotice}</p>
                ) : null}
                <p className="text-[11px] text-[#667085]">
                  Generated {formatRelativeDate(brief.generatedAt)} · Bottlenecks: {brief.bottleneckSdgs.join(', ')}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-3 text-sm leading-relaxed text-[#475467]">
                <p>
                  Across {state.projects.length} active SDG initiatives,{' '}
                  <span className="font-semibold tabular-nums text-[#111827]">
                    {analytics.criticalGapCount} critical resource gaps
                  </span>{' '}
                  require immediate partner matching. To date,{' '}
                  <span className="font-semibold tabular-nums text-[#15803d]">
                    {formatUsd(analytics.verifiedUsd, true)}
                  </span>{' '}
                  is independently verified out of{' '}
                  <span className="font-semibold tabular-nums text-[#0f4c5c]">
                    {formatUsd(analytics.committedVerifUsd, true)}
                  </span>{' '}
                  committed.
                </p>
                <div className="border-t border-[#e2e6ea] pt-3 text-xs text-[#667085]">
                  Run <span className="font-medium text-[#111827]">Generate Brief</span> for an evidence-grounded synthesis separating planned, committed, completed, and verified outcomes.
                </div>
              </div>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-[#e2e6ea] pt-4">
            <button
              type="button"
              onClick={() => onNavigate('impact')}
              className="text-xs font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
            >
              Open Impact Intelligence
            </button>
            <button
              type="button"
              onClick={() => onNavigate('docs')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#667085] hover:text-[#111827] whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              Documentation
            </button>
          </div>
        </section>
      </div>

      {/* Full-width 4-column KPI strip */}
      <section
        aria-label="Key Network Metrics"
        className="grid grid-cols-2 divide-y divide-[#e2e6ea] rounded-xl border border-[#e2e6ea] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Portfolio Funding Coverage</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#111827]">
            {analytics.fundingCoveragePct}%
          </p>
          <p className="mt-1 text-xs tabular-nums text-[#475467]">
            {formatUsd(analytics.totalFunded, true)} of {formatUsd(analytics.totalBudget, true)} secured
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Open Resource Gaps</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#111827]">
            {analytics.openGapCount}
          </p>
          <p className="mt-1 text-xs tabular-nums text-[#b91c1c]">
            {analytics.criticalGapCount} critical · {formatUsd(analytics.gapRemainingUsd, true)} needed
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Unallocated Partner Pool</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#111827]">
            {formatUsd(analytics.availableUsd, true)}
          </p>
          <p className="mt-1 text-xs tabular-nums text-[#475467]">
            {analytics.availableHours} expert hrs across {state.partners.length} partners
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Beneficiaries Reached</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#111827]">
            {analytics.verifiedBeneficiaries !== null
              ? formatNumber(analytics.verifiedBeneficiaries)
              : formatNumber(analytics.totalBeneficiaries, true)}
          </p>
          <p className="mt-1 text-xs tabular-nums text-[#15803d]">
            {analytics.verifiedBeneficiaries !== null
              ? `Verified (${formatNumber(analytics.totalBeneficiaries, true)} reported)`
              : `${Math.round((analytics.totalBeneficiaries / Math.max(1, analytics.targetBeneficiaries)) * 100)}% of ${formatNumber(analytics.targetBeneficiaries, true)} target (reported)`}
          </p>
        </div>
      </section>

      {/* Primary Real-Time Analytics Charts */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#111827]">
                {chartMetric === 'coverage'
                  ? 'Funding Coverage & Gap Closure Progress'
                  : 'Cumulative Capital Allocated & Reach'}
              </h2>
              <p className="mt-0.5 text-xs text-[#667085]">
                Live monthly progression updated automatically on every committed match or allocation.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[#f1f3f5] p-1">
              <button
                type="button"
                onClick={() => setChartMetric('coverage')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  chartMetric === 'coverage'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#667085] hover:text-[#111827]'
                }`}
              >
                Coverage %
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('allocation')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  chartMetric === 'allocation'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#667085] hover:text-[#111827]'
                }`}
              >
                Allocated $k
              </button>
            </div>
          </div>

          <div className="mt-5 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMetric === 'coverage' ? (
                <AreaChart data={state.monthlySeries} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="fillCoverage" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0f4c5c" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#0f4c5c" stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id="fillClosure" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#15803d" stopOpacity={0.18} />
                      <stop offset="100%" stopColor="#15803d" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#667085' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#667085' }}
                    axisLine={false}
                    tickLine={false}
                    unit="%"
                    domain={[0, 100]}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e6ea',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="fundingCoveragePct"
                    name="Funding Coverage %"
                    stroke="#0f4c5c"
                    strokeWidth={2}
                    fill="url(#fillCoverage)"
                  />
                  <Area
                    type="monotone"
                    dataKey="gapClosurePct"
                    name="Gap Closure %"
                    stroke="#15803d"
                    strokeWidth={2}
                    fill="url(#fillClosure)"
                  />
                </AreaChart>
              ) : (
                <AreaChart data={state.monthlySeries} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="fillAlloc" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#1b88a8" stopOpacity={0.24} />
                      <stop offset="100%" stopColor="#1b88a8" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#667085' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#667085' }} axisLine={false} tickLine={false} unit="k" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e6ea',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="allocatedUsdK"
                    name="Cumulative Allocated ($k)"
                    stroke="#0f4c5c"
                    strokeWidth={2}
                    fill="url(#fillAlloc)"
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-[#667085]">
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-4 rounded-xs bg-[#0f4c5c]" aria-hidden="true" />
              {chartMetric === 'coverage' ? 'Funding Coverage' : 'Cumulative Allocation'}
            </span>
            {chartMetric === 'coverage' ? (
              <span className="inline-flex items-center gap-2">
                <span className="h-2 w-4 rounded-xs bg-[#15803d]" aria-hidden="true" />
                Resource Gap Closure
              </span>
            ) : (
              <span className="tabular-nums">
                Total committed batches: {formatUsd(analytics.committedUsd)} · {analytics.committedHours} hrs
              </span>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 xl:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#111827]">
                Resource Gap Exposure by Category
              </h2>
              <p className="mt-0.5 text-xs text-[#667085]">
                Remaining open value vs fulfilled value in USD thousands.
              </p>
            </div>
          </div>

          <div className="mt-5 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.gapByType} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                <XAxis dataKey="category" tick={{ fontSize: 12, fill: '#475467' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#667085' }} axisLine={false} tickLine={false} unit="k" />
                <Tooltip
                  formatter={(value: unknown) => [`$${value}k`, '']}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e6ea',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="fulfilledK" name="Fulfilled ($k)" stackId="a" fill="#15803d" radius={[0, 0, 4, 4]} />
                <Bar dataKey="openK" name="Remaining Gap ($k)" stackId="a" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-[#667085]">
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#15803d]" aria-hidden="true" />
              Fulfilled / Allocated
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#d97706]" aria-hidden="true" />
              Remaining Gap
            </span>
          </div>
        </section>
      </div>

      {/* SDG Alignment + Network Activity */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 xl:col-span-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#111827]">
                SDG Funding & Gap Alignment
              </h2>
              <p className="mt-0.5 text-xs text-[#667085]">
                Proportional budget distribution across active UN Sustainable Development Goals ($k).
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('allocation')}
              className="text-xs font-medium text-[#0f4c5c] hover:underline whitespace-nowrap shrink-0"
            >
              Optimize by SDG
            </button>
          </div>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.sdgData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#667085' }} axisLine={false} tickLine={false} unit="k" />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={56}
                  tick={{ fontSize: 12, fill: '#344054', fontWeight: 500 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [`$${value}k`, '']}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e6ea',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="fundedK" name="Funded ($k)" stackId="s" radius={[0, 0, 0, 0]}>
                  {analytics.sdgData.map((entry) => (
                    <Cell key={entry.sdgId} fill={entry.color} />
                  ))}
                </Bar>
                <Bar dataKey="gapK" name="Unfunded Gap ($k)" stackId="s" fill="#e2e6ea" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 xl:col-span-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#111827]">
                Recent Collaboration Activity
              </h2>
              <p className="mt-0.5 text-xs text-[#667085]">
                Latest gap alerts, partner matches, and allocation commits.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-[#667085]">
              {state.matches.length} matches logged
            </span>
          </div>

          <ul className="mt-4 divide-y divide-[#eef1f4]">
            {state.activity.slice(0, 6).map((evt) => (
              <li key={evt.id} className="flex items-start justify-between gap-4 py-3 first:pt-1 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm text-[#1f2937] leading-snug">{evt.message}</p>
                  <p className="mt-1 text-xs text-[#667085]">
                    {evt.actor} <span aria-hidden="true">·</span>{' '}
                    <span className="capitalize">{evt.category}</span>
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs tabular-nums text-[#667085]">
                  {formatRelativeDate(evt.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* High-density Project & Allocation Progress Table */}
      <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Ongoing Projects & Allocation Status
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Select any initiative to inspect resource gaps or run targeted smart matching.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="text-xs font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
          >
            View All Projects
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] text-xs font-medium text-[#667085]">
                <th className="px-6 py-3">Project</th>
                <th className="px-4 py-3">Region / SDGs</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3 text-right">Funding Gap</th>
                <th className="px-4 py-3 text-right">Open Gaps</th>
                <th className="px-6 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef1f4]">
              {state.projects.map((proj) => {
                const openCount = proj.gaps.filter((g) => g.status !== 'fulfilled').length;
                const statusMeta = STATUS_LABELS[proj.status] || STATUS_LABELS.active;
                return (
                  <tr key={proj.id} className="transition-colors hover:bg-[#fafbfc]">
                    <td className="px-6 py-3.5">
                      <button
                        type="button"
                        onClick={() => onNavigate('projects', { projectId: proj.id })}
                        className="text-left font-medium text-[#111827] hover:text-[#0f4c5c]"
                      >
                        {proj.title}
                      </button>
                      <div className="mt-0.5 text-xs text-[#667085]">
                        {proj.ngoName} <span aria-hidden="true">·</span>{' '}
                        <span className="font-mono">{proj.code}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#475467]">
                      <div>{proj.country}</div>
                      <div className="mt-0.5 text-[#667085]">SDG {proj.sdgGoals.join(', ')}</div>
                    </td>
                    <td className={`px-4 py-3.5 text-xs font-semibold ${statusMeta.tone}`}>
                      {statusMeta.text}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#e9edf1]">
                          <div
                            className="h-full rounded-full bg-[#0f4c5c]"
                            style={{ width: `${proj.progressPct}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[#344054]">
                          {proj.progressPct}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#111827]">
                      {formatUsd(Math.max(0, proj.budgetUsd - proj.fundedUsd))}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#475467]">
                      {openCount}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => onNavigate('matching', { projectId: proj.id })}
                        className="text-xs font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
                      >
                        Smart Match
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
