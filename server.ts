import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  generateAutoAllocationPlan,
  generateImpactBrief,
  identifyProjectGaps,
  runSmartMatching,
} from './server/ai';
import {
  runMultiPartnerMatching,
  validateSelectedMatchesServerSide,
  type CustomRequirementInput,
  type ServerValidationItemInput,
} from './server/matching';
import { loadState, resetState, saveState, toPublicState } from './server/store';
import {
  ADMIN_ACCOUNT_ID,
  buildAdminUser,
  createSession,
  extractBearerToken,
  getAuthenticatedUser,
  getWorkspaceActor,
  hashPassword,
  hashToken,
  isAdminConfiguredFromEnv,
  isPartnerListingRole,
  pruneExpiredSessions,
  toAccountSummary,
  toAuthUser,
  verifyEnvAdminPasscode,
  verifyPassword,
} from './server/auth';
import {
  appendCollaborationEvent,
  buildContributionLabel,
  canTransitionContribution,
  canUserAccessCollaboration,
  deleteEvidenceFileIfExists,
  getTransitionEventType,
  isCoordinatorOf,
  isSafeExternalUrl,
  recomputeCollaborationStatusAndProgress,
  releaseContributionCapacity,
  reserveContributionCapacity,
  resolveSafeUploadPath,
  saveEvidenceFile,
  syncContributionToProjectAndPartner,
  VALID_COLLAB_STATUSES,
} from './server/collaborations';
import {
  estimateRequestValueUsd,
  getCategoryList,
  getListingTotalAndUnit,
  hydrateListing,
  hydrateRequest,
  isValidIsoDate,
  recomputeAvailabilityRecord,
  VALID_LISTING_STATUSES,
  validateListingPayload,
} from './server/marketplace';
import {
  appendVerificationAudit,
  buildProjectImpactReport,
  canReviewVerification,
  canSubmitVerificationEvidence,
  canViewPrivateEvidence,
  COMMITTED_CONTRIBUTION_STATUSES,
  computeAllPartnerReliabilities,
  computeImpactDashboardSummary,
  computePartnerReliability,
  ensureVerificationForContribution,
  redactPrivateEvidenceForUser,
  VERIFICATION_STATUS_TRANSITIONS,
} from './server/verification';
import type {
  AllocationPlan,
  AuthAccountRecord,
  Collaboration,
  CollaborationContribution,
  CollaborationEvidence,
  CollaborationMilestone,
  CollaborationStatus,
  GapSeverity,
  GapStatus,
  GapType,
  MatchRecord,
  MatchWeights,
  MilestoneStatus,
  Partner,
  PersistedState,
  Project,
  ResourceAvailability,
  ResourceGap,
  ResourceListing,
  ResourceListingStatus,
  ResourceRequest,
  ResourceRequestStatus,
  StakeholderRole,
  VerificationEvidence,
  VerificationEvidenceType,
  VerificationStatus,
} from './src/types';

const app = express();
const defaultJsonParser = express.json({ limit: '2mb' });
app.use((req, res, next) => {
  if (req.method === 'POST' && req.path.endsWith('/evidence')) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

let state: PersistedState = loadState();

function recomputeProjectMetrics(project: Project): void {
  if (project.gaps.length > 0) {
    const openOrPartial = project.gaps.filter((g) => g.status !== 'fulfilled');
    const criticalOpen = openOrPartial.some((g) => g.severity === 'critical');
    const fundingRatio = project.budgetUsd > 0 ? project.fundedUsd / project.budgetUsd : 0;
    if (fundingRatio >= 0.99 && openOrPartial.length === 0) {
      project.status = 'completed';
      project.progressPct = 100;
    } else if (criticalOpen && fundingRatio < 0.72) {
      project.status = 'at_risk';
    } else if (fundingRatio >= 0.72) {
      project.status = 'on_track';
    } else {
      project.status = 'active';
    }
  }
  project.updatedAt = new Date().toISOString();
}

function appendCurrentMonthSnapshot(s: PersistedState): void {
  const totalBudget = s.projects.reduce((sum, p) => sum + p.budgetUsd, 0);
  const totalFunded = s.projects.reduce((sum, p) => sum + p.fundedUsd, 0);
  const allGaps = s.projects.flatMap((p) => p.gaps);
  const closedValue = allGaps.reduce((sum, g) => sum + g.fulfilledValueUsd, 0);
  const totalGapVal = allGaps.reduce((sum, g) => sum + g.estimatedValueUsd, 0);
  const totalAllocatedHist = s.allocations.reduce((sum, b) => sum + b.totalAllocatedUsd, 0);
  const reached = s.projects.reduce((sum, p) => sum + p.beneficiariesReached, 0);

  const last = s.monthlySeries[s.monthlySeries.length - 1];
  if (last) {
    last.fundingCoveragePct = totalBudget > 0 ? Math.round((totalFunded / totalBudget) * 100) : 0;
    last.gapClosurePct =
      totalGapVal > 0
        ? Math.min(100, Math.round(58 + (closedValue / Math.max(totalGapVal, 1)) * 42))
        : last.gapClosurePct;
    last.allocatedUsdK = Math.max(last.allocatedUsdK, Math.round((494000 + totalAllocatedHist) / 1000));
    last.beneficiariesK = Number((reached / 1000).toFixed(1));
  }
}

function formatErrorResponse(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error';
  const statusProp = (err as { status?: number })?.status;
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'The Gemini API key was rejected or lacks permission. Please verify your key in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached on the AI service. Please wait briefly or review your quota in Settings > Secrets.',
    };
  }
  return { status: statusProp && statusProp >= 400 && statusProp < 600 ? statusProp : 500, message: rawMessage };
}

// REST Endpoints
app.get('/api/state', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const pub = toPublicState(state);
  pub.verifications = (pub.verifications || []).map((rec) => {
    const collab = state.collaborations.find((c) => c.id === rec.collaborationId);
    return redactPrivateEvidenceForUser(rec, user, collab);
  });
  res.json(pub);
});

app.post('/api/reset', (_req, res) => {
  state = resetState();
  res.json(toPublicState(state));
});

app.post('/api/projects', (req, res) => {
  const body = req.body as Partial<Project>;
  if (!body.title?.trim() || !body.ngoName?.trim()) {
    res.status(400).json({ error: 'Project title and NGO name are required.' });
    return;
  }
  const budget = Math.max(1000, Number(body.budgetUsd) || 100000);
  const funded = Math.min(budget, Math.max(0, Number(body.fundedUsd) || 0));
  const nextIndex = state.projects.length + 14;
  const project: Project = {
    id: `proj-${Date.now()}`,
    code: `FB-2026-0${nextIndex}`,
    title: body.title.trim(),
    ngoName: body.ngoName.trim(),
    region: body.region?.trim() || 'East Africa',
    country: body.country?.trim() || 'Global',
    summary: body.summary?.trim() || 'Ongoing humanitarian initiative aligned with UN Sustainable Development Goals.',
    status: funded / budget >= 0.7 ? 'on_track' : 'active',
    progressPct: Math.min(100, Math.round((funded / budget) * 100)),
    sdgGoals: Array.isArray(body.sdgGoals) && body.sdgGoals.length > 0 ? body.sdgGoals.slice(0, 4) : [17],
    budgetUsd: budget,
    fundedUsd: funded,
    beneficiariesTarget: Math.max(100, Number(body.beneficiariesTarget) || 5000),
    beneficiariesReached: Math.max(0, Number(body.beneficiariesReached) || 0),
    timelineStart: body.timelineStart || new Date().toISOString().slice(0, 10),
    timelineEnd: body.timelineEnd || '2027-06-30',
    leadContact: body.leadContact?.trim() || 'Program Coordinator',
    existingResources: Array.isArray(body.existingResources)
      ? body.existingResources.filter(Boolean)
      : [],
    gaps: Array.isArray(body.gaps) ? body.gaps : [],
    milestones: Array.isArray(body.milestones)
      ? body.milestones
      : [
          {
            id: `m-${Date.now()}-1`,
            title: 'Baseline assessment & partner onboarding',
            dueDate: '2027-01-31',
            completed: true,
          },
          {
            id: `m-${Date.now()}-2`,
            title: 'Primary resource deployment',
            dueDate: body.timelineEnd || '2027-06-30',
            completed: false,
          },
        ],
    updatedAt: new Date().toISOString(),
  };

  state.projects.unshift(project);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: project.leadContact,
    category: 'project',
    message: `Created project "${project.title}" (${project.region}) targeting SDG ${project.sdgGoals.join(', ')}.`,
    projectId: project.id,
  });
  appendCurrentMonthSnapshot(state);
  saveState(state);
  res.status(201).json({ project, state: toPublicState(state) });
});

app.patch('/api/projects/:id', (req, res) => {
  const project = state.projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const updates = req.body as Partial<Project>;
  if (typeof updates.progressPct === 'number') {
    project.progressPct = Math.max(0, Math.min(100, Math.round(updates.progressPct)));
  }
  if (typeof updates.fundedUsd === 'number') {
    project.fundedUsd = Math.max(0, updates.fundedUsd);
  }
  if (typeof updates.beneficiariesReached === 'number') {
    project.beneficiariesReached = Math.max(0, updates.beneficiariesReached);
  }
  if (updates.status) {
    project.status = updates.status;
  }
  if (Array.isArray(updates.milestones)) {
    project.milestones = updates.milestones;
  }
  recomputeProjectMetrics(project);
  appendCurrentMonthSnapshot(state);
  saveState(state);
  res.json({ project, state: toPublicState(state) });
});

app.delete('/api/projects/:id', (req, res) => {
  const idx = state.projects.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const [removed] = state.projects.splice(idx, 1);
  state.matches = state.matches.filter((m) => m.projectId !== removed.id);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: 'Coordinator',
    category: 'project',
    message: `Archived project "${removed.title}".`,
  });
  appendCurrentMonthSnapshot(state);
  saveState(state);
  res.json({ state: toPublicState(state) });
});

app.post('/api/projects/:id/gaps', (req, res) => {
  const project = state.projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const items = Array.isArray(req.body?.gaps) ? req.body.gaps : [req.body];
  const created: ResourceGap[] = [];
  for (const raw of items) {
    if (!raw?.title?.trim()) continue;
    const gap: ResourceGap = {
      id: `gap-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      title: raw.title.trim(),
      type: (raw.type || 'funding') as GapType,
      severity: (raw.severity || 'high') as GapSeverity,
      status: 'open',
      estimatedValueUsd: Math.max(500, Number(raw.estimatedValueUsd) || 15000),
      fulfilledValueUsd: 0,
      quantityLabel: raw.quantityLabel?.trim() || '1 unit',
      requiredSkills: Array.isArray(raw.requiredSkills) ? raw.requiredSkills : [],
      sdgTarget: raw.sdgTarget?.trim() || `SDG ${project.sdgGoals[0] || 17}`,
      rationale: raw.rationale?.trim() || 'Logged resource requirement for project completion.',
      createdAt: new Date().toISOString(),
    };
    project.gaps.unshift(gap);
    created.push(gap);
  }
  recomputeProjectMetrics(project);
  if (created.length > 0) {
    state.activity.unshift({
      id: `act-${Date.now()}`,
      timestamp: new Date().toISOString(),
      actor: 'Gap Intelligence',
      category: 'gap',
      message: `Added ${created.length} resource gap${created.length > 1 ? 's' : ''} to "${project.title}".`,
      projectId: project.id,
    });
  }
  appendCurrentMonthSnapshot(state);
  saveState(state);
  res.status(201).json({ created, project, state: toPublicState(state) });
});

app.patch('/api/projects/:id/gaps/:gapId', (req, res) => {
  const project = state.projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const gap = project.gaps.find((g) => g.id === req.params.gapId);
  if (!gap) {
    res.status(404).json({ error: 'Gap not found.' });
    return;
  }
  if (req.body.status) {
    gap.status = req.body.status as GapStatus;
    if (gap.status === 'fulfilled') {
      gap.fulfilledValueUsd = gap.estimatedValueUsd;
    }
  }
  recomputeProjectMetrics(project);
  appendCurrentMonthSnapshot(state);
  saveState(state);
  res.json({ gap, project, state: toPublicState(state) });
});

app.post('/api/partners', (req, res) => {
  const body = req.body as Partial<Partner>;
  if (!body.name?.trim() || !body.organization?.trim() || !body.role) {
    res.status(400).json({ error: 'Name, organization, and stakeholder role are required.' });
    return;
  }
  const partner: Partner = {
    id: `part-${Date.now()}`,
    name: body.name.trim(),
    organization: body.organization.trim(),
    role: body.role,
    region: body.region?.trim() || 'Global',
    country: body.country?.trim() || 'Remote',
    summary: body.summary?.trim() || 'Verified network stakeholder collaborating on UN SDG initiatives.',
    skills: Array.isArray(body.skills) ? body.skills : [],
    sdgFocus: Array.isArray(body.sdgFocus) && body.sdgFocus.length > 0 ? body.sdgFocus : [17],
    capacityLabel: body.capacityLabel?.trim() || 'Capacity pending',
    availableUsd: Math.max(0, Number(body.availableUsd) || 0),
    availableHours: Math.max(0, Number(body.availableHours) || 0),
    responseTimeDays: Math.max(1, Number(body.responseTimeDays) || 4),
    availability: body.availability || 'available',
    email: body.email?.trim() || 'contact@partner.org',
    reliabilityPct: 95,
    completedCollaborations: Math.max(0, Number(body.completedCollaborations) || 0),
    pastContributions: Array.isArray(body.pastContributions) ? body.pastContributions : [],
    equipmentInventory: Array.isArray(body.equipmentInventory) ? body.equipmentInventory : [],
  };
  state.partners.unshift(partner);
  // Ensure partner has a claimable auth account linked to its partnerId without duplicating partner records
  if (!state.authAccounts.some((a) => a.partnerId === partner.id || a.email === partner.email.toLowerCase())) {
    state.authAccounts.push({
      id: `acct-${partner.id}`,
      email: partner.email.toLowerCase(),
      name: partner.name,
      organization: partner.organization,
      role: partner.role,
      partnerId: partner.id,
      passwordHash: null,
      claimed: false,
      createdAt: new Date().toISOString(),
    });
  }
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: partner.name,
    category: 'partner',
    message: `Joined the Fieldbridge network as ${partner.role} (${partner.organization}, ${partner.region}).`,
  });
  saveState(state);
  res.status(201).json({ partner, state: toPublicState(state) });
});

app.post('/api/matches', (req, res) => {
  const rec = req.body as Partial<MatchRecord> & {
    weights?: MatchWeights;
    requestedUsd?: number;
    requestedHours?: number;
    requestedQuantity?: number;
  };
  if (!rec.projectId || !rec.partnerId) {
    res.status(400).json({ error: 'projectId and partnerId are required.' });
    return;
  }
  const project = state.projects.find((p) => p.id === rec.projectId);
  const partner = state.partners.find((p) => p.id === rec.partnerId);
  if (!project || !partner) {
    res.status(404).json({ error: 'Project or partner not found.' });
    return;
  }

  const existing = state.matches.find(
    (m) => m.projectId === rec.projectId && m.partnerId === rec.partnerId && m.gapId === rec.gapId
  );
  if (existing) {
    res.json({ match: existing, state: toPublicState(state) });
    return;
  }

  // Server-authoritative recalculation: never trust client-submitted scores or quantities
  const safeWeights: MatchWeights = {
    skills: Math.max(0, Number(rec.weights?.skills ?? 35)),
    location: Math.max(0, Number(rec.weights?.location ?? 25)),
    trackRecord: Math.max(0, Number(rec.weights?.trackRecord ?? 25)),
    capacity: Math.max(0, Number(rec.weights?.capacity ?? 15)),
  };
  const validation = validateSelectedMatchesServerSide(
    project,
    [
      {
        partnerId: partner.id,
        gapId: rec.gapId,
        requestedUsd: rec.requestedUsd ?? rec.estimatedCoverageUsd,
        requestedHours: rec.requestedHours,
        requestedQuantity: rec.requestedQuantity,
      },
    ],
    state.partners,
    state.resourceListings,
    state.resourceAvailability,
    state.collaborations,
    state.resourceRequests,
    safeWeights
  );

  if (!validation.ok) {
    res.status(validation.status).json({ error: validation.error });
    return;
  }
  const v = validation.validated[0];

  const match: MatchRecord = {
    id: `match-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    projectId: project.id,
    projectTitle: project.title,
    gapId: v.gapId,
    gapTitle: v.gapTitle,
    partnerId: v.partnerId,
    partnerName: v.partnerName,
    partnerRole: v.partnerRole,
    compositeScore: v.compositeScore,
    skillsScore: v.skillsScore,
    locationScore: v.locationScore,
    trackRecordScore: v.trackRecordScore,
    capacityScore: v.capacityScore,
    proposedSupport: v.proposedSupport,
    estimatedCoverageUsd: v.allocatedUsd,
    rationale: v.rationale,
    status: 'proposed',
    createdAt: new Date().toISOString(),
  };

  if (v.gapId) {
    const gap = project.gaps.find((g) => g.id === v.gapId);
    if (gap && gap.status === 'open') {
      gap.status = 'matched';
      gap.assignedPartnerId = partner.id;
      gap.assignedPartnerName = partner.name;
    }
  }

  state.matches.unshift(match);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: 'Smart Matching Engine',
    category: 'match',
    message: `Connected ${partner.name} (${match.compositeScore}% server-verified fit) to "${project.title}".`,
    projectId: project.id,
  });
  saveState(state);
  res.status(201).json({ match, validated: v, state: toPublicState(state) });
});

app.post('/api/matches/batch', (req, res) => {
  const body = (req.body ?? {}) as {
    projectId?: string;
    weights?: MatchWeights;
    items?: ServerValidationItemInput[];
    mode?: 'save_matches' | 'allocate_matches' | 'validate_for_collaboration';
  };
  const project = state.projects.find((p) => p.id === body.projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const mode = body.mode || 'save_matches';
  if (!['save_matches', 'allocate_matches', 'validate_for_collaboration'].includes(mode)) {
    res.status(400).json({ error: 'Invalid batch mode.' });
    return;
  }

  const safeWeights: MatchWeights = {
    skills: Math.max(0, Number(body.weights?.skills ?? 35)),
    location: Math.max(0, Number(body.weights?.location ?? 25)),
    trackRecord: Math.max(0, Number(body.weights?.trackRecord ?? 25)),
    capacity: Math.max(0, Number(body.weights?.capacity ?? 15)),
  };

  const validation = validateSelectedMatchesServerSide(
    project,
    body.items || [],
    state.partners,
    state.resourceListings,
    state.resourceAvailability,
    state.collaborations,
    state.resourceRequests,
    safeWeights
  );

  if (!validation.ok) {
    res.status(validation.status).json({ error: validation.error });
    return;
  }

  if (mode === 'validate_for_collaboration') {
    res.json({
      projectId: project.id,
      projectTitle: project.title,
      validated: validation.validated,
    });
    return;
  }

  const now = new Date().toISOString();
  const createdMatches: MatchRecord[] = [];
  const skippedDuplicates: string[] = [];

  for (const v of validation.validated) {
    const existing = state.matches.find(
      (m) => m.projectId === project.id && m.partnerId === v.partnerId && m.gapId === v.gapId
    );
    if (existing) {
      skippedDuplicates.push(`${v.partnerName} (${v.gapTitle})`);
      continue;
    }

    const match: MatchRecord = {
      id: `match-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      projectId: project.id,
      projectTitle: project.title,
      gapId: v.gapId,
      gapTitle: v.gapTitle,
      partnerId: v.partnerId,
      partnerName: v.partnerName,
      partnerRole: v.partnerRole,
      compositeScore: v.compositeScore,
      skillsScore: v.skillsScore,
      locationScore: v.locationScore,
      trackRecordScore: v.trackRecordScore,
      capacityScore: v.capacityScore,
      proposedSupport: v.proposedSupport,
      estimatedCoverageUsd: v.allocatedUsd,
      rationale: v.rationale,
      status: mode === 'allocate_matches' ? 'allocated' : 'approved',
      createdAt: now,
    };

    const partner = state.partners.find((p) => p.id === v.partnerId);
    const gap = v.gapId ? project.gaps.find((g) => g.id === v.gapId) : undefined;

    if (mode === 'allocate_matches' && partner) {
      if (v.gapType === 'funding') {
        partner.availableUsd = Math.max(0, partner.availableUsd - v.allocatedUsd);
      } else if (v.gapType === 'expertise') {
        partner.availableHours = Math.max(0, partner.availableHours - v.allocatedHours);
      }
      if (v.listingId) {
        const av = state.resourceAvailability.find((a) => a.listingId === v.listingId);
        if (av) {
          const deduct =
            v.gapType === 'funding'
              ? v.allocatedUsd
              : v.gapType === 'expertise'
              ? v.allocatedHours
              : v.allocatedQuantity;
          av.allocatedCapacity += deduct;
          av.remainingCapacity = Math.max(0, Number((av.totalCapacity - av.allocatedCapacity).toFixed(2)));
          av.status = av.remainingCapacity <= 0 ? 'unavailable' : av.remainingCapacity < av.totalCapacity * 0.3 ? 'limited' : 'available';
          av.updatedAt = now;
        }
      }
      if (gap) {
        gap.fulfilledValueUsd = Math.min(gap.estimatedValueUsd, gap.fulfilledValueUsd + v.allocatedUsd);
        gap.status = gap.fulfilledValueUsd >= gap.estimatedValueUsd ? 'fulfilled' : 'allocated';
        gap.assignedPartnerId = partner.id;
        gap.assignedPartnerName = partner.name;
      }
      project.fundedUsd = Math.min(project.budgetUsd, project.fundedUsd + v.allocatedUsd);
      recomputeProjectMetrics(project);
    } else if (gap && gap.status === 'open') {
      gap.status = 'matched';
      gap.assignedPartnerId = v.partnerId;
      gap.assignedPartnerName = v.partnerName;
    }

    state.matches.unshift(match);
    createdMatches.push(match);
  }

  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: 'Multi-Partner Matching Engine',
    category: 'match',
    message: `${mode === 'allocate_matches' ? 'Allocated' : 'Saved'} ${createdMatches.length} validated partner match${createdMatches.length === 1 ? '' : 'es'} for "${project.title}".`,
    projectId: project.id,
  });
  appendCurrentMonthSnapshot(state);
  saveState(state);

  res.status(201).json({
    matches: createdMatches,
    validated: validation.validated,
    skippedDuplicates,
    state: toPublicState(state),
  });
});

app.patch('/api/matches/:id', (req, res) => {
  const match = state.matches.find((m) => m.id === req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match record not found.' });
    return;
  }
  const newStatus = req.body.status as MatchRecord['status'];
  if (!['proposed', 'approved', 'declined', 'allocated'].includes(newStatus)) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  match.status = newStatus;

  const project = state.projects.find((p) => p.id === match.projectId);
  if (project && match.gapId) {
    const gap = project.gaps.find((g) => g.id === match.gapId);
    if (gap) {
      if (newStatus === 'approved') {
        gap.status = 'matched';
        gap.assignedPartnerId = match.partnerId;
        gap.assignedPartnerName = match.partnerName;
      } else if (newStatus === 'allocated') {
        gap.status = 'allocated';
        gap.fulfilledValueUsd = Math.min(
          gap.estimatedValueUsd,
          gap.fulfilledValueUsd + Math.max(0, match.estimatedCoverageUsd)
        );
        if (gap.fulfilledValueUsd >= gap.estimatedValueUsd) {
          gap.status = 'fulfilled';
        }
        project.fundedUsd = Math.min(project.budgetUsd, project.fundedUsd + Math.max(0, match.estimatedCoverageUsd));
        project.progressPct = Math.min(100, project.progressPct + 6);
        recomputeProjectMetrics(project);
      } else if (newStatus === 'declined' && gap.assignedPartnerId === match.partnerId) {
        gap.status = 'open';
        gap.assignedPartnerId = undefined;
        gap.assignedPartnerName = undefined;
      }
    }
  }

  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: 'Coordinator',
    category: 'match',
    message: `Marked match ${match.partnerName} -> "${match.projectTitle}" as ${newStatus}.`,
    projectId: match.projectId,
  });
  appendCurrentMonthSnapshot(state);
  saveState(state);
  res.json({ match, state: toPublicState(state) });
});

app.post('/api/allocations/commit', (req, res) => {
  const plan = req.body as AllocationPlan;
  if (!plan || !Array.isArray(plan.items) || plan.items.length === 0) {
    res.status(400).json({ error: 'Allocation plan items are required.' });
    return;
  }

  const committedItems = [];
  for (const item of plan.items) {
    const project = state.projects.find((p) => p.id === item.projectId);
    const partner = state.partners.find((p) => p.id === item.partnerId);
    if (!project || !partner) continue;

    const gap = project.gaps.find((g) => g.id === item.gapId);
    const appliedUsd = Math.min(Math.max(0, item.allocatedUsd || 0), partner.availableUsd);
    const appliedHours = Math.min(Math.max(0, item.allocatedHours || 0), partner.availableHours);

    if (appliedUsd === 0 && appliedHours === 0) continue;

    partner.availableUsd = Math.max(0, partner.availableUsd - appliedUsd);
    partner.availableHours = Math.max(0, partner.availableHours - appliedHours);
    partner.completedCollaborations += 1;
    if (partner.availableUsd === 0 && partner.availableHours === 0) {
      partner.availability = 'committed';
    } else if (partner.availableUsd < 40000 && partner.availableHours < 40) {
      partner.availability = 'limited';
    }

    const equivalentGapValue =
      appliedUsd > 0 ? appliedUsd : Math.round(appliedHours * (gap ? gap.estimatedValueUsd / Math.max(100, appliedHours) : 200));

    if (gap) {
      gap.fulfilledValueUsd = Math.min(gap.estimatedValueUsd, gap.fulfilledValueUsd + equivalentGapValue);
      gap.assignedPartnerId = partner.id;
      gap.assignedPartnerName = partner.name;
      gap.status = gap.fulfilledValueUsd >= gap.estimatedValueUsd * 0.92 ? 'fulfilled' : 'allocated';
    }

    project.fundedUsd = Math.min(project.budgetUsd, project.fundedUsd + appliedUsd);
    const gainPct = appliedUsd > 0 ? Math.round((appliedUsd / Math.max(1, project.budgetUsd)) * 45) : 6;
    project.progressPct = Math.min(100, project.progressPct + Math.max(3, gainPct));
    const addedReach = Math.round(
      Math.max(0, project.beneficiariesTarget - project.beneficiariesReached) * 0.16
    );
    project.beneficiariesReached = Math.min(project.beneficiariesTarget, project.beneficiariesReached + addedReach);
    recomputeProjectMetrics(project);

    partner.pastContributions.unshift({
      projectTitle: project.title,
      region: project.region,
      sdg: project.sdgGoals[0] || 17,
      type: item.allocationType,
      valueLabel: appliedUsd > 0 ? `$${appliedUsd.toLocaleString()} allocated` : `${appliedHours} hrs committed`,
      year: 2026,
      outcome: `Automated allocation for ${gap?.title || 'project gap'}.`,
    });

    committedItems.push({
      ...item,
      allocatedUsd: appliedUsd,
      allocatedHours: appliedHours,
    });
  }

  const batch = {
    id: `batch-${Date.now()}`,
    committedAt: new Date().toISOString(),
    strategySummary: plan.strategySummary || 'Automated resource allocation plan committed.',
    totalAllocatedUsd: committedItems.reduce((s, i) => s + i.allocatedUsd, 0),
    totalAllocatedHours: committedItems.reduce((s, i) => s + i.allocatedHours, 0),
    itemsCount: committedItems.length,
    items: committedItems,
  };

  state.allocations.unshift(batch);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: 'Automated Allocation Engine',
    category: 'allocation',
    message: `Committed ${batch.itemsCount} resource transfer${batch.itemsCount > 1 ? 's' : ''} totaling $${batch.totalAllocatedUsd.toLocaleString()} and ${batch.totalAllocatedHours} expert hours.`,
  });

  appendCurrentMonthSnapshot(state);
  saveState(state);
  res.json({ batch, state: toPublicState(state) });
});

// ==========================================
// Authentication & Session Endpoints
// ==========================================

app.get('/api/auth/accounts', (_req, res) => {
  res.json({
    accounts: state.authAccounts.map((a) => toAccountSummary(a)),
  });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthenticatedUser(req, state);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json({ user });
});

app.post('/api/auth/register', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const organization = typeof body.organization === 'string' ? body.organization.trim() : '';
  const role = body.role as StakeholderRole;
  const region = typeof body.region === 'string' && body.region.trim() ? body.region.trim() : 'Global';
  const country = typeof body.country === 'string' && body.country.trim() ? body.country.trim() : 'Remote';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'A valid email address is required.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }
  if (!name || !organization) {
    res.status(400).json({ error: 'Full name and organization are required.' });
    return;
  }
  if (!['ngo', 'donor', 'provider', 'expert'].includes(role)) {
    res.status(400).json({ error: 'Role must be ngo, donor, provider, or expert.' });
    return;
  }
  if (state.authAccounts.some((a) => a.email === email)) {
    res.status(409).json({ error: 'An account with this email already exists. Please sign in or claim it.' });
    return;
  }

  let partnerId: string | undefined;
  if (role !== 'ngo') {
    const existingPartner = state.partners.find((p) => p.email.toLowerCase() === email);
    if (existingPartner) {
      partnerId = existingPartner.id;
    } else {
      partnerId = `part-${Date.now()}`;
      const newPartner: Partner = {
        id: partnerId,
        name,
        organization,
        role,
        region,
        country,
        summary: `Registered ${role} collaborating through the Fieldbridge Resource Marketplace.`,
        skills: [],
        sdgFocus: [17],
        capacityLabel: 'Marketplace partner',
        availableUsd: 0,
        availableHours: 0,
        responseTimeDays: 3,
        availability: 'available',
        email,
        reliabilityPct: 95,
        completedCollaborations: 0,
        pastContributions: [],
      };
      state.partners.unshift(newPartner);
    }
  }

  const account: AuthAccountRecord = {
    id: `acct-${Date.now()}`,
    email,
    name,
    organization,
    role,
    partnerId,
    ngoProjectIds: role === 'ngo' ? [] : undefined,
    passwordHash: hashPassword(password),
    claimed: true,
    createdAt: new Date().toISOString(),
  };

  state.authAccounts.unshift(account);
  pruneExpiredSessions(state);
  const { rawToken, session } = createSession(account.id);
  state.authSessions.push(session);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actor: name,
    category: 'partner',
    message: `Registered ${role} account for ${organization}.`,
  });
  saveState(state);

  res.status(201).json({
    token: rawToken,
    user: toAuthUser(account),
    state: toPublicState(state),
  });
});

app.post('/api/auth/claim', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email) {
    res.status(400).json({ error: 'Account email is required.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Choose a password of at least 8 characters.' });
    return;
  }

  const account = state.authAccounts.find((a) => a.email === email);
  if (!account) {
    res.status(404).json({ error: 'Account not found. Check the email or register a new account.' });
    return;
  }
  if (account.claimed || account.passwordHash) {
    res.status(409).json({ error: 'This account has already been activated. Please sign in with your password.' });
    return;
  }

  account.passwordHash = hashPassword(password);
  account.claimed = true;
  pruneExpiredSessions(state);
  const { rawToken, session } = createSession(account.id);
  state.authSessions.push(session);
  saveState(state);

  res.json({
    token: rawToken,
    user: toAuthUser(account),
  });
});

app.post('/api/auth/login', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const account = state.authAccounts.find((a) => a.email === email);
  if (!account) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (!account.claimed || !account.passwordHash) {
    res.status(403).json({
      error: 'This partner account has not set a password yet. Use the Activate Account tab first.',
      needsClaim: true,
    });
    return;
  }
  if (!verifyPassword(password, account.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  pruneExpiredSessions(state);
  const { rawToken, session } = createSession(account.id);
  state.authSessions.push(session);
  saveState(state);

  res.json({
    token: rawToken,
    user: toAuthUser(account),
  });
});

app.post('/api/auth/logout', (req, res) => {
  const rawToken = extractBearerToken(req);
  if (rawToken) {
    const tokenHash = hashToken(rawToken);
    state.authSessions = state.authSessions.filter((s) => s.tokenHash !== tokenHash);
    saveState(state);
  }
  res.json({ ok: true });
});

// Admin verification temporarily disabled; keep status endpoint non-blocking
app.get('/api/auth/admin/status', (_req, res) => {
  res.json({
    enabled: false,
    envConfigured: false,
    claimed: false,
  });
});

app.post('/api/auth/admin/setup', (req, res) => {
  if (isAdminConfiguredFromEnv()) {
    res.status(409).json({ error: 'Administrator passcode is already configured via environment secret.' });
    return;
  }
  if (state.adminConfig?.passwordHash) {
    res.status(409).json({ error: 'Administrator password has already been initialized. Please sign in.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 8) {
    res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
    return;
  }
  state.adminConfig = {
    passwordHash: hashPassword(password),
    claimedAt: new Date().toISOString(),
  };
  pruneExpiredSessions(state);
  const { rawToken, session } = createSession(ADMIN_ACCOUNT_ID);
  state.authSessions.push(session);
  saveState(state);
  res.status(201).json({
    token: rawToken,
    user: buildAdminUser(),
  });
});

app.post('/api/auth/admin/login', (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    res.status(400).json({ error: 'Administrator password is required.' });
    return;
  }
  let valid = false;
  if (isAdminConfiguredFromEnv()) {
    valid = verifyEnvAdminPasscode(password);
  } else if (state.adminConfig?.passwordHash) {
    valid = verifyPassword(password, state.adminConfig.passwordHash);
  } else {
    res.status(403).json({
      error: 'Administrator password has not been set up yet. Complete first-run setup first.',
      needsSetup: true,
    });
    return;
  }
  if (!valid) {
    res.status(401).json({ error: 'Invalid administrator password.' });
    return;
  }
  pruneExpiredSessions(state);
  const { rawToken, session } = createSession(ADMIN_ACCOUNT_ID);
  state.authSessions.push(session);
  saveState(state);
  res.json({
    token: rawToken,
    user: buildAdminUser(),
  });
});

// ==========================================
// Resource Marketplace Endpoints
// ==========================================

app.get('/api/marketplace/categories', (_req, res) => {
  res.json({ categories: getCategoryList(state) });
});

app.get('/api/marketplace/listings', (req, res) => {
  const user = getAuthenticatedUser(req, state);
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const region = typeof req.query.region === 'string' ? req.query.region.trim().toLowerCase() : '';
  const sdgParam = typeof req.query.sdg === 'string' ? Number(req.query.sdg) : NaN;
  const availability = typeof req.query.availability === 'string' ? req.query.availability.trim().toLowerCase() : '';
  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
  const partnerIdParam = typeof req.query.partnerId === 'string' ? req.query.partnerId.trim() : '';
  const mineOnly = req.query.mine === 'true';

  let hydrated = state.resourceListings
    .map((l) => hydrateListing(l, state))
    .filter((l): l is NonNullable<typeof l> => l !== null);

  if (mineOnly) {
    if (user?.partnerId) {
      hydrated = hydrated.filter((l) => l.partnerId === user.partnerId);
    }
    // Open workspace mode: when not signed in as a specific partner, return all listings for management
  } else if (statusParam && statusParam !== 'all') {
    hydrated = hydrated.filter((l) => l.status === statusParam);
  } else {
    hydrated = hydrated.filter((l) => l.status === 'active');
  }

  if (partnerIdParam) {
    hydrated = hydrated.filter((l) => l.partnerId === partnerIdParam);
  }
  if (category && category !== 'all') {
    hydrated = hydrated.filter((l) => l.categoryId === category);
  }
  if (Number.isInteger(sdgParam) && sdgParam >= 1 && sdgParam <= 17) {
    hydrated = hydrated.filter((l) => l.sdgGoals.includes(sdgParam));
  }
  if (region && region !== 'all') {
    hydrated = hydrated.filter((l) => {
      if (l.region.toLowerCase() === region) return true;
      if (l.region.toLowerCase() === 'global') return true;
      if (l.country.toLowerCase().includes(region)) return true;
      if (l.logisticsDetails?.serviceRegions.some((r) => r.toLowerCase().includes(region))) return true;
      return false;
    });
  }
  if (availability && availability !== 'all') {
    hydrated = hydrated.filter((l) => l.availability.status === availability);
  }
  if (search) {
    hydrated = hydrated.filter((l) => {
      const hay = [
        l.code,
        l.title,
        l.description,
        l.region,
        l.country,
        l.provider.name,
        l.provider.organization,
        l.equipmentDetails?.equipmentName,
        l.equipmentDetails?.location,
        l.expertiseDetails?.specialization,
        l.logisticsDetails?.transportType,
        l.logisticsDetails?.routes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(search);
    });
  }

  res.json({
    listings: hydrated,
    total: hydrated.length,
    categories: getCategoryList(state),
  });
});

app.get('/api/marketplace/listings/:id', (req, res) => {
  const listing = state.resourceListings.find((l) => l.id === req.params.id);
  if (!listing) {
    res.status(404).json({ error: 'Resource listing not found.' });
    return;
  }
  const hydrated = hydrateListing(listing, state);
  if (!hydrated) {
    res.status(404).json({ error: 'Linked provider or availability record missing.' });
    return;
  }

  const visibleRequests = state.resourceRequests
    .filter((r) => r.listingId === listing.id)
    .map((r) => hydrateRequest(r, state));

  res.json({
    listing: hydrated,
    requests: visibleRequests,
  });
});

app.post('/api/marketplace/listings', (req, res) => {
  const user = getAuthenticatedUser(req, state);
  const body = (req.body ?? {}) as Record<string, unknown>;

  const requestedPartnerId =
    typeof body.partnerId === 'string' && body.partnerId.trim()
      ? body.partnerId.trim()
      : user?.partnerId;
  const preferredCategory = typeof body.categoryId === 'string' ? body.categoryId : 'equipment';
  const partner =
    (requestedPartnerId ? state.partners.find((p) => p.id === requestedPartnerId) : undefined) ||
    state.partners.find((p) =>
      preferredCategory === 'funding'
        ? p.role === 'donor'
        : preferredCategory === 'expertise'
        ? p.role === 'expert'
        : p.role === 'provider'
    ) ||
    state.partners[0];
  if (!partner) {
    res.status(400).json({ error: 'No registered Directory partner profile is available to attach this listing.' });
    return;
  }

  const validated = validateListingPayload(body);
  if (!validated.ok) {
    res.status(400).json({ error: validated.error });
    return;
  }

  const now = new Date().toISOString();
  const catPrefix =
    validated.data.categoryId === 'funding'
      ? 'F'
      : validated.data.categoryId === 'equipment'
      ? 'E'
      : validated.data.categoryId === 'expertise'
      ? 'X'
      : 'L';
  const seq = 500 + state.resourceListings.length;

  const listing: ResourceListing = {
    id: `res-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    code: `RM-${catPrefix}-${seq}`,
    partnerId: partner.id,
    categoryId: validated.data.categoryId,
    title: validated.data.title,
    description: validated.data.description,
    sdgGoals: validated.data.sdgGoals,
    region: validated.data.region,
    country: validated.data.country,
    status: validated.data.status,
    estimatedUnitValueUsd: validated.data.estimatedUnitValueUsd,
    fundingDetails: validated.data.fundingDetails,
    equipmentDetails: validated.data.equipmentDetails,
    expertiseDetails: validated.data.expertiseDetails,
    logisticsDetails: validated.data.logisticsDetails,
    publishedAt: validated.data.status === 'active' ? now : null,
    createdAt: now,
    updatedAt: now,
  };

  const { totalCapacity, unit } = getListingTotalAndUnit(listing);
  const availability: ResourceAvailability = {
    id: `avail-${listing.id}`,
    listingId: listing.id,
    totalCapacity,
    allocatedCapacity: 0,
    remainingCapacity: totalCapacity,
    unit,
    status: listing.status === 'active' ? 'available' : 'unavailable',
    pendingRequestCount: 0,
    updatedAt: now,
  };

  state.resourceListings.unshift(listing);
  state.resourceAvailability.unshift(availability);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: partner.name,
    category: 'marketplace',
    message: `Published marketplace resource "${listing.title}" (${listing.categoryId}, ${totalCapacity.toLocaleString()} ${unit}).`,
  });
  saveState(state);

  res.status(201).json({
    listing: hydrateListing(listing, state),
    state: toPublicState(state),
  });
});

app.patch('/api/marketplace/listings/:id', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const listing = state.resourceListings.find((l) => l.id === req.params.id);
  if (!listing) {
    res.status(404).json({ error: 'Resource listing not found.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.categoryId && body.categoryId !== listing.categoryId) {
    res.status(400).json({ error: 'Resource category cannot be changed after creation.' });
    return;
  }

  const validated = validateListingPayload(body, listing);
  if (!validated.ok) {
    res.status(400).json({ error: validated.error });
    return;
  }

  const availability = state.resourceAvailability.find((a) => a.listingId === listing.id);
  const candidateListing: ResourceListing = {
    ...listing,
    ...validated.data,
  };
  const { totalCapacity } = getListingTotalAndUnit(candidateListing);
  if (availability && totalCapacity < availability.allocatedCapacity) {
    res.status(400).json({
      error: `Total capacity cannot be reduced below already allocated capacity (${availability.allocatedCapacity.toLocaleString()} ${availability.unit}).`,
    });
    return;
  }

  const now = new Date().toISOString();
  listing.title = validated.data.title;
  listing.description = validated.data.description;
  listing.sdgGoals = validated.data.sdgGoals;
  listing.region = validated.data.region;
  listing.country = validated.data.country;
  listing.estimatedUnitValueUsd = validated.data.estimatedUnitValueUsd;
  listing.fundingDetails = validated.data.fundingDetails;
  listing.equipmentDetails = validated.data.equipmentDetails;
  listing.expertiseDetails = validated.data.expertiseDetails;
  listing.logisticsDetails = validated.data.logisticsDetails;
  if (validated.data.status !== listing.status) {
    listing.status = validated.data.status;
    if (listing.status === 'active' && !listing.publishedAt) {
      listing.publishedAt = now;
    }
  }
  listing.updatedAt = now;

  if (availability) {
    recomputeAvailabilityRecord(listing, availability, state.resourceRequests);
  }
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: user.name,
    category: 'marketplace',
    message: `Updated marketplace listing "${listing.title}" (${listing.code}).`,
  });
  saveState(state);

  res.json({
    listing: hydrateListing(listing, state),
    state: toPublicState(state),
  });
});

app.patch('/api/marketplace/listings/:id/status', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const listing = state.resourceListings.find((l) => l.id === req.params.id);
  if (!listing) {
    res.status(404).json({ error: 'Resource listing not found.' });
    return;
  }

  const nextStatus = (req.body?.status ?? '') as ResourceListingStatus;
  if (!VALID_LISTING_STATUSES.includes(nextStatus)) {
    res.status(400).json({ error: 'Status must be draft, active, paused, or deactivated.' });
    return;
  }

  const now = new Date().toISOString();
  listing.status = nextStatus;
  if (nextStatus === 'active' && !listing.publishedAt) {
    listing.publishedAt = now;
  }
  listing.updatedAt = now;

  const availability = state.resourceAvailability.find((a) => a.listingId === listing.id);
  if (availability) {
    recomputeAvailabilityRecord(listing, availability, state.resourceRequests);
  }

  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: user.name,
    category: 'marketplace',
    message: `Marked marketplace listing "${listing.title}" as ${nextStatus}.`,
  });
  saveState(state);

  res.json({
    listing: hydrateListing(listing, state),
    state: toPublicState(state),
  });
});

app.get('/api/marketplace/requests', (req, res) => {
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

  let list = [...state.resourceRequests];

  if (statusFilter && statusFilter !== 'all') {
    list = list.filter((r) => r.status === statusFilter);
  }

  res.json({
    requests: list.map((r) => hydrateRequest(r, state)),
  });
});

app.post('/api/marketplace/requests', (req, res) => {
  const user = getWorkspaceActor(req, state);

  const body = (req.body ?? {}) as Record<string, unknown>;
  const listingId = typeof body.listingId === 'string' ? body.listingId : '';
  const projectId = typeof body.projectId === 'string' ? body.projectId : '';
  const gapId = typeof body.gapId === 'string' && body.gapId.trim() ? body.gapId.trim() : undefined;
  const intendedUse = typeof body.intendedUse === 'string' ? body.intendedUse.trim() : '';
  const expectedDeliveryDate = body.expectedDeliveryDate;
  const requestedAmount = Number(body.requestedAmount);

  const listing = state.resourceListings.find((l) => l.id === listingId);
  if (!listing) {
    res.status(404).json({ error: 'Selected resource listing was not found.' });
    return;
  }
  if (listing.status !== 'active') {
    res.status(400).json({ error: 'This resource listing is not currently accepting requests.' });
    return;
  }

  const availability = state.resourceAvailability.find((a) => a.listingId === listing.id);
  if (!availability || availability.remainingCapacity <= 0) {
    res.status(409).json({ error: 'No remaining capacity is available on this resource listing.' });
    return;
  }

  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    res.status(400).json({ error: 'Requested quantity or amount must be greater than zero.' });
    return;
  }
  if (listing.categoryId === 'equipment' && !Number.isInteger(requestedAmount)) {
    res.status(400).json({ error: 'Requested equipment quantity must be a whole number.' });
    return;
  }
  if (listing.categoryId === 'funding' && listing.fundingDetails) {
    if (requestedAmount < listing.fundingDetails.minContributionUsd) {
      res.status(400).json({
        error: `Minimum funding request is $${listing.fundingDetails.minContributionUsd.toLocaleString()}.`,
      });
      return;
    }
    if (requestedAmount > listing.fundingDetails.maxContributionUsd) {
      res.status(400).json({
        error: `Maximum single funding request is $${listing.fundingDetails.maxContributionUsd.toLocaleString()}.`,
      });
      return;
    }
  }
  if (requestedAmount > availability.remainingCapacity) {
    res.status(400).json({
      error: `Requested amount exceeds remaining available capacity (${availability.remainingCapacity.toLocaleString()} ${availability.unit}).`,
    });
    return;
  }

  const project = state.projects.find((p) => p.id === projectId);
  if (!project) {
    res.status(404).json({ error: 'Target project not found.' });
    return;
  }
  if (gapId && !project.gaps.some((g) => g.id === gapId)) {
    res.status(400).json({ error: 'Selected project gap does not belong to the target project.' });
    return;
  }
  if (!isValidIsoDate(expectedDeliveryDate)) {
    res.status(400).json({ error: 'Provide a valid expected delivery date (YYYY-MM-DD).' });
    return;
  }
  if (intendedUse.length < 10) {
    res.status(400).json({ error: 'Describe the intended use (at least 10 characters).' });
    return;
  }

  const now = new Date().toISOString();
  const seq = String(state.resourceRequests.length + 1).padStart(3, '0');
  const estimatedValueUsd = estimateRequestValueUsd(listing, requestedAmount);

  const resourceRequest: ResourceRequest = {
    id: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    reference: `MR-2026-${seq}`,
    listingId: listing.id,
    providerPartnerId: listing.partnerId,
    requesterAccountId: user.id,
    ngoName: project.ngoName || user.organization,
    requesterName: user.name,
    projectId: project.id,
    gapId,
    requestedAmount,
    unit: availability.unit,
    estimatedValueUsd,
    expectedDeliveryDate,
    intendedUse,
    status: 'pending',
    providerNote: '',
    createdAt: now,
    updatedAt: now,
  };

  state.resourceRequests.unshift(resourceRequest);
  recomputeAvailabilityRecord(listing, availability, state.resourceRequests);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: user.name,
    category: 'marketplace',
    message: `Submitted request ${resourceRequest.reference} (${requestedAmount.toLocaleString()} ${availability.unit}) for "${project.title}".`,
    projectId: project.id,
  });
  saveState(state);

  res.status(201).json({
    request: hydrateRequest(resourceRequest, state),
    state: toPublicState(state),
  });
});

app.patch('/api/marketplace/requests/:id/status', (req, res) => {
  const user = getWorkspaceActor(req, state);

  const resourceRequest = state.resourceRequests.find((r) => r.id === req.params.id);
  if (!resourceRequest) {
    res.status(404).json({ error: 'Resource request not found.' });
    return;
  }

  const nextStatus = (req.body?.status ?? '') as ResourceRequestStatus;
  const providerNote = typeof req.body?.providerNote === 'string' ? req.body.providerNote.trim() : '';

  if (nextStatus === 'cancelled') {
    if (resourceRequest.status !== 'pending') {
      res.status(400).json({ error: 'Only pending requests can be cancelled.' });
      return;
    }
  } else if (!['approved', 'declined', 'fulfilled'].includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid request status.' });
    return;
  }

  const listing = state.resourceListings.find((l) => l.id === resourceRequest.listingId);
  const availability = state.resourceAvailability.find((a) => a.listingId === resourceRequest.listingId);
  const project = state.projects.find((p) => p.id === resourceRequest.projectId);
  const partner = state.partners.find((p) => p.id === resourceRequest.providerPartnerId);
  if (!listing || !availability) {
    res.status(404).json({ error: 'Associated listing or availability record was not found.' });
    return;
  }

  const now = new Date().toISOString();

  if (nextStatus === 'approved') {
    if (resourceRequest.status !== 'pending') {
      res.status(400).json({ error: 'Only pending requests can be approved.' });
      return;
    }
    if (listing.status !== 'active') {
      res.status(409).json({ error: 'Cannot approve request while the listing is paused or deactivated.' });
      return;
    }
    // Atomic capacity guard against competing requests
    if (resourceRequest.requestedAmount > availability.remainingCapacity) {
      res.status(409).json({
        error: `Insufficient remaining capacity (${availability.remainingCapacity.toLocaleString()} ${availability.unit} left vs. ${resourceRequest.requestedAmount.toLocaleString()} ${resourceRequest.unit} requested).`,
      });
      return;
    }

    availability.allocatedCapacity = Number(
      (availability.allocatedCapacity + resourceRequest.requestedAmount).toFixed(2)
    );
    resourceRequest.status = 'approved';
    if (providerNote) resourceRequest.providerNote = providerNote;
    resourceRequest.updatedAt = now;
    recomputeAvailabilityRecord(listing, availability, state.resourceRequests);

    // Sync approval back to target project & gap
    if (project) {
      const gap = resourceRequest.gapId
        ? project.gaps.find((g) => g.id === resourceRequest.gapId)
        : undefined;
      if (gap) {
        gap.assignedPartnerId = resourceRequest.providerPartnerId;
        gap.assignedPartnerName = partner?.name ?? gap.assignedPartnerName;
        gap.fulfilledValueUsd = Math.min(
          gap.estimatedValueUsd,
          gap.fulfilledValueUsd + Math.max(0, resourceRequest.estimatedValueUsd)
        );
        gap.status =
          gap.fulfilledValueUsd >= gap.estimatedValueUsd * 0.98 ? 'fulfilled' : 'allocated';
      }
      if (listing.categoryId === 'funding') {
        project.fundedUsd = Math.min(
          project.budgetUsd,
          project.fundedUsd + Math.max(0, resourceRequest.estimatedValueUsd)
        );
      }
      project.progressPct = Math.min(100, project.progressPct + 4);
      recomputeProjectMetrics(project);
    }

    state.activity.unshift({
      id: `act-${Date.now()}`,
      timestamp: now,
      actor: partner?.name ?? user.name,
      category: 'marketplace',
      message: `Approved ${resourceRequest.reference} (${resourceRequest.requestedAmount.toLocaleString()} ${resourceRequest.unit}) for "${project?.title ?? 'project'}".`,
      projectId: project?.id,
    });
  } else if (nextStatus === 'fulfilled') {
    if (resourceRequest.status !== 'approved') {
      res.status(400).json({ error: 'Only approved requests can be marked fulfilled.' });
      return;
    }
    resourceRequest.status = 'fulfilled';
    if (providerNote) resourceRequest.providerNote = providerNote;
    resourceRequest.updatedAt = now;

    if (project && partner) {
      const gap = resourceRequest.gapId
        ? project.gaps.find((g) => g.id === resourceRequest.gapId)
        : undefined;
      if (gap && gap.status !== 'fulfilled' && gap.fulfilledValueUsd >= gap.estimatedValueUsd * 0.98) {
        gap.status = 'fulfilled';
      }
      partner.completedCollaborations += 1;
      partner.pastContributions.unshift({
        projectTitle: project.title,
        region: project.region,
        sdg: project.sdgGoals[0] || 17,
        type: listing.categoryId,
        valueLabel: `${resourceRequest.requestedAmount.toLocaleString()} ${resourceRequest.unit}`,
        year: 2026,
        outcome: `Delivered via Marketplace request ${resourceRequest.reference}.`,
      });
      recomputeProjectMetrics(project);
    }

    state.activity.unshift({
      id: `act-${Date.now()}`,
      timestamp: now,
      actor: partner?.name ?? user.name,
      category: 'marketplace',
      message: `Marked Marketplace delivery ${resourceRequest.reference} fulfilled for "${project?.title ?? 'project'}".`,
      projectId: project?.id,
    });
  } else if (nextStatus === 'declined') {
    if (resourceRequest.status !== 'pending') {
      res.status(400).json({ error: 'Only pending requests can be declined.' });
      return;
    }
    resourceRequest.status = 'declined';
    if (providerNote) resourceRequest.providerNote = providerNote;
    resourceRequest.updatedAt = now;
    recomputeAvailabilityRecord(listing, availability, state.resourceRequests);

    state.activity.unshift({
      id: `act-${Date.now()}`,
      timestamp: now,
      actor: partner?.name ?? user.name,
      category: 'marketplace',
      message: `Declined Marketplace request ${resourceRequest.reference}.`,
      projectId: project?.id,
    });
  } else if (nextStatus === 'cancelled') {
    resourceRequest.status = 'cancelled';
    resourceRequest.updatedAt = now;
    recomputeAvailabilityRecord(listing, availability, state.resourceRequests);
  }

  appendCurrentMonthSnapshot(state);
  saveState(state);

  res.json({
    request: hydrateRequest(resourceRequest, state),
    listing: hydrateListing(listing, state),
    state: toPublicState(state),
  });
});

// ==========================================
// Collaboration Hub Endpoints
// ==========================================

app.get('/api/collaborations', (req, res) => {
  const user = getWorkspaceActor(req, state);

  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
  const projectIdFilter = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
  const partnerIdFilter = typeof req.query.partnerId === 'string' ? req.query.partnerId.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  let list = state.collaborations.filter((c) => canUserAccessCollaboration(user, c));

  if (statusFilter && statusFilter !== 'all') {
    list = list.filter((c) => c.status === statusFilter);
  }
  if (projectIdFilter) {
    list = list.filter((c) => c.projectId === projectIdFilter);
  }
  if (partnerIdFilter) {
    list = list.filter((c) => c.contributions.some((ct) => ct.partnerId === partnerIdFilter));
  }
  if (search) {
    list = list.filter((c) => {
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
      return hay.includes(search);
    });
  }

  res.json({ collaborations: list });
});

app.get('/api/collaborations/:id', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!canUserAccessCollaboration(user, collab)) {
    res.status(403).json({ error: 'You do not have access to this collaboration.' });
    return;
  }
  res.json({ collaboration: collab });
});

app.post('/api/collaborations', (req, res) => {
  const user = getWorkspaceActor(req, state);

  const body = (req.body ?? {}) as Record<string, unknown>;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
  const problemDescription = typeof body.problemDescription === 'string' ? body.problemDescription.trim() : '';
  const requiredResources = typeof body.requiredResources === 'string' ? body.requiredResources.trim() : '';
  const targetOutcomes = typeof body.targetOutcomes === 'string' ? body.targetOutcomes.trim() : '';
  const expectedCompletionDate = body.expectedCompletionDate;
  const sourceGapId = typeof body.sourceGapId === 'string' && body.sourceGapId.trim() ? body.sourceGapId.trim() : undefined;
  const sourceMatchId = typeof body.sourceMatchId === 'string' && body.sourceMatchId.trim() ? body.sourceMatchId.trim() : undefined;
  const sourceListingId = typeof body.sourceListingId === 'string' && body.sourceListingId.trim() ? body.sourceListingId.trim() : undefined;
  const sendImmediately = Boolean(body.sendImmediately);

  if (title.length < 4) {
    res.status(400).json({ error: 'Collaboration title must be at least 4 characters.' });
    return;
  }
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) {
    res.status(404).json({ error: 'Related project not found.' });
    return;
  }
  if (sourceGapId && !project.gaps.some((g) => g.id === sourceGapId)) {
    res.status(400).json({ error: 'Selected source gap does not belong to the target project.' });
    return;
  }
  if (problemDescription.length < 10) {
    res.status(400).json({ error: 'Provide a clear problem description (at least 10 characters).' });
    return;
  }
  if (!requiredResources) {
    res.status(400).json({ error: 'Specify required resources.' });
    return;
  }
  if (!targetOutcomes) {
    res.status(400).json({ error: 'Specify target outcomes.' });
    return;
  }
  if (!isValidIsoDate(expectedCompletionDate)) {
    res.status(400).json({ error: 'Provide a valid expected completion date (YYYY-MM-DD).' });
    return;
  }

  const rawContributions = Array.isArray(body.contributions) ? body.contributions : [];
  const now = new Date().toISOString();
  const builtContributions: CollaborationContribution[] = [];

  for (const raw of rawContributions) {
    const row = (raw ?? {}) as Record<string, unknown>;
    const partnerId = typeof row.partnerId === 'string' ? row.partnerId.trim() : '';
    const partner = state.partners.find((p) => p.id === partnerId);
    if (!partner) {
      res.status(400).json({ error: `Selected partner "${partnerId || 'unknown'}" was not found in the Directory.` });
      return;
    }
    const contributionType = row.contributionType as GapType;
    if (!['funding', 'equipment', 'expertise', 'logistics'].includes(contributionType)) {
      res.status(400).json({ error: 'Each partner contribution must specify a valid resource type.' });
      return;
    }
    const amountUsd = Math.max(0, Number(row.amountUsd) || 0);
    const hours = Math.max(0, Number(row.hours) || 0);
    const quantity = Math.max(0, Number(row.quantity) || (contributionType === 'funding' ? amountUsd : contributionType === 'expertise' ? hours : 1));
    const unit =
      typeof row.unit === 'string' && row.unit.trim()
        ? row.unit.trim()
        : contributionType === 'funding'
        ? 'USD'
        : contributionType === 'expertise'
        ? 'hours'
        : 'units';
    if (amountUsd <= 0 && hours <= 0 && quantity <= 0) {
      res.status(400).json({ error: `Provide a positive contribution amount or quantity for ${partner.name}.` });
      return;
    }
    const rowDate = row.expectedDeliveryDate || expectedCompletionDate;
    if (!isValidIsoDate(rowDate)) {
      res.status(400).json({ error: `Invalid expected delivery date for ${partner.name}.` });
      return;
    }
    const proposalMessage = typeof row.proposalMessage === 'string' ? row.proposalMessage.trim() : '';
    const listingId = typeof row.listingId === 'string' && row.listingId.trim() ? row.listingId.trim() : undefined;
    const gapId = typeof row.gapId === 'string' && row.gapId.trim() ? row.gapId.trim() : sourceGapId;

    if (listingId && !state.resourceListings.some((l) => l.id === listingId)) {
      res.status(400).json({ error: `Linked marketplace listing "${listingId}" does not exist.` });
      return;
    }

    builtContributions.push({
      id: `contrib-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      partnerId: partner.id,
      partnerName: partner.name,
      partnerOrganization: partner.organization,
      partnerRole: partner.role,
      gapId,
      listingId,
      contributionType,
      requestedLabel: buildContributionLabel(contributionType, amountUsd, hours, quantity, unit),
      amountUsd,
      hours,
      quantity,
      unit,
      expectedDeliveryDate: rowDate,
      proposalMessage:
        proposalMessage ||
        `Inviting ${partner.organization} to contribute ${buildContributionLabel(contributionType, amountUsd, hours, quantity, unit)} toward ${project.title}.`,
      status: sendImmediately ? 'proposed' : 'draft',
      declineReason: '',
      disputeReason: '',
      counterProposal: null,
      revisionCount: 0,
      capacityReserved: false,
      reservedUsd: 0,
      reservedHours: 0,
      reservedListingQty: 0,
      sentAt: sendImmediately ? now : null,
      acceptedAt: null,
      approvedAt: null,
      committedAt: null,
      deliveredAt: null,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  const seq = String(state.collaborations.length + 1).padStart(3, '0');
  const collab: Collaboration = {
    id: `collab-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    code: `COL-2026-${seq}`,
    title,
    projectId: project.id,
    projectTitle: project.title,
    ngoName: project.ngoName || user.organization,
    region: project.region,
    country: project.country,
    sourceGapId,
    sourceMatchId,
    sourceListingId,
    problemDescription,
    requiredResources,
    targetOutcomes,
    expectedCompletionDate,
    coordinatorAccountId: user.id,
    coordinatorName: user.name,
    status: sendImmediately && builtContributions.length > 0 ? 'proposed' : 'draft',
    progressPct: sendImmediately && builtContributions.length > 0 ? 10 : 0,
    contributions: builtContributions,
    milestones: [],
    updates: [],
    activity: [],
    evidence: [],
    createdAt: now,
    updatedAt: now,
  };

  appendCollaborationEvent(
    collab,
    user,
    'collaboration_created',
    `Initiated collaboration "${collab.title}" for ${project.title}.`
  );
  if (sendImmediately) {
    for (const c of builtContributions) {
      appendCollaborationEvent(
        collab,
        user,
        'proposal_sent',
        `Sent ${c.contributionType} proposal (${c.requestedLabel}) to ${c.partnerName}.`,
        { contributionId: c.id }
      );
    }
  }

  recomputeCollaborationStatusAndProgress(collab);
  state.collaborations.unshift(collab);
  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: user.name,
    category: 'collaboration',
    message: `Created collaboration ${collab.code} "${collab.title}" with ${builtContributions.length} partner${builtContributions.length === 1 ? '' : 's'}.`,
    projectId: project.id,
  });
  saveState(state);

  res.status(201).json({
    collaboration: collab,
    state: toPublicState(state),
  });
});

app.patch('/api/collaborations/:id', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Only the collaboration coordinator or administrator can edit collaboration details.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const changed: string[] = [];
  if (typeof body.title === 'string' && body.title.trim().length >= 4 && body.title.trim() !== collab.title) {
    collab.title = body.title.trim();
    changed.push('title');
  }
  if (typeof body.problemDescription === 'string' && body.problemDescription.trim().length >= 10 && body.problemDescription.trim() !== collab.problemDescription) {
    collab.problemDescription = body.problemDescription.trim();
    changed.push('problem description');
  }
  if (typeof body.requiredResources === 'string' && body.requiredResources.trim() && body.requiredResources.trim() !== collab.requiredResources) {
    collab.requiredResources = body.requiredResources.trim();
    changed.push('required resources');
  }
  if (typeof body.targetOutcomes === 'string' && body.targetOutcomes.trim() && body.targetOutcomes.trim() !== collab.targetOutcomes) {
    collab.targetOutcomes = body.targetOutcomes.trim();
    changed.push('target outcomes');
  }
  if (body.expectedCompletionDate !== undefined) {
    if (!isValidIsoDate(body.expectedCompletionDate)) {
      res.status(400).json({ error: 'Invalid expected completion date (YYYY-MM-DD).' });
      return;
    }
    if (body.expectedCompletionDate !== collab.expectedCompletionDate) {
      collab.expectedCompletionDate = body.expectedCompletionDate;
      changed.push('target date');
    }
  }
  collab.updatedAt = new Date().toISOString();
  if (changed.length > 0) {
    appendCollaborationEvent(
      collab,
      user,
      'update_posted',
      `Updated collaboration ${changed.join(', ')}.`
    );
  }
  saveState(state);
  res.json({ collaboration: collab, state: toPublicState(state) });
});

app.delete('/api/collaborations/:id', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const idx = state.collaborations.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  const collab = state.collaborations[idx];
  if (!isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Only the collaboration owner or administrator can remove this draft.' });
    return;
  }
  const hasReserved = collab.contributions.some((ct) => ct.capacityReserved);
  if (hasReserved || !['draft', 'cancelled'].includes(collab.status)) {
    res.status(409).json({
      error: 'Only draft or cancelled collaborations with no reserved partner capacity can be deleted.',
    });
    return;
  }
  for (const ev of collab.evidence) {
    deleteEvidenceFileIfExists(ev.storedFilename);
  }
  state.collaborations.splice(idx, 1);
  saveState(state);
  res.json({ state: toPublicState(state) });
});

app.post('/api/collaborations/:id/contributions/bulk-transition', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Not authorized to run bulk transitions on this collaboration.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const fromStatus = body.fromStatus as CollaborationStatus;
  const toStatus = body.toStatus as CollaborationStatus;
  if (!['draft', 'accepted'].includes(fromStatus) || !['proposed', 'approved'].includes(toStatus)) {
    res.status(400).json({ error: 'Bulk transition supports draft -> proposed or accepted -> approved.' });
    return;
  }

  const now = new Date().toISOString();
  const candidates = collab.contributions.filter((c) => c.status === fromStatus);
  if (candidates.length === 0) {
    res.status(400).json({ error: `No contributions currently in "${fromStatus}" status.` });
    return;
  }

  let updatedCount = 0;
  const skipped: string[] = [];

  for (const contrib of candidates) {
    const authCheck = canTransitionContribution(contrib.status, toStatus, user, collab, contrib);
    if (!authCheck.ok) {
      skipped.push(`${contrib.partnerName}: ${authCheck.error}`);
      continue;
    }
    let capacityNote = '';
    if (toStatus === 'approved' && !contrib.capacityReserved) {
      const capCheck = reserveContributionCapacity(contrib, state);
      if (!capCheck.ok) {
        skipped.push(`${contrib.partnerName}: ${capCheck.error}`);
        continue;
      }
      capacityNote = ' (capacity reserved)';
    }
    contrib.status = toStatus;
    contrib.updatedAt = now;
    if (toStatus === 'proposed') contrib.sentAt = now;
    if (toStatus === 'approved') contrib.approvedAt = now;
    syncContributionToProjectAndPartner(contrib, collab, toStatus, state);
    if (COMMITTED_CONTRIBUTION_STATUSES.has(toStatus)) {
      ensureVerificationForContribution(collab, contrib, state, user);
    }
    appendCollaborationEvent(
      collab,
      user,
      getTransitionEventType(toStatus),
      `Bulk-transitioned ${contrib.partnerName} (${contrib.requestedLabel}) to ${toStatus}${capacityNote}.`,
      { contributionId: contrib.id }
    );
    updatedCount += 1;
  }

  recomputeCollaborationStatusAndProgress(collab);
  if (updatedCount > 0) {
    appendCurrentMonthSnapshot(state);
    state.activity.unshift({
      id: `act-${Date.now()}`,
      timestamp: now,
      actor: user.name,
      category: 'collaboration',
      message: `[${collab.code}] Bulk-updated ${updatedCount} contribution${updatedCount === 1 ? '' : 's'} to ${toStatus}.`,
      projectId: collab.projectId,
    });
  }
  saveState(state);

  res.json({
    updatedCount,
    skipped,
    collaboration: collab,
    state: toPublicState(state),
  });
});

app.post('/api/collaborations/:id/updates', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!canUserAccessCollaboration(user, collab)) {
    res.status(403).json({ error: 'You are not a participant in this collaboration.' });
    return;
  }
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (message.length < 3) {
    res.status(400).json({ error: 'Update message cannot be empty.' });
    return;
  }
  const now = new Date().toISOString();
  const update = {
    id: `cu-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    authorUserId: user.id,
    authorName: user.name,
    authorRole: user.role,
    message,
    createdAt: now,
  };
  collab.updates.unshift(update);
  appendCollaborationEvent(collab, user, 'update_posted', `Posted update: "${message.slice(0, 90)}${message.length > 90 ? '…' : ''}"`);
  saveState(state);
  res.status(201).json({ update, collaboration: collab, state: toPublicState(state) });
});

app.post('/api/collaborations/:id/contributions', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Only the NGO coordinator can invite partners or send new proposals.' });
    return;
  }

  const row = (req.body ?? {}) as Record<string, unknown>;
  const partnerId = typeof row.partnerId === 'string' ? row.partnerId.trim() : '';
  const partner = state.partners.find((p) => p.id === partnerId);
  if (!partner) {
    res.status(404).json({ error: 'Partner not found in the Directory.' });
    return;
  }
  const contributionType = row.contributionType as GapType;
  if (!['funding', 'equipment', 'expertise', 'logistics'].includes(contributionType)) {
    res.status(400).json({ error: 'Invalid contribution type.' });
    return;
  }
  const amountUsd = Math.max(0, Number(row.amountUsd) || 0);
  const hours = Math.max(0, Number(row.hours) || 0);
  const quantity = Math.max(0, Number(row.quantity) || (contributionType === 'funding' ? amountUsd : contributionType === 'expertise' ? hours : 1));
  const unit =
    typeof row.unit === 'string' && row.unit.trim()
      ? row.unit.trim()
      : contributionType === 'funding'
      ? 'USD'
      : contributionType === 'expertise'
      ? 'hours'
      : 'units';
  if (amountUsd <= 0 && hours <= 0 && quantity <= 0) {
    res.status(400).json({ error: 'Contribution amount or quantity must be greater than zero.' });
    return;
  }
  const expectedDeliveryDate = row.expectedDeliveryDate || collab.expectedCompletionDate;
  if (!isValidIsoDate(expectedDeliveryDate)) {
    res.status(400).json({ error: 'Provide a valid expected delivery date (YYYY-MM-DD).' });
    return;
  }
  const listingId = typeof row.listingId === 'string' && row.listingId.trim() ? row.listingId.trim() : undefined;
  const gapId = typeof row.gapId === 'string' && row.gapId.trim() ? row.gapId.trim() : collab.sourceGapId;
  const sendNow = row.sendImmediately !== false;
  const proposalMessage = typeof row.proposalMessage === 'string' ? row.proposalMessage.trim() : '';
  const now = new Date().toISOString();

  const contrib: CollaborationContribution = {
    id: `contrib-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    partnerId: partner.id,
    partnerName: partner.name,
    partnerOrganization: partner.organization,
    partnerRole: partner.role,
    gapId,
    listingId,
    contributionType,
    requestedLabel: buildContributionLabel(contributionType, amountUsd, hours, quantity, unit),
    amountUsd,
    hours,
    quantity,
    unit,
    expectedDeliveryDate,
    proposalMessage:
      proposalMessage ||
      `Requesting ${buildContributionLabel(contributionType, amountUsd, hours, quantity, unit)} for ${collab.projectTitle}.`,
    status: sendNow ? 'proposed' : 'draft',
    declineReason: '',
    disputeReason: '',
    counterProposal: null,
    revisionCount: 0,
    capacityReserved: false,
    reservedUsd: 0,
    reservedHours: 0,
    reservedListingQty: 0,
    sentAt: sendNow ? now : null,
    acceptedAt: null,
    approvedAt: null,
    committedAt: null,
    deliveredAt: null,
    verifiedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  collab.contributions.push(contrib);
  appendCollaborationEvent(
    collab,
    user,
    sendNow ? 'proposal_sent' : 'collaboration_created',
    sendNow
      ? `Sent ${contributionType} proposal (${contrib.requestedLabel}) to ${partner.name}.`
      : `Added draft proposal (${contrib.requestedLabel}) for ${partner.name}.`,
    { contributionId: contrib.id }
  );
  recomputeCollaborationStatusAndProgress(collab);
  saveState(state);

  res.status(201).json({ contribution: contrib, collaboration: collab, state: toPublicState(state) });
});

app.post('/api/collaborations/:id/contributions/:contribId/transition', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  const contrib = collab.contributions.find((c) => c.id === req.params.contribId);
  if (!contrib) {
    res.status(404).json({ error: 'Contribution record not found.' });
    return;
  }

  const nextStatus = (req.body?.status ?? '') as CollaborationStatus;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

  if (!VALID_COLLAB_STATUSES.includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid status value.' });
    return;
  }

  const authCheck = canTransitionContribution(contrib.status, nextStatus, user, collab, contrib);
  if (!authCheck.ok) {
    res.status(authCheck.status).json({ error: authCheck.error });
    return;
  }

  if (nextStatus === 'declined' && reason.length < 3) {
    res.status(400).json({ error: 'Provide a reason when declining a proposal.' });
    return;
  }
  if (nextStatus === 'disputed' && reason.length < 5) {
    res.status(400).json({ error: 'Provide a clear reason when opening a dispute.' });
    return;
  }

  const now = new Date().toISOString();
  let capacityActionNote = '';

  // Capacity reservation strictly on Approved/Committed; prevent overcommitment across collaborations
  if ((nextStatus === 'approved' || nextStatus === 'committed') && !contrib.capacityReserved) {
    const reserveRes = reserveContributionCapacity(contrib, state);
    if (!reserveRes.ok) {
      res.status(reserveRes.status).json({ error: reserveRes.error });
      return;
    }
    capacityActionNote = ' and reserved partner capacity';
  }

  // Capacity release on decline/cancel before execution
  if (nextStatus === 'cancelled' || nextStatus === 'declined') {
    const released = releaseContributionCapacity(contrib, state);
    if (released) {
      capacityActionNote = ' and released reserved partner capacity';
    }
  }

  contrib.status = nextStatus;
  contrib.updatedAt = now;

  if (nextStatus === 'proposed') {
    contrib.sentAt = now;
    contrib.declineReason = '';
  } else if (nextStatus === 'accepted') {
    contrib.acceptedAt = now;
    contrib.counterProposal = null;
  } else if (nextStatus === 'declined') {
    contrib.declineReason = reason;
    contrib.counterProposal = null;
  } else if (nextStatus === 'approved') {
    contrib.approvedAt = now;
  } else if (nextStatus === 'committed') {
    contrib.committedAt = now;
  } else if (nextStatus === 'delivered') {
    contrib.deliveredAt = now;
  } else if (nextStatus === 'verified') {
    contrib.verifiedAt = now;
  } else if (nextStatus === 'disputed') {
    contrib.disputeReason = reason;
  }

  syncContributionToProjectAndPartner(contrib, collab, nextStatus, state);
  if (COMMITTED_CONTRIBUTION_STATUSES.has(nextStatus)) {
    ensureVerificationForContribution(collab, contrib, state, user);
  }
  recomputeCollaborationStatusAndProgress(collab);

  const summary =
    nextStatus === 'declined'
      ? `Declined proposal for ${contrib.partnerName}: "${reason}"${capacityActionNote}.`
      : nextStatus === 'disputed'
      ? `Flagged contribution from ${contrib.partnerName} as disputed: "${reason}".`
      : `Transitioned ${contrib.partnerName} (${contrib.requestedLabel}) to ${nextStatus.replace('_', ' ')}${capacityActionNote}.`;

  appendCollaborationEvent(collab, user, getTransitionEventType(nextStatus), summary, {
    contributionId: contrib.id,
  });

  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: user.name,
    category: 'collaboration',
    message: `[${collab.code}] ${summary}`,
    projectId: collab.projectId,
  });

  appendCurrentMonthSnapshot(state);
  saveState(state);

  res.json({ contribution: contrib, collaboration: collab, state: toPublicState(state) });
});

app.post('/api/collaborations/:id/contributions/:contribId/counter', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  const contrib = collab.contributions.find((c) => c.id === req.params.contribId);
  if (!contrib) {
    res.status(404).json({ error: 'Contribution not found.' });
    return;
  }
  const isPartner = Boolean(user.partnerId && user.partnerId === contrib.partnerId);
  if (!isPartner && user.role !== 'admin') {
    res.status(403).json({ error: 'Only the invited partner can submit a counter-proposal.' });
    return;
  }
  if (contrib.status !== 'proposed') {
    res.status(400).json({ error: 'Counter-proposals can only be submitted for active proposals awaiting response.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const amountUsd = Math.max(0, Number(body.amountUsd ?? contrib.amountUsd) || 0);
  const hours = Math.max(0, Number(body.hours ?? contrib.hours) || 0);
  const quantity = Math.max(0, Number(body.quantity ?? contrib.quantity) || 0);
  const unit = typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : contrib.unit;
  const expectedDeliveryDate = body.expectedDeliveryDate || contrib.expectedDeliveryDate;
  const note = typeof body.note === 'string' ? body.note.trim() : '';

  if (amountUsd <= 0 && hours <= 0 && quantity <= 0) {
    res.status(400).json({ error: 'Proposed alternative amount or quantity must be greater than zero.' });
    return;
  }
  if (!isValidIsoDate(expectedDeliveryDate)) {
    res.status(400).json({ error: 'Provide a valid revised delivery date (YYYY-MM-DD).' });
    return;
  }
  if (note.length < 5) {
    res.status(400).json({ error: 'Add a short note explaining the counter-proposal terms.' });
    return;
  }

  const now = new Date().toISOString();
  contrib.counterProposal = {
    amountUsd,
    hours,
    quantity,
    unit,
    expectedDeliveryDate,
    note,
    proposedAt: now,
    proposedByUserId: user.id,
    proposedByName: user.name,
  };
  contrib.updatedAt = now;

  const label = buildContributionLabel(contrib.contributionType, amountUsd, hours, quantity, unit);
  appendCollaborationEvent(
    collab,
    user,
    'counter_proposed',
    `Submitted counter-proposal: ${label} by ${expectedDeliveryDate}.`,
    { contributionId: contrib.id }
  );
  saveState(state);

  res.json({ contribution: contrib, collaboration: collab, state: toPublicState(state) });
});

app.post('/api/collaborations/:id/contributions/:contribId/accept-counter', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Only the NGO coordinator can accept counter-proposal terms.' });
    return;
  }
  const contrib = collab.contributions.find((c) => c.id === req.params.contribId);
  if (!contrib || !contrib.counterProposal) {
    res.status(404).json({ error: 'No counter-proposal found to accept.' });
    return;
  }
  if (contrib.status !== 'proposed') {
    res.status(400).json({ error: 'Counter-proposal can only be accepted while status is proposed.' });
    return;
  }

  const cp = contrib.counterProposal;
  const now = new Date().toISOString();
  contrib.amountUsd = cp.amountUsd;
  contrib.hours = cp.hours;
  contrib.quantity = cp.quantity;
  contrib.unit = cp.unit;
  contrib.expectedDeliveryDate = cp.expectedDeliveryDate;
  contrib.requestedLabel = buildContributionLabel(
    contrib.contributionType,
    cp.amountUsd,
    cp.hours,
    cp.quantity,
    cp.unit
  );
  contrib.counterProposal = null;
  contrib.status = 'accepted';
  contrib.acceptedAt = now;
  contrib.updatedAt = now;

  recomputeCollaborationStatusAndProgress(collab);
  appendCollaborationEvent(
    collab,
    user,
    'counter_accepted',
    `Accepted counter terms from ${contrib.partnerName}: ${contrib.requestedLabel} due ${contrib.expectedDeliveryDate}.`,
    { contributionId: contrib.id }
  );
  saveState(state);

  res.json({ contribution: contrib, collaboration: collab, state: toPublicState(state) });
});

app.post('/api/collaborations/:id/contributions/:contribId/revise', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Only the NGO coordinator can send a revised proposal.' });
    return;
  }
  const contrib = collab.contributions.find((c) => c.id === req.params.contribId);
  if (!contrib) {
    res.status(404).json({ error: 'Contribution not found.' });
    return;
  }
  if (!['proposed', 'declined', 'draft'].includes(contrib.status)) {
    res.status(400).json({ error: 'Only draft, proposed, or declined proposals can be revised.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const amountUsd = Math.max(0, Number(body.amountUsd ?? contrib.amountUsd) || 0);
  const hours = Math.max(0, Number(body.hours ?? contrib.hours) || 0);
  const quantity = Math.max(0, Number(body.quantity ?? contrib.quantity) || 0);
  const unit = typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : contrib.unit;
  const expectedDeliveryDate = body.expectedDeliveryDate || contrib.expectedDeliveryDate;
  const proposalMessage = typeof body.proposalMessage === 'string' && body.proposalMessage.trim()
    ? body.proposalMessage.trim()
    : contrib.proposalMessage;

  if (!isValidIsoDate(expectedDeliveryDate)) {
    res.status(400).json({ error: 'Provide a valid revised delivery date (YYYY-MM-DD).' });
    return;
  }

  const now = new Date().toISOString();
  contrib.amountUsd = amountUsd;
  contrib.hours = hours;
  contrib.quantity = quantity;
  contrib.unit = unit;
  contrib.expectedDeliveryDate = expectedDeliveryDate;
  contrib.proposalMessage = proposalMessage;
  contrib.requestedLabel = buildContributionLabel(contrib.contributionType, amountUsd, hours, quantity, unit);
  contrib.counterProposal = null;
  contrib.declineReason = '';
  contrib.status = 'proposed';
  contrib.sentAt = now;
  contrib.revisionCount += 1;
  contrib.updatedAt = now;

  recomputeCollaborationStatusAndProgress(collab);
  appendCollaborationEvent(
    collab,
    user,
    'proposal_revised',
    `Sent revised proposal #${contrib.revisionCount} to ${contrib.partnerName}: ${contrib.requestedLabel} due ${expectedDeliveryDate}.`,
    { contributionId: contrib.id }
  );
  saveState(state);

  res.json({ contribution: contrib, collaboration: collab, state: toPublicState(state) });
});

app.post('/api/collaborations/:id/milestones', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Only the NGO coordinator can create milestones.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const assignedPartnerId = typeof body.assignedPartnerId === 'string' ? body.assignedPartnerId.trim() : '';
  const dueDate = body.dueDate;

  if (title.length < 3) {
    res.status(400).json({ error: 'Milestone title must be at least 3 characters.' });
    return;
  }
  const participant = collab.contributions.find((c) => c.partnerId === assignedPartnerId);
  if (!participant) {
    res.status(400).json({ error: 'Assigned partner must be a participant in this collaboration.' });
    return;
  }
  if (!isValidIsoDate(dueDate)) {
    res.status(400).json({ error: 'Provide a valid milestone due date (YYYY-MM-DD).' });
    return;
  }

  const now = new Date().toISOString();
  const milestone: CollaborationMilestone = {
    id: `cm-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    title,
    description,
    assignedPartnerId: participant.partnerId,
    assignedPartnerName: participant.partnerName,
    dueDate,
    status: 'pending',
    progressPct: 0,
    partnerNote: '',
    coordinatorReviewNote: '',
    evidenceIds: [],
    createdAt: now,
    updatedAt: now,
  };

  collab.milestones.push(milestone);
  recomputeCollaborationStatusAndProgress(collab);
  appendCollaborationEvent(
    collab,
    user,
    'milestone_created',
    `Created milestone "${title}" assigned to ${participant.partnerName} (due ${dueDate}).`,
    { milestoneId: milestone.id }
  );
  saveState(state);

  res.status(201).json({ milestone, collaboration: collab, state: toPublicState(state) });
});

app.patch('/api/collaborations/:id/milestones/:milestoneId', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  const milestone = collab.milestones.find((m) => m.id === req.params.milestoneId);
  if (!milestone) {
    res.status(404).json({ error: 'Milestone not found.' });
    return;
  }

  const isCoord = isCoordinatorOf(user, collab);
  const isAssignedPartner = Boolean(user.partnerId && user.partnerId === milestone.assignedPartnerId);
  if (!isCoord && !isAssignedPartner) {
    res.status(403).json({ error: 'Only the assigned partner or NGO coordinator can update this milestone.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const now = new Date().toISOString();
  let eventType: 'milestone_updated' | 'milestone_reviewed' = 'milestone_updated';

  if (body.status !== undefined) {
    const nextStatus = body.status as MilestoneStatus;
    if (!['pending', 'in_progress', 'completed', 'reviewed'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid milestone status.' });
      return;
    }
    if (nextStatus === 'reviewed' && !isCoord) {
      res.status(403).json({ error: 'Only the NGO coordinator can mark a milestone as reviewed.' });
      return;
    }
    milestone.status = nextStatus;
    if (nextStatus === 'completed' || nextStatus === 'reviewed') {
      milestone.progressPct = 100;
    }
    if (nextStatus === 'reviewed') {
      eventType = 'milestone_reviewed';
    }
  }

  if (typeof body.progressPct === 'number' && Number.isFinite(body.progressPct)) {
    milestone.progressPct = Math.max(0, Math.min(100, Math.round(body.progressPct)));
  }
  if (typeof body.partnerNote === 'string' && (isAssignedPartner || isCoord)) {
    milestone.partnerNote = body.partnerNote.trim();
  }
  if (typeof body.coordinatorReviewNote === 'string' && isCoord) {
    milestone.coordinatorReviewNote = body.coordinatorReviewNote.trim();
    eventType = 'milestone_reviewed';
  }
  milestone.updatedAt = now;

  recomputeCollaborationStatusAndProgress(collab);
  appendCollaborationEvent(
    collab,
    user,
    eventType,
    eventType === 'milestone_reviewed'
      ? `Reviewed milestone "${milestone.title}" (${milestone.status}, ${milestone.progressPct}%).`
      : `Updated milestone "${milestone.title}" to ${milestone.status} (${milestone.progressPct}%).`,
    { milestoneId: milestone.id }
  );
  saveState(state);

  res.json({ milestone, collaboration: collab, state: toPublicState(state) });
});

app.post('/api/collaborations/:id/evidence', express.json({ limit: '8mb' }), (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!canUserAccessCollaboration(user, collab)) {
    res.status(403).json({ error: 'You are not authorized to add evidence to this collaboration.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const kind = body.kind === 'file' ? 'file' : body.kind === 'link' ? 'link' : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const milestoneId = typeof body.milestoneId === 'string' && body.milestoneId.trim() ? body.milestoneId.trim() : undefined;
  const contributionId = typeof body.contributionId === 'string' && body.contributionId.trim() ? body.contributionId.trim() : undefined;

  if (!kind) {
    res.status(400).json({ error: 'Evidence kind must be "file" or "link".' });
    return;
  }
  if (title.length < 2) {
    res.status(400).json({ error: 'Provide a descriptive title for the evidence.' });
    return;
  }
  if (milestoneId && !collab.milestones.some((m) => m.id === milestoneId)) {
    res.status(400).json({ error: 'Selected milestone does not exist in this collaboration.' });
    return;
  }
  if (contributionId && !collab.contributions.some((c) => c.id === contributionId)) {
    res.status(400).json({ error: 'Selected contribution does not exist in this collaboration.' });
    return;
  }

  const now = new Date().toISOString();
  let ev: CollaborationEvidence;

  if (kind === 'link') {
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
    if (!isSafeExternalUrl(rawUrl)) {
      res.status(400).json({ error: 'Provide a valid http:// or https:// external URL.' });
      return;
    }
    ev = {
      id: `ev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      kind: 'link',
      title,
      description,
      milestoneId,
      contributionId,
      url: rawUrl,
      uploadedByUserId: user.id,
      uploadedByName: user.name,
      createdAt: now,
    };
  } else {
    const originalFilename = typeof body.originalFilename === 'string' ? body.originalFilename : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
    const contentBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64 : '';
    if (!originalFilename || !contentBase64) {
      res.status(400).json({ error: 'File name and content are required for uploads.' });
      return;
    }
    const saved = saveEvidenceFile(originalFilename, mimeType, contentBase64);
    if (!saved.ok) {
      res.status(400).json({ error: saved.error });
      return;
    }
    ev = {
      id: `ev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      kind: 'file',
      title,
      description,
      milestoneId,
      contributionId,
      storedFilename: saved.storedFilename,
      originalFilename: saved.safeOriginalName,
      mimeType: saved.safeMime,
      sizeBytes: saved.sizeBytes,
      uploadedByUserId: user.id,
      uploadedByName: user.name,
      createdAt: now,
    };
  }

  collab.evidence.unshift(ev);
  if (milestoneId) {
    const m = collab.milestones.find((item) => item.id === milestoneId);
    if (m && !m.evidenceIds.includes(ev.id)) {
      m.evidenceIds.push(ev.id);
    }
  }
  appendCollaborationEvent(
    collab,
    user,
    'evidence_added',
    `Attached ${kind} evidence "${title}"${ev.originalFilename ? ` (${ev.originalFilename})` : ''}.`,
    { milestoneId, contributionId }
  );
  saveState(state);

  res.status(201).json({ evidence: ev, collaboration: collab, state: toPublicState(state) });
});

app.get('/api/collaborations/:id/evidence/:evId/file', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  if (!canUserAccessCollaboration(user, collab)) {
    res.status(403).json({ error: 'You do not have permission to download this evidence file.' });
    return;
  }
  const ev = collab.evidence.find((e) => e.id === req.params.evId);
  if (!ev || ev.kind !== 'file' || !ev.storedFilename) {
    res.status(404).json({ error: 'Evidence file not found.' });
    return;
  }
  const safePath = resolveSafeUploadPath(ev.storedFilename);
  if (!safePath || !fs.existsSync(safePath)) {
    res.status(404).json({ error: 'Uploaded file is missing on server disk.' });
    return;
  }
  const downloadName = (ev.originalFilename || 'attachment').replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', ev.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(safePath);
});

app.delete('/api/collaborations/:id/evidence/:evId', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const collab = state.collaborations.find((c) => c.id === req.params.id);
  if (!collab) {
    res.status(404).json({ error: 'Collaboration not found.' });
    return;
  }
  const evIdx = collab.evidence.findIndex((e) => e.id === req.params.evId);
  if (evIdx === -1) {
    res.status(404).json({ error: 'Evidence item not found.' });
    return;
  }
  const ev = collab.evidence[evIdx];
  if (ev.uploadedByUserId !== user.id && !isCoordinatorOf(user, collab)) {
    res.status(403).json({ error: 'Only the uploader, coordinator, or administrator can delete this evidence.' });
    return;
  }

  deleteEvidenceFileIfExists(ev.storedFilename);
  collab.evidence.splice(evIdx, 1);
  for (const m of collab.milestones) {
    m.evidenceIds = m.evidenceIds.filter((id) => id !== ev.id);
  }
  collab.updatedAt = new Date().toISOString();
  saveState(state);
  res.json({ collaboration: collab, state: toPublicState(state) });
});

// AI Endpoints (server-side Gemini Interactions API)
app.post('/api/ai/identify-gaps', async (req, res) => {
  try {
    const { projectId } = req.body as { projectId?: string };
    const project = state.projects.find((p) => p.id === projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const result = await identifyProjectGaps(project);
    res.json(result);
  } catch (err) {
    const { status, message } = formatErrorResponse(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/smart-match', async (req, res) => {
  try {
    const {
      projectId,
      gapId,
      weights,
      excludedPartnerIds,
      maxPartnersPerGap,
      customRequirement,
      useAiNarrative,
    } = (req.body ?? {}) as {
      projectId?: string;
      gapId?: string | null;
      weights?: MatchWeights;
      excludedPartnerIds?: string[];
      maxPartnersPerGap?: number;
      customRequirement?: CustomRequirementInput | null;
      useAiNarrative?: boolean;
    };
    const project = state.projects.find((p) => p.id === projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const gap = gapId ? project.gaps.find((g) => g.id === gapId) || null : null;
    if (gapId && !gap) {
      res.status(404).json({ error: 'Selected resource gap not found on this project.' });
      return;
    }

    const safeWeights: MatchWeights = {
      skills: Math.max(0, Number(weights?.skills ?? 35)),
      location: Math.max(0, Number(weights?.location ?? 25)),
      trackRecord: Math.max(0, Number(weights?.trackRecord ?? 25)),
      capacity: Math.max(0, Number(weights?.capacity ?? 15)),
    };
    const safeExcluded = Array.isArray(excludedPartnerIds)
      ? excludedPartnerIds.filter((id): id is string => typeof id === 'string')
      : [];

    // Deterministic eligibility filtering, 4-D scoring, multi-partner optimization & shortage detection
    const result = runMultiPartnerMatching(
      project,
      gap,
      state.partners,
      state.resourceListings,
      state.resourceAvailability,
      state.collaborations,
      state.resourceRequests,
      {
        weights: safeWeights,
        excludedPartnerIds: safeExcluded,
        maxPartnersPerGap: typeof maxPartnersPerGap === 'number' ? maxPartnersPerGap : 3,
        customRequirement: customRequirement || null,
      }
    );

    // Optional AI narrative assistance (NEVER modifies eligibility, scores, or capacity quantities)
    if (useAiNarrative && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
      try {
        const aiOut = await runSmartMatching(
          project,
          gap,
          state.partners.filter((p) => result.recommendations.some((r) => r.partnerId === p.id)),
          safeWeights,
          state.resourceListings,
          state.resourceAvailability
        );
        if (aiOut?.algorithmSummary) {
          result.algorithmSummary = `${result.algorithmSummary} ${aiOut.algorithmSummary}`;
          result.aiEnhanced = true;
        }
      } catch {
        // Keep crisp deterministic summary if AI narrative is unavailable
      }
    }

    res.json(result);
  } catch (err) {
    const { status, message } = formatErrorResponse(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/auto-allocate', async (req, res) => {
  try {
    const { focusSdg } = req.body as { focusSdg?: number | null };
    const plan = await generateAutoAllocationPlan(
      state.projects,
      state.partners,
      typeof focusSdg === 'number' ? focusSdg : null
    );
    res.json(plan);
  } catch (err) {
    const { status, message } = formatErrorResponse(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/impact-brief', async (_req, res) => {
  try {
    const brief = await generateImpactBrief(state);
    state.lastBrief = brief;
    saveState(state);
    res.json({ brief, state: toPublicState(state) });
  } catch (err) {
    const { status, message } = formatErrorResponse(err);
    res.status(status).json({ error: message });
  }
});

// ==========================================
// Verification & Impact Intelligence Routes
// ==========================================

const VALID_EVIDENCE_TYPES = new Set<VerificationEvidenceType>([
  'delivery_confirmation',
  'photograph',
  'supporting_document',
  'service_report',
  'reference_link',
]);

app.get('/api/verifications', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
  const partnerId = typeof req.query.partnerId === 'string' ? req.query.partnerId.trim() : '';
  const collaborationId =
    typeof req.query.collaborationId === 'string' ? req.query.collaborationId.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';

  let list = (state.verifications || []).slice();
  if (projectId) list = list.filter((v) => v.projectId === projectId);
  if (partnerId) list = list.filter((v) => v.partnerId === partnerId);
  if (collaborationId) list = list.filter((v) => v.collaborationId === collaborationId);
  if (status && status !== 'all') list = list.filter((v) => v.status === status);
  if (type && type !== 'all') list = list.filter((v) => v.contributionType === type);

  const redacted = list.map((rec) => {
    const collab = state.collaborations.find((c) => c.id === rec.collaborationId);
    return redactPrivateEvidenceForUser(rec, user, collab);
  });

  res.json({ verifications: redacted });
});

app.get('/api/verifications/:id', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const rec = (state.verifications || []).find((v) => v.id === req.params.id);
  if (!rec) {
    res.status(404).json({ error: 'Verification record not found.' });
    return;
  }
  const collab = state.collaborations.find((c) => c.id === rec.collaborationId);
  const partner = state.partners.find((p) => p.id === rec.partnerId);
  res.json({
    verification: redactPrivateEvidenceForUser(rec, user, collab),
    reliability: partner ? computePartnerReliability(partner, state.verifications || []) : null,
  });
});

app.post('/api/verifications/:id/evidence', express.json({ limit: '8mb' }), (req, res) => {
  const user = getWorkspaceActor(req, state);
  const rec = (state.verifications || []).find((v) => v.id === req.params.id);
  if (!rec) {
    res.status(404).json({ error: 'Verification record not found.' });
    return;
  }
  const collab = state.collaborations.find((c) => c.id === rec.collaborationId);

  if (!canSubmitVerificationEvidence(user, rec, collab)) {
    res.status(403).json({ error: 'Only the assigned partner, NGO coordinator, or verifier can submit evidence for this record.' });
    return;
  }

  if (rec.locked || rec.status === 'verified') {
    res.status(409).json({
      error: 'This contribution is already verified and locked. Open a dispute to attach new contesting documentation.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const kind = body.kind === 'file' ? 'file' : body.kind === 'link' ? 'link' : '';
  const evidenceTypeRaw = typeof body.evidenceType === 'string' ? body.evidenceType.trim() : 'supporting_document';
  const evidenceType = VALID_EVIDENCE_TYPES.has(evidenceTypeRaw as VerificationEvidenceType)
    ? (evidenceTypeRaw as VerificationEvidenceType)
    : 'supporting_document';
  const visibility = body.visibility === 'private' ? 'private' : 'shared';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const referenceInfo = typeof body.referenceInfo === 'string' ? body.referenceInfo.trim() : '';

  if (!kind) {
    res.status(400).json({ error: 'Evidence kind must be "file" or "link".' });
    return;
  }
  if (title.length < 2) {
    res.status(400).json({ error: 'Provide a descriptive evidence title.' });
    return;
  }

  const now = new Date().toISOString();
  let ev: VerificationEvidence;

  if (kind === 'link') {
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
    if (!isSafeExternalUrl(rawUrl)) {
      res.status(400).json({ error: 'Provide a valid http:// or https:// reference URL.' });
      return;
    }
    ev = {
      id: `vev-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      kind: 'link',
      evidenceType,
      visibility,
      title,
      description,
      referenceInfo,
      url: rawUrl,
      submittedByUserId: user.id,
      submittedByName: user.name,
      submittedAt: now,
    };
  } else {
    const originalFilename = typeof body.originalFilename === 'string' ? body.originalFilename : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
    const contentBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64 : '';
    if (!originalFilename || !contentBase64) {
      res.status(400).json({ error: 'File name and content are required for uploads.' });
      return;
    }
    const saved = saveEvidenceFile(originalFilename, mimeType, contentBase64);
    if (!saved.ok) {
      res.status(400).json({ error: saved.error });
      return;
    }
    ev = {
      id: `vev-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      kind: 'file',
      evidenceType,
      visibility,
      title,
      description,
      referenceInfo,
      storedFilename: saved.storedFilename,
      originalFilename: saved.safeOriginalName,
      mimeType: saved.safeMime,
      sizeBytes: saved.sizeBytes,
      submittedByUserId: user.id,
      submittedByName: user.name,
      submittedAt: now,
    };
  }

  // Update delivered report fields if provided
  if (typeof body.deliveredAmountUsd === 'number' && Number.isFinite(body.deliveredAmountUsd) && body.deliveredAmountUsd >= 0) {
    rec.deliveredAmountUsd = Math.round(body.deliveredAmountUsd);
  } else if (rec.contributionType === 'funding' && rec.deliveredAmountUsd === 0 && typeof body.deliveredQuantity === 'number' && body.deliveredQuantity > 0) {
    rec.deliveredAmountUsd = Math.round(body.deliveredQuantity);
  }
  if (typeof body.deliveredHours === 'number' && Number.isFinite(body.deliveredHours) && body.deliveredHours >= 0) {
    rec.deliveredHours = Number(body.deliveredHours.toFixed(1));
  }
  if (typeof body.deliveredQuantity === 'number' && Number.isFinite(body.deliveredQuantity) && body.deliveredQuantity >= 0) {
    rec.deliveredQuantity = Number(body.deliveredQuantity.toFixed(2));
  }
  if (typeof body.actualCompletionDate === 'string' && isValidIsoDate(body.actualCompletionDate)) {
    rec.actualCompletionDate = body.actualCompletionDate;
  } else if (!rec.actualCompletionDate) {
    rec.actualCompletionDate = now.slice(0, 10);
  }
  if (typeof body.delayReason === 'string') {
    rec.delayReason = body.delayReason.trim();
  }
  if (typeof body.externalDelayExempt === 'boolean' && (user.role === 'admin' || (collab && collab.coordinatorAccountId === user.id))) {
    rec.externalDelayExempt = body.externalDelayExempt;
  }

  rec.evidence.unshift(ev);
  const fromStatus = rec.status;
  if (rec.status === 'not_submitted' || rec.status === 'rejected' || rec.status === 'partially_verified') {
    rec.status = 'submitted';
    rec.requestedAdditionalEvidence = false;
  }
  if (rec.contributionType === 'funding' && rec.deliveredAmountUsd === 0) {
    rec.deliveredAmountUsd = rec.committedAmountUsd;
  }
  if (rec.contributionType === 'expertise' && rec.deliveredHours === 0) {
    rec.deliveredHours = rec.committedHours;
    rec.deliveredQuantity = rec.committedHours;
  }
  if ((rec.contributionType === 'equipment' || rec.contributionType === 'logistics') && rec.deliveredQuantity === 0) {
    rec.deliveredQuantity = rec.committedQuantity;
  }
  if (rec.deliveredAmountUsd === 0 && rec.committedAmountUsd > 0 && rec.committedQuantity > 0) {
    const ratio = Math.min(1, rec.deliveredQuantity / rec.committedQuantity);
    rec.deliveredAmountUsd = Math.round(rec.committedAmountUsd * ratio);
  }

  appendVerificationAudit(
    rec,
    user,
    'evidence_submitted',
    `Submitted ${evidenceType.replace('_', ' ')} "${title}"${visibility === 'private' ? ' (private)' : ''}.`,
    {
      fromStatus,
      toStatus: rec.status,
      deliveredAmountUsd: rec.deliveredAmountUsd,
      deliveredHours: rec.deliveredHours,
      deliveredQuantity: rec.deliveredQuantity,
    }
  );

  // Sync delivered status back to linked collaboration contribution if still in progress
  if (collab) {
    const contrib = collab.contributions.find((c) => c.id === rec.contributionId);
    if (contrib && (contrib.status === 'committed' || contrib.status === 'in_progress')) {
      contrib.deliveredAt = contrib.deliveredAt || now;
      contrib.status = 'delivered';
      recomputeCollaborationStatusAndProgress(collab);
    }
  }

  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: user.name,
    category: 'collaboration',
    message: `[${rec.code}] Evidence submitted by ${user.name} for ${rec.projectTitle}.`,
    projectId: rec.projectId,
  });

  saveState(state);
  res.status(201).json({
    evidence: ev,
    verification: redactPrivateEvidenceForUser(rec, user, collab),
    state: toPublicState(state),
  });
});

app.get('/api/verifications/:id/evidence/:evId/file', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const rec = (state.verifications || []).find((v) => v.id === req.params.id);
  if (!rec) {
    res.status(404).json({ error: 'Verification record not found.' });
    return;
  }
  const ev = rec.evidence.find((e) => e.id === req.params.evId);
  if (!ev || ev.kind !== 'file' || !ev.storedFilename) {
    res.status(404).json({ error: 'Evidence file not found.' });
    return;
  }
  const collab = state.collaborations.find((c) => c.id === rec.collaborationId);
  if (!canViewPrivateEvidence(user, rec, ev, collab)) {
    res.status(403).json({ error: 'You are not authorized to access this private evidence file.' });
    return;
  }
  const safePath = resolveSafeUploadPath(ev.storedFilename);
  if (!safePath || !fs.existsSync(safePath)) {
    res.status(404).json({ error: 'Uploaded file is missing on server disk.' });
    return;
  }
  const downloadName = (ev.originalFilename || 'attachment').replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', ev.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(safePath);
});

app.post('/api/verifications/:id/review', (req, res) => {
  const user = getWorkspaceActor(req, state);
  const rec = (state.verifications || []).find((v) => v.id === req.params.id);
  if (!rec) {
    res.status(404).json({ error: 'Verification record not found.' });
    return;
  }
  const collab = state.collaborations.find((c) => c.id === rec.collaborationId);

  if (!canReviewVerification(user, rec, collab)) {
    res.status(403).json({
      error: 'Only an authorized NGO coordinator or verifier can review or verify contributions. Partners cannot self-verify.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

  const actionToStatus: Record<string, VerificationStatus> = {
    start_review: 'under_review',
    verify: 'verified',
    partially_verify: 'partially_verified',
    reject: 'rejected',
    request_more_evidence: 'submitted',
    dispute: 'disputed',
  };

  const nextStatus = actionToStatus[action];
  if (!nextStatus) {
    res.status(400).json({ error: 'Invalid verification review action.' });
    return;
  }

  // Prevent silent overwrite of verified records (only formal dispute escalation allowed)
  if ((rec.locked || rec.status === 'verified') && action !== 'dispute') {
    res.status(409).json({
      error: 'Verified records are locked and cannot be silently overwritten. Escalate as a dispute with a documented reason.',
    });
    return;
  }

  const allowed = VERIFICATION_STATUS_TRANSITIONS[rec.status] || [];
  if (!allowed.includes(nextStatus)) {
    res.status(400).json({
      error: `Cannot perform "${action}" when verification status is "${rec.status}".`,
    });
    return;
  }

  if ((action === 'reject' || action === 'dispute') && reason.length < 3 && note.length < 3) {
    res.status(400).json({ error: `A clear reason is required to ${action} this contribution.` });
    return;
  }

  if ((action === 'verify' || action === 'partially_verify') && rec.evidence.length === 0) {
    res.status(400).json({
      error: 'At least one evidence attachment or reference link is required before verifying a contribution.',
    });
    return;
  }

  const now = new Date().toISOString();
  const fromStatus = rec.status;
  rec.status = nextStatus;

  if (typeof body.externalDelayExempt === 'boolean') {
    rec.externalDelayExempt = body.externalDelayExempt;
  }
  if (typeof body.delayReason === 'string' && body.delayReason.trim()) {
    rec.delayReason = body.delayReason.trim();
  }

  if (action === 'start_review') {
    rec.reviewNote = note || rec.reviewNote;
    appendVerificationAudit(rec, user, 'moved_to_review', note || 'Started independent evidence review.', {
      fromStatus,
      toStatus: nextStatus,
    });
  } else if (action === 'request_more_evidence') {
    rec.requestedAdditionalEvidence = true;
    rec.reviewNote = note || reason || 'Additional supporting evidence requested.';
    appendVerificationAudit(
      rec,
      user,
      'more_evidence_requested',
      rec.reviewNote,
      { fromStatus, toStatus: nextStatus }
    );
  } else if (action === 'reject') {
    rec.rejectionReason = reason || note;
    rec.reviewNote = note || reason;
    rec.verifiedAmountUsd = 0;
    rec.verifiedHours = 0;
    rec.verifiedQuantity = 0;
    appendVerificationAudit(rec, user, 'rejected', `Rejected evidence: ${rec.rejectionReason}`, {
      fromStatus,
      toStatus: nextStatus,
    });
  } else if (action === 'dispute') {
    rec.disputeReason = reason || note;
    rec.locked = false; // Formal dispute re-opens record for resolution while preserving full audit log
    appendVerificationAudit(rec, user, 'disputed', `Opened dispute: ${rec.disputeReason}`, {
      fromStatus,
      toStatus: nextStatus,
    });
  } else if (action === 'verify' || action === 'partially_verify') {
    const vUsd =
      typeof body.verifiedAmountUsd === 'number' && Number.isFinite(body.verifiedAmountUsd)
        ? Math.max(0, Math.round(body.verifiedAmountUsd))
        : rec.deliveredAmountUsd > 0
        ? rec.deliveredAmountUsd
        : rec.committedAmountUsd;
    const vHrs =
      typeof body.verifiedHours === 'number' && Number.isFinite(body.verifiedHours)
        ? Math.max(0, Number(body.verifiedHours.toFixed(1)))
        : rec.deliveredHours > 0
        ? rec.deliveredHours
        : rec.committedHours;
    const vQty =
      typeof body.verifiedQuantity === 'number' && Number.isFinite(body.verifiedQuantity)
        ? Math.max(0, Number(body.verifiedQuantity.toFixed(2)))
        : rec.deliveredQuantity > 0
        ? rec.deliveredQuantity
        : rec.committedQuantity;

    rec.verifiedAmountUsd = vUsd;
    rec.verifiedHours = vHrs;
    rec.verifiedQuantity = vQty;
    rec.verifiedByUserId = user.id;
    rec.verifiedByName = user.name;
    rec.verifiedAt = now;
    rec.reviewNote = note || (action === 'verify' ? 'Independently verified against submitted evidence.' : 'Partially verified pending remaining delivery.');
    rec.requestedAdditionalEvidence = action === 'partially_verify';
    rec.rejectionReason = '';
    rec.locked = action === 'verify';

    if (
      typeof body.beneficiariesSupportedVerified === 'number' &&
      Number.isFinite(body.beneficiariesSupportedVerified) &&
      body.beneficiariesSupportedVerified >= 0
    ) {
      rec.beneficiariesSupportedVerified = Math.round(body.beneficiariesSupportedVerified);
      rec.beneficiaryEvidenceNote =
        typeof body.beneficiaryEvidenceNote === 'string'
          ? body.beneficiaryEvidenceNote.trim()
          : 'Supported by submitted verification evidence.';
    }

    appendVerificationAudit(
      rec,
      user,
      action === 'verify' ? 'verified' : 'partially_verified',
      `${rec.reviewNote}${rec.beneficiariesSupportedVerified ? ` (${rec.beneficiariesSupportedVerified.toLocaleString()} verified beneficiaries)` : ''}`,
      {
        fromStatus,
        toStatus: nextStatus,
        deliveredAmountUsd: vUsd,
        deliveredHours: vHrs,
        deliveredQuantity: vQty,
      }
    );

    // Sync verified outcome to linked collaboration, project gap, and partner reliability cache
    if (collab) {
      const contrib = collab.contributions.find((c) => c.id === rec.contributionId);
      if (contrib) {
        if (action === 'verify' && contrib.status !== 'verified') {
          contrib.status = 'verified';
          contrib.verifiedAt = now;
          syncContributionToProjectAndPartner(contrib, collab, 'verified', state);
        } else if (action === 'partially_verify' && contrib.status !== 'verified') {
          contrib.status = 'partially_fulfilled';
        }
        recomputeCollaborationStatusAndProgress(collab);
      }
    }

    const partner = state.partners.find((p) => p.id === rec.partnerId);
    if (partner) {
      const rel = computePartnerReliability(partner, state.verifications || []);
      if (rel.hasSufficientHistory && rel.reliabilityScore !== null) {
        partner.reliabilityPct = rel.reliabilityScore;
      }
    }
  }

  state.activity.unshift({
    id: `act-${Date.now()}`,
    timestamp: now,
    actor: user.name,
    category: 'collaboration',
    message: `[${rec.code}] ${rec.partnerName} contribution marked ${nextStatus.replace('_', ' ')} for ${rec.projectTitle}.`,
    projectId: rec.projectId,
  });
  saveState(state);

  res.json({
    verification: redactPrivateEvidenceForUser(rec, user, collab),
    state: toPublicState(state),
  });
});

app.get('/api/impact/summary', (_req, res) => {
  res.json(computeImpactDashboardSummary(state));
});

app.get('/api/impact/projects/:projectId/report', (req, res) => {
  const project = state.projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json(buildProjectImpactReport(project, state));
});

app.get('/api/impact/partners/reliability', (_req, res) => {
  res.json({
    partners: computeAllPartnerReliabilities(state.partners, state.verifications || []),
  });
});

app.get('/api/impact/partners/:partnerId/reliability', (req, res) => {
  const partner = state.partners.find((p) => p.id === req.params.partnerId);
  if (!partner) {
    res.status(404).json({ error: 'Partner not found.' });
    return;
  }
  res.json(computePartnerReliability(partner, state.verifications || []));
});

// Direct standalone download/stream endpoints (outside the React app UI)
app.get('/download/fieldbridge-explainer.mp4', (_req, res) => {
  const filePath = path.resolve(process.cwd(), 'fieldbridge-explainer.mp4');
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Video file not found.' });
    return;
  }
  res.download(filePath, 'fieldbridge-explainer.mp4');
});

app.get('/download/fieldbridge-explainer.srt', (_req, res) => {
  const filePath = path.resolve(process.cwd(), 'fieldbridge-explainer.srt');
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Subtitle file not found.' });
    return;
  }
  res.download(filePath, 'fieldbridge-explainer.srt');
});

app.get('/watch/fieldbridge-explainer.mp4', (_req, res) => {
  const filePath = path.resolve(process.cwd(), 'fieldbridge-explainer.mp4');
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Video file not found.' });
    return;
  }
  res.type('video/mp4').sendFile(filePath);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api')) {
          res.status(404).json({ error: 'API route not found' });
          return;
        }
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Fieldbridge server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
