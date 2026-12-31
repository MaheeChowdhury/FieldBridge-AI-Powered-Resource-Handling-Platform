import type {
  Collaboration,
  CollaborationStatus,
  MilestoneStatus,
} from '../../types';

export type QuickFilter =
  | 'all'
  | 'needs_action'
  | 'in_progress'
  | 'proposed'
  | 'disputed'
  | 'verified';

export type SortOption = 'updated' | 'due_soon' | 'value' | 'progress';

export type WorkspaceTab =
  | 'overview'
  | 'partners'
  | 'milestones'
  | 'evidence'
  | 'activity';

export const STATUS_LABELS: Record<CollaborationStatus, string> = {
  draft: 'Draft',
  proposed: 'Proposed',
  accepted: 'Accepted',
  declined: 'Declined',
  approved: 'Approved',
  committed: 'Committed',
  in_progress: 'In Progress',
  partially_fulfilled: 'Partially Fulfilled',
  delivered: 'Delivered',
  verified: 'Verified',
  cancelled: 'Cancelled',
  disputed: 'Disputed',
};

export const STATUS_TEXT_COLOR: Record<CollaborationStatus, string> = {
  draft: 'text-[#667085]',
  proposed: 'text-[#0f4c5c]',
  accepted: 'text-[#0f4c5c]',
  declined: 'text-[#b91c1c]',
  approved: 'text-[#15803d]',
  committed: 'text-[#15803d]',
  in_progress: 'text-[#0f4c5c]',
  partially_fulfilled: 'text-[#b45309]',
  delivered: 'text-[#15803d]',
  verified: 'text-[#15803d]',
  cancelled: 'text-[#667085]',
  disputed: 'text-[#b91c1c]',
};

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
  reviewed: 'Reviewed',
};

export const QUICK_FILTER_LABELS: Record<QuickFilter, string> = {
  all: 'All',
  needs_action: 'Needs Action',
  in_progress: 'In Delivery',
  proposed: 'Proposed',
  disputed: 'Disputed',
  verified: 'Verified',
};

export const SORT_LABELS: Record<SortOption, string> = {
  updated: 'Recently Updated',
  due_soon: 'Due Soonest',
  value: 'Highest Value',
  progress: 'Lowest Progress',
};

export const LIFECYCLE_STAGES = [
  { key: 'draft', label: 'Draft' },
  { key: 'proposed', label: 'Proposed' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'approved', label: 'Approved' },
  { key: 'committed', label: 'Committed' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'verified', label: 'Verified' },
] as const;

export function getLifecycleStepIndex(status: CollaborationStatus): number {
  switch (status) {
    case 'draft':
      return 0;
    case 'proposed':
      return 1;
    case 'accepted':
      return 2;
    case 'approved':
      return 3;
    case 'committed':
      return 4;
    case 'in_progress':
    case 'partially_fulfilled':
      return 5;
    case 'delivered':
      return 6;
    case 'verified':
      return 7;
    default:
      return -1;
  }
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getDueStatus(
  iso: string | null | undefined,
  isDone: boolean
): { label: string; tone: string; overdue: boolean } {
  if (!iso) return { label: 'No date', tone: 'text-[#667085]', overdue: false };
  if (isDone) return { label: `Closed ${formatDate(iso)}`, tone: 'text-[#15803d]', overdue: false };
  const target = new Date(`${iso.slice(0, 10)}T23:59:59`);
  if (Number.isNaN(target.getTime())) {
    return { label: iso, tone: 'text-[#667085]', overdue: false };
  }
  const diffDays = Math.ceil((target.getTime() - Date.now()) / 86400_000);
  if (diffDays < 0) {
    return {
      label: `Overdue ${Math.abs(diffDays)}d`,
      tone: 'text-[#b91c1c] font-semibold',
      overdue: true,
    };
  }
  if (diffDays <= 7) {
    return {
      label: diffDays === 0 ? 'Due today' : `Due in ${diffDays}d`,
      tone: 'text-[#b45309] font-medium',
      overdue: false,
    };
  }
  return { label: `Due ${formatDate(iso)}`, tone: 'text-[#667085]', overdue: false };
}

export interface CollabMetrics {
  totalRequestedUsd: number;
  committedUsd: number;
  verifiedUsd: number;
  totalHours: number;
  partnerCount: number;
  draftCount: number;
  proposedCount: number;
  counterCount: number;
  acceptedCount: number;
  deliveredCount: number;
  verifiedCount: number;
  disputedCount: number;
  overdueMilestonesCount: number;
  completedMilestonesCount: number;
  needsAction: boolean;
  nextAction: {
    summary: string;
    cta: string;
    tab: WorkspaceTab;
    tone: 'brand' | 'warning' | 'critical' | 'positive';
    bulk?: { fromStatus: 'draft' | 'accepted'; toStatus: 'proposed' | 'approved' };
  } | null;
}

export function getCollabMetrics(collab: Collaboration): CollabMetrics {
  const activeContribs = collab.contributions.filter((c) => c.status !== 'cancelled');
  const totalRequestedUsd = activeContribs.reduce((s, c) => s + (c.amountUsd || 0), 0);
  const committedUsd = activeContribs
    .filter((c) => c.capacityReserved || ['approved', 'committed', 'in_progress', 'partially_fulfilled', 'delivered', 'verified'].includes(c.status))
    .reduce((s, c) => s + (c.amountUsd || 0), 0);
  const verifiedUsd = activeContribs
    .filter((c) => c.status === 'verified')
    .reduce((s, c) => s + (c.amountUsd || 0), 0);
  const totalHours = activeContribs.reduce((s, c) => s + (c.hours || 0), 0);

  const draftCount = collab.contributions.filter((c) => c.status === 'draft').length;
  const proposedCount = collab.contributions.filter((c) => c.status === 'proposed').length;
  const counterCount = collab.contributions.filter((c) => c.status === 'proposed' && Boolean(c.counterProposal)).length;
  const acceptedCount = collab.contributions.filter((c) => c.status === 'accepted').length;
  const deliveredCount = collab.contributions.filter((c) => c.status === 'delivered').length;
  const verifiedCount = collab.contributions.filter((c) => c.status === 'verified').length;
  const disputedCount = collab.contributions.filter((c) => c.status === 'disputed').length;

  const completedMilestonesCount = collab.milestones.filter((m) =>
    ['completed', 'reviewed'].includes(m.status)
  ).length;
  const overdueMilestonesCount = collab.milestones.filter((m) => {
    if (['completed', 'reviewed'].includes(m.status)) return false;
    return getDueStatus(m.dueDate, false).overdue;
  }).length;

  let nextAction: CollabMetrics['nextAction'] = null;
  if (disputedCount > 0) {
    nextAction = {
      summary: `${disputedCount} disputed contribution${disputedCount === 1 ? '' : 's'} require resolution.`,
      cta: 'Review Dispute',
      tab: 'partners',
      tone: 'critical',
    };
  } else if (counterCount > 0) {
    nextAction = {
      summary: `${counterCount} counter-proposal${counterCount === 1 ? '' : 's'} waiting for review.`,
      cta: 'Review Terms',
      tab: 'partners',
      tone: 'warning',
    };
  } else if (acceptedCount > 0) {
    nextAction = {
      summary: `${acceptedCount} accepted partner${acceptedCount === 1 ? '' : 's'} ready to approve and reserve capacity.`,
      cta: acceptedCount > 1 ? 'Approve All Accepted' : 'Approve & Reserve',
      tab: 'partners',
      tone: 'brand',
      bulk: acceptedCount > 1 ? { fromStatus: 'accepted', toStatus: 'approved' } : undefined,
    };
  } else if (deliveredCount > 0) {
    nextAction = {
      summary: `${deliveredCount} delivered contribution${deliveredCount === 1 ? '' : 's'} ready for completion verification.`,
      cta: 'Verify Delivery',
      tab: 'partners',
      tone: 'positive',
    };
  } else if (draftCount > 0) {
    nextAction = {
      summary: `${draftCount} draft proposal${draftCount === 1 ? '' : 's'} not yet sent to partners.`,
      cta: draftCount > 1 ? 'Send All Drafts' : 'Send Proposal',
      tab: 'partners',
      tone: 'brand',
      bulk: draftCount > 1 ? { fromStatus: 'draft', toStatus: 'proposed' } : undefined,
    };
  } else if (overdueMilestonesCount > 0) {
    nextAction = {
      summary: `${overdueMilestonesCount} milestone${overdueMilestonesCount === 1 ? ' is' : 's are'} past due.`,
      cta: 'Open Milestones',
      tab: 'milestones',
      tone: 'warning',
    };
  } else if (proposedCount > 0) {
    nextAction = {
      summary: `Waiting on ${proposedCount} invited partner${proposedCount === 1 ? '' : 's'} to respond.`,
      cta: 'View Proposals',
      tab: 'partners',
      tone: 'brand',
    };
  }

  const needsAction =
    disputedCount > 0 ||
    counterCount > 0 ||
    acceptedCount > 0 ||
    deliveredCount > 0 ||
    draftCount > 0 ||
    overdueMilestonesCount > 0;

  return {
    totalRequestedUsd,
    committedUsd,
    verifiedUsd,
    totalHours,
    partnerCount: collab.contributions.length,
    draftCount,
    proposedCount,
    counterCount,
    acceptedCount,
    deliveredCount,
    verifiedCount,
    disputedCount,
    overdueMilestonesCount,
    completedMilestonesCount,
    needsAction,
    nextAction,
  };
}

export function matchesQuickFilter(collab: Collaboration, filter: QuickFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'needs_action') return getCollabMetrics(collab).needsAction;
  if (filter === 'in_progress') {
    return ['approved', 'committed', 'in_progress', 'partially_fulfilled', 'delivered'].includes(
      collab.status
    );
  }
  if (filter === 'proposed') {
    return ['draft', 'proposed', 'accepted'].includes(collab.status);
  }
  if (filter === 'disputed') return collab.status === 'disputed';
  if (filter === 'verified') return collab.status === 'verified';
  return true;
}

export function sortCollaborations(list: Collaboration[], sortBy: SortOption): Collaboration[] {
  const copy = [...list];
  if (sortBy === 'updated') {
    return copy.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }
  if (sortBy === 'due_soon') {
    return copy.sort((a, b) =>
      (a.expectedCompletionDate || '9999-12-31').localeCompare(
        b.expectedCompletionDate || '9999-12-31'
      )
    );
  }
  if (sortBy === 'value') {
    return copy.sort(
      (a, b) => getCollabMetrics(b).totalRequestedUsd - getCollabMetrics(a).totalRequestedUsd
    );
  }
  return copy.sort((a, b) => a.progressPct - b.progressPct);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCollaborationsCsv(collaborations: Collaboration[]): void {
  const headers = [
    'Code',
    'Title',
    'Project',
    'NGO',
    'Country',
    'Status',
    'ProgressPct',
    'TargetDate',
    'Partners',
    'RequestedUsd',
    'CommittedUsd',
    'VerifiedUsd',
    'MilestonesCompleted',
    'MilestonesTotal',
  ];
  const rows = collaborations.map((c) => {
    const m = getCollabMetrics(c);
    return [
      c.code,
      c.title,
      c.projectTitle,
      c.ngoName,
      c.country,
      STATUS_LABELS[c.status],
      c.progressPct,
      c.expectedCompletionDate,
      m.partnerCount,
      m.totalRequestedUsd,
      m.committedUsd,
      m.verifiedUsd,
      m.completedMilestonesCount,
      c.milestones.length,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fieldbridge-collaborations-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
