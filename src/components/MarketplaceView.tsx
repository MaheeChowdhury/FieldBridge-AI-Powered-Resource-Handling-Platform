import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  ExternalLink,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatRelativeDate,
  formatUsd,
  ROLE_LABELS,
  SDG_BY_ID,
  SDG_CATALOG,
} from '../sdgCatalog';
import type {
  AppState,
  AvailabilityStatus,
  AuthUser,
  HydratedResourceListing,
  HydratedResourceRequest,
  ResourceCategoryId,
  ResourceListingStatus,
  ResourceRequestStatus,
} from '../types';
import { ListingFormModal } from './ListingFormModal';
import { PartnerAvatar } from './ProjectImage';
import { ResourceRequestModal } from './ResourceRequestModal';

interface MarketplaceViewProps {
  state: AppState;
  authUser?: AuthUser | null;
  authToken?: string | null;
  initialCategory?: 'all' | ResourceCategoryId;
  initialSdg?: number | 'all';
  initialPartnerId?: string;
  initialListingId?: string;
  targetProjectId?: string;
  targetGapId?: string;
  publishSignal?: number;
  onRefreshState: (next: AppState) => void;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
  onOpenDirectory: (partnerId?: string) => void;
  onOpenProject: (projectId: string) => void;
  onLaunchCollaboration?: (listing: HydratedResourceListing) => void;
}

type MarketTab = 'browse' | 'mine' | 'requests';

const AVAILABILITY_TEXT_CLASS: Record<AvailabilityStatus, string> = {
  available: 'text-[#15803d] font-medium',
  limited: 'text-[#b45309] font-medium',
  unavailable: 'text-[#b91c1c] font-medium',
};

const LISTING_STATUS_CLASS: Record<ResourceListingStatus, string> = {
  active: 'text-[#15803d] font-medium',
  draft: 'text-[#475467] font-medium',
  paused: 'text-[#b45309] font-medium',
  deactivated: 'text-[#b91c1c] font-medium',
};

const REQUEST_STATUS_CLASS: Record<ResourceRequestStatus, string> = {
  pending: 'text-[#b45309] font-medium',
  approved: 'text-[#0f4c5c] font-semibold',
  fulfilled: 'text-[#15803d] font-semibold',
  declined: 'text-[#b91c1c] font-medium',
  cancelled: 'text-[#667085] font-medium',
};

function formatCapacity(amount: number, unit: string, categoryId: ResourceCategoryId): string {
  if (categoryId === 'funding') return formatUsd(amount);
  return `${amount.toLocaleString()} ${unit}`;
}

export function MarketplaceView({
  state,
  authUser = null,
  authToken = null,
  initialCategory = 'all',
  initialSdg = 'all',
  initialPartnerId,
  initialListingId,
  targetProjectId,
  targetGapId,
  publishSignal = 0,
  onRefreshState,
  onOpenDirectory,
  onOpenProject,
  onLaunchCollaboration,
}: MarketplaceViewProps) {
  const [tab, setTab] = useState<MarketTab>('browse');

  // Browse filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ResourceCategoryId>(initialCategory);
  const [sdgFilter, setSdgFilter] = useState<number | 'all'>(initialSdg);
  const [regionFilter, setRegionFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | AvailabilityStatus>('all');
  const [partnerFilter, setPartnerFilter] = useState<string>(initialPartnerId || '');

  // Server-fetched data
  const [browseListings, setBrowseListings] = useState<HydratedResourceListing[]>([]);
  const [browseLoading, setBrowseLoading] = useState(true);
  const [browseError, setBrowseError] = useState('');

  const [myListings, setMyListings] = useState<HydratedResourceListing[]>([]);
  const [myLoading, setMyLoading] = useState(false);

  const [requests, setRequests] = useState<HydratedResourceRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestScope, setRequestScope] = useState<'all' | 'incoming' | 'outgoing'>('all');

  // Detail Drawer
  const [selectedListingId, setSelectedListingId] = useState<string | null>(initialListingId || null);
  const [detailListing, setDetailListing] = useState<HydratedResourceListing | null>(null);
  const [detailRequests, setDetailRequests] = useState<HydratedResourceRequest[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Modals
  const [listingModalOpen, setListingModalOpen] = useState(false);
  const [editingListing, setEditingListing] = useState<HydratedResourceListing | null>(null);
  const [requestModalListing, setRequestModalListing] = useState<HydratedResourceListing | null>(null);

  // Feedback banner
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Sync external navigation presets
  useEffect(() => {
    setCategoryFilter(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    setSdgFilter(initialSdg);
  }, [initialSdg]);

  useEffect(() => {
    setPartnerFilter(initialPartnerId || '');
  }, [initialPartnerId]);

  useEffect(() => {
    if (initialListingId) {
      setSelectedListingId(initialListingId);
    }
  }, [initialListingId]);

  useEffect(() => {
    if (publishSignal > 0) {
      setEditingListing(null);
      setListingModalOpen(true);
    }
  }, [publishSignal]);

  const showFeedback = (kind: 'success' | 'error', message: string) => {
    setFeedback({ kind, message });
    setTimeout(() => {
      setFeedback((curr) => (curr?.message === message ? null : curr));
    }, 5000);
  };

  const regions = useMemo(
    () =>
      Array.from(
        new Set([
          ...state.partners.map((p) => p.region),
          ...state.resourceListings.map((l) => l.region),
        ])
      ).sort(),
    [state.partners, state.resourceListings]
  );

  const authHeaders = useMemo(
    () => (authToken ? { Authorization: `Bearer ${authToken}` } : undefined),
    [authToken]
  );

  const fetchBrowseListings = useCallback(async () => {
    setBrowseLoading(true);
    setBrowseError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (sdgFilter !== 'all') params.set('sdg', String(sdgFilter));
      if (regionFilter !== 'all') params.set('region', regionFilter);
      if (availabilityFilter !== 'all') params.set('availability', availabilityFilter);
      if (partnerFilter) params.set('partnerId', partnerFilter);

      const res = await fetch(`/api/marketplace/listings?${params.toString()}`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load marketplace listings.');
      setBrowseListings(Array.isArray(data.listings) ? data.listings : []);
    } catch (err) {
      setBrowseError(err instanceof Error ? err.message : 'Unable to fetch listings.');
    } finally {
      setBrowseLoading(false);
    }
  }, [search, categoryFilter, sdgFilter, regionFilter, availabilityFilter, partnerFilter, authHeaders]);

  const fetchMyListings = useCallback(async () => {
    setMyLoading(true);
    try {
      const res = await fetch('/api/marketplace/listings?mine=true', {
        headers: authHeaders,
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.listings)) {
        setMyListings(data.listings);
      }
    } finally {
      setMyLoading(false);
    }
  }, [authHeaders]);

  const fetchRequests = useCallback(async () => {
    setRequestsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('scope', requestScope);
      const res = await fetch(`/api/marketplace/requests?${params.toString()}`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.requests)) {
        setRequests(data.requests);
      }
    } finally {
      setRequestsLoading(false);
    }
  }, [authHeaders, requestScope]);

  const fetchDetailListing = useCallback(
    async (listingId: string) => {
      setDetailLoading(true);
      try {
        const res = await fetch(`/api/marketplace/listings/${listingId}`, {
          headers: authHeaders,
        });
        const data = await res.json();
        if (res.ok && data.listing) {
          setDetailListing(data.listing);
          setDetailRequests(Array.isArray(data.requests) ? data.requests : []);
        } else {
          setDetailListing(null);
          setDetailRequests([]);
        }
      } finally {
        setDetailLoading(false);
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      fetchBrowseListings();
    }, 120);
    return () => clearTimeout(t);
  }, [fetchBrowseListings, state.resourceListings.length, state.resourceAvailability]);

  useEffect(() => {
    if (tab === 'mine') {
      fetchMyListings();
    } else if (tab === 'requests') {
      fetchRequests();
    }
  }, [tab, fetchMyListings, fetchRequests]);

  useEffect(() => {
    if (selectedListingId) {
      fetchDetailListing(selectedListingId);
    } else {
      setDetailListing(null);
      setDetailRequests([]);
    }
  }, [selectedListingId, fetchDetailListing]);

  // Marketplace summary metrics computed from live state
  const summaryMetrics = useMemo(() => {
    const active = state.resourceListings.filter((l) => l.status === 'active');
    const availMap = new Map(state.resourceAvailability.map((a) => [a.listingId, a]));
    let totalFundingRemaining = 0;
    let totalExpertHours = 0;
    for (const l of active) {
      const av = availMap.get(l.id);
      if (!av) continue;
      if (l.categoryId === 'funding') totalFundingRemaining += av.remainingCapacity;
      if (l.categoryId === 'expertise') totalExpertHours += av.remainingCapacity;
    }
    const pendingReqs = state.resourceRequests.filter((r) => r.status === 'pending').length;
    return {
      activeCount: active.length,
      totalFundingRemaining,
      totalExpertHours,
      pendingReqs,
    };
  }, [state.resourceListings, state.resourceAvailability, state.resourceRequests]);

  const activePartnerFilterMeta = useMemo(
    () => (partnerFilter ? state.partners.find((p) => p.id === partnerFilter) : null),
    [partnerFilter, state.partners]
  );

  const activeProjectContext = useMemo(
    () => (targetProjectId ? state.projects.find((p) => p.id === targetProjectId) : null),
    [targetProjectId, state.projects]
  );

  const handleStatusChange = async (listing: HydratedResourceListing, status: ResourceListingStatus) => {
    setBusyActionId(`${listing.id}-${status}`);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(`/api/marketplace/listings/${listing.id}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update listing status.');
      if (data.state) onRefreshState(data.state);
      showFeedback('success', `Listing "${listing.title}" marked as ${status}.`);
      fetchBrowseListings();
      fetchMyListings();
      if (selectedListingId === listing.id) fetchDetailListing(listing.id);
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRequestDecision = async (
    request: HydratedResourceRequest,
    status: ResourceRequestStatus
  ) => {
    setBusyActionId(`${request.id}-${status}`);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(`/api/marketplace/requests/${request.id}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request update failed.');
      if (data.state) onRefreshState(data.state);
      showFeedback('success', `Request ${request.reference} updated to ${status}.`);
      fetchRequests();
      fetchBrowseListings();
      if (selectedListingId === request.listingId) fetchDetailListing(request.listingId);
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Could not update request.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleListingSaved = (saved: HydratedResourceListing, nextState: AppState) => {
    onRefreshState(nextState);
    showFeedback(
      'success',
      `${editingListing ? 'Updated' : 'Published'} "${saved.title}" (${saved.code}).`
    );
    fetchBrowseListings();
    fetchMyListings();
    setSelectedListingId(saved.id);
    setEditingListing(null);
  };

  const handleRequestSubmitted = (created: HydratedResourceRequest, nextState: AppState) => {
    onRefreshState(nextState);
    showFeedback(
      'success',
      `Submitted request ${created.reference} for ${created.requestedAmount.toLocaleString()} ${created.unit}.`
    );
    fetchBrowseListings();
    if (selectedListingId === created.listingId) fetchDetailListing(created.listingId);
    if (tab === 'requests') fetchRequests();
  };

  return (
    <div className="space-y-6">
      {/* Feedback Banner */}
      {feedback ? (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
            feedback.kind === 'success'
              ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#e2e6ea] bg-white p-4">
          <p className="text-xs text-[#667085]">Active Listings</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#111827]">
            {summaryMetrics.activeCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#667085]">Across 4 resource categories</p>
        </div>
        <div className="rounded-xl border border-[#e2e6ea] bg-white p-4">
          <p className="text-xs text-[#667085]">Open Funding Pool</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#0f4c5c]">
            {formatUsd(summaryMetrics.totalFundingRemaining, true)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#667085]">Available USD commitments</p>
        </div>
        <div className="rounded-xl border border-[#e2e6ea] bg-white p-4">
          <p className="text-xs text-[#667085]">Expert Hours Listed</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#111827]">
            {summaryMetrics.totalExpertHours.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#667085]">Verified advisory capacity</p>
        </div>
        <div className="rounded-xl border border-[#e2e6ea] bg-white p-4">
          <p className="text-xs text-[#667085]">Pending Requests</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#b45309]">
            {summaryMetrics.pendingReqs}
          </p>
          <p className="mt-0.5 text-[11px] text-[#667085]">Awaiting provider approval</p>
        </div>
      </div>

      {/* Main Segmented Workspace Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e6ea] pb-3">
        <div className="flex items-center gap-1 rounded-lg bg-[#edf0f3] p-1">
          <button
            type="button"
            onClick={() => setTab('browse')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'browse'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#667085] hover:text-[#111827]'
            }`}
          >
            Browse Resources
          </button>
          <button
            type="button"
            onClick={() => setTab('mine')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'mine'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#667085] hover:text-[#111827]'
            }`}
          >
            Manage Listings
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'requests'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#667085] hover:text-[#111827]'
            }`}
          >
            Requests
          </button>
        </div>

        {activeProjectContext && tab === 'browse' ? (
          <div className="text-xs text-[#475467]">
            Sourcing for{' '}
            <button
              type="button"
              onClick={() => onOpenProject(activeProjectContext.id)}
              className="font-semibold text-[#0f4c5c] hover:underline"
            >
              {activeProjectContext.title}
            </button>
          </div>
        ) : null}
      </div>

      {/* ============================ TAB: BROWSE ============================ */}
      {tab === 'browse' ? (
        <div className="space-y-4">
          {/* Filters Toolbar */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667085]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, partner, route..."
                className="w-64 rounded-lg border border-[#cbd2d9] bg-white py-2 pr-3 pl-9 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-[#edf0f3] p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'funding', label: 'Funding' },
                  { id: 'equipment', label: 'Equipment' },
                  { id: 'expertise', label: 'Expertise' },
                  { id: 'logistics', label: 'Logistics' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    categoryFilter === cat.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#667085] hover:text-[#111827]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by SDG"
              value={sdgFilter === 'all' ? 'all' : String(sdgFilter)}
              onChange={(e) =>
                setSdgFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-xs font-medium text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
            >
              <option value="all">All SDGs</option>
              {SDG_CATALOG.map((g) => (
                <option key={g.id} value={g.id}>
                  SDG {g.id}: {g.shortName}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by region"
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-xs font-medium text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
            >
              <option value="all">All Regions</option>
              {regions.map((reg) => (
                <option key={reg} value={reg}>
                  {reg}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by availability"
              value={availabilityFilter}
              onChange={(e) =>
                setAvailabilityFilter(e.target.value as 'all' | AvailabilityStatus)
              }
              className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-xs font-medium text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
            >
              <option value="all">Any Availability</option>
              <option value="available">Available</option>
              <option value="limited">Limited</option>
              <option value="unavailable">Unavailable</option>
            </select>

            {(partnerFilter || search || categoryFilter !== 'all' || sdgFilter !== 'all' || regionFilter !== 'all' || availabilityFilter !== 'all') ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('all');
                  setSdgFilter('all');
                  setRegionFilter('all');
                  setAvailabilityFilter('all');
                  setPartnerFilter('');
                }}
                className="text-xs font-medium text-[#0f4c5c] hover:underline whitespace-nowrap"
              >
                Reset filters
              </button>
            ) : null}
          </div>

          {activePartnerFilterMeta ? (
            <div className="flex items-center justify-between rounded-lg bg-[#f4f9fa] px-4 py-2 text-xs text-[#344054]">
              <span>
                Showing listings from{' '}
                <strong className="text-[#111827]">{activePartnerFilterMeta.name}</strong> (
                {activePartnerFilterMeta.organization})
              </span>
              <button
                type="button"
                onClick={() => setPartnerFilter('')}
                className="font-semibold text-[#0f4c5c] hover:underline"
              >
                Show all providers
              </button>
            </div>
          ) : null}

          {browseError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
              {browseError}
            </div>
          ) : browseLoading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-56 animate-pulse rounded-xl border border-[#e2e6ea] bg-white p-5" />
              ))}
            </div>
          ) : browseListings.length === 0 ? (
            <div className="rounded-xl border border-[#e2e6ea] bg-white p-10 text-center">
              <p className="text-sm font-medium text-[#111827]">No resource listings match these filters</p>
              <p className="mt-1 text-xs text-[#667085]">
                Try broadening your search, SDG, or region filters.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {browseListings.map((listing) => {
                const { availability, provider, category } = listing;
                const pctLeft =
                  availability.totalCapacity > 0
                    ? Math.round((availability.remainingCapacity / availability.totalCapacity) * 100)
                    : 0;

                return (
                  <article
                    key={listing.id}
                    onClick={() => setSelectedListingId(listing.id)}
                    className="flex cursor-pointer flex-col justify-between rounded-xl border border-[#e2e6ea] bg-white p-5 transition-colors hover:border-[#0f4c5c]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#667085]">
                        <span>
                          {category.name} · {listing.region}
                        </span>
                        <span className={`capitalize ${AVAILABILITY_TEXT_CLASS[availability.status]}`}>
                          {availability.status}
                        </span>
                      </div>

                      <h3 className="mt-2 font-display text-base font-semibold leading-snug text-[#111827]">
                        {listing.title}
                      </h3>

                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#475467]">
                        {listing.description}
                      </p>

                      {/* Capacity Bar */}
                      <div className="mt-4">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="text-[#667085]">Available</span>
                          <span className="font-mono font-semibold tabular-nums text-[#111827]">
                            {formatCapacity(availability.remainingCapacity, availability.unit, listing.categoryId)}
                            <span className="font-normal text-[#667085]">
                              {' '}
                              / {formatCapacity(availability.totalCapacity, availability.unit, listing.categoryId)}
                            </span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#edf0f3]">
                          <div
                            className={`h-full rounded-full ${
                              availability.status === 'available'
                                ? 'bg-[#0f4c5c]'
                                : availability.status === 'limited'
                                ? 'bg-[#b45309]'
                                : 'bg-[#cbd2d9]'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, pctLeft))}%` }}
                          />
                        </div>
                      </div>

                      <p className="mt-3 text-[11px] text-[#667085]">
                        {listing.sdgGoals.map((id) => `SDG ${id}`).join(' · ')}
                        {listing.publishedAt ? ` · Listed ${formatRelativeDate(listing.publishedAt)}` : ''}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#eef1f4] pt-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PartnerAvatar
                          src={provider.avatarUrl}
                          name={provider.name}
                          role={provider.role}
                          sizeClass="h-8 w-8"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[#111827]">{provider.name}</p>
                          <p className="truncate text-[11px] text-[#667085]">{provider.organization}</p>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#0f4c5c] shrink-0">
                        Details
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* ============================ TAB: MY LISTINGS ============================ */}
      {tab === 'mine' ? (
        <div className="space-y-4">
          {myLoading ? (
            <div className="h-48 animate-pulse rounded-xl border border-[#e2e6ea] bg-white" />
          ) : myListings.length === 0 ? (
            <div className="rounded-xl border border-[#e2e6ea] bg-white p-10 text-center">
              <p className="text-sm font-medium text-[#111827]">No resource listings published yet</p>
              <p className="mt-1 text-xs text-[#667085]">
                Publish available funding, equipment, specialist hours, or freight capacity for NGOs.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingListing(null);
                  setListingModalOpen(true);
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642]"
              >
                <Plus className="h-3.5 w-3.5" />
                Publish First Listing
              </button>
            </div>
          ) : (
            <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] text-xs font-medium text-[#667085]">
                      <th className="px-6 py-3">Listing</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Remaining / Total</th>
                      <th className="px-4 py-3 text-right">Pending Req.</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-6 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef1f4]">
                    {myListings.map((l) => (
                      <tr key={l.id} className="hover:bg-[#fafbfc]">
                        <td className="px-6 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedListingId(l.id)}
                            className="text-left font-medium text-[#111827] hover:text-[#0f4c5c]"
                          >
                            {l.title}
                          </button>
                          <div className="font-mono text-[11px] text-[#667085]">
                            {l.code} · {l.region}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#475467]">{l.category.name}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#111827]">
                          {formatCapacity(l.availability.remainingCapacity, l.availability.unit, l.categoryId)} /{' '}
                          {formatCapacity(l.availability.totalCapacity, l.availability.unit, l.categoryId)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#b45309]">
                          {l.availability.pendingRequestCount}
                        </td>
                        <td className={`px-4 py-3 text-xs capitalize ${LISTING_STATUS_CLASS[l.status]}`}>
                          {l.status}
                        </td>
                        <td className="px-6 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingListing(l);
                                setListingModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#344054] hover:text-[#0f4c5c]"
                            >
                              <Edit3 className="h-3.5 w-3.5" /> Edit
                            </button>
                            {l.status === 'active' ? (
                              <button
                                type="button"
                                disabled={busyActionId !== null}
                                onClick={() => handleStatusChange(l, 'paused')}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#b45309] hover:underline"
                              >
                                <Pause className="h-3.5 w-3.5" /> Pause
                              </button>
                            ) : l.status === 'paused' || l.status === 'draft' ? (
                              <button
                                type="button"
                                disabled={busyActionId !== null}
                                onClick={() => handleStatusChange(l, 'active')}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#15803d] hover:underline"
                              >
                                <Play className="h-3.5 w-3.5" /> Publish
                              </button>
                            ) : null}
                            {l.status !== 'deactivated' ? (
                              <button
                                type="button"
                                disabled={busyActionId !== null}
                                onClick={() => handleStatusChange(l, 'deactivated')}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#667085] hover:text-[#b91c1c]"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Deactivate
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyActionId !== null}
                                onClick={() => handleStatusChange(l, 'active')}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#0f4c5c] hover:underline"
                              >
                                Reactivate
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      ) : null}

      {/* ============================ TAB: REQUESTS ============================ */}
      {tab === 'requests' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-[#edf0f3] p-1">
              {(
                [
                  { id: 'all', label: 'All Requests' },
                  { id: 'incoming', label: 'Incoming (Provider)' },
                  { id: 'outgoing', label: 'Submitted (NGO)' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setRequestScope(s.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    requestScope === s.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#667085] hover:text-[#111827]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {requestsLoading ? (
            <div className="h-48 animate-pulse rounded-xl border border-[#e2e6ea] bg-white" />
          ) : requests.length === 0 ? (
            <div className="rounded-xl border border-[#e2e6ea] bg-white p-10 text-center">
              <p className="text-sm font-medium text-[#111827]">No resource requests yet</p>
              <p className="mt-1 text-xs text-[#667085]">
                Requests submitted by your NGO or directed at your published listings appear here.
              </p>
            </div>
          ) : (
            <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] text-xs font-medium text-[#667085]">
                      <th className="px-6 py-3">Reference &amp; Listing</th>
                      <th className="px-4 py-3">Project / Gap</th>
                      <th className="px-4 py-3">Counterparty</th>
                      <th className="px-4 py-3 text-right">Requested</th>
                      <th className="px-4 py-3">Delivery</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-6 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef1f4]">
                    {requests.map((r) => {
                      const canManageAsOwner = true;
                      const canCancelAsRequester = true;
                      const exceedsRemaining =
                        r.status === 'pending' && r.requestedAmount > r.listingRemainingCapacity;

                      return (
                        <tr key={r.id} className="hover:bg-[#fafbfc]">
                          <td className="px-6 py-3">
                            <button
                              type="button"
                              onClick={() => setSelectedListingId(r.listingId)}
                              className="text-left text-xs font-medium text-[#111827] hover:text-[#0f4c5c]"
                            >
                              {r.listingTitle}
                            </button>
                            <div className="font-mono text-[11px] text-[#667085]">{r.reference}</div>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => onOpenProject(r.projectId)}
                              className="text-left text-xs font-medium text-[#111827] hover:text-[#0f4c5c]"
                            >
                              {r.projectTitle}
                            </button>
                            <div className="text-[11px] text-[#667085]">{r.gapTitle}</div>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#475467]">
                            {r.ngoName} → {r.providerName}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                            <div className="font-semibold text-[#111827]">
                              {formatCapacity(r.requestedAmount, r.unit, r.categoryId)}
                            </div>
                            {exceedsRemaining ? (
                              <div className="text-[10px] text-[#b91c1c]">
                                Only {formatCapacity(r.listingRemainingCapacity, r.unit, r.categoryId)} left
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#475467]">
                            {r.expectedDeliveryDate}
                          </td>
                          <td className={`px-4 py-3 text-xs capitalize ${REQUEST_STATUS_CLASS[r.status]}`}>
                            {r.status}
                          </td>
                          <td className="px-6 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              {canManageAsOwner && r.status === 'pending' ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyActionId !== null || exceedsRemaining}
                                    onClick={() => handleRequestDecision(r, 'approved')}
                                    className="text-xs font-semibold text-[#0f4c5c] hover:underline disabled:opacity-40"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyActionId !== null}
                                    onClick={() => handleRequestDecision(r, 'declined')}
                                    className="text-xs font-medium text-[#b91c1c] hover:underline"
                                  >
                                    Decline
                                  </button>
                                </>
                              ) : null}
                              {canManageAsOwner && r.status === 'approved' ? (
                                <button
                                  type="button"
                                  disabled={busyActionId !== null}
                                  onClick={() => handleRequestDecision(r, 'fulfilled')}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803d] hover:underline"
                                >
                                  <Check className="h-3.5 w-3.5" /> Fulfilled
                                </button>
                              ) : null}
                              {canCancelAsRequester && r.status === 'pending' ? (
                                <button
                                  type="button"
                                  disabled={busyActionId !== null}
                                  onClick={() => handleRequestDecision(r, 'cancelled')}
                                  className="text-xs font-medium text-[#667085] hover:text-[#b91c1c]"
                                >
                                  Cancel
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      ) : null}

      {/* ============================ DETAIL DRAWER ============================ */}
      {selectedListingId ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0f172a]/35"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedListingId(null)}
        >
          <div
            className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-[#e2e6ea] bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#e2e6ea] bg-white px-6 py-4">
              <div className="min-w-0">
                <span className="font-mono text-xs text-[#667085]">
                  {detailListing?.code || 'Loading...'}
                </span>
                <h2 className="truncate font-display text-lg font-semibold text-[#111827]">
                  {detailListing?.title || 'Resource Details'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedListingId(null)}
                aria-label="Close detail panel"
                className="rounded-lg p-1.5 text-[#667085] hover:bg-[#f1f3f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading || !detailListing ? (
              <div className="space-y-4 p-6">
                <div className="h-24 animate-pulse rounded-xl bg-[#f1f3f5]" />
                <div className="h-40 animate-pulse rounded-xl bg-[#f1f3f5]" />
              </div>
            ) : (
              <div className="flex-1 space-y-6 p-6">
                {/* Metadata & Description */}
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                    <span>{detailListing.category.name}</span>
                    <span aria-hidden="true">·</span>
                    <span>{detailListing.region}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`capitalize ${AVAILABILITY_TEXT_CLASS[detailListing.availability.status]}`}>
                      {detailListing.availability.status}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`capitalize ${LISTING_STATUS_CLASS[detailListing.status]}`}>
                      {detailListing.status}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-[#344054]">
                    {detailListing.description}
                  </p>
                  <p className="mt-3 text-xs text-[#667085]">
                    Eligible SDGs:{' '}
                    <span className="font-medium text-[#111827]">
                      {detailListing.sdgGoals
                        .map((id) => `SDG ${id} (${SDG_BY_ID[id]?.shortName || ''})`)
                        .join(' · ')}
                    </span>
                  </p>
                </div>

                {/* Live Capacity Meter */}
                <div className="border-y border-[#eef1f4] py-4">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-medium text-[#111827]">Live Resource Capacity</span>
                    <span className="font-mono font-semibold tabular-nums text-[#0f4c5c]">
                      {formatCapacity(
                        detailListing.availability.remainingCapacity,
                        detailListing.availability.unit,
                        detailListing.categoryId
                      )}{' '}
                      remaining
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#edf0f3]">
                    <div
                      className="h-full rounded-full bg-[#0f4c5c]"
                      style={{
                        width: `${Math.min(
                          100,
                          detailListing.availability.totalCapacity > 0
                            ? Math.round(
                                (detailListing.availability.remainingCapacity /
                                  detailListing.availability.totalCapacity) *
                                  100
                              )
                            : 0
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#667085]">
                    <span>
                      Allocated:{' '}
                      {formatCapacity(
                        detailListing.availability.allocatedCapacity,
                        detailListing.availability.unit,
                        detailListing.categoryId
                      )}
                    </span>
                    <span>
                      Total:{' '}
                      {formatCapacity(
                        detailListing.availability.totalCapacity,
                        detailListing.availability.unit,
                        detailListing.categoryId
                      )}
                    </span>
                  </div>
                </div>

                {/* Category-Specific Specifications */}
                <div className="space-y-2.5 text-xs">
                  <h3 className="font-display text-sm font-semibold text-[#111827]">
                    Specifications
                  </h3>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#eef1f4] pt-3">
                    {detailListing.categoryId === 'funding' && detailListing.fundingDetails ? (
                      <>
                        <div>
                          <dt className="text-[#667085]">Contribution Range</dt>
                          <dd className="mt-0.5 font-mono font-medium tabular-nums text-[#111827]">
                            {formatUsd(detailListing.fundingDetails.minContributionUsd)} –{' '}
                            {formatUsd(detailListing.fundingDetails.maxContributionUsd)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Geographic Restrictions</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.fundingDetails.geographicRestrictions}
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-[#667085]">Funding Conditions</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.fundingDetails.fundingConditions}
                          </dd>
                        </div>
                      </>
                    ) : null}

                    {detailListing.categoryId === 'equipment' && detailListing.equipmentDetails ? (
                      <>
                        <div>
                          <dt className="text-[#667085]">Equipment Name</dt>
                          <dd className="mt-0.5 font-medium text-[#111827]">
                            {detailListing.equipmentDetails.equipmentName}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Condition</dt>
                          <dd className="mt-0.5 capitalize text-[#111827]">
                            {detailListing.equipmentDetails.condition}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Storage Location</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.equipmentDetails.location}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Delivery Availability</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.equipmentDetails.deliveryAvailable
                              ? 'Delivery supported'
                              : 'Pickup from depot'}
                          </dd>
                        </div>
                      </>
                    ) : null}

                    {detailListing.categoryId === 'expertise' && detailListing.expertiseDetails ? (
                      <>
                        <div className="col-span-2">
                          <dt className="text-[#667085]">Specialization</dt>
                          <dd className="mt-0.5 font-medium text-[#111827]">
                            {detailListing.expertiseDetails.specialization}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Engagement Model</dt>
                          <dd className="mt-0.5 capitalize text-[#111827]">
                            {detailListing.expertiseDetails.engagementModel}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Work Mode</dt>
                          <dd className="mt-0.5 capitalize text-[#111827]">
                            {detailListing.expertiseDetails.workMode}
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-[#667085]">Geographic Coverage</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.expertiseDetails.geographicCoverage}
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-[#667085]">Relevant Experience</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.expertiseDetails.experienceSummary}
                          </dd>
                        </div>
                      </>
                    ) : null}

                    {detailListing.categoryId === 'logistics' && detailListing.logisticsDetails ? (
                      <>
                        <div className="col-span-2">
                          <dt className="text-[#667085]">Transport Type</dt>
                          <dd className="mt-0.5 font-medium text-[#111827]">
                            {detailListing.logisticsDetails.transportType}
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-[#667085]">Available Routes</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.logisticsDetails.routes}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Capacity Window</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.logisticsDetails.capacityLabel}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#667085]">Service Dates</dt>
                          <dd className="mt-0.5 font-mono text-[#111827]">
                            {detailListing.logisticsDetails.availableFrom} →{' '}
                            {detailListing.logisticsDetails.availableUntil}
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-[#667085]">Service Regions</dt>
                          <dd className="mt-0.5 text-[#111827]">
                            {detailListing.logisticsDetails.serviceRegions.join(', ')}
                          </dd>
                        </div>
                      </>
                    ) : null}

                    <div>
                      <dt className="text-[#667085]">Published</dt>
                      <dd className="mt-0.5 font-mono text-[#111827]">
                        {detailListing.publishedAt
                          ? detailListing.publishedAt.slice(0, 10)
                          : 'Unpublished draft'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#667085]">Pending Requests</dt>
                      <dd className="mt-0.5 font-mono text-[#111827]">
                        {detailListing.availability.pendingRequestCount}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Provider Profile (live from Directory) */}
                <div className="rounded-xl bg-[#f7f8f9] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <PartnerAvatar
                        src={detailListing.provider.avatarUrl}
                        name={detailListing.provider.name}
                        role={detailListing.provider.role}
                        sizeClass="h-11 w-11"
                      />
                      <div>
                        <p className="text-[11px] text-[#667085]">
                          {ROLE_LABELS[detailListing.provider.role]} · {detailListing.provider.country}
                        </p>
                        <p className="font-display text-sm font-semibold text-[#111827]">
                          {detailListing.provider.name}
                        </p>
                        <p className="text-xs text-[#475467]">
                          {detailListing.provider.organization}
                        </p>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div className="font-semibold text-[#111827]">
                        {detailListing.provider.reliabilityPct}%
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        {detailListing.provider.completedCollaborations} completed
                      </div>
                    </div>
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-[#475467]">
                    {detailListing.provider.summary}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="font-mono text-[11px] text-[#667085]">
                      {detailListing.provider.email}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedListingId(null);
                        onOpenDirectory(detailListing.provider.id);
                      }}
                      className="inline-flex items-center gap-1 font-semibold text-[#0f4c5c] hover:underline"
                    >
                      Directory Profile <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Scoped Requests on this Listing */}
                {detailRequests.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="font-display text-sm font-semibold text-[#111827]">
                      Requests on This Listing
                    </h3>
                    <div className="divide-y divide-[#eef1f4] border-t border-[#eef1f4]">
                      {detailRequests.map((r) => (
                        <div key={r.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                          <div>
                            <p className="font-medium text-[#111827]">
                              {r.projectTitle} ({r.reference})
                            </p>
                            <p className="text-[#667085]">
                              {r.ngoName} · {formatCapacity(r.requestedAmount, r.unit, r.categoryId)} · Due{' '}
                              {r.expectedDeliveryDate}
                            </p>
                          </div>
                          <span className={`capitalize ${REQUEST_STATUS_CLASS[r.status]}`}>
                            {r.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {/* Drawer Footer CTA */}
            {detailListing ? (
              <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e6ea] bg-white px-6 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingListing(detailListing);
                      setListingModalOpen(true);
                    }}
                    className="rounded-lg border border-[#cbd2d9] bg-white px-3.5 py-2 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9] whitespace-nowrap"
                  >
                    Edit Listing
                  </button>
                  {detailListing.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(detailListing, 'paused')}
                      className="rounded-lg border border-[#cbd2d9] bg-white px-3.5 py-2 text-xs font-medium text-[#b45309] hover:bg-amber-50 whitespace-nowrap"
                    >
                      Pause
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(detailListing, 'active')}
                      className="rounded-lg border border-[#cbd2d9] bg-white px-3.5 py-2 text-xs font-medium text-[#15803d] hover:bg-emerald-50 whitespace-nowrap"
                    >
                      Publish
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {detailListing.status === 'active' &&
                  detailListing.availability.remainingCapacity > 0 ? (
                    <>
                      {onLaunchCollaboration ? (
                        <button
                          type="button"
                          onClick={() => {
                            const target = detailListing;
                            setSelectedListingId(null);
                            onLaunchCollaboration(target);
                          }}
                          className="rounded-lg border border-[#0f4c5c] bg-white px-4 py-2 text-xs font-semibold text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap"
                        >
                          Launch Collaboration
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setRequestModalListing(detailListing)}
                        className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] whitespace-nowrap"
                      >
                        Request Resource
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-[#667085]">
                      Not currently accepting requests
                    </span>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Listing Form Modal */}
      <ListingFormModal
        open={listingModalOpen}
        partners={state.partners}
        authToken={authToken}
        editingListing={editingListing}
        defaultCategory={
          authUser?.role === 'donor'
            ? 'funding'
            : authUser?.role === 'expert'
            ? 'expertise'
            : 'equipment'
        }
        onClose={() => {
          setListingModalOpen(false);
          setEditingListing(null);
        }}
        onSaved={handleListingSaved}
      />

      {/* Resource Request Modal */}
      <ResourceRequestModal
        open={Boolean(requestModalListing)}
        listing={requestModalListing}
        projects={state.projects}
        authToken={authToken}
        defaultProjectId={targetProjectId}
        defaultGapId={targetGapId}
        onClose={() => setRequestModalListing(null)}
        onSubmitted={handleRequestSubmitted}
      />
    </div>
  );
}
