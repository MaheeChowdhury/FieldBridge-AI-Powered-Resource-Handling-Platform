import crypto from 'node:crypto';
import type {
  AuthUser,
  Collaboration,
  CollaborationContribution,
  ContributionVerification,
  GapType,
  ImpactDashboardSummary,
  Partner,
  PartnerReliabilityReport,
  PersistedState,
  Project,
  ProjectImpactReport,
  SdgImpactDistribution,
  VerificationAuditAction,
  VerificationAuditEntry,
  VerificationEvidence,
  VerificationStatus,
} from '../src/types';
import { SDG_BY_ID } from '../src/sdgCatalog';

export const COMMITTED_CONTRIBUTION_STATUSES = new Set([
  'approved',
  'committed',
  'in_progress',
  'partially_fulfilled',
  'delivered',
  'verified',
  'disputed',
]);

export const VERIFICATION_STATUS_TRANSITIONS: Record<VerificationStatus, VerificationStatus[]> = {
  not_submitted: ['submitted', 'disputed'],
  submitted: ['under_review', 'verified', 'partially_verified', 'rejected', 'disputed'],
  under_review: ['verified', 'partially_verified', 'rejected', 'submitted', 'disputed'],
  partially_verified: ['submitted', 'under_review', 'verified', 'rejected', 'disputed'],
  rejected: ['submitted', 'disputed'],
  disputed: ['under_review', 'partially_verified', 'rejected', 'verified'],
  verified: ['disputed'],
};

const EVALUATED_STATUSES = new Set<VerificationStatus>([
  'verified',
  'partially_verified',
  'rejected',
  'disputed',
]);

const RELIABILITY_FORMULA =
  'Completion 40% + On-Time 30% (exempt delays excluded) + Fulfilment Accuracy 30%';
const MIN_EVALUATED_RECORDS_FOR_SCORE = 2;

export function isRecordOwnerOrCoordinator(
  user: AuthUser,
  rec: ContributionVerification,
  collab?: Collaboration
): { isAdmin: boolean; isCoordinator: boolean; isAssignedPartner: boolean } {
  const isAdmin = user.role === 'admin';
  const isCoordinator = Boolean(collab && collab.coordinatorAccountId === user.id);
  const isAssignedPartner = Boolean(user.partnerId && user.partnerId === rec.partnerId);
  return { isAdmin, isCoordinator, isAssignedPartner };
}

export function canSubmitVerificationEvidence(
  user: AuthUser,
  rec: ContributionVerification,
  collab?: Collaboration
): boolean {
  const { isAdmin, isCoordinator, isAssignedPartner } = isRecordOwnerOrCoordinator(user, rec, collab);
  return isAdmin || isCoordinator || isAssignedPartner;
}

export function canReviewVerification(
  user: AuthUser,
  rec: ContributionVerification,
  collab?: Collaboration
): boolean {
  const { isAdmin, isCoordinator, isAssignedPartner } = isRecordOwnerOrCoordinator(user, rec, collab);
  // Contributing partners must never self-verify their own contributions
  if (isAssignedPartner && !isAdmin) return false;
  return isAdmin || isCoordinator;
}

export function canViewPrivateEvidence(
  user: AuthUser,
  rec: ContributionVerification,
  ev: VerificationEvidence,
  collab?: Collaboration
): boolean {
  if (ev.visibility !== 'private') return true;
  if (ev.submittedByUserId === user.id) return true;
  const { isAdmin, isCoordinator, isAssignedPartner } = isRecordOwnerOrCoordinator(user, rec, collab);
  return isAdmin || isCoordinator || isAssignedPartner;
}

export function redactPrivateEvidenceForUser(
  rec: ContributionVerification,
  user: AuthUser,
  collab?: Collaboration
): ContributionVerification {
  const visibleEvidence = rec.evidence.filter((ev) =>
    canViewPrivateEvidence(user, rec, ev, collab)
  );
  if (visibleEvidence.length === rec.evidence.length) {
    return rec;
  }
  return {
    ...rec,
    evidence: visibleEvidence,
  };
}

export function appendVerificationAudit(
  rec: ContributionVerification,
  actor: Pick<AuthUser, 'id' | 'name' | 'role'>,
  action: VerificationAuditAction,
  note: string,
  extra?: {
    fromStatus?: VerificationStatus;
    toStatus?: VerificationStatus;
    deliveredAmountUsd?: number;
    deliveredHours?: number;
    deliveredQuantity?: number;
  }
): VerificationAuditEntry {
  const entry: VerificationAuditEntry = {
    id: `va-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    note,
    ...(extra?.fromStatus ? { fromStatus: extra.fromStatus } : {}),
    ...(extra?.toStatus ? { toStatus: extra.toStatus } : {}),
    ...(extra?.deliveredAmountUsd !== undefined ? { deliveredAmountUsd: extra.deliveredAmountUsd } : {}),
    ...(extra?.deliveredHours !== undefined ? { deliveredHours: extra.deliveredHours } : {}),
    ...(extra?.deliveredQuantity !== undefined ? { deliveredQuantity: extra.deliveredQuantity } : {}),
  };
  rec.auditLog.unshift(entry);
  rec.updatedAt = entry.timestamp;
  return entry;
}

export function ensureVerificationForContribution(
  collab: Collaboration,
  contrib: CollaborationContribution,
  state: PersistedState,
  actor?: Pick<AuthUser, 'id' | 'name' | 'role'>
): ContributionVerification {
  if (!Array.isArray(state.verifications)) {
    state.verifications = [];
  }
  const existing = state.verifications.find(
    (v) => v.collaborationId === collab.id && v.contributionId === contrib.id
  );
  if (existing) {
    return existing;
  }

  const project = state.projects.find((p) => p.id === collab.projectId);
  const gap = contrib.gapId && project ? project.gaps.find((g) => g.id === contrib.gapId) : undefined;
  const seq = String(state.verifications.length + 1).padStart(3, '0');
  const now = new Date().toISOString();

  const initialStatus: VerificationStatus =
    contrib.status === 'verified'
      ? 'verified'
      : contrib.status === 'delivered'
      ? 'submitted'
      : contrib.status === 'partially_fulfilled'
      ? 'partially_verified'
      : contrib.status === 'disputed'
      ? 'disputed'
      : 'not_submitted';

  const isVerified = contrib.status === 'verified';
  const isDeliveredOrVerified = contrib.status === 'delivered' || contrib.status === 'verified';

  const rec: ContributionVerification = {
    id: `ver-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    code: `VER-2026-${seq}`,
    collaborationId: collab.id,
    collaborationCode: collab.code,
    contributionId: contrib.id,
    projectId: collab.projectId,
    projectTitle: collab.projectTitle,
    partnerId: contrib.partnerId,
    partnerName: contrib.partnerName,
    partnerOrganization: contrib.partnerOrganization,
    partnerRole: contrib.partnerRole,
    gapId: contrib.gapId,
    gapTitle: gap?.title,
    contributionType: contrib.contributionType,
    committedLabel: contrib.requestedLabel,
    committedAmountUsd: contrib.amountUsd,
    committedHours: contrib.hours,
    committedQuantity: contrib.quantity,
    unit: contrib.unit,
    expectedDeliveryDate: contrib.expectedDeliveryDate,
    deliveredAmountUsd: isDeliveredOrVerified ? contrib.amountUsd : 0,
    deliveredHours: isDeliveredOrVerified ? contrib.hours : 0,
    deliveredQuantity: isDeliveredOrVerified ? contrib.quantity : 0,
    actualCompletionDate: contrib.deliveredAt ? contrib.deliveredAt.slice(0, 10) : null,
    delayReason: '',
    externalDelayExempt: false,
    verifiedAmountUsd: isVerified ? contrib.amountUsd : 0,
    verifiedHours: isVerified ? contrib.hours : 0,
    verifiedQuantity: isVerified ? contrib.quantity : 0,
    status: initialStatus,
    evidence: [],
    rejectionReason: '',
    disputeReason: contrib.disputeReason || '',
    reviewNote: '',
    requestedAdditionalEvidence: false,
    verifiedByUserId: isVerified ? 'workspace-open' : null,
    verifiedByName: isVerified ? 'Fieldbridge Coordinator' : null,
    verifiedAt: isVerified ? contrib.verifiedAt || now : null,
    locked: isVerified,
    auditLog: [],
    createdAt: now,
    updatedAt: now,
  };

  appendVerificationAudit(
    rec,
    actor || { id: 'system', name: 'Fieldbridge Verification Registry', role: 'admin' },
    'record_created',
    `Verification record created for committed contribution "${contrib.requestedLabel}" (${collab.code}).`,
    { toStatus: initialStatus }
  );

  state.verifications.unshift(rec);
  return rec;
}

export function buildSeedVerifications(state: PersistedState): ContributionVerification[] {
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86400_000).toISOString();
  const dateOnlyAgo = (n: number) => daysAgo(n).slice(0, 10);

  const records: ContributionVerification[] = [];
  const findCollab = (id: string) => state.collaborations.find((c) => c.id === id);
  const findContrib = (c: Collaboration | undefined, id: string) =>
    c?.contributions.find((item) => item.id === id);

  let seq = 1;
  const nextCode = () => `VER-2026-${String(seq++).padStart(3, '0')}`;

  // 1. Andean Health — MedBridge Ultrasound Kits (VERIFIED with evidence & verified beneficiaries)
  const cAndean = findCollab('collab-seed-andean');
  const ctAndean1 = findContrib(cAndean, 'contrib-andean-1');
  if (cAndean && ctAndean1) {
    const project = state.projects.find((p) => p.id === cAndean.projectId);
    const gap = project?.gaps.find((g) => g.id === ctAndean1.gapId);
    records.push({
      id: 'ver-seed-andean-1',
      code: nextCode(),
      collaborationId: cAndean.id,
      collaborationCode: cAndean.code,
      contributionId: ctAndean1.id,
      projectId: cAndean.projectId,
      projectTitle: cAndean.projectTitle,
      partnerId: ctAndean1.partnerId,
      partnerName: ctAndean1.partnerName,
      partnerOrganization: ctAndean1.partnerOrganization,
      partnerRole: ctAndean1.partnerRole,
      gapId: ctAndean1.gapId,
      gapTitle: gap?.title,
      contributionType: ctAndean1.contributionType,
      committedLabel: ctAndean1.requestedLabel,
      committedAmountUsd: ctAndean1.amountUsd,
      committedHours: 0,
      committedQuantity: ctAndean1.quantity,
      unit: ctAndean1.unit,
      expectedDeliveryDate: '2026-12-28',
      deliveredAmountUsd: 32000,
      deliveredHours: 0,
      deliveredQuantity: 4,
      actualCompletionDate: dateOnlyAgo(4),
      delayReason: '',
      externalDelayExempt: false,
      verifiedAmountUsd: 32000,
      verifiedHours: 0,
      verifiedQuantity: 4,
      beneficiariesSupportedVerified: 1450,
      beneficiaryEvidenceNote: 'Cusco regional clinic intake registry signed by 4 rural health post leads.',
      status: 'verified',
      evidence: [
        {
          id: 'vev-seed-andean-1a',
          kind: 'link',
          evidenceType: 'delivery_confirmation',
          visibility: 'shared',
          title: 'Cusco Customs & Clinic Receiving Manifest',
          description: 'Signed handover sheet confirming 4 handheld ultrasound kits calibrated and received.',
          referenceInfo: 'MAN-PE-2026-4418',
          url: 'https://example.org/evidence/cusco-ultrasound-manifest',
          submittedByUserId: 'acc-medbridge',
          submittedByName: 'MedBridge Portable Diagnostics',
          submittedAt: daysAgo(4),
        },
        {
          id: 'vev-seed-andean-1b',
          kind: 'link',
          evidenceType: 'photograph',
          visibility: 'shared',
          title: 'Field Calibration Photos — Urubamba & Chinchero Posts',
          description: 'Timestamped intake inspection photos showing probe serial numbers matching packing list.',
          referenceInfo: 'SN-MB8841..MB8844',
          url: 'https://example.org/evidence/urubamba-calibration-photos',
          submittedByUserId: 'acc-medbridge',
          submittedByName: 'MedBridge Portable Diagnostics',
          submittedAt: daysAgo(3),
        },
      ],
      rejectionReason: '',
      disputeReason: '',
      reviewNote: 'Serial numbers and clinic intake signatures independently confirmed by regional coordinator.',
      requestedAdditionalEvidence: false,
      verifiedByUserId: 'workspace-open',
      verifiedByName: 'Dr. Luz Quispe (NGO Verifier)',
      verifiedAt: daysAgo(1),
      locked: true,
      auditLog: [
        {
          id: 'va-seed-1c',
          timestamp: daysAgo(1),
          actorUserId: 'workspace-open',
          actorName: 'Dr. Luz Quispe (NGO Verifier)',
          actorRole: 'admin',
          action: 'verified',
          fromStatus: 'under_review',
          toStatus: 'verified',
          note: 'Independently verified 4/4 handheld ultrasound kits and signed clinic intake supporting 1,450 patients.',
          deliveredAmountUsd: 32000,
          deliveredQuantity: 4,
        },
        {
          id: 'va-seed-1b',
          timestamp: daysAgo(3),
          actorUserId: 'acc-medbridge',
          actorName: 'MedBridge Portable Diagnostics',
          actorRole: 'provider',
          action: 'evidence_submitted',
          fromStatus: 'not_submitted',
          toStatus: 'submitted',
          note: 'Submitted delivery manifest and field calibration photographs.',
          deliveredAmountUsd: 32000,
          deliveredQuantity: 4,
        },
        {
          id: 'va-seed-1a',
          timestamp: daysAgo(12),
          actorUserId: 'system',
          actorName: 'Fieldbridge Verification Registry',
          actorRole: 'admin',
          action: 'record_created',
          toStatus: 'not_submitted',
          note: 'Created verification record upon collaboration commitment.',
        },
      ],
      createdAt: daysAgo(12),
      updatedAt: daysAgo(1),
    });
  }

  // 2. Andean Health — Elena Morales FHIR Integration (VERIFIED with evidence)
  const ctAndean2 = findContrib(cAndean, 'contrib-andean-2');
  if (cAndean && ctAndean2) {
    const project = state.projects.find((p) => p.id === cAndean.projectId);
    const gap = project?.gaps.find((g) => g.id === ctAndean2.gapId);
    records.push({
      id: 'ver-seed-andean-2',
      code: nextCode(),
      collaborationId: cAndean.id,
      collaborationCode: cAndean.code,
      contributionId: ctAndean2.id,
      projectId: cAndean.projectId,
      projectTitle: cAndean.projectTitle,
      partnerId: ctAndean2.partnerId,
      partnerName: ctAndean2.partnerName,
      partnerOrganization: ctAndean2.partnerOrganization,
      partnerRole: ctAndean2.partnerRole,
      gapId: ctAndean2.gapId,
      gapTitle: gap?.title,
      contributionType: ctAndean2.contributionType,
      committedLabel: ctAndean2.requestedLabel,
      committedAmountUsd: ctAndean2.amountUsd,
      committedHours: ctAndean2.hours,
      committedQuantity: ctAndean2.hours,
      unit: 'hours',
      expectedDeliveryDate: '2026-12-29',
      deliveredAmountUsd: 16200,
      deliveredHours: 90,
      deliveredQuantity: 90,
      actualCompletionDate: dateOnlyAgo(3),
      delayReason: '',
      externalDelayExempt: false,
      verifiedAmountUsd: 16200,
      verifiedHours: 90,
      verifiedQuantity: 90,
      beneficiariesSupportedVerified: 0,
      beneficiaryEvidenceNote: 'Technical system enablement supporting clinic triage workflows (beneficiaries counted under hardware deployment).',
      status: 'verified',
      evidence: [
        {
          id: 'vev-seed-andean-2a',
          kind: 'link',
          evidenceType: 'service_report',
          visibility: 'shared',
          title: 'FHIR R4 Integration & Offline Sync Timesheet Log',
          description: '90 completed engineering hours with merged pull request tags and clinic QA sign-off.',
          referenceInfo: 'REL-FHIR-2026.12',
          url: 'https://example.org/evidence/fhir-service-report',
          submittedByUserId: 'acc-elena',
          submittedByName: 'Elena Morales',
          submittedAt: daysAgo(3),
        },
      ],
      rejectionReason: '',
      disputeReason: '',
      reviewNote: 'Verified end-to-end offline diagnostic sync at 2 pilot clinics and confirmed timesheet.',
      requestedAdditionalEvidence: false,
      verifiedByUserId: 'workspace-open',
      verifiedByName: 'Dr. Luz Quispe (NGO Verifier)',
      verifiedAt: daysAgo(1),
      locked: true,
      auditLog: [
        {
          id: 'va-seed-2b',
          timestamp: daysAgo(1),
          actorUserId: 'workspace-open',
          actorName: 'Dr. Luz Quispe (NGO Verifier)',
          actorRole: 'admin',
          action: 'verified',
          fromStatus: 'under_review',
          toStatus: 'verified',
          note: '90 specialist hours verified against signed QA acceptance report.',
          deliveredAmountUsd: 16200,
          deliveredHours: 90,
        },
        {
          id: 'va-seed-2a',
          timestamp: daysAgo(3),
          actorUserId: 'acc-elena',
          actorName: 'Elena Morales',
          actorRole: 'expert',
          action: 'evidence_submitted',
          fromStatus: 'not_submitted',
          toStatus: 'submitted',
          note: 'Uploaded FHIR integration completion report and hours log.',
          deliveredHours: 90,
        },
      ],
      createdAt: daysAgo(14),
      updatedAt: daysAgo(1),
    });
  }

  // 3. Mekong Delta — OpenBridge Tablets (PARTIALLY VERIFIED: 180 of 320 tablets verified)
  const cMekong = findCollab('collab-seed-mekong');
  const ctMekong1 = findContrib(cMekong, 'contrib-mekong-1');
  if (cMekong && ctMekong1) {
    const project = state.projects.find((p) => p.id === cMekong.projectId);
    const gap = project?.gaps.find((g) => g.id === ctMekong1.gapId);
    records.push({
      id: 'ver-seed-mekong-1',
      code: nextCode(),
      collaborationId: cMekong.id,
      collaborationCode: cMekong.code,
      contributionId: ctMekong1.id,
      projectId: cMekong.projectId,
      projectTitle: cMekong.projectTitle,
      partnerId: ctMekong1.partnerId,
      partnerName: ctMekong1.partnerName,
      partnerOrganization: ctMekong1.partnerOrganization,
      partnerRole: ctMekong1.partnerRole,
      gapId: ctMekong1.gapId,
      gapTitle: gap?.title,
      contributionType: ctMekong1.contributionType,
      committedLabel: ctMekong1.requestedLabel,
      committedAmountUsd: ctMekong1.amountUsd,
      committedHours: 0,
      committedQuantity: 320,
      unit: 'tablets',
      expectedDeliveryDate: '2027-01-24',
      deliveredAmountUsd: 31500,
      deliveredHours: 0,
      deliveredQuantity: 180,
      actualCompletionDate: dateOnlyAgo(2),
      delayReason: 'Batch 2 (140 tablets) delayed at Can Tho port customs clearance.',
      externalDelayExempt: true,
      verifiedAmountUsd: 31500,
      verifiedHours: 0,
      verifiedQuantity: 180,
      beneficiariesSupportedVerified: 540,
      beneficiaryEvidenceNote: 'Attendance rosters from 6 participating Mekong primary schools confirming Batch 1 issuance.',
      status: 'partially_verified',
      evidence: [
        {
          id: 'vev-seed-mekong-1a',
          kind: 'link',
          evidenceType: 'delivery_confirmation',
          visibility: 'shared',
          title: 'Batch 1 School Handover Receipt (180 IP65 Tablets)',
          description: 'Signed delivery receipts across Can Tho and Ben Tre learning hubs; 140 remaining in customs.',
          referenceInfo: 'BL-CT-2026-091',
          url: 'https://example.org/evidence/mekong-batch1-receipt',
          submittedByUserId: 'acc-edtech',
          submittedByName: 'OpenBridge Learning Hardware',
          submittedAt: daysAgo(2),
        },
        {
          id: 'vev-seed-mekong-1b',
          kind: 'link',
          evidenceType: 'supporting_document',
          visibility: 'private',
          title: 'Customs Hold Notice (Internal Coordinator Copy)',
          description: 'Port authority clearance docket documenting external shipping hold for Batch 2.',
          referenceInfo: 'CUS-VN-88321',
          url: 'https://example.org/evidence/customs-hold-notice',
          submittedByUserId: 'acc-edtech',
          submittedByName: 'OpenBridge Learning Hardware',
          submittedAt: daysAgo(2),
        },
      ],
      rejectionReason: '',
      disputeReason: '',
      reviewNote: 'Verified 180/320 tablets on site. Batch 2 customs delay marked external/exempt pending final clearance.',
      requestedAdditionalEvidence: true,
      verifiedByUserId: 'workspace-open',
      verifiedByName: 'Fieldbridge Coordinator',
      verifiedAt: daysAgo(1),
      locked: false,
      auditLog: [
        {
          id: 'va-seed-3b',
          timestamp: daysAgo(1),
          actorUserId: 'workspace-open',
          actorName: 'Fieldbridge Coordinator',
          actorRole: 'admin',
          action: 'partially_verified',
          fromStatus: 'under_review',
          toStatus: 'partially_verified',
          note: 'Verified Batch 1 (180 tablets, $31,500) supporting 540 students. Requested delivery confirmation for remaining 140 tablets.',
          deliveredAmountUsd: 31500,
          deliveredQuantity: 180,
        },
        {
          id: 'va-seed-3a',
          timestamp: daysAgo(2),
          actorUserId: 'acc-edtech',
          actorName: 'OpenBridge Learning Hardware',
          actorRole: 'provider',
          action: 'evidence_submitted',
          fromStatus: 'not_submitted',
          toStatus: 'submitted',
          note: 'Submitted Batch 1 school receipts and private customs hold notice.',
          deliveredAmountUsd: 31500,
          deliveredQuantity: 180,
        },
      ],
      createdAt: daysAgo(9),
      updatedAt: daysAgo(1),
    });
  }

  // 4. Turkana Water — David Takahashi Grant (SUBMITTED, awaiting independent verification)
  const cTurkana = findCollab('collab-seed-turkana');
  const ctTurkana3 = findContrib(cTurkana, 'contrib-turkana-3');
  if (cTurkana && ctTurkana3) {
    const project = state.projects.find((p) => p.id === cTurkana.projectId);
    const gap = project?.gaps.find((g) => g.id === ctTurkana3.gapId);
    records.push({
      id: 'ver-seed-turkana-3',
      code: nextCode(),
      collaborationId: cTurkana.id,
      collaborationCode: cTurkana.code,
      contributionId: ctTurkana3.id,
      projectId: cTurkana.projectId,
      projectTitle: cTurkana.projectTitle,
      partnerId: ctTurkana3.partnerId,
      partnerName: ctTurkana3.partnerName,
      partnerOrganization: ctTurkana3.partnerOrganization,
      partnerRole: ctTurkana3.partnerRole,
      gapId: ctTurkana3.gapId,
      gapTitle: gap?.title,
      contributionType: 'funding',
      committedLabel: ctTurkana3.requestedLabel,
      committedAmountUsd: 40000,
      committedHours: 0,
      committedQuantity: 40000,
      unit: 'USD',
      expectedDeliveryDate: '2027-01-10',
      deliveredAmountUsd: 40000,
      deliveredHours: 0,
      deliveredQuantity: 40000,
      actualCompletionDate: dateOnlyAgo(1),
      delayReason: '',
      externalDelayExempt: false,
      verifiedAmountUsd: 0,
      verifiedHours: 0,
      verifiedQuantity: 0,
      status: 'under_review',
      evidence: [
        {
          id: 'vev-seed-turkana-3a',
          kind: 'link',
          evidenceType: 'supporting_document',
          visibility: 'private',
          title: 'SWIFT Wire Disbursement Advice ($40,000)',
          description: 'Bank transfer receipt to Turkana Basin Water Trust escrow account.',
          referenceInfo: 'WT-KE-20261229-712',
          url: 'https://example.org/evidence/turkana-wire-receipt',
          submittedByUserId: 'acc-david',
          submittedByName: 'David Takahashi',
          submittedAt: daysAgo(1),
        },
      ],
      rejectionReason: '',
      disputeReason: '',
      reviewNote: 'Awaiting NGO finance officer bank settlement confirmation before marking verified.',
      requestedAdditionalEvidence: false,
      verifiedByUserId: null,
      verifiedByName: null,
      verifiedAt: null,
      locked: false,
      auditLog: [
        {
          id: 'va-seed-4b',
          timestamp: daysAgo(1),
          actorUserId: 'workspace-open',
          actorName: 'Fieldbridge Coordinator',
          actorRole: 'admin',
          action: 'moved_to_review',
          fromStatus: 'submitted',
          toStatus: 'under_review',
          note: 'Forwarded private wire receipt to NGO treasurer for settlement check.',
        },
        {
          id: 'va-seed-4a',
          timestamp: daysAgo(1),
          actorUserId: 'acc-david',
          actorName: 'David Takahashi',
          actorRole: 'donor',
          action: 'evidence_submitted',
          fromStatus: 'not_submitted',
          toStatus: 'submitted',
          note: 'Submitted wire disbursement receipt for $40,000 capital grant.',
          deliveredAmountUsd: 40000,
        },
      ],
      createdAt: daysAgo(6),
      updatedAt: daysAgo(1),
    });
  }

  // 5. Sahel Irrigation — Verbena Foundation Grant (NOT SUBMITTED yet — shows committed vs verified gap)
  const cSahel = findCollab('collab-seed-sahel');
  const ctSahel1 = findContrib(cSahel, 'contrib-sahel-1');
  if (cSahel && ctSahel1) {
    const project = state.projects.find((p) => p.id === cSahel.projectId);
    const gap = project?.gaps.find((g) => g.id === ctSahel1.gapId);
    records.push({
      id: 'ver-seed-sahel-1',
      code: nextCode(),
      collaborationId: cSahel.id,
      collaborationCode: cSahel.code,
      contributionId: ctSahel1.id,
      projectId: cSahel.projectId,
      projectTitle: cSahel.projectTitle,
      partnerId: ctSahel1.partnerId,
      partnerName: ctSahel1.partnerName,
      partnerOrganization: ctSahel1.partnerOrganization,
      partnerRole: ctSahel1.partnerRole,
      gapId: ctSahel1.gapId,
      gapTitle: gap?.title,
      contributionType: 'funding',
      committedLabel: ctSahel1.requestedLabel,
      committedAmountUsd: 60000,
      committedHours: 0,
      committedQuantity: 60000,
      unit: 'USD',
      expectedDeliveryDate: '2027-01-18',
      deliveredAmountUsd: 0,
      deliveredHours: 0,
      deliveredQuantity: 0,
      actualCompletionDate: null,
      delayReason: '',
      externalDelayExempt: false,
      verifiedAmountUsd: 0,
      verifiedHours: 0,
      verifiedQuantity: 0,
      status: 'not_submitted',
      evidence: [],
      rejectionReason: '',
      disputeReason: '',
      reviewNote: '',
      requestedAdditionalEvidence: false,
      verifiedByUserId: null,
      verifiedByName: null,
      verifiedAt: null,
      locked: false,
      auditLog: [
        {
          id: 'va-seed-5a',
          timestamp: daysAgo(4),
          actorUserId: 'system',
          actorName: 'Fieldbridge Verification Registry',
          actorRole: 'admin',
          action: 'record_created',
          toStatus: 'not_submitted',
          note: 'Awaiting grant disbursement confirmation and bank reference from Verbena Climate & Equity Foundation.',
        },
      ],
      createdAt: daysAgo(4),
      updatedAt: daysAgo(4),
    });
  }

  // 6. Mekong Delta — Southeast Asia Opportunity Endowment (SUBMITTED)
  const ctMekong2 = findContrib(cMekong, 'contrib-mekong-2');
  if (cMekong && ctMekong2) {
    const project = state.projects.find((p) => p.id === cMekong.projectId);
    const gap = project?.gaps.find((g) => g.id === ctMekong2.gapId);
    records.push({
      id: 'ver-seed-mekong-2',
      code: nextCode(),
      collaborationId: cMekong.id,
      collaborationCode: cMekong.code,
      contributionId: ctMekong2.id,
      projectId: cMekong.projectId,
      projectTitle: cMekong.projectTitle,
      partnerId: ctMekong2.partnerId,
      partnerName: ctMekong2.partnerName,
      partnerOrganization: ctMekong2.partnerOrganization,
      partnerRole: ctMekong2.partnerRole,
      gapId: ctMekong2.gapId,
      gapTitle: gap?.title,
      contributionType: 'funding',
      committedLabel: ctMekong2.requestedLabel,
      committedAmountUsd: 34000,
      committedHours: 0,
      committedQuantity: 34000,
      unit: 'USD',
      expectedDeliveryDate: '2027-01-15',
      deliveredAmountUsd: 22000,
      deliveredHours: 0,
      deliveredQuantity: 22000,
      actualCompletionDate: dateOnlyAgo(2),
      delayReason: 'Second tranche scheduled pending Batch 2 customs clearance.',
      externalDelayExempt: true,
      verifiedAmountUsd: 0,
      verifiedHours: 0,
      verifiedQuantity: 0,
      status: 'submitted',
      evidence: [
        {
          id: 'vev-seed-mekong-2a',
          kind: 'link',
          evidenceType: 'supporting_document',
          visibility: 'shared',
          title: 'Tranche 1 Grant Disbursement Notice ($22,000)',
          description: 'Endowment transfer advice covering teacher training & solar charging kits.',
          referenceInfo: 'SAOE-2026-TR1',
          url: 'https://example.org/evidence/saoe-tranche1',
          submittedByUserId: 'acc-horizon',
          submittedByName: 'Southeast Asia Opportunity Endowment',
          submittedAt: daysAgo(2),
        },
      ],
      rejectionReason: '',
      disputeReason: '',
      reviewNote: '',
      requestedAdditionalEvidence: false,
      verifiedByUserId: null,
      verifiedByName: null,
      verifiedAt: null,
      locked: false,
      auditLog: [
        {
          id: 'va-seed-6a',
          timestamp: daysAgo(2),
          actorUserId: 'acc-horizon',
          actorName: 'Southeast Asia Opportunity Endowment',
          actorRole: 'donor',
          action: 'evidence_submitted',
          fromStatus: 'not_submitted',
          toStatus: 'submitted',
          note: 'Submitted Tranche 1 disbursement notice ($22,000 of $34,000 committed).',
          deliveredAmountUsd: 22000,
        },
      ],
      createdAt: daysAgo(8),
      updatedAt: daysAgo(2),
    });
  }

  // 7. Historical Verified Record for MedBridge (gives MedBridge >= 2 verified records so transparent score calculates!)
  if (cAndean && ctAndean1) {
    records.push({
      id: 'ver-seed-hist-medbridge',
      code: nextCode(),
      collaborationId: 'collab-seed-andean',
      collaborationCode: 'COL-2025-019',
      contributionId: 'contrib-hist-medbridge-1',
      projectId: 'proj-andean-health',
      projectTitle: 'Andean Mobile Telemedicine Network',
      partnerId: 'part-medbridge-devices',
      partnerName: 'MedBridge Portable Diagnostics',
      partnerOrganization: 'MedBridge Labs',
      partnerRole: 'provider',
      contributionType: 'equipment',
      committedLabel: '3 portable ECG kits ($18,000)',
      committedAmountUsd: 18000,
      committedHours: 0,
      committedQuantity: 3,
      unit: 'kits',
      expectedDeliveryDate: '2026-10-15',
      deliveredAmountUsd: 18000,
      deliveredHours: 0,
      deliveredQuantity: 3,
      actualCompletionDate: '2026-10-12',
      delayReason: '',
      externalDelayExempt: false,
      verifiedAmountUsd: 18000,
      verifiedHours: 0,
      verifiedQuantity: 3,
      beneficiariesSupportedVerified: 620,
      beneficiaryEvidenceNote: 'Verified clinic logbook from Phase 1 screening drive.',
      status: 'verified',
      evidence: [
        {
          id: 'vev-seed-hist-mb-1',
          kind: 'link',
          evidenceType: 'delivery_confirmation',
          visibility: 'shared',
          title: 'Phase 1 ECG Kits Receiving Report',
          description: 'Signed clinic intake log for 3 ECG units deployed prior to telemedicine rollout.',
          referenceInfo: 'ECG-2026-1012',
          url: 'https://example.org/evidence/ecg-phase1-receipt',
          submittedByUserId: 'acc-medbridge',
          submittedByName: 'MedBridge Portable Diagnostics',
          submittedAt: '2026-10-12T10:00:00.000Z',
        },
      ],
      rejectionReason: '',
      disputeReason: '',
      reviewNote: 'Delivered 3 days ahead of schedule; all units confirmed operational.',
      requestedAdditionalEvidence: false,
      verifiedByUserId: 'workspace-open',
      verifiedByName: 'Dr. Luz Quispe (NGO Verifier)',
      verifiedAt: '2026-10-14T15:00:00.000Z',
      locked: true,
      auditLog: [
        {
          id: 'va-seed-7a',
          timestamp: '2026-10-14T15:00:00.000Z',
          actorUserId: 'workspace-open',
          actorName: 'Dr. Luz Quispe (NGO Verifier)',
          actorRole: 'admin',
          action: 'verified',
          fromStatus: 'under_review',
          toStatus: 'verified',
          note: 'Phase 1 ECG kits verified on time.',
          deliveredAmountUsd: 18000,
          deliveredQuantity: 3,
        },
      ],
      createdAt: '2026-09-20T09:00:00.000Z',
      updatedAt: '2026-10-14T15:00:00.000Z',
    });
  }

  return records;
}

export function syncAllContributionVerifications(state: PersistedState): boolean {
  if (!Array.isArray(state.verifications)) {
    state.verifications = [];
  }
  let changed = false;
  for (const collab of state.collaborations || []) {
    for (const contrib of collab.contributions || []) {
      if (!COMMITTED_CONTRIBUTION_STATUSES.has(contrib.status)) continue;
      const exists = state.verifications.some(
        (v) => v.collaborationId === collab.id && v.contributionId === contrib.id
      );
      if (!exists) {
        ensureVerificationForContribution(collab, contrib, state);
        changed = true;
      }
    }
  }
  return changed;
}

// ==========================================
// Evidence-Based Partner Reliability Engine
// ==========================================

export function computePartnerReliability(
  partner: Partner,
  verifications: ContributionVerification[]
): PartnerReliabilityReport {
  const mine = verifications.filter((v) => v.partnerId === partner.id);
  const evaluated = mine.filter((v) => EVALUATED_STATUSES.has(v.status));
  const verifiedCount = evaluated.filter((v) => v.status === 'verified').length;
  const partiallyVerifiedCount = evaluated.filter((v) => v.status === 'partially_verified').length;
  const rejectedCount = evaluated.filter((v) => v.status === 'rejected').length;
  const disputedCount = evaluated.filter((v) => v.status === 'disputed').length;
  const inFlightCount = mine.length - evaluated.length;
  const exemptExternalDelayCount = mine.filter((v) => v.externalDelayExempt).length;

  const hasSufficientHistory = evaluated.length >= MIN_EVALUATED_RECORDS_FOR_SCORE;

  const notes: string[] = [];
  if (exemptExternalDelayCount > 0) {
    notes.push(
      `${exemptExternalDelayCount} external/force-majeure delay${exemptExternalDelayCount === 1 ? '' : 's'} excluded from on-time penalty.`
    );
  }
  if (!hasSufficientHistory) {
    notes.push(
      `Requires at least ${MIN_EVALUATED_RECORDS_FOR_SCORE} independently evaluated verification records before issuing a score (${evaluated.length} logged so far).`
    );
    return {
      partnerId: partner.id,
      partnerName: partner.name,
      organization: partner.organization,
      role: partner.role,
      hasSufficientHistory: false,
      reliabilityScore: null,
      statusLabel: 'Insufficient history',
      formulaSummary: RELIABILITY_FORMULA,
      metrics: {
        totalCommittedRecords: mine.length,
        verifiedCount,
        partiallyVerifiedCount,
        rejectedCount,
        disputedCount,
        exemptExternalDelayCount,
        inFlightCount,
        verifiedCompletionRate: null,
        onTimeDeliveryRate: null,
        fulfilmentAccuracyPct: null,
        previousVerifiedContributionsCount: verifiedCount + partiallyVerifiedCount,
      },
      notes,
    };
  }

  // 1. Verified Completion Rate (40%)
  const completionScore = Math.round(
    ((verifiedCount + partiallyVerifiedCount * 0.5) / evaluated.length) * 100
  );

  // 2. On-Time Delivery Rate (30%) — exempt external delays do NOT penalize the partner
  const timingEligible = evaluated.filter((v) => !v.externalDelayExempt);
  let onTimeRate = 100;
  if (timingEligible.length > 0) {
    const onTimeCount = timingEligible.filter((v) => {
      if (v.status === 'rejected') return false;
      if (!v.actualCompletionDate || !v.expectedDeliveryDate) return false;
      return v.actualCompletionDate <= v.expectedDeliveryDate;
    }).length;
    onTimeRate = Math.round((onTimeCount / timingEligible.length) * 100);
  } else {
    notes.push('All evaluated records carry external delay exemptions; on-time rate held neutral at 100%.');
  }

  // 3. Fulfilment Accuracy (30%) — ratio of verified delivered amount/quantity to original commitment
  const accuracyRatios = evaluated.map((v) => {
    if (v.status === 'rejected') return 0;
    if (v.contributionType === 'expertise' && v.committedHours > 0) {
      return Math.min(1, v.verifiedHours / v.committedHours);
    }
    if ((v.contributionType === 'equipment' || v.contributionType === 'logistics') && v.committedQuantity > 0) {
      return Math.min(1, v.verifiedQuantity / v.committedQuantity);
    }
    if (v.committedAmountUsd > 0) {
      return Math.min(1, v.verifiedAmountUsd / v.committedAmountUsd);
    }
    return v.status === 'verified' ? 1 : 0.5;
  });
  const accuracyPct = Math.round(
    (accuracyRatios.reduce((s, r) => s + r, 0) / Math.max(1, accuracyRatios.length)) * 100
  );

  const reliabilityScore = Math.max(
    0,
    Math.min(100, Math.round(completionScore * 0.4 + onTimeRate * 0.3 + accuracyPct * 0.3))
  );

  const statusLabel: PartnerReliabilityReport['statusLabel'] =
    reliabilityScore >= 85
      ? 'Verified Reliable'
      : reliabilityScore >= 65
      ? 'Developing'
      : 'Needs Attention';

  notes.push(
    `Score computed strictly from ${evaluated.length} evaluated verification record${evaluated.length === 1 ? '' : 's'} (verified: ${verifiedCount}, partial: ${partiallyVerifiedCount}, rejected: ${rejectedCount}, disputed: ${disputedCount}).`
  );

  return {
    partnerId: partner.id,
    partnerName: partner.name,
    organization: partner.organization,
    role: partner.role,
    hasSufficientHistory: true,
    reliabilityScore,
    statusLabel,
    formulaSummary: RELIABILITY_FORMULA,
    metrics: {
      totalCommittedRecords: mine.length,
      verifiedCount,
      partiallyVerifiedCount,
      rejectedCount,
      disputedCount,
      exemptExternalDelayCount,
      inFlightCount,
      verifiedCompletionRate: completionScore,
      onTimeDeliveryRate: onTimeRate,
      fulfilmentAccuracyPct: accuracyPct,
      previousVerifiedContributionsCount: verifiedCount + partiallyVerifiedCount,
    },
    notes,
  };
}

export function computeAllPartnerReliabilities(
  partners: Partner[],
  verifications: ContributionVerification[]
): PartnerReliabilityReport[] {
  return partners.map((p) => computePartnerReliability(p, verifications));
}

// ==========================================
// Impact Intelligence Dashboard Aggregation
// ==========================================

export function computeImpactDashboardSummary(
  state: Pick<PersistedState, 'projects' | 'collaborations' | 'verifications'>
): ImpactDashboardSummary {
  const verifications = state.verifications || [];
  const projects = state.projects || [];
  const collabs = state.collaborations || [];

  const supportedProjectIds = new Set<string>();
  for (const c of collabs) {
    if (c.status !== 'cancelled' && c.status !== 'declined' && c.status !== 'draft') {
      supportedProjectIds.add(c.projectId);
    }
  }
  for (const v of verifications) {
    supportedProjectIds.add(v.projectId);
  }

  const activeCollaborations = collabs.filter(
    (c) => !['cancelled', 'declined', 'draft', 'verified'].includes(c.status)
  ).length;

  const allGaps = projects.flatMap((p) => p.gaps);
  const totalPromisedUsd = allGaps.reduce((s, g) => s + Math.max(0, g.estimatedValueUsd), 0);

  let totalCommittedFundingUsd = 0;
  let totalVerifiedFundingUsd = 0;
  let totalCommittedResourceUsd = 0;
  let totalDeliveredResourceUsd = 0;
  let totalVerifiedResourceUsd = 0;

  let equipmentDeliveredQty = 0;
  let equipmentVerifiedQty = 0;
  let equipmentDeliveredUsd = 0;
  let equipmentVerifiedUsd = 0;

  let expertHoursCommitted = 0;
  let expertHoursDelivered = 0;
  let expertHoursVerified = 0;

  let logisticsCommittedCount = 0;
  let logisticsCompletedCount = 0;
  let logisticsVerifiedCount = 0;
  let logisticsVerifiedUsd = 0;

  const verificationCounts: Record<VerificationStatus, number> = {
    not_submitted: 0,
    submitted: 0,
    under_review: 0,
    verified: 0,
    partially_verified: 0,
    rejected: 0,
    disputed: 0,
  };

  let verifiedBeneficiarySum = 0;
  let hasVerifiedBeneficiaryData = false;

  for (const v of verifications) {
    verificationCounts[v.status] = (verificationCounts[v.status] || 0) + 1;
    totalCommittedResourceUsd += Math.max(0, v.committedAmountUsd);
    totalDeliveredResourceUsd += Math.max(0, v.deliveredAmountUsd);
    totalVerifiedResourceUsd += Math.max(0, v.verifiedAmountUsd);

    if (v.contributionType === 'funding') {
      totalCommittedFundingUsd += Math.max(0, v.committedAmountUsd);
      totalVerifiedFundingUsd += Math.max(0, v.verifiedAmountUsd);
    } else if (v.contributionType === 'equipment') {
      equipmentDeliveredQty += Math.max(0, v.deliveredQuantity);
      equipmentVerifiedQty += Math.max(0, v.verifiedQuantity);
      equipmentDeliveredUsd += Math.max(0, v.deliveredAmountUsd);
      equipmentVerifiedUsd += Math.max(0, v.verifiedAmountUsd);
    } else if (v.contributionType === 'expertise') {
      expertHoursCommitted += Math.max(0, v.committedHours);
      expertHoursDelivered += Math.max(0, v.deliveredHours);
      expertHoursVerified += Math.max(0, v.verifiedHours);
    } else if (v.contributionType === 'logistics') {
      logisticsCommittedCount += 1;
      if (v.deliveredQuantity > 0 || v.deliveredAmountUsd > 0 || v.actualCompletionDate) {
        logisticsCompletedCount += 1;
      }
      if (v.status === 'verified' || v.status === 'partially_verified') {
        logisticsVerifiedCount += 1;
        logisticsVerifiedUsd += Math.max(0, v.verifiedAmountUsd);
      }
    }

    if (
      (v.status === 'verified' || v.status === 'partially_verified') &&
      typeof v.beneficiariesSupportedVerified === 'number' &&
      v.beneficiariesSupportedVerified > 0 &&
      v.evidence.length > 0
    ) {
      verifiedBeneficiarySum += v.beneficiariesSupportedVerified;
      hasVerifiedBeneficiaryData = true;
    }
  }

  const projectFulfilmentRatePct =
    totalPromisedUsd > 0 ? Math.min(100, Math.round((totalVerifiedResourceUsd / totalPromisedUsd) * 100)) : 0;
  const committedCoverageRatePct =
    totalPromisedUsd > 0 ? Math.min(100, Math.round((totalCommittedResourceUsd / totalPromisedUsd) * 100)) : 0;

  const beneficiariesTargetTotal = projects.reduce((s, p) => s + p.beneficiariesTarget, 0);
  const beneficiariesSelfReportedTotal = projects.reduce((s, p) => s + p.beneficiariesReached, 0);

  // SDG-wise contribution distribution (Promised vs Committed vs Delivered vs Verified)
  const sdgMap = new Map<number, SdgImpactDistribution>();
  const getSdgBucket = (sdgId: number): SdgImpactDistribution | null => {
    const meta = SDG_BY_ID[sdgId];
    if (!meta) return null;
    let b = sdgMap.get(sdgId);
    if (!b) {
      b = {
        sdgId,
        shortName: meta.shortName,
        color: meta.color,
        projectsCount: 0,
        promisedUsd: 0,
        committedUsd: 0,
        deliveredUsd: 0,
        verifiedUsd: 0,
        openGapUsd: 0,
      };
      sdgMap.set(sdgId, b);
    }
    return b;
  };

  for (const proj of projects) {
    const goalCount = Math.max(1, proj.sdgGoals.length);
    const projPromised = proj.gaps.reduce((s, g) => s + g.estimatedValueUsd, 0);
    const projVers = verifications.filter((v) => v.projectId === proj.id);
    const projCommitted = projVers.reduce((s, v) => s + v.committedAmountUsd, 0);
    const projDelivered = projVers.reduce((s, v) => s + v.deliveredAmountUsd, 0);
    const projVerified = projVers.reduce((s, v) => s + v.verifiedAmountUsd, 0);

    for (const sdgId of proj.sdgGoals) {
      const b = getSdgBucket(sdgId);
      if (!b) continue;
      b.projectsCount += 1;
      b.promisedUsd += Math.round(projPromised / goalCount);
      b.committedUsd += Math.round(projCommitted / goalCount);
      b.deliveredUsd += Math.round(projDelivered / goalCount);
      b.verifiedUsd += Math.round(projVerified / goalCount);
      b.openGapUsd += Math.round(Math.max(0, projPromised - projVerified) / goalCount);
    }
  }

  const sdgDistribution = Array.from(sdgMap.values()).sort(
    (a, b) => b.promisedUsd + b.committedUsd - (a.promisedUsd + a.committedUsd)
  );

  const recentAuditTrail = verifications
    .flatMap((v) =>
      v.auditLog.map((entry) => ({
        ...entry,
        verificationId: v.id,
        verificationCode: v.code,
        projectTitle: v.projectTitle,
        partnerName: v.partnerName,
      }))
    )
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, 15);

  return {
    totalProjectsSupported: supportedProjectIds.size,
    activeCollaborations,
    totalPromisedUsd,
    totalCommittedFundingUsd,
    totalVerifiedFundingUsd,
    totalCommittedResourceUsd,
    totalDeliveredResourceUsd,
    totalVerifiedResourceUsd,
    equipmentDeliveredQty,
    equipmentVerifiedQty,
    equipmentDeliveredUsd,
    equipmentVerifiedUsd,
    expertHoursCommitted,
    expertHoursDelivered,
    expertHoursVerified,
    logisticsCommittedCount,
    logisticsCompletedCount,
    logisticsVerifiedCount,
    logisticsVerifiedUsd,
    projectFulfilmentRatePct,
    committedCoverageRatePct,
    beneficiariesTargetTotal,
    beneficiariesSelfReportedTotal,
    beneficiariesVerifiedTotal: hasVerifiedBeneficiaryData ? verifiedBeneficiarySum : null,
    hasVerifiedBeneficiaryData,
    verificationCounts,
    sdgDistribution,
    recentAuditTrail,
  };
}

// ==========================================
// Project-Level Impact Report Builder
// ==========================================

export function buildProjectImpactReport(
  project: Project,
  state: Pick<PersistedState, 'collaborations' | 'verifications'>
): ProjectImpactReport {
  const projVers = (state.verifications || []).filter((v) => v.projectId === project.id);
  const projCollabs = (state.collaborations || []).filter((c) => c.projectId === project.id);

  const originalGaps = project.gaps.map((g) => {
    const matching = projVers.filter((v) => v.gapId === g.id);
    const committedUsd = matching.reduce((s, v) => s + v.committedAmountUsd, 0);
    const deliveredUsd = matching.reduce((s, v) => s + v.deliveredAmountUsd, 0);
    const verifiedUsd = matching.reduce((s, v) => s + v.verifiedAmountUsd, 0);
    const remainingShortageUsd = Math.max(0, g.estimatedValueUsd - verifiedUsd);
    return {
      gapId: g.id,
      title: g.title,
      type: g.type,
      severity: g.severity,
      status: g.status,
      estimatedUsd: g.estimatedValueUsd,
      committedUsd,
      deliveredUsd,
      verifiedUsd,
      remainingShortageUsd,
    };
  });

  const gapsEstimatedUsd = originalGaps.reduce((s, g) => s + g.estimatedUsd, 0);
  const committedUsd = projVers.reduce((s, v) => s + v.committedAmountUsd, 0);
  const deliveredUsd = projVers.reduce((s, v) => s + v.deliveredAmountUsd, 0);
  const verifiedUsd = projVers.reduce((s, v) => s + v.verifiedAmountUsd, 0);
  const remainingShortageUsd = Math.max(0, gapsEstimatedUsd - verifiedUsd);
  const fulfilmentPct =
    gapsEstimatedUsd > 0 ? Math.min(100, Math.round((verifiedUsd / gapsEstimatedUsd) * 100)) : 0;

  const participatingOrganizations = projVers.map((v) => ({
    partnerId: v.partnerId,
    name: v.partnerName,
    organization: v.partnerOrganization,
    role: v.partnerRole,
    contributionType: v.contributionType as GapType,
    committedLabel: v.committedLabel,
    verifiedAmountUsd: v.verifiedAmountUsd,
    verifiedHours: v.verifiedHours,
    verifiedQuantity: v.verifiedQuantity,
    unit: v.unit,
    verificationStatus: v.status,
  }));

  const completedMilestones: ProjectImpactReport['completedMilestones'] = [
    ...project.milestones
      .filter((m) => m.completed)
      .map((m) => ({
        source: 'project' as const,
        title: m.title,
        assignedTo: project.ngoName,
        dueDate: m.dueDate,
        status: 'completed',
        hasEvidence: false,
      })),
    ...projCollabs.flatMap((c) =>
      c.milestones
        .filter((m) => m.status === 'completed' || m.status === 'reviewed')
        .map((m) => ({
          source: 'collaboration' as const,
          title: m.title,
          assignedTo: m.assignedPartnerName,
          dueDate: m.dueDate,
          status: m.status,
          hasEvidence: m.evidenceIds.length > 0,
        }))
    ),
  ];

  const evidenceNotes = projVers
    .filter(
      (v) =>
        (v.status === 'verified' || v.status === 'partially_verified') &&
        typeof v.beneficiariesSupportedVerified === 'number' &&
        v.beneficiariesSupportedVerified > 0 &&
        v.evidence.length > 0
    )
    .map((v) => ({
      verificationCode: v.code,
      partnerName: v.partnerName,
      count: v.beneficiariesSupportedVerified!,
      note: v.beneficiaryEvidenceNote || 'Supported by attached verification evidence.',
      verifiedAt: v.verifiedAt,
    }));

  const verifiedReached =
    evidenceNotes.length > 0 ? evidenceNotes.reduce((s, n) => s + n.count, 0) : null;

  const sdgAlignment = project.sdgGoals
    .map((id) => {
      const meta = SDG_BY_ID[id];
      if (!meta) return null;
      return {
        sdgId: id,
        shortName: meta.shortName,
        color: meta.color,
        description: meta.description,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    projectId: project.id,
    projectCode: project.code,
    projectTitle: project.title,
    ngoName: project.ngoName,
    region: project.region,
    country: project.country,
    sdgGoals: project.sdgGoals,
    generatedAt: new Date().toISOString(),
    totals: {
      budgetUsd: project.budgetUsd,
      gapsEstimatedUsd,
      committedUsd,
      deliveredUsd,
      verifiedUsd,
      remainingShortageUsd,
      fulfilmentPct,
    },
    originalGaps,
    participatingOrganizations,
    completedMilestones,
    beneficiaryOutcomes: {
      target: project.beneficiariesTarget,
      reportedReached: project.beneficiariesReached,
      verifiedReached,
      hasVerifiedEvidence: evidenceNotes.length > 0,
      evidenceNotes,
    },
    sdgAlignment,
  };
}
