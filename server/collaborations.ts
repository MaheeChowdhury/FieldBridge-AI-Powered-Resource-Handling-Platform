import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AuthUser,
  Collaboration,
  CollaborationActivityEvent,
  CollaborationContribution,
  CollaborationEventType,
  CollaborationStatus,
  GapType,
  Partner,
  PersistedState,
  Project,
} from '../src/types';
import { recomputeAvailabilityRecord } from './marketplace';
import { UPLOADS_DIR } from './store';

export const ALLOWED_CONTRIBUTION_TRANSITIONS: Record<CollaborationStatus, CollaborationStatus[]> = {
  draft: ['proposed', 'cancelled'],
  proposed: ['accepted', 'declined', 'cancelled', 'proposed'],
  accepted: ['approved', 'declined', 'cancelled'],
  declined: ['proposed', 'cancelled'],
  approved: ['committed', 'cancelled', 'disputed'],
  committed: ['in_progress', 'partially_fulfilled', 'delivered', 'cancelled', 'disputed'],
  in_progress: ['partially_fulfilled', 'delivered', 'disputed', 'cancelled'],
  partially_fulfilled: ['in_progress', 'delivered', 'verified', 'disputed'],
  delivered: ['verified', 'partially_fulfilled', 'disputed'],
  disputed: ['approved', 'committed', 'in_progress', 'cancelled', 'verified'],
  verified: [],
  cancelled: [],
};

export const VALID_COLLAB_STATUSES: CollaborationStatus[] = [
  'draft',
  'proposed',
  'accepted',
  'declined',
  'approved',
  'committed',
  'in_progress',
  'partially_fulfilled',
  'delivered',
  'verified',
  'cancelled',
  'disputed',
];

const TRANSITION_EVENT_MAP: Record<CollaborationStatus, CollaborationEventType> = {
  draft: 'collaboration_created',
  proposed: 'proposal_sent',
  accepted: 'proposal_accepted',
  declined: 'proposal_declined',
  approved: 'commitment_approved',
  committed: 'commitment_confirmed',
  in_progress: 'work_started',
  partially_fulfilled: 'partially_fulfilled',
  delivered: 'resource_delivered',
  verified: 'verification_completed',
  cancelled: 'cancelled',
  disputed: 'disputed',
};

export function getTransitionEventType(status: CollaborationStatus): CollaborationEventType {
  return TRANSITION_EVENT_MAP[status];
}

export function canUserAccessCollaboration(_user: AuthUser, _collab: Collaboration): boolean {
  return true;
}

export function isCoordinatorOf(_user: AuthUser, _collab: Collaboration): boolean {
  return true;
}

export function appendCollaborationEvent(
  collab: Collaboration,
  user: AuthUser,
  eventType: CollaborationEventType,
  summary: string,
  extra?: { contributionId?: string; milestoneId?: string }
): CollaborationActivityEvent {
  const evt: CollaborationActivityEvent = {
    id: `ca-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actorUserId: user.id,
    actorName: user.name,
    actorRole: user.role,
    eventType,
    summary,
    ...(extra?.contributionId ? { contributionId: extra.contributionId } : {}),
    ...(extra?.milestoneId ? { milestoneId: extra.milestoneId } : {}),
  };
  collab.activity.unshift(evt);
  collab.updatedAt = evt.timestamp;
  return evt;
}

const STATUS_WEIGHT: Record<CollaborationStatus, number> = {
  draft: 0,
  proposed: 10,
  accepted: 25,
  declined: 0,
  approved: 40,
  committed: 55,
  in_progress: 70,
  partially_fulfilled: 80,
  delivered: 90,
  verified: 100,
  cancelled: 0,
  disputed: 50,
};

export function recomputeCollaborationStatusAndProgress(collab: Collaboration): void {
  const active = collab.contributions.filter((c) => c.status !== 'cancelled' && c.status !== 'declined');
  if (collab.contributions.length === 0) {
    collab.status = 'draft';
    collab.progressPct = 0;
    return;
  }
  if (active.length === 0) {
    collab.status = collab.contributions.every((c) => c.status === 'cancelled') ? 'cancelled' : 'declined';
    collab.progressPct = 0;
    return;
  }

  const statuses = new Set(active.map((c) => c.status));
  if (statuses.has('disputed')) {
    collab.status = 'disputed';
  } else if (active.every((c) => c.status === 'verified')) {
    collab.status = 'verified';
  } else if (active.every((c) => c.status === 'delivered' || c.status === 'verified')) {
    collab.status = 'delivered';
  } else if (statuses.has('partially_fulfilled')) {
    collab.status = 'partially_fulfilled';
  } else if (statuses.has('in_progress') || statuses.has('delivered') || statuses.has('verified')) {
    collab.status = 'in_progress';
  } else if (statuses.has('committed')) {
    collab.status = 'committed';
  } else if (statuses.has('approved')) {
    collab.status = 'approved';
  } else if (statuses.has('accepted')) {
    collab.status = 'accepted';
  } else if (statuses.has('proposed')) {
    collab.status = 'proposed';
  } else {
    collab.status = 'draft';
  }

  const contribScore =
    active.reduce((sum, c) => sum + (STATUS_WEIGHT[c.status] ?? 0), 0) / active.length;
  if (collab.milestones.length > 0) {
    const milestoneScore =
      collab.milestones.reduce((sum, m) => sum + m.progressPct, 0) / collab.milestones.length;
    collab.progressPct = Math.round(contribScore * 0.65 + milestoneScore * 0.35);
  } else {
    collab.progressPct = Math.round(contribScore);
  }
}

function getContributionListingQty(contrib: CollaborationContribution, state: PersistedState): number {
  if (!contrib.listingId) return 0;
  const listing = state.resourceListings.find((l) => l.id === contrib.listingId);
  if (!listing) return 0;
  if (listing.categoryId === 'funding') return Math.max(0, contrib.amountUsd);
  if (listing.categoryId === 'expertise') return Math.max(0, contrib.hours || contrib.quantity);
  return Math.max(0, contrib.quantity);
}

export function reserveContributionCapacity(
  contrib: CollaborationContribution,
  state: PersistedState
): { ok: true } | { ok: false; status: number; error: string } {
  if (contrib.capacityReserved) return { ok: true };

  const partner = state.partners.find((p) => p.id === contrib.partnerId);
  if (!partner) {
    return { ok: false, status: 404, error: 'Linked partner profile not found.' };
  }

  // Check marketplace listing capacity first if linked
  const listing = contrib.listingId
    ? state.resourceListings.find((l) => l.id === contrib.listingId)
    : undefined;
  const availability = contrib.listingId
    ? state.resourceAvailability.find((a) => a.listingId === contrib.listingId)
    : undefined;
  const neededListingQty = getContributionListingQty(contrib, state);

  if (listing && availability && neededListingQty > 0) {
    if (listing.status !== 'active') {
      return {
        ok: false,
        status: 409,
        error: `Cannot reserve capacity: marketplace listing "${listing.title}" is ${listing.status}.`,
      };
    }
    if (neededListingQty > availability.remainingCapacity) {
      return {
        ok: false,
        status: 409,
        error: `Insufficient marketplace listing capacity (${availability.remainingCapacity.toLocaleString()} ${availability.unit} left vs. ${neededListingQty.toLocaleString()} ${availability.unit} required).`,
      };
    }
  }

  // Check partner-level available capacity to prevent overcommitment across multiple collaborations
  let reserveUsd = 0;
  let reserveHours = 0;
  if (contrib.contributionType === 'expertise') {
    reserveHours = Math.max(0, contrib.hours || contrib.quantity);
    if (reserveHours > partner.availableHours) {
      return {
        ok: false,
        status: 409,
        error: `Insufficient partner availability for ${partner.name}: ${partner.availableHours} hrs left vs. ${reserveHours} hrs required.`,
      };
    }
  } else {
    reserveUsd = Math.max(0, contrib.amountUsd);
    if (partner.availableUsd > 0 || contrib.contributionType === 'funding') {
      if (reserveUsd > partner.availableUsd) {
        return {
          ok: false,
          status: 409,
          error: `Insufficient partner capacity for ${partner.name}: $${partner.availableUsd.toLocaleString()} left vs. $${reserveUsd.toLocaleString()} required.`,
        };
      }
    } else if (reserveUsd > 0 && partner.availableUsd < reserveUsd) {
      return {
        ok: false,
        status: 409,
        error: `Insufficient partner capacity for ${partner.name}: $${partner.availableUsd.toLocaleString()} left vs. $${reserveUsd.toLocaleString()} required.`,
      };
    }
  }

  // Apply atomic deductions
  partner.availableUsd = Math.max(0, Number((partner.availableUsd - reserveUsd).toFixed(2)));
  partner.availableHours = Math.max(0, Number((partner.availableHours - reserveHours).toFixed(2)));
  updatePartnerAvailabilityFlag(partner);

  if (listing && availability && neededListingQty > 0) {
    availability.allocatedCapacity = Number(
      (availability.allocatedCapacity + neededListingQty).toFixed(2)
    );
    recomputeAvailabilityRecord(listing, availability, state.resourceRequests);
  }

  contrib.capacityReserved = true;
  contrib.reservedUsd = reserveUsd;
  contrib.reservedHours = reserveHours;
  contrib.reservedListingQty = listing && availability ? neededListingQty : 0;
  return { ok: true };
}

export function releaseContributionCapacity(
  contrib: CollaborationContribution,
  state: PersistedState
): boolean {
  if (!contrib.capacityReserved) return false;

  const partner = state.partners.find((p) => p.id === contrib.partnerId);
  if (partner) {
    partner.availableUsd = Number((partner.availableUsd + contrib.reservedUsd).toFixed(2));
    partner.availableHours = Number((partner.availableHours + contrib.reservedHours).toFixed(2));
    updatePartnerAvailabilityFlag(partner);
  }

  if (contrib.listingId && contrib.reservedListingQty > 0) {
    const listing = state.resourceListings.find((l) => l.id === contrib.listingId);
    const availability = state.resourceAvailability.find((a) => a.listingId === contrib.listingId);
    if (listing && availability) {
      availability.allocatedCapacity = Math.max(
        0,
        Number((availability.allocatedCapacity - contrib.reservedListingQty).toFixed(2))
      );
      recomputeAvailabilityRecord(listing, availability, state.resourceRequests);
    }
  }

  contrib.capacityReserved = false;
  contrib.reservedUsd = 0;
  contrib.reservedHours = 0;
  contrib.reservedListingQty = 0;
  return true;
}

function updatePartnerAvailabilityFlag(partner: Partner): void {
  if (partner.availableUsd <= 0 && partner.availableHours <= 0) {
    partner.availability = 'committed';
  } else if (partner.availableUsd < 40000 && partner.availableHours < 40) {
    partner.availability = 'limited';
  } else {
    partner.availability = 'available';
  }
}

export function syncContributionToProjectAndPartner(
  contrib: CollaborationContribution,
  collab: Collaboration,
  nextStatus: CollaborationStatus,
  state: PersistedState
): void {
  const project: Project | undefined = state.projects.find((p) => p.id === collab.projectId);
  const partner: Partner | undefined = state.partners.find((p) => p.id === contrib.partnerId);
  const gap = contrib.gapId && project ? project.gaps.find((g) => g.id === contrib.gapId) : undefined;

  if (nextStatus === 'approved' || nextStatus === 'committed') {
    if (gap && (gap.status === 'open' || gap.status === 'matched')) {
      gap.status = 'allocated';
      gap.assignedPartnerId = contrib.partnerId;
      gap.assignedPartnerName = contrib.partnerName;
    }
  } else if (nextStatus === 'delivered' || nextStatus === 'verified') {
    if (gap) {
      gap.assignedPartnerId = contrib.partnerId;
      gap.assignedPartnerName = contrib.partnerName;
      if (nextStatus === 'verified') {
        gap.fulfilledValueUsd = Math.min(
          gap.estimatedValueUsd,
          Math.max(gap.fulfilledValueUsd, contrib.amountUsd || gap.estimatedValueUsd)
        );
        gap.status = gap.fulfilledValueUsd >= gap.estimatedValueUsd * 0.92 ? 'fulfilled' : 'allocated';
      }
    }
    if (project && nextStatus === 'verified') {
      if (contrib.contributionType === 'funding') {
        project.fundedUsd = Math.min(project.budgetUsd, project.fundedUsd + Math.max(0, contrib.amountUsd));
      }
      project.progressPct = Math.min(100, project.progressPct + 4);
      project.updatedAt = new Date().toISOString();
    }
    if (partner && nextStatus === 'verified') {
      partner.completedCollaborations += 1;
      partner.pastContributions.unshift({
        projectTitle: collab.projectTitle,
        region: collab.region,
        sdg: project?.sdgGoals[0] || 17,
        type: contrib.contributionType,
        valueLabel: contrib.requestedLabel,
        year: 2026,
        outcome: `Verified via Collaboration ${collab.code}.`,
      });
    }
  }
}

export function buildContributionLabel(
  type: GapType,
  amountUsd: number,
  hours: number,
  quantity: number,
  unit: string
): string {
  if (type === 'funding') return `$${Math.round(amountUsd).toLocaleString()} grant`;
  if (type === 'expertise') return `${hours} specialist hours`;
  if (amountUsd > 0) return `${quantity} ${unit} ($${Math.round(amountUsd).toLocaleString()})`;
  return `${quantity} ${unit}`;
}

export function canTransitionContribution(
  current: CollaborationStatus,
  next: CollaborationStatus,
  user: AuthUser,
  collab: Collaboration,
  contrib: CollaborationContribution
): { ok: true } | { ok: false; status: number; error: string } {
  const allowedNext = ALLOWED_CONTRIBUTION_TRANSITIONS[current] ?? [];
  if (!allowedNext.includes(next)) {
    return {
      ok: false,
      status: 400,
      error: `Invalid status transition from "${current}" to "${next}".`,
    };
  }

  const isAdmin = user.role === 'admin';
  const isCoord = collab.coordinatorAccountId === user.id;
  const isPartner = Boolean(user.partnerId && user.partnerId === contrib.partnerId);

  if (!isAdmin && !isCoord && !isPartner) {
    return { ok: false, status: 403, error: 'Not authorized to transition this contribution.' };
  }

  // Coordinator-only transitions
  if (['proposed', 'approved', 'verified'].includes(next) && !isCoord && !isAdmin) {
    return { ok: false, status: 403, error: `Only the NGO coordinator can mark a contribution as "${next}".` };
  }

  // Partner-only transitions (or admin override)
  if (['accepted', 'committed', 'in_progress', 'delivered'].includes(next) && !isPartner && !isAdmin) {
    // Allow coordinator to mark delivered/in_progress only when resolving dispute as admin
    return { ok: false, status: 403, error: `Only the assigned partner can mark a contribution as "${next}".` };
  }

  if (next === 'declined' && !isPartner && !isCoord && !isAdmin) {
    return { ok: false, status: 403, error: 'Only the assigned partner or coordinator can decline.' };
  }

  if (next === 'cancelled' && !isCoord && !isAdmin) {
    return { ok: false, status: 403, error: 'Only the coordinator or administrator can cancel a contribution.' };
  }

  return { ok: true };
}

// ==========================================
// Evidence Attachment Security Helpers
// ==========================================

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.csv',
  '.json',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
]);

const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function saveEvidenceFile(
  originalFilename: string,
  mimeType: string,
  base64Content: string
):
  | { ok: true; storedFilename: string; safeOriginalName: string; sizeBytes: number; safeMime: string }
  | { ok: false; error: string } {
  const safeOriginalName = path.basename(originalFilename || 'attachment').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const ext = path.extname(safeOriginalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { ok: false, error: `Unsupported file extension "${ext || 'none'}". Allowed: PDF, images, TXT, CSV, JSON, Office docs.` };
  }

  const safeMime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (!ALLOWED_MIMES.has(safeMime)) {
    return { ok: false, error: `Unsupported file MIME type "${safeMime || 'unknown'}".` };
  }

  const cleanedBase64 = base64Content.includes(',') ? base64Content.split(',')[1] : base64Content;
  const buf = Buffer.from(cleanedBase64, 'base64');
  if (buf.length === 0) {
    return { ok: false, error: 'Uploaded file appears to be empty.' };
  }
  if (buf.length > MAX_EVIDENCE_BYTES) {
    return { ok: false, error: 'File exceeds the 5 MB upload limit.' };
  }

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  const storedFilename = `${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, storedFilename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    return { ok: false, error: 'Invalid upload destination path.' };
  }

  fs.writeFileSync(targetPath, buf);
  return {
    ok: true,
    storedFilename,
    safeOriginalName,
    sizeBytes: buf.length,
    safeMime,
  };
}

export function resolveSafeUploadPath(storedFilename: string): string | null {
  if (!storedFilename || storedFilename.includes('/') || storedFilename.includes('\\') || storedFilename.includes('..')) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, storedFilename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function deleteEvidenceFileIfExists(storedFilename?: string): void {
  if (!storedFilename) return;
  const safePath = resolveSafeUploadPath(storedFilename);
  if (safePath && fs.existsSync(safePath)) {
    try {
      fs.unlinkSync(safePath);
    } catch {
      // ignore missing/locked file
    }
  }
}
