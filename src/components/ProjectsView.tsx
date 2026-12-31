import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { formatNumber, formatUsd, GAP_TYPE_LABELS, SDG_BY_ID } from '../sdgCatalog';
import type {
  AppState,
  GapSeverity,
  GapStatus,
  GapType,
  Project,
  ResourceCategoryId,
  ResourceGap,
} from '../types';
import { ProjectImage } from './ProjectImage';

interface IdentifiedGapDraft {
  title: string;
  type: GapType;
  severity: GapSeverity;
  estimatedValueUsd: number;
  quantityLabel: string;
  requiredSkills: string[];
  sdgTarget: string;
  rationale: string;
}

interface ProjectsViewProps {
  state: AppState;
  initialProjectId?: string;
  onRefreshState: (next: AppState) => void;
  onOpenNewProject: () => void;
  onSendToMatching: (projectId: string, gapId?: string) => void;
  onFindInMarketplace?: (
    projectId: string,
    gapId: string,
    category: ResourceCategoryId,
    sdg?: number
  ) => void;
  onStartCollaboration?: (projectId: string, gapId?: string) => void;
  onOpenImpactReport?: (projectId: string) => void;
}

const SEVERITY_STYLE: Record<GapSeverity, string> = {
  critical: 'text-[#b91c1c] font-semibold',
  high: 'text-[#b45309] font-semibold',
  medium: 'text-[#475467] font-medium',
};

const GAP_STATUS_STYLE: Record<GapStatus, string> = {
  open: 'text-[#b91c1c]',
  matched: 'text-[#0f4c5c]',
  allocated: 'text-[#b45309]',
  fulfilled: 'text-[#15803d]',
};

export function ProjectsView({
  state,
  initialProjectId,
  onRefreshState,
  onOpenNewProject,
  onSendToMatching,
  onFindInMarketplace,
  onStartCollaboration,
  onOpenImpactReport,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'at_risk' | 'active' | 'on_track' | 'completed'>('all');
  const [selectedId, setSelectedId] = useState<string>(initialProjectId || state.projects[0]?.id || '');

  // AI Gap Analysis state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [diagnosisSummary, setDiagnosisSummary] = useState('');
  const [suggestedGaps, setSuggestedGaps] = useState<IdentifiedGapDraft[]>([]);
  const [selectedDraftIndices, setSelectedDraftIndices] = useState<number[]>([]);
  const [savingDrafts, setSavingDrafts] = useState(false);

  // Manual Gap Form
  const [showAddGap, setShowAddGap] = useState(false);
  const [gapTitle, setGapTitle] = useState('');
  const [gapType, setGapType] = useState<GapType>('funding');
  const [gapSeverity, setGapSeverity] = useState<GapSeverity>('high');
  const [gapValue, setGapValue] = useState('25000');
  const [gapQty, setGapQty] = useState('1 unit');
  const [gapSkills, setGapSkills] = useState('');
  const [gapRationale, setGapRationale] = useState('');

  useEffect(() => {
    if (initialProjectId && state.projects.some((p) => p.id === initialProjectId)) {
      setSelectedId(initialProjectId);
    }
  }, [initialProjectId, state.projects]);

  useEffect(() => {
    setDiagnosisSummary('');
    setSuggestedGaps([]);
    setSelectedDraftIndices([]);
    setAiError('');
  }, [selectedId]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.ngoName.toLowerCase().includes(q) ||
        p.country.toLowerCase().includes(q) ||
        p.region.toLowerCase().includes(q) ||
        p.sdgGoals.some((id) => `sdg ${id}`.includes(q) || (SDG_BY_ID[id]?.shortName.toLowerCase().includes(q) ?? false))
      );
    });
  }, [state.projects, search, statusFilter]);

  const activeProject: Project | undefined =
    state.projects.find((p) => p.id === selectedId) || filteredProjects[0] || state.projects[0];

  const handleRunGapAnalysis = async () => {
    if (!activeProject) return;
    setAiLoading(true);
    setAiError('');
    setDiagnosisSummary('');
    setSuggestedGaps([]);
    try {
      const res = await fetch('/api/ai/identify-gaps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: activeProject.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gap analysis failed.');
      }
      setDiagnosisSummary(data.diagnosisSummary || '');
      const gaps: IdentifiedGapDraft[] = Array.isArray(data.gaps) ? data.gaps : [];
      setSuggestedGaps(gaps);
      setSelectedDraftIndices(gaps.map((_, idx) => idx));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to identify gaps right now.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveSelectedDrafts = async () => {
    if (!activeProject || selectedDraftIndices.length === 0) return;
    setSavingDrafts(true);
    try {
      const toAdd = suggestedGaps.filter((_, i) => selectedDraftIndices.includes(i));
      const res = await fetch(`/api/projects/${activeProject.id}/gaps`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gaps: toAdd }),
      });
      const data = await res.json();
      if (res.ok && data.state) {
        onRefreshState(data.state);
        setSuggestedGaps([]);
        setDiagnosisSummary('');
        setSelectedDraftIndices([]);
      }
    } finally {
      setSavingDrafts(false);
    }
  };

  const handleManualAddGap = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeProject || !gapTitle.trim()) return;
    const res = await fetch(`/api/projects/${activeProject.id}/gaps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: gapTitle.trim(),
        type: gapType,
        severity: gapSeverity,
        estimatedValueUsd: Number(gapValue) || 15000,
        quantityLabel: gapQty.trim() || '1 unit',
        requiredSkills: gapSkills
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        sdgTarget: `SDG ${activeProject.sdgGoals[0] || 17}`,
        rationale: gapRationale.trim() || 'Manually logged operational gap.',
      }),
    });
    const data = await res.json();
    if (res.ok && data.state) {
      onRefreshState(data.state);
      setGapTitle('');
      setGapSkills('');
      setGapRationale('');
      setShowAddGap(false);
    }
  };

  const handleUpdateGapStatus = async (gap: ResourceGap, status: GapStatus) => {
    if (!activeProject) return;
    const res = await fetch(`/api/projects/${activeProject.id}/gaps/${gap.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok && data.state) {
      onRefreshState(data.state);
    }
  };

  const handleToggleMilestone = async (milestoneId: string) => {
    if (!activeProject) return;
    const updated = activeProject.milestones.map((m) =>
      m.id === milestoneId ? { ...m, completed: !m.completed } : m
    );
    const doneRatio = updated.filter((m) => m.completed).length / Math.max(1, updated.length);
    const nextProgress = Math.max(activeProject.progressPct, Math.round(doneRatio * 100));
    const res = await fetch(`/api/projects/${activeProject.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ milestones: updated, progressPct: nextProgress }),
    });
    const data = await res.json();
    if (res.ok && data.state) {
      onRefreshState(data.state);
    }
  };

  const handleDeleteProject = async () => {
    if (!activeProject || state.projects.length <= 1) return;
    const res = await fetch(`/api/projects/${activeProject.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok && data.state) {
      onRefreshState(data.state);
      setSelectedId(data.state.projects[0]?.id || '');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667085]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects, region, or SDG..."
              className="w-64 rounded-lg border border-[#cbd2d9] bg-white py-2 pr-3 pl-9 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[#edf0f3] p-1">
            {(['all', 'at_risk', 'active', 'on_track'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#667085] hover:text-[#111827]'
                }`}
              >
                {st === 'all' ? 'All' : st === 'at_risk' ? 'At Risk' : st === 'on_track' ? 'On Track' : 'Active'}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenNewProject}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          New Project
        </button>
      </div>

      {/* Master-Detail Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Project List */}
        <div className="space-y-2.5 lg:col-span-4">
          {filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-[#e2e6ea] bg-white p-8 text-center">
              <p className="text-sm font-medium text-[#111827]">No matching projects</p>
              <p className="mt-1 text-xs text-[#667085]">Try adjusting your search or status filter.</p>
            </div>
          ) : (
            filteredProjects.map((proj) => {
              const isSelected = activeProject?.id === proj.id;
              const openGaps = proj.gaps.filter((g) => g.status !== 'fulfilled').length;
              return (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => setSelectedId(proj.id)}
                  className={`block w-full rounded-xl border p-4 text-left transition-colors ${
                    isSelected
                      ? 'border-[#0f4c5c] bg-[#f4f9fa]'
                      : 'border-[#e2e6ea] bg-white hover:border-[#cbd2d9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[#667085]">
                    <span>{proj.country}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{proj.ngoName}</span>
                    <span className="ml-auto font-mono text-[11px] tabular-nums">{proj.progressPct}%</span>
                  </div>
                  <h3 className="mt-1.5 font-display text-sm font-semibold leading-snug text-[#111827]">
                    {proj.title}
                  </h3>
                  <div className="mt-2.5 flex items-center justify-between text-xs text-[#475467]">
                    <span>SDG {proj.sdgGoals.join(', ')}</span>
                    <span className="font-mono tabular-nums">
                      {openGaps} open gap{openGaps === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e6eaee]">
                    <div
                      className="h-full rounded-full bg-[#0f4c5c]"
                      style={{ width: `${proj.progressPct}%` }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Project Detail & Gap Intelligence */}
        {activeProject ? (
          <div className="space-y-5 lg:col-span-8">
            <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
              <div className="grid grid-cols-1 items-stretch md:grid-cols-12">
                <div className="relative min-h-[190px] md:col-span-5">
                  <ProjectImage
                    src={activeProject.imageUrl}
                    alt={activeProject.title}
                    title={activeProject.title}
                    subtitle={`${activeProject.region} · ${activeProject.country}`}
                    className="h-full w-full md:absolute md:inset-0"
                    accentColor={SDG_BY_ID[activeProject.sdgGoals[0]]?.color}
                  />
                </div>
                <div className="flex flex-col justify-between p-6 md:col-span-7">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="text-xs text-[#667085]">
                        <span className="font-mono">{activeProject.code}</span> · {activeProject.ngoName} ·{' '}
                        {activeProject.country}
                      </div>
                      {state.projects.length > 1 ? (
                        <button
                          type="button"
                          onClick={handleDeleteProject}
                          title="Archive project"
                          aria-label="Archive project"
                          className="rounded p-1 text-[#667085] hover:bg-red-50 hover:text-[#b91c1c]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                    <h2 className="mt-1.5 font-display text-xl font-semibold text-[#111827]">
                      {activeProject.title}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[#475467]">{activeProject.summary}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475467]">
                      {activeProject.sdgGoals.map((id) => (
                        <span key={id} className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-xs"
                            style={{ backgroundColor: SDG_BY_ID[id]?.color || '#0f4c5c' }}
                            aria-hidden="true"
                          />
                          SDG {id}: {SDG_BY_ID[id]?.shortName}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-4 border-t border-[#eef1f4] pt-4">
                    <div>
                      <p className="text-[11px] text-[#667085]">Funded / Budget</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111827]">
                        {formatUsd(activeProject.fundedUsd, true)} / {formatUsd(activeProject.budgetUsd, true)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#667085]">Beneficiaries</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111827]">
                        {formatNumber(activeProject.beneficiariesReached, true)} /{' '}
                        {formatNumber(activeProject.beneficiariesTarget, true)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#667085]">Target End</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111827]">
                        {activeProject.timelineEnd}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Resource Gaps & AI Identification */}
            <section className="rounded-xl border border-[#e2e6ea] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ea] px-6 py-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#111827]">
                    Identified Resource Gaps
                  </h3>
                  <p className="mt-0.5 text-xs text-[#667085]">
                    Run automated gap analysis to uncover missing capital, equipment, expertise, or logistics.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onOpenImpactReport ? (
                    <button
                      type="button"
                      onClick={() => onOpenImpactReport(activeProject.id)}
                      className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap"
                    >
                      Impact Report
                    </button>
                  ) : null}
                  {onStartCollaboration ? (
                    <button
                      type="button"
                      onClick={() => onStartCollaboration(activeProject.id)}
                      className="rounded-lg border border-[#0f4c5c] bg-white px-3 py-1.5 text-xs font-medium text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap"
                    >
                      Start Collaboration
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setShowAddGap((v) => !v)}
                    className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9] whitespace-nowrap"
                  >
                    {showAddGap ? 'Close Form' : 'Log Gap'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRunGapAnalysis}
                    disabled={aiLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                    {aiLoading ? 'Scanning Project...' : 'Run AI Gap Analysis'}
                  </button>
                </div>
              </div>

              {aiError ? (
                <div className="mx-6 mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  {aiError}
                </div>
              ) : null}

              {/* Manual Add Gap Form */}
              {showAddGap ? (
                <form
                  onSubmit={handleManualAddGap}
                  className="grid grid-cols-1 gap-3 border-b border-[#e2e6ea] bg-[#fafbfc] px-6 py-4 sm:grid-cols-6"
                >
                  <input
                    type="text"
                    required
                    value={gapTitle}
                    onChange={(e) => setGapTitle(e.target.value)}
                    placeholder="Gap title (e.g., Solar Inverter Backup Kits)"
                    className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-sm sm:col-span-3"
                  />
                  <select
                    value={gapType}
                    onChange={(e) => setGapType(e.target.value as GapType)}
                    className="rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-sm sm:col-span-1"
                  >
                    <option value="funding">Funding</option>
                    <option value="equipment">Equipment</option>
                    <option value="expertise">Expertise</option>
                    <option value="logistics">Logistics</option>
                  </select>
                  <select
                    value={gapSeverity}
                    onChange={(e) => setGapSeverity(e.target.value as GapSeverity)}
                    className="rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-sm sm:col-span-1"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                  </select>
                  <input
                    type="number"
                    min={500}
                    value={gapValue}
                    onChange={(e) => setGapValue(e.target.value)}
                    placeholder="USD"
                    className="rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 font-mono text-sm sm:col-span-1"
                  />
                  <input
                    type="text"
                    value={gapQty}
                    onChange={(e) => setGapQty(e.target.value)}
                    placeholder="Quantity / scope"
                    className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-sm sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={gapSkills}
                    onChange={(e) => setGapSkills(e.target.value)}
                    placeholder="Required skills (comma-separated)"
                    className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-sm sm:col-span-4"
                  />
                  <input
                    type="text"
                    value={gapRationale}
                    onChange={(e) => setGapRationale(e.target.value)}
                    placeholder="Why is this gap blocking project delivery?"
                    className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-sm sm:col-span-5"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] sm:col-span-1"
                  >
                    Save Gap
                  </button>
                </form>
              ) : null}

              {/* AI Suggested Gaps Review Tray */}
              {suggestedGaps.length > 0 ? (
                <div className="border-b border-[#e2e6ea] bg-[#f4f9fa] px-6 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#0f4c5c]">
                        AI Diagnosis Complete — {suggestedGaps.length} New Gaps Proposed
                      </p>
                      <p className="mt-0.5 text-xs text-[#475467]">{diagnosisSummary}</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveSelectedDrafts}
                      disabled={savingDrafts || selectedDraftIndices.length === 0}
                      className="rounded-lg bg-[#0f4c5c] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap"
                    >
                      {savingDrafts
                        ? 'Saving...'
                        : `Add ${selectedDraftIndices.length} Selected to Project`}
                    </button>
                  </div>
                  <div className="mt-3 divide-y divide-[#d8e5e8]">
                    {suggestedGaps.map((draft, idx) => {
                      const checked = selectedDraftIndices.includes(idx);
                      return (
                        <label
                          key={idx}
                          className="flex cursor-pointer items-start gap-3 py-2.5 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedDraftIndices((prev) =>
                                prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                              )
                            }
                            className="mt-1 h-4 w-4 accent-[#0f4c5c]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="font-semibold text-[#111827]">{draft.title}</span>
                              <span className="font-mono text-xs tabular-nums text-[#0f4c5c]">
                                {formatUsd(draft.estimatedValueUsd)} · {draft.quantityLabel}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#475467]">{draft.rationale}</p>
                            <p className="mt-1 text-[11px] text-[#667085]">
                              {GAP_TYPE_LABELS[draft.type]} · {draft.severity} priority · {draft.sdgTarget} ·{' '}
                              {draft.requiredSkills.join(', ')}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Existing Project Gaps List */}
              <div className="divide-y divide-[#eef1f4]">
                {activeProject.gaps.length === 0 ? (
                  <div className="px-6 py-8 text-center text-sm text-[#667085]">
                    No resource gaps logged yet. Run AI Gap Analysis or log a gap manually.
                  </div>
                ) : (
                  activeProject.gaps.map((gap) => (
                    <div key={gap.id} className="px-6 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                            <span>{GAP_TYPE_LABELS[gap.type]}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`capitalize ${SEVERITY_STYLE[gap.severity]}`}>
                              {gap.severity}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{gap.sdgTarget}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`capitalize font-medium ${GAP_STATUS_STYLE[gap.status]}`}>
                              {gap.status}
                            </span>
                          </div>
                          <h4 className="mt-1 text-sm font-semibold text-[#111827]">{gap.title}</h4>
                          <p className="mt-1 text-xs leading-relaxed text-[#475467]">{gap.rationale}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#667085]">
                            <span>Skills: {gap.requiredSkills.join(', ') || 'General'}</span>
                            {gap.assignedPartnerName ? (
                              <span>
                                · Partner: <strong className="text-[#111827]">{gap.assignedPartnerName}</strong>
                              </span>
                            ) : null}
                            {(() => {
                              const reqCount = (state.resourceRequests || []).filter(
                                (r) => r.projectId === activeProject.id && r.gapId === gap.id && r.status !== 'cancelled'
                              ).length;
                              const colCount = (state.collaborations || []).filter(
                                (c) =>
                                  c.projectId === activeProject.id &&
                                  (c.sourceGapId === gap.id || c.contributions.some((ct) => ct.gapId === gap.id))
                              ).length;
                              return (
                                <>
                                  {reqCount > 0 ? (
                                    <span className="text-[#0f4c5c]">
                                      · {reqCount} marketplace request{reqCount === 1 ? '' : 's'}
                                    </span>
                                  ) : null}
                                  {colCount > 0 ? (
                                    <span className="text-[#0f4c5c]">
                                      · {colCount} collaboration{colCount === 1 ? '' : 's'}
                                    </span>
                                  ) : null}
                                </>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-2 shrink-0">
                          <div className="text-right font-mono text-xs tabular-nums">
                            <div className="font-semibold text-[#111827]">
                              {formatUsd(Math.max(0, gap.estimatedValueUsd - gap.fulfilledValueUsd))} left
                            </div>
                            <div className="text-[#667085]">
                              of {formatUsd(gap.estimatedValueUsd)} · {gap.quantityLabel}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {gap.status !== 'fulfilled' ? (
                              <>
                                {onStartCollaboration ? (
                                  <button
                                    type="button"
                                    onClick={() => onStartCollaboration(activeProject.id, gap.id)}
                                    className="rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1 text-xs font-medium text-[#111827] hover:bg-[#f7f8f9] whitespace-nowrap"
                                  >
                                    Collaborate
                                  </button>
                                ) : null}
                                {onFindInMarketplace ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onFindInMarketplace(
                                        activeProject.id,
                                        gap.id,
                                        gap.type,
                                        activeProject.sdgGoals[0]
                                      )
                                    }
                                    className="rounded-md border border-[#0f4c5c] bg-white px-2.5 py-1 text-xs font-medium text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap"
                                  >
                                    Find in Marketplace
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => onSendToMatching(activeProject.id, gap.id)}
                                  className="rounded-md bg-[#0f4c5c] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#0a3642] whitespace-nowrap"
                                >
                                  Match Gap
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateGapStatus(gap, 'fulfilled')}
                                  className="rounded-md border border-[#cbd2d9] px-2.5 py-1 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9] whitespace-nowrap"
                                >
                                  Mark Fulfilled
                                </button>
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803d]">
                                <Check className="h-3.5 w-3.5" /> Fulfilled
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Existing Resources & Milestones */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <section className="rounded-xl border border-[#e2e6ea] bg-white p-5">
                <h3 className="font-display text-sm font-semibold text-[#111827]">
                  Secured Field Assets
                </h3>
                <ul className="mt-3 space-y-2 text-xs text-[#475467]">
                  {activeProject.existingResources.length === 0 ? (
                    <li className="text-[#667085]">No pre-existing assets documented.</li>
                  ) : (
                    activeProject.existingResources.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803d]" />
                        <span>{item}</span>
                      </li>
                    ))
                  )}
                </ul>
              </section>

              <section className="rounded-xl border border-[#e2e6ea] bg-white p-5">
                <h3 className="font-display text-sm font-semibold text-[#111827]">
                  Delivery Milestones
                </h3>
                <ul className="mt-3 divide-y divide-[#eef1f4]">
                  {activeProject.milestones.map((ms) => (
                    <li key={ms.id} className="py-2 first:pt-0 last:pb-0">
                      <label className="flex cursor-pointer items-center justify-between gap-3 text-xs">
                        <span className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={ms.completed}
                            onChange={() => handleToggleMilestone(ms.id)}
                            className="h-3.5 w-3.5 accent-[#0f4c5c]"
                          />
                          <span className={ms.completed ? 'line-through text-[#667085]' : 'text-[#111827]'}>
                            {ms.title}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[#667085] shrink-0">
                          {ms.dueDate}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
