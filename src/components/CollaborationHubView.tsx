import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Columns3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  LayoutList,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatUsd, ROLE_LABELS } from '../sdgCatalog';
import type {
  AppState,
  AuthUser,
  Collaboration,
  CollaborationEvidence,
  CollaborationStatus,
  GapType,
  MilestoneStatus,
} from '../types';
import {
  CollaborationDialogs,
  type CounterModalState,
  type ReasonModalState,
  type ReviseModalState,
} from './collaboration/CollaborationDialogs';
import { CollaborationPipelineBoard } from './collaboration/CollaborationPipelineBoard';
import {
  exportCollaborationsCsv,
  formatBytes,
  formatDate,
  formatDateTime,
  getCollabMetrics,
  getDueStatus,
  getLifecycleStepIndex,
  LIFECYCLE_STAGES,
  matchesQuickFilter,
  MILESTONE_STATUS_LABELS,
  QUICK_FILTER_LABELS,
  SORT_LABELS,
  sortCollaborations,
  STATUS_LABELS,
  STATUS_TEXT_COLOR,
  type QuickFilter,
  type SortOption,
  type WorkspaceTab,
} from './collaboration/collabUtils';

interface CollaborationHubViewProps {
  state: AppState;
  authUser?: AuthUser | null;
  authToken?: string | null;
  initialPartnerId?: string;
  initialProjectId?: string;
  initialCollabId?: string;
  createSignal?: number;
  onRefreshState: (nextState: AppState) => void;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
  onOpenCreateModal: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenVerification?: (collaborationId: string) => void;
  onClearFilters: () => void;
}

type ActivityFilter = 'all' | 'proposals' | 'approvals' | 'milestones' | 'evidence' | 'updates';

const ACTIVITY_FILTER_MATCH: Record<ActivityFilter, (eventType: string) => boolean> = {
  all: () => true,
  proposals: (t) =>
    ['proposal_sent', 'proposal_accepted', 'proposal_declined', 'counter_proposed', 'counter_accepted', 'proposal_revised'].includes(t),
  approvals: (t) =>
    ['commitment_approved', 'commitment_confirmed', 'work_started', 'partially_fulfilled', 'resource_delivered', 'verification_completed', 'disputed', 'cancelled'].includes(t),
  milestones: (t) => t.startsWith('milestone_'),
  evidence: (t) => t === 'evidence_added',
  updates: (t) => t === 'update_posted' || t === 'collaboration_created',
};

export function CollaborationHubView({
  state,
  authToken = null,
  initialPartnerId,
  initialProjectId,
  initialCollabId,
  onRefreshState,
  onOpenCreateModal,
  onOpenProject,
  onOpenVerification,
  onClearFilters,
}: CollaborationHubViewProps) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Instant client-side discovery controls
  const [viewMode, setViewMode] = useState<'workspace' | 'board'>('workspace');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [projectFilter, setProjectFilter] = useState<string>(initialProjectId || 'all');
  const [sortBy, setSortBy] = useState<SortOption>('updated');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialCollabId || null);
  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');

  // Inline edit collaboration details
  const [editingDetails, setEditingDetails] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editProblem, setEditProblem] = useState('');
  const [editResources, setEditResources] = useState('');
  const [editOutcomes, setEditOutcomes] = useState('');
  const [confirmDeleteDraft, setConfirmDeleteDraft] = useState(false);

  // Sub-modals
  const [reasonModal, setReasonModal] = useState<ReasonModalState | null>(null);
  const [counterModal, setCounterModal] = useState<CounterModalState | null>(null);
  const [reviseModal, setReviseModal] = useState<ReviseModalState | null>(null);

  // Inline updates form
  const [updateText, setUpdateText] = useState('');

  // Invite partner form
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invPartnerId, setInvPartnerId] = useState(state.partners[0]?.id || '');
  const [invType, setInvType] = useState<GapType>('funding');
  const [invAmountUsd, setInvAmountUsd] = useState('25000');
  const [invHours, setInvHours] = useState('0');
  const [invQty, setInvQty] = useState('1');
  const [invUnit, setInvUnit] = useState('USD');
  const [invDate, setInvDate] = useState(
    new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10)
  );
  const [invMessage, setInvMessage] = useState('');

  // Milestone create & inline drafts
  const [msOpen, setMsOpen] = useState(false);
  const [msTitle, setMsTitle] = useState('');
  const [msDesc, setMsDesc] = useState('');
  const [msPartnerId, setMsPartnerId] = useState('');
  const [msDueDate, setMsDueDate] = useState(
    new Date(Date.now() + 25 * 86400_000).toISOString().slice(0, 10)
  );
  const [msNoteDrafts, setMsNoteDrafts] = useState<Record<string, string>>({});
  const [msReviewDrafts, setMsReviewDrafts] = useState<Record<string, string>>({});

  // Evidence form
  const [evKind, setEvKind] = useState<'link' | 'file'>('link');
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evUrl, setEvUrl] = useState('');
  const [evMilestoneId, setEvMilestoneId] = useState('');
  const [evContribId, setEvContribId] = useState('');
  const [evFile, setEvFile] = useState<{
    originalFilename: string;
    mimeType: string;
    contentBase64: string;
    sizeBytes: number;
  } | null>(null);

  // Sync external navigation filters
  useEffect(() => {
    if (initialProjectId) setProjectFilter(initialProjectId);
  }, [initialProjectId]);

  useEffect(() => {
    if (initialCollabId) {
      setSelectedId(initialCollabId);
      setViewMode('workspace');
    }
  }, [initialCollabId]);

  const baseList = useMemo(() => {
    return state.collaborations.filter((c) => {
      if (initialPartnerId && !c.contributions.some((ct) => ct.partnerId === initialPartnerId)) {
        return false;
      }
      if (projectFilter !== 'all' && c.projectId !== projectFilter) return false;
      return true;
    });
  }, [state.collaborations, initialPartnerId, projectFilter]);

  const filterCounts = useMemo(() => {
    const counts: Record<QuickFilter, number> = {
      all: baseList.length,
      needs_action: 0,
      in_progress: 0,
      proposed: 0,
      disputed: 0,
      verified: 0,
    };
    for (const c of baseList) {
      if (matchesQuickFilter(c, 'needs_action')) counts.needs_action += 1;
      if (matchesQuickFilter(c, 'in_progress')) counts.in_progress += 1;
      if (matchesQuickFilter(c, 'proposed')) counts.proposed += 1;
      if (matchesQuickFilter(c, 'disputed')) counts.disputed += 1;
      if (matchesQuickFilter(c, 'verified')) counts.verified += 1;
    }
    return counts;
  }, [baseList]);

  const filteredCollaborations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = baseList.filter((c) => {
      if (!matchesQuickFilter(c, quickFilter)) return false;
      if (!q) return true;
      const hay = [
        c.code,
        c.title,
        c.projectTitle,
        c.ngoName,
        c.region,
        c.country,
        c.coordinatorName,
        ...c.contributions.map((ct) => `${ct.partnerName} ${ct.partnerOrganization}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    return sortCollaborations(matched, sortBy);
  }, [baseList, quickFilter, search, sortBy]);

  // Ensure selectedId stays valid against filtered list
  const activeCollab: Collaboration | null = useMemo(() => {
    if (selectedId) {
      const found = filteredCollaborations.find((c) => c.id === selectedId);
      if (found) return found;
      const fallback = state.collaborations.find((c) => c.id === selectedId);
      if (fallback && viewMode === 'workspace' && filteredCollaborations.length > 0) {
        return filteredCollaborations[0];
      }
      return fallback || null;
    }
    return filteredCollaborations[0] || null;
  }, [filteredCollaborations, selectedId, state.collaborations, viewMode]);

  // Reset collab-scoped drafts whenever active collaboration changes
  useEffect(() => {
    setEditingDetails(false);
    setConfirmDeleteDraft(false);
    setInviteOpen(false);
    setMsOpen(false);
    setEvMilestoneId('');
    setEvContribId('');
    setActivityFilter('all');
    if (activeCollab) {
      setMsPartnerId(activeCollab.contributions[0]?.partnerId || '');
    } else {
      setMsPartnerId('');
    }
  }, [activeCollab?.id]);

  // Hub-level KPIs from live state
  const hubKpis = useMemo(() => {
    const total = state.collaborations.length;
    let actionCount = 0;
    let committedUsd = 0;
    let totalRequestedUsd = 0;
    let verifiedCount = 0;
    let pendingProposals = 0;
    let overdueMilestones = 0;

    for (const c of state.collaborations) {
      const m = getCollabMetrics(c);
      if (m.needsAction) actionCount += 1;
      committedUsd += m.committedUsd;
      totalRequestedUsd += m.totalRequestedUsd;
      if (c.status === 'verified') verifiedCount += 1;
      pendingProposals += m.proposedCount;
      overdueMilestones += m.overdueMilestonesCount;
    }

    return {
      total,
      actionCount,
      committedUsd,
      totalRequestedUsd,
      verifiedCount,
      pendingProposals,
      overdueMilestones,
      commitmentPct:
        totalRequestedUsd > 0 ? Math.round((committedUsd / totalRequestedUsd) * 100) : 0,
    };
  }, [state.collaborations]);

  const activeMetrics = useMemo(
    () => (activeCollab ? getCollabMetrics(activeCollab) : null),
    [activeCollab]
  );

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4500);
  };

  const makeHeaders = (json = true): Record<string, string> => {
    const h: Record<string, string> = {};
    if (json) h['Content-Type'] = 'application/json';
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  };

  const syncAfterMutation = (data: { collaboration?: Collaboration; state?: AppState }) => {
    if (data.state) onRefreshState(data.state);
    if (data.collaboration) setSelectedId(data.collaboration.id);
  };

  const startEditingDetails = () => {
    if (!activeCollab) return;
    setEditTitle(activeCollab.title);
    setEditDate(activeCollab.expectedCompletionDate);
    setEditProblem(activeCollab.problemDescription);
    setEditResources(activeCollab.requiredResources);
    setEditOutcomes(activeCollab.targetOutcomes);
    setEditingDetails(true);
  };

  const handleSaveDetails = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCollab) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(`/api/collaborations/${activeCollab.id}`, {
        method: 'PATCH',
        headers: makeHeaders(true),
        body: JSON.stringify({
          title: editTitle.trim(),
          expectedCompletionDate: editDate,
          problemDescription: editProblem.trim(),
          requiredResources: editResources.trim(),
          targetOutcomes: editOutcomes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update collaboration details.');
      syncAfterMutation(data);
      setEditingDetails(false);
      flashNotice('Collaboration details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteDraft = async () => {
    if (!activeCollab) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(`/api/collaborations/${activeCollab.id}`, {
        method: 'DELETE',
        headers: makeHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete collaboration.');
      setSelectedId(null);
      setConfirmDeleteDraft(false);
      if (data.state) onRefreshState(data.state);
      flashNotice('Draft collaboration removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleBulkTransition = async (
    fromStatus: 'draft' | 'accepted',
    toStatus: 'proposed' | 'approved'
  ) => {
    if (!activeCollab) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(
        `/api/collaborations/${activeCollab.id}/contributions/bulk-transition`,
        {
          method: 'POST',
          headers: makeHeaders(true),
          body: JSON.stringify({ fromStatus, toStatus }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk action failed.');
      syncAfterMutation(data);
      const skippedCount = Array.isArray(data.skipped) ? data.skipped.length : 0;
      if (skippedCount > 0) {
        setError(`Updated ${data.updatedCount}, skipped ${skippedCount}: ${data.skipped.join(' | ')}`);
      } else {
        flashNotice(
          `Updated ${data.updatedCount} contribution${data.updatedCount === 1 ? '' : 's'} to ${STATUS_LABELS[toStatus]}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk action failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleTransition = async (
    collabId: string,
    contribId: string,
    status: CollaborationStatus,
    reason?: string
  ) => {
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(
        `/api/collaborations/${collabId}/contributions/${contribId}/transition`,
        {
          method: 'POST',
          headers: makeHeaders(true),
          body: JSON.stringify({ status, reason }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update status.');
      syncAfterMutation(data);
      flashNotice(`Updated contribution to ${STATUS_LABELS[status]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transition failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAcceptCounter = async (collabId: string, contribId: string) => {
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(
        `/api/collaborations/${collabId}/contributions/${contribId}/accept-counter`,
        {
          method: 'POST',
          headers: makeHeaders(false),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not accept counter-proposal.');
      syncAfterMutation(data);
      flashNotice('Accepted counter-proposal terms.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitCounter = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCollab || !counterModal) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(
        `/api/collaborations/${activeCollab.id}/contributions/${counterModal.contrib.id}/counter`,
        {
          method: 'POST',
          headers: makeHeaders(true),
          body: JSON.stringify({
            amountUsd: Number(counterModal.amountUsd) || 0,
            hours: Number(counterModal.hours) || 0,
            quantity: Number(counterModal.quantity) || 0,
            unit: counterModal.unit,
            expectedDeliveryDate: counterModal.expectedDeliveryDate,
            note: counterModal.note,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit counter-proposal.');
      syncAfterMutation(data);
      setCounterModal(null);
      flashNotice('Counter-proposal saved for review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Counter-proposal failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitRevise = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCollab || !reviseModal) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(
        `/api/collaborations/${activeCollab.id}/contributions/${reviseModal.contrib.id}/revise`,
        {
          method: 'POST',
          headers: makeHeaders(true),
          body: JSON.stringify({
            amountUsd: Number(reviseModal.amountUsd) || 0,
            hours: Number(reviseModal.hours) || 0,
            quantity: Number(reviseModal.quantity) || 0,
            unit: reviseModal.unit,
            expectedDeliveryDate: reviseModal.expectedDeliveryDate,
            proposalMessage: reviseModal.proposalMessage,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send revised proposal.');
      syncAfterMutation(data);
      setReviseModal(null);
      flashNotice('Revised proposal sent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revision failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePostUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCollab || !updateText.trim()) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(`/api/collaborations/${activeCollab.id}/updates`, {
        method: 'POST',
        headers: makeHeaders(true),
        body: JSON.stringify({ message: updateText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not post update.');
      syncAfterMutation(data);
      setUpdateText('');
      flashNotice('Update posted to timeline.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleInvitePartner = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCollab) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(`/api/collaborations/${activeCollab.id}/contributions`, {
        method: 'POST',
        headers: makeHeaders(true),
        body: JSON.stringify({
          partnerId: invPartnerId,
          contributionType: invType,
          amountUsd: Number(invAmountUsd) || 0,
          hours: Number(invHours) || 0,
          quantity: Number(invQty) || 0,
          unit: invUnit,
          expectedDeliveryDate: invDate,
          proposalMessage: invMessage,
          sendImmediately: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send partner proposal.');
      syncAfterMutation(data);
      setInviteOpen(false);
      setInvMessage('');
      flashNotice('Proposal sent to partner.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invite failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateMilestone = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCollab) return;
    setBusyAction(true);
    setError('');
    try {
      const targetPartnerId =
        activeCollab.contributions.some((c) => c.partnerId === msPartnerId)
          ? msPartnerId
          : activeCollab.contributions[0]?.partnerId;
      const res = await fetch(`/api/collaborations/${activeCollab.id}/milestones`, {
        method: 'POST',
        headers: makeHeaders(true),
        body: JSON.stringify({
          title: msTitle.trim(),
          description: msDesc.trim(),
          assignedPartnerId: targetPartnerId,
          dueDate: msDueDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create milestone.');
      syncAfterMutation(data);
      setMsOpen(false);
      setMsTitle('');
      setMsDesc('');
      flashNotice('Milestone created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Milestone creation failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleUpdateMilestone = async (
    milestoneId: string,
    patch: {
      status?: MilestoneStatus;
      progressPct?: number;
      partnerNote?: string;
      coordinatorReviewNote?: string;
    }
  ) => {
    if (!activeCollab) return;
    setBusyAction(true);
    setError('');
    try {
      const res = await fetch(
        `/api/collaborations/${activeCollab.id}/milestones/${milestoneId}`,
        {
          method: 'PATCH',
          headers: makeHeaders(true),
          body: JSON.stringify(patch),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update milestone.');
      syncAfterMutation(data);
      flashNotice('Milestone updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Milestone update failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setEvFile(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Selected file exceeds the 5 MB limit.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setEvFile({
        originalFilename: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: result,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleAddEvidence = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCollab) return;
    if (evKind === 'file' && !evFile) {
      setError('Select a file to upload.');
      return;
    }
    setBusyAction(true);
    setError('');
    try {
      const body =
        evKind === 'link'
          ? {
              kind: 'link',
              title: evTitle,
              description: evDesc,
              url: evUrl,
              milestoneId: evMilestoneId || undefined,
              contributionId: evContribId || undefined,
            }
          : {
              kind: 'file',
              title: evTitle,
              description: evDesc,
              milestoneId: evMilestoneId || undefined,
              contributionId: evContribId || undefined,
              originalFilename: evFile!.originalFilename,
              mimeType: evFile!.mimeType,
              contentBase64: evFile!.contentBase64,
            };
      const res = await fetch(`/api/collaborations/${activeCollab.id}/evidence`, {
        method: 'POST',
        headers: makeHeaders(true),
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not attach evidence.');
      syncAfterMutation(data);
      setEvTitle('');
      setEvDesc('');
      setEvUrl('');
      setEvFile(null);
      setEvMilestoneId('');
      setEvContribId('');
      flashNotice('Evidence attached.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDownloadEvidence = async (ev: CollaborationEvidence) => {
    if (!activeCollab) return;
    try {
      const res = await fetch(
        `/api/collaborations/${activeCollab.id}/evidence/${ev.id}/file`,
        { headers: makeHeaders(false) }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Download failed.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ev.originalFilename || 'attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download file.');
    }
  };

  const handleDeleteEvidence = async (evId: string) => {
    if (!activeCollab) return;
    setBusyAction(true);
    try {
      const res = await fetch(`/api/collaborations/${activeCollab.id}/evidence/${evId}`, {
        method: 'DELETE',
        headers: makeHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete evidence.');
      syncAfterMutation(data);
      flashNotice('Evidence removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const lifecycleStep = activeCollab ? getLifecycleStepIndex(activeCollab.status) : -1;
  const activeDue = activeCollab
    ? getDueStatus(
        activeCollab.expectedCompletionDate,
        activeCollab.status === 'verified' || activeCollab.status === 'cancelled'
      )
    : null;

  const canDeleteActive =
    activeCollab &&
    ['draft', 'cancelled'].includes(activeCollab.status) &&
    !activeCollab.contributions.some((c) => c.capacityReserved);

  const filteredActivity = useMemo(() => {
    if (!activeCollab) return [];
    const fn = ACTIVITY_FILTER_MATCH[activityFilter];
    return activeCollab.activity.filter((ev) => fn(ev.eventType));
  }, [activeCollab, activityFilter]);

  return (
    <div className="space-y-5">
      {/* Unified KPI Strip (Single-Elevation, Hairline Dividers) */}
      <section
        aria-label="Collaboration Hub Summary"
        className="grid grid-cols-2 divide-y divide-[#e2e6ea] rounded-xl border border-[#e2e6ea] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Active Coalitions</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-[#111827]">
            {hubKpis.total}
          </p>
          <p className="mt-1 text-[11px] text-[#667085]">
            {hubKpis.pendingProposals} pending proposal{hubKpis.pendingProposals === 1 ? '' : 's'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Needs Action</p>
          <p
            className={`mt-1.5 font-display text-2xl font-semibold tabular-nums ${
              hubKpis.actionCount > 0 ? 'text-[#b45309]' : 'text-[#15803d]'
            }`}
          >
            {hubKpis.actionCount}
          </p>
          <p className="mt-1 text-[11px] text-[#667085]">
            {hubKpis.overdueMilestones > 0
              ? `${hubKpis.overdueMilestones} overdue milestone${hubKpis.overdueMilestones === 1 ? '' : 's'}`
              : 'All milestones on schedule'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Committed Value</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-[#0f4c5c]">
            {formatUsd(hubKpis.committedUsd, true)}
            <span className="ml-1.5 font-mono text-xs font-normal text-[#667085]">
              / {formatUsd(hubKpis.totalRequestedUsd, true)}
            </span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e9edf1]">
            <div
              className="h-full rounded-full bg-[#0f4c5c]"
              style={{ width: `${Math.min(100, hubKpis.commitmentPct)}%` }}
            />
          </div>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#667085]">Verified Coalitions</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-[#15803d]">
            {hubKpis.verifiedCount}
          </p>
          <p className="mt-1 text-[11px] text-[#667085]">
            {hubKpis.total > 0
              ? `${Math.round((hubKpis.verifiedCount / hubKpis.total) * 100)}% completed & audited`
              : 'No collaborations yet'}
          </p>
        </div>
      </section>

      {/* Toolbar: Quick Filters, Search, Sort, View Toggle, Export */}
      <section className="rounded-xl border border-[#e2e6ea] bg-white p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#f1f3f5] p-1">
            {(['all', 'needs_action', 'in_progress', 'proposed', 'disputed', 'verified'] as const).map(
              (f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setQuickFilter(f)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    quickFilter === f
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#667085] hover:text-[#111827]'
                  }`}
                >
                  <span>{QUICK_FILTER_LABELS[f]}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                    {filterCounts[f]}
                  </span>
                </button>
              )
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 rounded-lg bg-[#f1f3f5] p-1">
              <button
                type="button"
                onClick={() => setViewMode('workspace')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  viewMode === 'workspace'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#667085] hover:text-[#111827]'
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" />
                Workspace
              </button>
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  viewMode === 'board'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#667085] hover:text-[#111827]'
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                Pipeline Board
              </button>
            </div>
            <button
              type="button"
              onClick={() => exportCollaborationsCsv(filteredCollaborations)}
              disabled={filteredCollaborations.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-[#eef1f4] pt-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, coalition, project, partner, or country..."
              className="w-full rounded-lg border border-[#cbd2d9] bg-white py-1.5 pr-8 pl-8 text-xs text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#667085] hover:text-[#111827]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
            className="rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
          >
            <option value="all">All Projects</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label="Sort collaborations"
            className="rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
          >
            {(Object.keys(SORT_LABELS) as SortOption[]).map((opt) => (
              <option key={opt} value={opt}>
                Sort: {SORT_LABELS[opt]}
              </option>
            ))}
          </select>

          {(initialPartnerId || projectFilter !== 'all' || quickFilter !== 'all' || search) ? (
            <button
              type="button"
              onClick={() => {
                setQuickFilter('all');
                setProjectFilter('all');
                setSearch('');
                onClearFilters();
              }}
              className="text-xs font-medium text-[#0f4c5c] hover:underline whitespace-nowrap"
            >
              Reset filters
            </button>
          ) : null}
        </div>
      </section>

      {error ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-red-700 hover:text-red-900">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      {viewMode === 'board' ? (
        <CollaborationPipelineBoard
          collaborations={filteredCollaborations}
          selectedId={activeCollab?.id || null}
          onSelect={(id) => {
            setSelectedId(id);
            setViewMode('workspace');
          }}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Coalition Queue */}
          <section className="space-y-2 lg:col-span-4">
            <div className="flex items-center justify-between px-1 text-xs text-[#667085]">
              <span>
                {filteredCollaborations.length} coalition
                {filteredCollaborations.length === 1 ? '' : 's'}
              </span>
              {initialPartnerId ? (
                <span className="truncate font-medium text-[#0f4c5c]">
                  Partner: {state.partners.find((p) => p.id === initialPartnerId)?.name || initialPartnerId}
                </span>
              ) : null}
            </div>

            {filteredCollaborations.length === 0 ? (
              <div className="rounded-xl border border-[#e2e6ea] bg-white p-8 text-center">
                <p className="text-sm font-medium text-[#111827]">No matching collaborations</p>
                <p className="mt-1 text-xs text-[#667085]">
                  Adjust your filters or start a new multi-partner coalition.
                </p>
                <button
                  type="button"
                  onClick={onOpenCreateModal}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Collaboration
                </button>
              </div>
            ) : (
              <div className="max-h-[calc(100vh-220px)] space-y-2 overflow-y-auto pr-0.5">
                {filteredCollaborations.map((c) => {
                  const selected = c.id === activeCollab?.id;
                  const m = getCollabMetrics(c);
                  const due = getDueStatus(
                    c.expectedCompletionDate,
                    c.status === 'verified' || c.status === 'cancelled'
                  );
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(c.id);
                        setTab('overview');
                      }}
                      className={`w-full rounded-xl border p-4 text-left transition-colors ${
                        selected
                          ? 'border-[#0f4c5c] bg-[#f4f9fa]'
                          : 'border-[#e2e6ea] bg-white hover:border-[#94a3b8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-[#667085]">{c.code}</span>
                        <span className={`font-semibold ${STATUS_TEXT_COLOR[c.status]}`}>
                          {STATUS_LABELS[c.status]}
                        </span>
                      </div>
                      <h3 className="mt-1 font-display text-sm font-semibold leading-snug text-[#111827] line-clamp-2">
                        {c.title}
                      </h3>
                      <div className="mt-1 text-xs text-[#667085] truncate">
                        {c.projectTitle} · {c.country}
                      </div>
                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#475467]">
                        <span>
                          {m.partnerCount} partner{m.partnerCount === 1 ? '' : 's'}
                          {' · '}
                          <span className="font-mono tabular-nums">
                            {formatUsd(m.totalRequestedUsd, true)}
                          </span>
                        </span>
                        <span className="font-mono font-medium tabular-nums">{c.progressPct}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e6ea]">
                        <div
                          className="h-full rounded-full bg-[#0f4c5c]"
                          style={{ width: `${Math.min(100, c.progressPct)}%` }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                        <span className={due.tone}>{due.label}</span>
                        {m.needsAction ? (
                          <span className="font-medium text-[#0f4c5c] truncate">Action ready</span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Workspace */}
          <section className="lg:col-span-8">
            {!activeCollab || !activeMetrics ? (
              <div className="rounded-xl border border-[#e2e6ea] bg-white p-12 text-center">
                <p className="text-sm font-medium text-[#111827]">Select a collaboration</p>
                <p className="mt-1 text-xs text-[#667085]">
                  Choose a coalition on the left to manage partner proposals, milestones, and evidence.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#e2e6ea] bg-white">
                {/* Workspace Header */}
                <div className="border-b border-[#eef1f4] px-6 py-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                        <span className="font-mono">{activeCollab.code}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${STATUS_TEXT_COLOR[activeCollab.status]}`}>
                          {STATUS_LABELS[activeCollab.status]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {activeCollab.region} ({activeCollab.country})
                        </span>
                        {activeDue ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={activeDue.tone}>{activeDue.label}</span>
                          </>
                        ) : null}
                      </div>
                      <h2 className="mt-1 font-display text-xl font-semibold text-[#111827] headline-balance">
                        {activeCollab.title}
                      </h2>
                      <div className="mt-1 text-xs text-[#475467]">
                        Project:{' '}
                        <button
                          type="button"
                          onClick={() => onOpenProject(activeCollab.projectId)}
                          className="font-medium text-[#0f4c5c] hover:underline"
                        >
                          {activeCollab.projectTitle}
                        </button>
                        {' · '}Lead: {activeCollab.coordinatorName}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={startEditingDetails}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {canDeleteActive ? (
                        confirmDeleteDraft ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleDeleteDraft()}
                              className="rounded-lg bg-red-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDraft(false)}
                              className="rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#475467]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDraft(true)}
                            aria-label="Delete draft collaboration"
                            className="rounded-lg border border-[#cbd2d9] bg-white p-1.5 text-[#667085] hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      ) : null}
                      <div className="ml-2 text-right">
                        <div className="text-[11px] text-[#667085]">Progress</div>
                        <div className="font-mono text-lg font-semibold tabular-nums text-[#111827]">
                          {activeCollab.progressPct}%
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Lifecycle Stage Stepper */}
                  {lifecycleStep >= 0 ? (
                    <div className="mt-4 grid grid-cols-4 gap-1.5 sm:grid-cols-8">
                      {LIFECYCLE_STAGES.map((stage, idx) => {
                        const done = idx < lifecycleStep;
                        const current = idx === lifecycleStep;
                        return (
                          <div key={stage.key} className="space-y-1">
                            <div
                              className={`h-1.5 w-full rounded-full ${
                                done || current ? 'bg-[#0f4c5c]' : 'bg-[#e6eaee]'
                              }`}
                            />
                            <div
                              className={`truncate text-[10px] ${
                                current
                                  ? 'font-semibold text-[#0f4c5c]'
                                  : done
                                  ? 'text-[#344054]'
                                  : 'text-[#667085]'
                              }`}
                            >
                              {stage.label}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#e9edf1]">
                      <div
                        className="h-full rounded-full bg-[#b91c1c]"
                        style={{ width: `${Math.min(100, activeCollab.progressPct)}%` }}
                      />
                    </div>
                  )}

                  {/* Next Action Prompt */}
                  {activeMetrics.nextAction ? (
                    <div
                      className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-2.5 text-xs ${
                        activeMetrics.nextAction.tone === 'critical'
                          ? 'bg-red-50 text-red-900'
                          : activeMetrics.nextAction.tone === 'warning'
                          ? 'bg-amber-50 text-amber-900'
                          : activeMetrics.nextAction.tone === 'positive'
                          ? 'bg-emerald-50 text-emerald-900'
                          : 'bg-[#f4f9fa] text-[#0f4c5c]'
                      }`}
                    >
                      <span className="font-medium">{activeMetrics.nextAction.summary}</span>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => {
                          const bulk = activeMetrics.nextAction?.bulk;
                          if (bulk) {
                            void handleBulkTransition(bulk.fromStatus, bulk.toStatus);
                          } else if (activeMetrics.nextAction) {
                            setTab(activeMetrics.nextAction.tab);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-white px-3 py-1 text-xs font-semibold text-[#111827] border border-[#cbd2d9] hover:bg-[#f7f8f9] whitespace-nowrap shrink-0"
                      >
                        <span>{activeMetrics.nextAction.cta}</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  ) : null}

                  {/* Streamlined 5-Tab Bar */}
                  <div className="mt-4 flex gap-1 overflow-x-auto rounded-lg bg-[#edf0f3] p-1">
                    {(
                      [
                        { id: 'overview', label: 'Overview' },
                        {
                          id: 'partners',
                          label: `Partners & Proposals (${activeCollab.contributions.length})`,
                        },
                        {
                          id: 'milestones',
                          label: `Milestones (${activeMetrics.completedMilestonesCount}/${activeCollab.milestones.length})`,
                        },
                        { id: 'evidence', label: `Evidence (${activeCollab.evidence.length})` },
                        { id: 'activity', label: `Activity (${activeCollab.activity.length})` },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTab(item.id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          tab === item.id
                            ? 'bg-white text-[#111827] shadow-xs'
                            : 'text-[#667085] hover:text-[#111827]'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Inline Edit Panel */}
                {editingDetails ? (
                  <form
                    onSubmit={handleSaveDetails}
                    className="space-y-3 border-b border-[#e2e6ea] bg-[#fafbfc] px-6 py-5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-[#111827]">Edit Collaboration Details</h3>
                      <button
                        type="button"
                        onClick={() => setEditingDetails(false)}
                        className="text-xs text-[#667085] hover:text-[#111827]"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <label className="block sm:col-span-2">
                        <span className="text-[11px] font-medium text-[#475467]">Title</span>
                        <input
                          type="text"
                          required
                          minLength={4}
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-medium text-[#475467]">Target Date</span>
                        <input
                          type="date"
                          required
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </label>
                      <label className="block sm:col-span-3">
                        <span className="text-[11px] font-medium text-[#475467]">Problem Description</span>
                        <textarea
                          rows={2}
                          required
                          minLength={10}
                          value={editProblem}
                          onChange={(e) => setEditProblem(e.target.value)}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </label>
                      <label className="block sm:col-span-3">
                        <span className="text-[11px] font-medium text-[#475467]">Required Resources</span>
                        <input
                          type="text"
                          required
                          value={editResources}
                          onChange={(e) => setEditResources(e.target.value)}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </label>
                      <label className="block sm:col-span-3">
                        <span className="text-[11px] font-medium text-[#475467]">Target Outcomes</span>
                        <textarea
                          rows={2}
                          required
                          value={editOutcomes}
                          onChange={(e) => setEditOutcomes(e.target.value)}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </label>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingDetails(false)}
                        className="rounded-lg border border-[#cbd2d9] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busyAction}
                        className="rounded-lg bg-[#0f4c5c] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50"
                      >
                        Save Changes
                      </button>
                    </div>
                  </form>
                ) : null}

                {/* Tab Content */}
                <div className="p-6">
                  {/* 1. OVERVIEW */}
                  {tab === 'overview' ? (
                    <div className="space-y-6">
                      <div className="grid grid-cols-2 gap-4 border-b border-[#eef1f4] pb-5 sm:grid-cols-4">
                        <div>
                          <div className="text-[11px] text-[#667085]">Requested Value</div>
                          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#111827]">
                            {formatUsd(activeMetrics.totalRequestedUsd)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#667085]">Reserved / Committed</div>
                          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#0f4c5c]">
                            {formatUsd(activeMetrics.committedUsd)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#667085]">Verified Value</div>
                          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#15803d]">
                            {formatUsd(activeMetrics.verifiedUsd)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#667085]">Specialist Hours</div>
                          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#111827]">
                            {activeMetrics.totalHours} hrs
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                        <div>
                          <h3 className="text-xs font-semibold text-[#111827]">Problem Description</h3>
                          <p className="mt-1.5 text-sm leading-relaxed text-[#475467]">
                            {activeCollab.problemDescription}
                          </p>
                        </div>
                        <div>
                          <h3 className="text-xs font-semibold text-[#111827]">Required Resources</h3>
                          <p className="mt-1.5 text-sm leading-relaxed text-[#475467]">
                            {activeCollab.requiredResources}
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <h3 className="text-xs font-semibold text-[#111827]">Target Outcomes</h3>
                          <p className="mt-1.5 text-sm leading-relaxed text-[#475467]">
                            {activeCollab.targetOutcomes}
                          </p>
                        </div>
                      </div>

                      {/* Milestone Snapshot */}
                      {activeCollab.milestones.length > 0 ? (
                        <div className="border-t border-[#eef1f4] pt-5">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-[#111827]">Key Milestones</h3>
                            <button
                              type="button"
                              onClick={() => setTab('milestones')}
                              className="text-xs font-medium text-[#0f4c5c] hover:underline"
                            >
                              Manage all ({activeCollab.milestones.length})
                            </button>
                          </div>
                          <div className="mt-3 divide-y divide-[#eef1f4]">
                            {activeCollab.milestones.slice(0, 3).map((m) => {
                              const due = getDueStatus(
                                m.dueDate,
                                m.status === 'completed' || m.status === 'reviewed'
                              );
                              return (
                                <div key={m.id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                                  <div className="min-w-0">
                                    <div className="truncate font-medium text-[#111827]">{m.title}</div>
                                    <div className="text-[11px] text-[#667085]">
                                      {m.assignedPartnerName} · <span className={due.tone}>{due.label}</span>
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0 font-mono tabular-nums text-[#344054]">
                                    {MILESTONE_STATUS_LABELS[m.status]} · {m.progressPct}%
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}

                      {/* Live Updates Thread */}
                      <div className="border-t border-[#eef1f4] pt-5">
                        <h3 className="text-sm font-semibold text-[#111827]">Updates</h3>
                        <form onSubmit={handlePostUpdate} className="mt-3 flex gap-2">
                          <input
                            type="text"
                            value={updateText}
                            onChange={(e) => setUpdateText(e.target.value)}
                            placeholder="Post a coordination update or field note..."
                            className="min-w-0 flex-1 rounded-lg border border-[#cbd2d9] px-3 py-2 text-xs text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={busyAction || updateText.trim().length < 3}
                            className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            Post Update
                          </button>
                        </form>
                        <div className="mt-4 divide-y divide-[#eef1f4]">
                          {activeCollab.updates.length === 0 ? (
                            <p className="py-2 text-xs text-[#667085]">No updates posted yet.</p>
                          ) : (
                            activeCollab.updates.map((u) => (
                              <div key={u.id} className="py-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#667085]">
                                  <span>
                                    <span className="font-semibold text-[#111827]">{u.authorName}</span>
                                    {' · '}
                                    {ROLE_LABELS[u.authorRole]}
                                  </span>
                                  <span className="font-mono">{formatDateTime(u.createdAt)}</span>
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-[#344054]">{u.message}</p>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {/* 2. UNIFIED PARTNERS & PROPOSALS */}
                  {tab === 'partners' ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-[#667085]">
                          Capacity is reserved atomically when a partner&apos;s accepted contribution is approved.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {activeMetrics.draftCount > 1 ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleBulkTransition('draft', 'proposed')}
                              className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap"
                            >
                              Send All Drafts ({activeMetrics.draftCount})
                            </button>
                          ) : null}
                          {activeMetrics.acceptedCount > 1 ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleBulkTransition('accepted', 'approved')}
                              className="rounded-lg bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] whitespace-nowrap"
                            >
                              Approve All Accepted ({activeMetrics.acceptedCount})
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setInviteOpen((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Invite Partner
                          </button>
                        </div>
                      </div>

                      {inviteOpen ? (
                        <form
                          onSubmit={handleInvitePartner}
                          className="space-y-3 rounded-lg border border-[#cbd2d9] bg-[#fafbfc] p-4"
                        >
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                            <label className="block sm:col-span-2">
                              <span className="text-[11px] font-medium text-[#475467]">Partner</span>
                              <select
                                value={invPartnerId}
                                onChange={(e) => setInvPartnerId(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              >
                                {state.partners.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} — {ROLE_LABELS[p.role]} (${p.availableUsd.toLocaleString()} / {p.availableHours}h)
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Type</span>
                              <select
                                value={invType}
                                onChange={(e) => {
                                  const t = e.target.value as GapType;
                                  setInvType(t);
                                  setInvUnit(t === 'funding' ? 'USD' : t === 'expertise' ? 'hours' : 'units');
                                }}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              >
                                <option value="funding">Funding</option>
                                <option value="equipment">Equipment</option>
                                <option value="expertise">Expertise</option>
                                <option value="logistics">Logistics</option>
                              </select>
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Amount (USD)</span>
                              <input
                                type="number"
                                min={0}
                                value={invAmountUsd}
                                onChange={(e) => setInvAmountUsd(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Hours</span>
                              <input
                                type="number"
                                min={0}
                                value={invHours}
                                onChange={(e) => setInvHours(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Expected Date</span>
                              <input
                                type="date"
                                required
                                value={invDate}
                                onChange={(e) => setInvDate(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Quantity</span>
                              <input
                                type="number"
                                min={0}
                                value={invQty}
                                onChange={(e) => setInvQty(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Unit</span>
                              <input
                                type="text"
                                value={invUnit}
                                onChange={(e) => setInvUnit(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                          </div>
                          <label className="block">
                            <span className="text-[11px] font-medium text-[#475467]">Personalized Proposal</span>
                            <input
                              type="text"
                              value={invMessage}
                              onChange={(e) => setInvMessage(e.target.value)}
                              placeholder="Describe the requested support and schedule..."
                              className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                            />
                          </label>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setInviteOpen(false)}
                              className="rounded-md border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#344054]"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={busyAction}
                              className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                            >
                              Send Proposal
                            </button>
                          </div>
                        </form>
                      ) : null}

                      {activeCollab.contributions.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[#cbd2d9] bg-[#fafbfc] p-8 text-center text-xs text-[#667085]">
                          No partners invited yet. Use &ldquo;Invite Partner&rdquo; to propose funding, equipment, expertise, or logistics.
                        </div>
                      ) : (
                        <div className="divide-y divide-[#e2e6ea]">
                          {activeCollab.contributions.map((c) => {
                            const partner = state.partners.find((p) => p.id === c.partnerId);
                            const due = getDueStatus(
                              c.expectedDeliveryDate,
                              c.status === 'verified' || c.status === 'cancelled'
                            );
                            return (
                              <div key={c.id} className="space-y-3 py-4 first:pt-1">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-[#111827]">
                                        {c.partnerName}
                                      </span>
                                      <span className="text-xs text-[#667085]">
                                        · {c.partnerOrganization} · {ROLE_LABELS[c.partnerRole]}
                                        {c.revisionCount > 0 ? ` · Rev #${c.revisionCount}` : ''}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 text-xs text-[#475467]">
                                      <span className="font-mono font-semibold text-[#111827]">
                                        {c.requestedLabel}
                                      </span>
                                      {' · '}
                                      <span className={due.tone}>{due.label}</span>
                                      {' · '}
                                      <span className={c.capacityReserved ? 'text-[#15803d] font-medium' : 'text-[#667085]'}>
                                        {c.capacityReserved ? 'Capacity Reserved' : 'Not Reserved'}
                                      </span>
                                    </div>
                                    {partner ? (
                                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#667085]">
                                        Available capacity: {formatUsd(partner.availableUsd)} · {partner.availableHours} hrs
                                      </div>
                                    ) : null}
                                  </div>
                                  <div className="flex flex-col items-end gap-1">
                                    <span className={`text-xs font-semibold ${STATUS_TEXT_COLOR[c.status]}`}>
                                      {STATUS_LABELS[c.status]}
                                    </span>
                                    {onOpenVerification &&
                                    ['approved', 'committed', 'in_progress', 'partially_fulfilled', 'delivered', 'verified', 'disputed'].includes(
                                      c.status
                                    ) ? (
                                      <button
                                        type="button"
                                        onClick={() => onOpenVerification(activeCollab.id)}
                                        className="text-[11px] font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
                                      >
                                        Open Verification
                                      </button>
                                    ) : null}
                                  </div>
                                </div>

                                <p className="text-xs leading-relaxed text-[#475467]">{c.proposalMessage}</p>

                                {c.declineReason ? (
                                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                                    Decline reason: {c.declineReason}
                                  </div>
                                ) : null}

                                {c.disputeReason ? (
                                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                                    Dispute note: {c.disputeReason}
                                  </div>
                                ) : null}

                                {c.counterProposal ? (
                                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                                    <div className="text-xs font-semibold text-amber-900">
                                      Counter-Proposal from {c.counterProposal.proposedByName}
                                    </div>
                                    <div className="font-mono text-xs tabular-nums text-amber-800">
                                      ${c.counterProposal.amountUsd.toLocaleString()} ·{' '}
                                      {c.counterProposal.hours} hrs · {c.counterProposal.quantity}{' '}
                                      {c.counterProposal.unit} · Due{' '}
                                      {formatDate(c.counterProposal.expectedDeliveryDate)}
                                    </div>
                                    <p className="text-xs italic text-amber-900">
                                      &ldquo;{c.counterProposal.note}&rdquo;
                                    </p>
                                    {c.status === 'proposed' ? (
                                      <div className="flex flex-wrap gap-2 pt-1">
                                        <button
                                          type="button"
                                          disabled={busyAction}
                                          onClick={() => void handleAcceptCounter(activeCollab.id, c.id)}
                                          className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                                        >
                                          Accept Counter Terms
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setReviseModal({
                                              contrib: c,
                                              amountUsd: String(c.counterProposal?.amountUsd ?? c.amountUsd),
                                              hours: String(c.counterProposal?.hours ?? c.hours),
                                              quantity: String(c.counterProposal?.quantity ?? c.quantity),
                                              unit: c.counterProposal?.unit ?? c.unit,
                                              expectedDeliveryDate:
                                                c.counterProposal?.expectedDeliveryDate ?? c.expectedDeliveryDate,
                                              proposalMessage: c.proposalMessage,
                                            })
                                          }
                                          className="rounded-md border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#111827]"
                                        >
                                          Resend Revision
                                        </button>
                                      </div>
                                    ) : null}
                                  </div>
                                ) : null}

                                <div className="flex flex-wrap gap-2 pt-1">
                                  {c.status === 'draft' ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'proposed')}
                                      className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                                    >
                                      Send Proposal
                                    </button>
                                  ) : null}

                                  {c.status === 'proposed' ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => void handleTransition(activeCollab.id, c.id, 'accepted')}
                                        className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                                      >
                                        Accept Proposal
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCounterModal({
                                            contrib: c,
                                            amountUsd: String(c.amountUsd),
                                            hours: String(c.hours),
                                            quantity: String(c.quantity),
                                            unit: c.unit,
                                            expectedDeliveryDate: c.expectedDeliveryDate,
                                            note: '',
                                          })
                                        }
                                        className="rounded-md border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#111827]"
                                      >
                                        Suggest Counter Terms
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setReasonModal({ contrib: c, targetStatus: 'declined', reason: '' })
                                        }
                                        className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700"
                                      >
                                        Decline
                                      </button>
                                    </>
                                  ) : null}

                                  {c.status === 'declined' ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReviseModal({
                                          contrib: c,
                                          amountUsd: String(c.amountUsd),
                                          hours: String(c.hours),
                                          quantity: String(c.quantity),
                                          unit: c.unit,
                                          expectedDeliveryDate: c.expectedDeliveryDate,
                                          proposalMessage: c.proposalMessage,
                                        })
                                      }
                                      className="rounded-md border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#0f4c5c]"
                                    >
                                      Revise &amp; Resend
                                    </button>
                                  ) : null}

                                  {c.status === 'accepted' ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'approved')}
                                      className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                                    >
                                      Approve &amp; Reserve Capacity
                                    </button>
                                  ) : null}

                                  {c.status === 'approved' ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'committed')}
                                      className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                                    >
                                      Confirm Commitment
                                    </button>
                                  ) : null}

                                  {c.status === 'committed' ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'in_progress')}
                                      className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                                    >
                                      Start Execution
                                    </button>
                                  ) : null}

                                  {['committed', 'in_progress'].includes(c.status) ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() =>
                                        void handleTransition(activeCollab.id, c.id, 'partially_fulfilled')
                                      }
                                      className="rounded-md border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#b45309]"
                                    >
                                      Mark Partial
                                    </button>
                                  ) : null}

                                  {['committed', 'in_progress', 'partially_fulfilled'].includes(c.status) ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'delivered')}
                                      className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642]"
                                    >
                                      Mark Delivered
                                    </button>
                                  ) : null}

                                  {['delivered', 'partially_fulfilled', 'disputed'].includes(c.status) ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'verified')}
                                      className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                                    >
                                      Verify Completion
                                    </button>
                                  ) : null}

                                  {c.status === 'disputed' ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'in_progress')}
                                      className="rounded-md border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#0f4c5c]"
                                    >
                                      Resume Execution
                                    </button>
                                  ) : null}

                                  {['approved', 'committed', 'in_progress', 'partially_fulfilled', 'delivered'].includes(
                                    c.status
                                  ) ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReasonModal({ contrib: c, targetStatus: 'disputed', reason: '' })
                                      }
                                      className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700"
                                    >
                                      Dispute
                                    </button>
                                  ) : null}

                                  {!['verified', 'cancelled', 'delivered'].includes(c.status) ? (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleTransition(activeCollab.id, c.id, 'cancelled')}
                                      className="rounded-md border border-[#e2e6ea] bg-white px-3 py-1.5 text-xs font-medium text-[#667085] hover:text-red-700"
                                    >
                                      Cancel{c.capacityReserved ? ' & Release' : ''}
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {/* 3. MILESTONES */}
                  {tab === 'milestones' ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-[#667085]">
                          Track deliverables, progress percentages, and completion reviews per partner.
                        </p>
                        {activeCollab.contributions.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setMsPartnerId(activeCollab.contributions[0].partnerId);
                              setMsOpen((v) => !v);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Milestone
                          </button>
                        ) : null}
                      </div>

                      {msOpen ? (
                        <form
                          onSubmit={handleCreateMilestone}
                          className="space-y-3 rounded-lg border border-[#cbd2d9] bg-[#fafbfc] p-4"
                        >
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <label className="block sm:col-span-2">
                              <span className="text-[11px] font-medium text-[#475467]">Milestone Title</span>
                              <input
                                type="text"
                                required
                                minLength={3}
                                value={msTitle}
                                onChange={(e) => setMsTitle(e.target.value)}
                                placeholder="e.g., Customs clearance and Nairobi dispatch"
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Assigned Partner</span>
                              <select
                                value={msPartnerId}
                                onChange={(e) => setMsPartnerId(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              >
                                {activeCollab.contributions.map((c) => (
                                  <option key={c.id} value={c.partnerId}>
                                    {c.partnerName}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-medium text-[#475467]">Due Date</span>
                              <input
                                type="date"
                                required
                                value={msDueDate}
                                onChange={(e) => setMsDueDate(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="block sm:col-span-2">
                              <span className="text-[11px] font-medium text-[#475467]">Description</span>
                              <textarea
                                rows={2}
                                value={msDesc}
                                onChange={(e) => setMsDesc(e.target.value)}
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setMsOpen(false)}
                              className="rounded-md border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={busyAction}
                              className="rounded-md bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              Create Milestone
                            </button>
                          </div>
                        </form>
                      ) : null}

                      {activeCollab.milestones.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[#cbd2d9] bg-[#fafbfc] p-8 text-center text-xs text-[#667085]">
                          No milestones defined yet. Add milestones to track delivery progress across partners.
                        </div>
                      ) : (
                        <div className="divide-y divide-[#e2e6ea]">
                          {activeCollab.milestones.map((m) => {
                            const due = getDueStatus(
                              m.dueDate,
                              m.status === 'completed' || m.status === 'reviewed'
                            );
                            return (
                              <div key={m.id} className="space-y-2.5 py-4 first:pt-1">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="text-sm font-semibold text-[#111827]">{m.title}</div>
                                    <div className="mt-0.5 text-xs text-[#667085]">
                                      {m.assignedPartnerName} ·{' '}
                                      <span className={due.tone}>{due.label}</span> ·{' '}
                                      {m.evidenceIds.length} evidence item{m.evidenceIds.length === 1 ? '' : 's'}
                                    </div>
                                  </div>
                                  <div className="text-right font-mono text-xs tabular-nums">
                                    <span className="font-semibold text-[#0f4c5c]">
                                      {MILESTONE_STATUS_LABELS[m.status]}
                                    </span>
                                    <span className="ml-2 text-[#475467]">{m.progressPct}%</span>
                                  </div>
                                </div>
                                {m.description ? (
                                  <p className="text-xs text-[#475467]">{m.description}</p>
                                ) : null}
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#edf0f3]">
                                  <div
                                    className="h-full rounded-full bg-[#0f4c5c]"
                                    style={{ width: `${m.progressPct}%` }}
                                  />
                                </div>
                                {m.partnerNote ? (
                                  <div className="text-xs text-[#344054]">
                                    <span className="font-semibold">Partner note:</span> {m.partnerNote}
                                  </div>
                                ) : null}
                                {m.coordinatorReviewNote ? (
                                  <div className="text-xs text-emerald-800">
                                    <span className="font-semibold">Review note:</span>{' '}
                                    {m.coordinatorReviewNote}
                                  </div>
                                ) : null}

                                <div className="space-y-2 pt-1">
                                  <div className="flex flex-wrap gap-2">
                                    <input
                                      type="text"
                                      value={msNoteDrafts[m.id] ?? ''}
                                      onChange={(e) =>
                                        setMsNoteDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                                      }
                                      placeholder="Add progress note..."
                                      className="min-w-[180px] flex-1 rounded-md border border-[#cbd2d9] px-2.5 py-1.5 text-xs"
                                    />
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() =>
                                        void handleUpdateMilestone(m.id, {
                                          status: 'in_progress',
                                          progressPct: Math.max(50, m.progressPct),
                                          partnerNote: msNoteDrafts[m.id] || m.partnerNote,
                                        })
                                      }
                                      className="rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827]"
                                    >
                                      Mark 50%+
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() =>
                                        void handleUpdateMilestone(m.id, {
                                          status: 'completed',
                                          progressPct: 100,
                                          partnerNote: msNoteDrafts[m.id] || m.partnerNote,
                                        })
                                      }
                                      className="rounded-md bg-[#0f4c5c] px-2.5 py-1.5 text-xs font-semibold text-white"
                                    >
                                      Mark Complete
                                    </button>
                                  </div>

                                  <div className="flex flex-wrap gap-2">
                                    <input
                                      type="text"
                                      value={msReviewDrafts[m.id] ?? ''}
                                      onChange={(e) =>
                                        setMsReviewDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                                      }
                                      placeholder="Review note..."
                                      className="min-w-[180px] flex-1 rounded-md border border-[#cbd2d9] px-2.5 py-1.5 text-xs"
                                    />
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() =>
                                        void handleUpdateMilestone(m.id, {
                                          status: 'reviewed',
                                          coordinatorReviewNote:
                                            msReviewDrafts[m.id] || 'Reviewed and accepted.',
                                        })
                                      }
                                      className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                                    >
                                      Approve Review
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {/* 4. EVIDENCE */}
                  {tab === 'evidence' ? (
                    <div className="space-y-5">
                      <form
                        onSubmit={handleAddEvidence}
                        className="space-y-3 rounded-lg border border-[#e2e6ea] bg-[#fafbfc] p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold text-[#111827]">Attach Supporting Evidence</h3>
                          <div className="inline-flex rounded-lg bg-[#edf0f3] p-0.5">
                            <button
                              type="button"
                              onClick={() => setEvKind('link')}
                              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                                evKind === 'link' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#667085]'
                              }`}
                            >
                              <Link2 className="h-3 w-3" />
                              External Link
                            </button>
                            <button
                              type="button"
                              onClick={() => setEvKind('file')}
                              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                                evKind === 'file' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#667085]'
                              }`}
                            >
                              <Upload className="h-3 w-3" />
                              Upload File
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <label className="block">
                            <span className="text-[11px] font-medium text-[#475467]">Title</span>
                            <input
                              type="text"
                              required
                              value={evTitle}
                              onChange={(e) => setEvTitle(e.target.value)}
                              placeholder="e.g., Signed Waybill Receipt"
                              className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-medium text-[#475467]">
                              Link to Milestone (optional)
                            </span>
                            <select
                              value={evMilestoneId}
                              onChange={(e) => setEvMilestoneId(e.target.value)}
                              className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                            >
                              <option value="">General collaboration evidence</option>
                              {activeCollab.milestones.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.title}
                                </option>
                              ))}
                            </select>
                          </label>
                          {evKind === 'link' ? (
                            <label className="block sm:col-span-2">
                              <span className="text-[11px] font-medium text-[#475467]">
                                External URL (https:// or http://)
                              </span>
                              <input
                                type="url"
                                required
                                value={evUrl}
                                onChange={(e) => setEvUrl(e.target.value)}
                                placeholder="https://example.org/verification-report.pdf"
                                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                          ) : (
                            <label className="block sm:col-span-2">
                              <span className="text-[11px] font-medium text-[#475467]">
                                File (max 5 MB · PDF, image, TXT, CSV, JSON, Office docs)
                              </span>
                              <input
                                type="file"
                                onChange={handleFileChange}
                                className="mt-0.5 block w-full text-xs text-[#475467] file:mr-3 file:rounded-md file:border file:border-[#cbd2d9] file:bg-white file:px-3 file:py-1 file:text-xs file:font-medium file:text-[#111827]"
                              />
                              {evFile ? (
                                <span className="mt-1 block text-[11px] text-[#0f4c5c]">
                                  Ready: {evFile.originalFilename} ({formatBytes(evFile.sizeBytes)})
                                </span>
                              ) : null}
                            </label>
                          )}
                          <label className="block sm:col-span-2">
                            <span className="text-[11px] font-medium text-[#475467]">Description</span>
                            <input
                              type="text"
                              value={evDesc}
                              onChange={(e) => setEvDesc(e.target.value)}
                              placeholder="Brief context for reviewers..."
                              className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                            />
                          </label>
                        </div>

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={busyAction}
                            className="rounded-lg bg-[#0f4c5c] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50"
                          >
                            Attach Evidence
                          </button>
                        </div>
                      </form>

                      {activeCollab.evidence.length === 0 ? (
                        <p className="text-xs text-[#667085]">No supporting evidence attached yet.</p>
                      ) : (
                        <div className="divide-y divide-[#eef1f4]">
                          {activeCollab.evidence.map((ev) => (
                            <div
                              key={ev.id}
                              className="flex flex-wrap items-center justify-between gap-3 py-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                                  {ev.kind === 'file' ? (
                                    <FileText className="h-3.5 w-3.5 shrink-0 text-[#0f4c5c]" />
                                  ) : (
                                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#0f4c5c]" />
                                  )}
                                  <span className="truncate">{ev.title}</span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-[#667085]">
                                  {ev.uploadedByName} · {formatDateTime(ev.createdAt)}
                                  {ev.originalFilename ? ` · ${ev.originalFilename}` : ''}
                                  {ev.sizeBytes ? ` (${formatBytes(ev.sizeBytes)})` : ''}
                                </div>
                                {ev.description ? (
                                  <p className="mt-1 text-xs text-[#475467]">{ev.description}</p>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {ev.kind === 'file' ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleDownloadEvidence(ev)}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1 text-xs font-medium text-[#0f4c5c] hover:bg-[#f4f9fa]"
                                  >
                                    <Download className="h-3 w-3" />
                                    Download
                                  </button>
                                ) : ev.url ? (
                                  <a
                                    href={ev.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1 text-xs font-medium text-[#0f4c5c] hover:bg-[#f4f9fa]"
                                  >
                                    Open Link
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteEvidence(ev.id)}
                                  aria-label="Delete evidence"
                                  className="rounded-md p-1.5 text-[#667085] hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {/* 5. FILTERABLE ACTIVITY TIMELINE */}
                  {tab === 'activity' ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#f1f3f5] p-1">
                          {(
                            [
                              ['all', 'All'],
                              ['proposals', 'Proposals'],
                              ['approvals', 'Lifecycle'],
                              ['milestones', 'Milestones'],
                              ['evidence', 'Evidence'],
                              ['updates', 'Updates'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setActivityFilter(key)}
                              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                                activityFilter === key
                                  ? 'bg-white text-[#111827] shadow-xs'
                                  : 'text-[#667085] hover:text-[#111827]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <span className="text-xs text-[#667085]">
                          {filteredActivity.length} event{filteredActivity.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      {filteredActivity.length === 0 ? (
                        <p className="text-xs text-[#667085]">No events match this category.</p>
                      ) : (
                        <div className="divide-y divide-[#eef1f4]">
                          {filteredActivity.map((ev) => (
                            <div key={ev.id} className="py-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#667085]">
                                <span>
                                  <span className="font-semibold text-[#111827]">{ev.actorName}</span>
                                  {' · '}
                                  {ROLE_LABELS[ev.actorRole]}
                                  {' · '}
                                  <span className="capitalize text-[#0f4c5c]">
                                    {ev.eventType.replace(/_/g, ' ')}
                                  </span>
                                </span>
                                <span className="font-mono">{formatDateTime(ev.timestamp)}</span>
                              </div>
                              <p className="mt-1 text-xs text-[#344054]">{ev.summary}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <CollaborationDialogs
        reasonModal={reasonModal}
        counterModal={counterModal}
        reviseModal={reviseModal}
        busyAction={busyAction}
        onChangeReason={setReasonModal}
        onSubmitReason={async () => {
          if (!activeCollab || !reasonModal) return;
          await handleTransition(
            activeCollab.id,
            reasonModal.contrib.id,
            reasonModal.targetStatus,
            reasonModal.reason
          );
          setReasonModal(null);
        }}
        onChangeCounter={setCounterModal}
        onSubmitCounter={handleSubmitCounter}
        onChangeRevise={setReviseModal}
        onSubmitRevise={handleSubmitRevise}
      />
    </div>
  );
}
