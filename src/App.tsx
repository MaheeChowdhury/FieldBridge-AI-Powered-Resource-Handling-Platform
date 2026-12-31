import { useEffect, useState } from 'react';
import {
  BookOpen,
  FolderKanban,
  GitMerge,
  Handshake,
  LayoutDashboard,
  Layers,
  Menu,
  Plus,
  RotateCcw,
  ShieldCheck,
  Store,
  Users,
  X,
} from 'lucide-react';
import { AutoAllocationView } from './components/AutoAllocationView';
import { CollaborationHubView } from './components/CollaborationHubView';
import { CollaborationModal, type CollaborationSeedContext } from './components/CollaborationModal';
import { DirectoryView } from './components/DirectoryView';
import { DocumentationView } from './components/DocumentationView';
import { ImpactIntelligenceView } from './components/ImpactIntelligenceView';
import { MarketplaceView } from './components/MarketplaceView';
import { OverviewDashboard } from './components/OverviewDashboard';
import { PartnerModal } from './components/PartnerModal';
import { ProjectModal } from './components/ProjectModal';
import { ProjectsView } from './components/ProjectsView';
import { SmartMatchingView } from './components/SmartMatchingView';
import { ROLE_LABELS } from './sdgCatalog';
import type {
  AllocationProposalItem,
  AppState,
  HydratedResourceListing,
  MatchRecommendation,
  NavSection,
  Partner,
  PerspectiveRole,
  Project,
  ResourceCategoryId,
  ValidatedMatchItem,
} from './types';

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects & Gaps', icon: FolderKanban },
  { id: 'matching', label: 'Smart Matching', icon: GitMerge },
  { id: 'allocation', label: 'Auto-Allocation', icon: Layers },
  { id: 'directory', label: 'Directory', icon: Users },
  { id: 'marketplace', label: 'Resource Marketplace', icon: Store },
  { id: 'collaborations', label: 'Collaboration Hub', icon: Handshake },
  { id: 'impact', label: 'Impact Intelligence', icon: ShieldCheck },
  { id: 'docs', label: 'Documentation', icon: BookOpen },
];

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [section, setSection] = useState<NavSection>('overview');
  const [perspective, setPerspective] = useState<PerspectiveRole>('all');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Cross-view selection context
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>(undefined);
  const [selectedGapId, setSelectedGapId] = useState<string | undefined>(undefined);
  const [marketplaceContext, setMarketplaceContext] = useState<{
    category?: 'all' | ResourceCategoryId;
    sdg?: number | 'all';
    partnerId?: string;
    listingId?: string;
    projectId?: string;
    gapId?: string;
  }>({});
  const [publishSignal, setPublishSignal] = useState(0);
  const [collabFilter, setCollabFilter] = useState<{
    partnerId?: string;
    projectId?: string;
    collabId?: string;
  }>({});
  const [impactContext, setImpactContext] = useState<{
    tab?: 'overview' | 'verifications' | 'reports' | 'reliability';
    projectId?: string;
    collaborationId?: string;
  }>({});
  const [collabModalOpen, setCollabModalOpen] = useState(false);
  const [collabSeedContext, setCollabSeedContext] = useState<CollaborationSeedContext | null>(null);

  // Modals
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [partnerModalOpen, setPartnerModalOpen] = useState(false);

  // Executive Brief loading state
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState('');

  useEffect(() => {
    fetch('/api/state')
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load workspace data.');
        return res.json();
      })
      .then((data: AppState) => setState(data))
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Unable to connect to server.'));
  }, []);

  const handleNavigate = (
    target: NavSection,
    context?: { projectId?: string; gapId?: string; sdgId?: number }
  ) => {
    setSection(target);
    if (context?.projectId) setSelectedProjectId(context.projectId);
    if (context?.gapId) setSelectedGapId(context.gapId);
    else if (target !== 'matching') setSelectedGapId(undefined);
    if (target === 'marketplace' && !context) {
      setMarketplaceContext({});
    }
    if (target === 'collaborations' && !context) {
      setCollabFilter({});
    }
    if (target === 'impact' && !context) {
      setImpactContext({});
    }
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCollaborationWithSeed = (seed: CollaborationSeedContext) => {
    setCollabSeedContext(seed);
    setSection('collaborations');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setCollabModalOpen(true);
  };

  const handleCreateProject = async (payload: Partial<Project>) => {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not create project.');
    setState(data.state);
    setSelectedProjectId(data.project.id);
    setSection('projects');
  };

  const handleCreatePartner = async (payload: Partial<Partner>) => {
    const res = await fetch('/api/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not add partner.');
    setState(data.state);
    setSection('directory');
  };

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    setBriefError('');
    try {
      const res = await fetch('/api/ai/impact-brief', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate executive brief.');
      if (data.state) setState(data.state);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to generate brief.');
    } finally {
      setBriefLoading(false);
    }
  };

  const handleResetDemo = async () => {
    const res = await fetch('/api/reset', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      setState(data);
      setSelectedProjectId(undefined);
      setSelectedGapId(undefined);
      setMarketplaceContext({});
      setCollabFilter({});
      setCollabSeedContext(null);
      setCollabModalOpen(false);
    }
  };

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === section)?.label || 'Overview';

  return (
    <div className="min-h-screen bg-[#f7f8f9] text-[#111827] lg:flex">
      {/* Mobile overlay */}
      {mobileNavOpen ? (
        <div
          className="fixed inset-0 z-40 bg-[#0f172a]/35 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[252px] shrink-0 flex-col justify-between border-r border-[#e2e6ea] bg-white transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="flex h-16 items-center justify-between border-b border-[#e2e6ea] px-5">
            <button
              type="button"
              onClick={() => handleNavigate('overview')}
              className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
            >
              Fieldbridge
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation"
              className="rounded-lg p-1.5 text-[#667085] hover:bg-[#f1f3f5] lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="space-y-1 p-3" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#e6f0f2] text-[#0f4c5c]'
                      : 'text-[#475467] hover:bg-[#f4f6f8] hover:text-[#111827]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-[#e2e6ea] p-4">
          <label className="block">
            <span className="text-[11px] font-medium text-[#667085]">Perspective</span>
            <select
              value={perspective}
              onChange={(e) => setPerspective(e.target.value as PerspectiveRole)}
              className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-[#fafbfc] px-2.5 py-1.5 text-xs font-medium text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            >
              {Object.entries(ROLE_LABELS)
                .filter(([k]) => k !== 'admin')
                .map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleResetDemo}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#e2e6ea] bg-white px-3 py-1.5 text-xs font-medium text-[#667085] transition-colors hover:bg-[#f7f8f9] hover:text-[#111827]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Sample Data
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary CTA on right */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#e2e6ea] bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-2 text-[#475467] hover:bg-[#f1f3f5] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-[#667085] sm:inline whitespace-nowrap">Fieldbridge</span>
              <span className="hidden text-[#cbd2d9] sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-[#111827] truncate">
                {currentNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {section === 'directory' ? (
              <button
                type="button"
                onClick={() => setPartnerModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0a3642] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Partner
              </button>
            ) : section === 'marketplace' ? (
              <button
                type="button"
                onClick={() => setPublishSignal((s) => s + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0a3642] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Publish Resource
              </button>
            ) : section === 'collaborations' ? (
              <button
                type="button"
                onClick={() => {
                  setCollabSeedContext(null);
                  setCollabModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0a3642] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                New Collaboration
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setProjectModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0a3642] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                New Project
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {loadError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
              {loadError}
            </div>
          ) : !state ? (
            <div className="space-y-5">
              <div className="h-64 animate-pulse rounded-xl border border-[#e2e6ea] bg-white" />
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-24 animate-pulse rounded-xl border border-[#e2e6ea] bg-white" />
                ))}
              </div>
            </div>
          ) : section === 'overview' ? (
            <OverviewDashboard
              state={state}
              perspective={perspective}
              onNavigate={handleNavigate}
              onGenerateBrief={handleGenerateBrief}
              briefLoading={briefLoading}
              briefError={briefError}
            />
          ) : section === 'projects' ? (
            <ProjectsView
              state={state}
              initialProjectId={selectedProjectId}
              onRefreshState={setState}
              onOpenNewProject={() => setProjectModalOpen(true)}
              onSendToMatching={(pid, gid) =>
                handleNavigate('matching', { projectId: pid, gapId: gid })
              }
              onFindInMarketplace={(pid, gid, category, sdg) => {
                setMarketplaceContext({
                  projectId: pid,
                  gapId: gid,
                  category,
                  sdg: sdg ?? 'all',
                });
                setSection('marketplace');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onStartCollaboration={(pid, gid) =>
                openCollaborationWithSeed({ projectId: pid, gapId: gid })
              }
              onOpenImpactReport={(pid) => {
                setImpactContext({ tab: 'reports', projectId: pid });
                setSection('impact');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : section === 'matching' ? (
            <SmartMatchingView
              state={state}
              initialProjectId={selectedProjectId}
              initialGapId={selectedGapId}
              onRefreshState={setState}
              onOpenMarketplaceListing={(listingId) => {
                setMarketplaceContext({ listingId });
                setSection('marketplace');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onStartCollaborationFromMatch={(pid: string, rec: MatchRecommendation) => {
                const proj = state.projects.find((p) => p.id === pid);
                const gap = proj?.gaps.find((g) => g.id === rec.targetGapId);
                openCollaborationWithSeed({
                  projectId: pid,
                  gapId: rec.targetGapId,
                  title: `${proj?.title || 'Project'} — ${rec.partnerName} Coalition`,
                  problemDescription: gap?.rationale || proj?.summary,
                  requiredResources: rec.proposedSupport,
                  partnerRows: [
                    {
                      partnerId: rec.partnerId,
                      gapId: rec.targetGapId,
                      contributionType: gap?.type || (rec.partnerRole === 'donor' ? 'funding' : rec.partnerRole === 'expert' ? 'expertise' : 'equipment'),
                      amountUsd: rec.estimatedCoverageUsd || 0,
                      hours: rec.partnerRole === 'expert' ? 80 : 0,
                      quantity: rec.partnerRole === 'expert' ? 80 : rec.partnerRole === 'donor' ? rec.estimatedCoverageUsd || 0 : 1,
                      unit: rec.partnerRole === 'donor' ? 'USD' : rec.partnerRole === 'expert' ? 'hours' : 'units',
                      expectedDeliveryDate: new Date(Date.now() + 35 * 86400_000).toISOString().slice(0, 10),
                      proposalMessage: rec.outreachDraft || rec.rationale,
                    },
                  ],
                });
              }}
              onSendCoalitionToCollaboration={(
                pid: string,
                items: ValidatedMatchItem[],
                summary?: string
              ) => {
                const proj = state.projects.find((p) => p.id === pid);
                openCollaborationWithSeed({
                  projectId: pid,
                  gapId: items.length === 1 ? items[0]?.gapId : undefined,
                  title: `${proj?.title || 'Project'} Multi-Partner Coalition`,
                  problemDescription: summary || proj?.summary,
                  requiredResources: items
                    .map((i) => `${i.partnerName}: ${i.proposedSupport}`)
                    .join('; '),
                  partnerRows: items.map((i) => ({
                    partnerId: i.partnerId,
                    gapId: i.gapId,
                    listingId: i.listingId,
                    contributionType: i.gapType,
                    amountUsd: i.allocatedUsd,
                    hours: i.allocatedHours,
                    quantity: i.allocatedQuantity,
                    unit: i.unit,
                    expectedDeliveryDate: new Date(Date.now() + 35 * 86400_000)
                      .toISOString()
                      .slice(0, 10),
                    proposalMessage: i.rationale,
                  })),
                });
              }}
            />
          ) : section === 'allocation' ? (
            <AutoAllocationView
              state={state}
              onRefreshState={setState}
              onCreateCollaborationFromPlan={(summary: string, items: AllocationProposalItem[]) => {
                const firstProjId = items[0]?.projectId;
                const scoped = items.filter((i) => i.projectId === firstProjId);
                openCollaborationWithSeed({
                  projectId: firstProjId,
                  title: `${items[0]?.projectTitle || 'Allocation'} Coordinated Execution`,
                  problemDescription: summary,
                  requiredResources: scoped.map((i) => i.resourceSummary).join('; '),
                  partnerRows: scoped.map((i) => ({
                    partnerId: i.partnerId,
                    gapId: i.gapId,
                    contributionType: i.allocationType,
                    amountUsd: i.allocatedUsd,
                    hours: i.allocatedHours,
                    quantity: i.allocatedUsd > 0 ? i.allocatedUsd : i.allocatedHours || 1,
                    unit: i.allocatedUsd > 0 ? 'USD' : i.allocatedHours > 0 ? 'hours' : 'units',
                    expectedDeliveryDate: new Date(Date.now() + 40 * 86400_000).toISOString().slice(0, 10),
                    proposalMessage: i.rationale,
                  })),
                });
              }}
            />
          ) : section === 'directory' ? (
            <DirectoryView
              state={state}
              onOpenNewPartner={() => setPartnerModalOpen(true)}
              onViewPartnerListings={(partnerId) => {
                setMarketplaceContext({ partnerId });
                setSection('marketplace');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onViewPartnerCollaborations={(partnerId) => {
                setCollabFilter({ partnerId });
                setSection('collaborations');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onViewReliability={() => {
                setImpactContext({ tab: 'reliability' });
                setSection('impact');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : section === 'marketplace' ? (
            <MarketplaceView
              state={state}
              initialCategory={marketplaceContext.category}
              initialSdg={marketplaceContext.sdg}
              initialPartnerId={marketplaceContext.partnerId}
              initialListingId={marketplaceContext.listingId}
              targetProjectId={marketplaceContext.projectId}
              targetGapId={marketplaceContext.gapId}
              publishSignal={publishSignal}
              onRefreshState={setState}
              onOpenDirectory={() => handleNavigate('directory')}
              onOpenProject={(pid) => handleNavigate('projects', { projectId: pid })}
              onLaunchCollaboration={(listing: HydratedResourceListing) =>
                openCollaborationWithSeed({
                  projectId: marketplaceContext.projectId || state.projects[0]?.id,
                  gapId: marketplaceContext.gapId,
                  listingId: listing.id,
                  title: `${listing.title} Coalition`,
                  requiredResources: listing.title,
                })
              }
            />
          ) : section === 'collaborations' ? (
            <CollaborationHubView
              state={state}
              initialPartnerId={collabFilter.partnerId}
              initialProjectId={collabFilter.projectId}
              initialCollabId={collabFilter.collabId}
              onRefreshState={setState}
              onOpenCreateModal={() => {
                setCollabSeedContext(null);
                setCollabModalOpen(true);
              }}
              onOpenProject={(pid) => handleNavigate('projects', { projectId: pid })}
              onOpenVerification={(collaborationId) => {
                setImpactContext({ tab: 'verifications', collaborationId });
                setSection('impact');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onClearFilters={() => setCollabFilter({})}
            />
          ) : section === 'impact' ? (
            <ImpactIntelligenceView
              state={state}
              initialTab={impactContext.tab}
              initialProjectId={impactContext.projectId}
              initialCollaborationId={impactContext.collaborationId}
              onRefreshState={setState}
              onOpenProject={(pid) => handleNavigate('projects', { projectId: pid })}
              onOpenCollaboration={(collabId) => {
                setCollabFilter({ collabId });
                setSection('collaborations');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : (
            <DocumentationView />
          )}
        </main>

        <footer className="border-t border-[#e2e6ea] bg-white px-4 py-4 text-xs text-[#667085] sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-2">
            <span>Fieldbridge · Collaborative SDG Resource Platform</span>
            <button
              type="button"
              onClick={() => handleNavigate('docs')}
              className="hover:text-[#0f4c5c] hover:underline"
            >
              Documentation &amp; AI Methodology
            </button>
          </div>
        </footer>
      </div>

      {/* Modals */}
      <ProjectModal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        onCreate={handleCreateProject}
      />
      <PartnerModal
        open={partnerModalOpen}
        onClose={() => setPartnerModalOpen(false)}
        onCreate={handleCreatePartner}
      />
      {state && (
        <CollaborationModal
          open={collabModalOpen}
          state={state}
          seedContext={collabSeedContext}
          onClose={() => setCollabModalOpen(false)}
          onCreated={(collab, nextState) => {
            setState(nextState);
            setCollabFilter({ collabId: collab.id });
            setCollabSeedContext(null);
            setSection('collaborations');
          }}
        />
      )}
    </div>
  );
}
