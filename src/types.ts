export type StakeholderRole = 'ngo' | 'donor' | 'provider' | 'expert';
export type AccountRole = StakeholderRole | 'admin';
export type GapType = 'funding' | 'equipment' | 'expertise' | 'logistics';
export type GapSeverity = 'critical' | 'high' | 'medium';
export type GapStatus = 'open' | 'matched' | 'allocated' | 'fulfilled';
export type ProjectStatus = 'active' | 'at_risk' | 'on_track' | 'completed';

export interface SdgGoalMeta {
  id: number;
  shortName: string;
  title: string;
  color: string;
  description: string;
}

export interface ResourceGap {
  id: string;
  title: string;
  type: GapType;
  severity: GapSeverity;
  status: GapStatus;
  estimatedValueUsd: number;
  fulfilledValueUsd: number;
  quantityLabel: string;
  requiredSkills: string[];
  sdgTarget: string;
  rationale: string;
  assignedPartnerId?: string;
  assignedPartnerName?: string;
  createdAt: string;
}

export interface ProjectMilestone {
  id: string;
  title: string;
  dueDate: string;
  completed: boolean;
}

export interface Project {
  id: string;
  code: string;
  title: string;
  ngoName: string;
  region: string;
  country: string;
  summary: string;
  status: ProjectStatus;
  progressPct: number;
  sdgGoals: number[];
  budgetUsd: number;
  fundedUsd: number;
  beneficiariesTarget: number;
  beneficiariesReached: number;
  timelineStart: string;
  timelineEnd: string;
  imageUrl?: string;
  leadContact: string;
  existingResources: string[];
  gaps: ResourceGap[];
  milestones: ProjectMilestone[];
  updatedAt: string;
}

export interface PastContribution {
  projectTitle: string;
  region: string;
  sdg: number;
  type: GapType;
  valueLabel: string;
  year: number;
  outcome: string;
}

export interface Partner {
  id: string;
  name: string;
  organization: string;
  role: StakeholderRole;
  region: string;
  country: string;
  avatarUrl?: string;
  summary: string;
  skills: string[];
  sdgFocus: number[];
  capacityLabel: string;
  availableUsd: number;
  availableHours: number;
  responseTimeDays: number;
  availability: 'available' | 'limited' | 'committed';
  email: string;
  reliabilityPct: number;
  completedCollaborations: number;
  pastContributions: PastContribution[];
  equipmentInventory?: string[];
}

export interface MatchWeights {
  skills: number;
  location: number;
  trackRecord: number;
  capacity: number;
}

export interface MatchRecommendation {
  partnerId: string;
  partnerName: string;
  partnerRole: StakeholderRole;
  organization: string;
  region: string;
  targetGapId?: string;
  targetGapTitle: string;
  compositeScore: number;
  skillsScore: number;
  locationScore: number;
  trackRecordScore: number;
  capacityScore: number;
  proposedSupport: string;
  estimatedCoverageUsd: number;
  rationale: string;
  pastEvidence: string;
  riskFlag: string;
  outreachDraft: string;
  // Extended multi-partner explainability fields
  listingId?: string;
  listingTitle?: string;
  gapType?: GapType;
  proposedAmountUsd?: number;
  proposedHours?: number;
  proposedQuantity?: number;
  unit?: string;
  maxAvailableUsd?: number;
  maxAvailableHours?: number;
  maxAvailableQuantity?: number;
  responseTimeDays?: number;
  deliveryComplexityScore?: number;
  reasons?: string[];
  limitations?: string[];
  concurrentCommitmentsCount?: number;
}

export interface ExcludedCandidate {
  partnerId: string;
  partnerName: string;
  partnerRole: StakeholderRole;
  organization: string;
  region: string;
  gapId?: string;
  gapTitle: string;
  reasons: string[];
}

export interface CoalitionAllocation {
  partnerId: string;
  partnerName: string;
  partnerRole: StakeholderRole;
  organization: string;
  region: string;
  country: string;
  gapId: string;
  gapTitle: string;
  gapType: GapType;
  listingId?: string;
  listingTitle?: string;
  compositeScore: number;
  skillsScore: number;
  locationScore: number;
  trackRecordScore: number;
  capacityScore: number;
  deliveryComplexityScore: number;
  allocatedUsd: number;
  allocatedHours: number;
  allocatedQuantity: number;
  unit: string;
  maxAvailableUsd: number;
  maxAvailableHours: number;
  maxAvailableQuantity: number;
  proposedSupport: string;
  reasons: string[];
  limitations: string[];
  pastEvidence: string;
  outreachDraft: string;
  responseTimeDays: number;
  concurrentCommitmentsCount: number;
}

export interface PartnerCombination {
  id: string;
  label: string;
  allocations: CoalitionAllocation[];
  partnerCount: number;
  coveredUsd: number;
  coveredQty: number;
  shortageUsd: number;
  shortageQty: number;
  fulfilmentPct: number;
  status: 'full' | 'partial' | 'unfulfilled';
  weightedScore: number;
  deliveryComplexityScore: number;
  tradeoffNote: string;
}

export interface CompatibleMarketplaceResource {
  listingId: string;
  listingCode: string;
  title: string;
  partnerId: string;
  partnerName: string;
  categoryId: ResourceCategoryId;
  region: string;
  remainingCapacity: number;
  totalCapacity: number;
  unit: string;
  estimatedUnitValueUsd: number;
  availabilityStatus: AvailabilityStatus;
}

export interface GapMatchPlan {
  gapId: string;
  gapTitle: string;
  gapType: GapType;
  gapSeverity: GapSeverity;
  requiredUsd: number;
  requiredQty: number;
  unit: string;
  primaryCombination: PartnerCombination | null;
  alternatives: PartnerCombination[];
  maxAchievableFulfilmentPct: number;
  maxAchievableUsd: number;
  maxAchievableQty: number;
  remainingShortageUsd: number;
  remainingShortageQty: number;
  status: 'full' | 'partial' | 'unfulfilled';
  eligibleCandidateCount: number;
  compatibleListings: CompatibleMarketplaceResource[];
}

export interface MultiPartnerMatchSummary {
  totalRequiredUsd: number;
  totalCoveredUsd: number;
  totalShortageUsd: number;
  fulfilmentPct: number;
  status: 'full' | 'partial' | 'unfulfilled';
  uniquePartnerCount: number;
  gapsEvaluatedCount: number;
  gapsFullyCoveredCount: number;
  gapsPartiallyCoveredCount: number;
  gapsUnfulfilledCount: number;
  concurrentCommitmentsDetected: number;
}

export interface MultiPartnerMatchResult {
  algorithmSummary: string;
  weightsNormalized: MatchWeights;
  projectId: string;
  projectTitle: string;
  projectSummary: MultiPartnerMatchSummary;
  recommendations: MatchRecommendation[];
  gapPlans: GapMatchPlan[];
  optimalCoalition: CoalitionAllocation[];
  excludedCandidates: ExcludedCandidate[];
  warnings: string[];
  aiEnhanced: boolean;
  evaluatedAt: string;
}

export interface ValidatedMatchItem {
  partnerId: string;
  partnerName: string;
  partnerRole: StakeholderRole;
  organization: string;
  gapId?: string;
  gapTitle: string;
  gapType: GapType;
  listingId?: string;
  compositeScore: number;
  skillsScore: number;
  locationScore: number;
  trackRecordScore: number;
  capacityScore: number;
  allocatedUsd: number;
  allocatedHours: number;
  allocatedQuantity: number;
  unit: string;
  proposedSupport: string;
  rationale: string;
}

export interface MatchRecord {
  id: string;
  projectId: string;
  projectTitle: string;
  gapId?: string;
  gapTitle: string;
  partnerId: string;
  partnerName: string;
  partnerRole: StakeholderRole;
  compositeScore: number;
  skillsScore: number;
  locationScore: number;
  trackRecordScore: number;
  capacityScore: number;
  proposedSupport: string;
  estimatedCoverageUsd: number;
  rationale: string;
  status: 'proposed' | 'approved' | 'declined' | 'allocated';
  createdAt: string;
}

export interface AllocationProposalItem {
  id: string;
  projectId: string;
  projectTitle: string;
  gapId: string;
  gapTitle: string;
  gapType: GapType;
  gapSeverity: GapSeverity;
  partnerId: string;
  partnerName: string;
  partnerRole: StakeholderRole;
  allocationType: GapType;
  allocatedUsd: number;
  allocatedHours: number;
  resourceSummary: string;
  sdgGoals: number[];
  impactEfficiencyScore: number;
  rationale: string;
}

export interface AllocationPlan {
  id: string;
  generatedAt: string;
  strategySummary: string;
  focusSdg: number | null;
  totalAllocatedUsd: number;
  totalAllocatedHours: number;
  gapsAddressedCount: number;
  estimatedAdditionalBeneficiaries: number;
  fairnessNotes: string;
  remainingBottlenecks: string[];
  items: AllocationProposalItem[];
}

export interface CommittedAllocationBatch {
  id: string;
  committedAt: string;
  strategySummary: string;
  totalAllocatedUsd: number;
  totalAllocatedHours: number;
  itemsCount: number;
  items: AllocationProposalItem[];
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  actor: string;
  category: 'gap' | 'match' | 'allocation' | 'project' | 'partner' | 'marketplace' | 'collaboration';
  message: string;
  projectId?: string;
}

export interface ProgressSnapshotPoint {
  month: string;
  fundingCoveragePct: number;
  gapClosurePct: number;
  allocatedUsdK: number;
  beneficiariesK: number;
}

export interface ImpactBrief {
  generatedAt: string;
  headline: string;
  summary: string;
  bottleneckSdgs: string[];
  strengths: string[];
  plannedOutcomes?: string[];
  committedContributions?: string[];
  completedActivities?: string[];
  verifiedOutcomes?: string[];
  verificationDataNotice?: string;
  recommendedActions: {
    priority: 'high' | 'medium';
    action: string;
    expectedImpact: string;
  }[];
}

export type TradeType = 'buy' | 'sell';
export type TradeStatus = 'completed' | 'pending' | 'flagged' | 'cancelled';

export interface TradeTransaction {
  id: string;
  reference: string;
  type: TradeType;
  status: TradeStatus;
  title: string;
  projectId: string;
  projectTitle: string;
  counterparty: string;
  category: GapType;
  quantityLabel: string;
  amountUsd: number;
  date: string;
  notes: string;
  createdAt: string;
}

export interface TradeCategoryLimits {
  funding: number;
  equipment: number;
  expertise: number;
  logistics: number;
}

export interface TradeLimits {
  buyingLimitUsd: number;
  sellingLimitUsd: number;
  warningThresholdPct: number;
  cycleLabel: string;
  categoryBuyingLimits: TradeCategoryLimits;
  categorySellingLimits: TradeCategoryLimits;
  updatedAt: string;
}

// Resource Marketplace Entities
export type ResourceCategoryId = 'funding' | 'equipment' | 'expertise' | 'logistics';
export type ResourceListingStatus = 'draft' | 'active' | 'paused' | 'deactivated';
export type AvailabilityStatus = 'available' | 'limited' | 'unavailable';
export type ResourceRequestStatus = 'pending' | 'approved' | 'declined' | 'fulfilled' | 'cancelled';
export type EquipmentCondition = 'new' | 'refurbished' | 'good';
export type EngagementModel = 'hourly' | 'total';
export type WorkMode = 'remote' | 'onsite' | 'hybrid';

export interface ResourceCategory {
  id: ResourceCategoryId;
  name: string;
  shortName: string;
  description: string;
  defaultUnit: string;
}

export interface FundingDetails {
  totalAmountUsd: number;
  minContributionUsd: number;
  maxContributionUsd: number;
  geographicRestrictions: string;
  fundingConditions: string;
}

export interface EquipmentDetails {
  equipmentName: string;
  totalQuantity: number;
  unitType: string;
  condition: EquipmentCondition;
  location: string;
  deliveryAvailable: boolean;
}

export interface ExpertiseDetails {
  specialization: string;
  totalHours: number;
  engagementModel: EngagementModel;
  experienceSummary: string;
  workMode: WorkMode;
  geographicCoverage: string;
}

export interface LogisticsDetails {
  transportType: string;
  capacityLabel: string;
  maxShipmentCapacity: number;
  maxShipmentUnit: string;
  routes: string;
  serviceRegions: string[];
  availableFrom: string;
  availableUntil: string;
}

export interface ResourceListing {
  id: string;
  code: string;
  partnerId: string;
  categoryId: ResourceCategoryId;
  title: string;
  description: string;
  sdgGoals: number[];
  region: string;
  country: string;
  status: ResourceListingStatus;
  estimatedUnitValueUsd: number;
  fundingDetails?: FundingDetails;
  equipmentDetails?: EquipmentDetails;
  expertiseDetails?: ExpertiseDetails;
  logisticsDetails?: LogisticsDetails;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResourceAvailability {
  id: string;
  listingId: string;
  totalCapacity: number;
  allocatedCapacity: number;
  remainingCapacity: number;
  unit: string;
  status: AvailabilityStatus;
  pendingRequestCount: number;
  updatedAt: string;
}

export interface ResourceRequest {
  id: string;
  reference: string;
  listingId: string;
  providerPartnerId: string;
  requesterAccountId: string;
  requesterPartnerId?: string;
  ngoName: string;
  requesterName: string;
  projectId: string;
  gapId?: string;
  requestedAmount: number;
  unit: string;
  estimatedValueUsd: number;
  expectedDeliveryDate: string;
  intendedUse: string;
  status: ResourceRequestStatus;
  providerNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface HydratedResourceListing extends ResourceListing {
  category: ResourceCategory;
  availability: ResourceAvailability;
  provider: Partner;
}

export interface HydratedResourceRequest extends ResourceRequest {
  listingTitle: string;
  listingCode: string;
  categoryId: ResourceCategoryId;
  providerName: string;
  providerOrganization: string;
  projectTitle: string;
  gapTitle: string;
  listingRemainingCapacity: number;
  listingStatus: ResourceListingStatus;
}

// Collaboration Hub Entities
export type CollaborationStatus =
  | 'draft'
  | 'proposed'
  | 'accepted'
  | 'declined'
  | 'approved'
  | 'committed'
  | 'in_progress'
  | 'partially_fulfilled'
  | 'delivered'
  | 'verified'
  | 'cancelled'
  | 'disputed';

export type MilestoneStatus = 'pending' | 'in_progress' | 'completed' | 'reviewed';

export type CollaborationEventType =
  | 'collaboration_created'
  | 'proposal_sent'
  | 'proposal_accepted'
  | 'proposal_declined'
  | 'counter_proposed'
  | 'counter_accepted'
  | 'proposal_revised'
  | 'commitment_approved'
  | 'commitment_confirmed'
  | 'work_started'
  | 'partially_fulfilled'
  | 'resource_delivered'
  | 'verification_completed'
  | 'cancelled'
  | 'disputed'
  | 'milestone_created'
  | 'milestone_updated'
  | 'milestone_reviewed'
  | 'evidence_added'
  | 'update_posted';

export interface CounterProposal {
  amountUsd: number;
  hours: number;
  quantity: number;
  unit: string;
  expectedDeliveryDate: string;
  note: string;
  proposedAt: string;
  proposedByUserId: string;
  proposedByName: string;
}

export interface CollaborationContribution {
  id: string;
  partnerId: string;
  partnerName: string;
  partnerOrganization: string;
  partnerRole: StakeholderRole;
  gapId?: string;
  listingId?: string;
  contributionType: GapType;
  requestedLabel: string;
  amountUsd: number;
  hours: number;
  quantity: number;
  unit: string;
  expectedDeliveryDate: string;
  proposalMessage: string;
  status: CollaborationStatus;
  declineReason: string;
  disputeReason: string;
  counterProposal: CounterProposal | null;
  revisionCount: number;
  capacityReserved: boolean;
  reservedUsd: number;
  reservedHours: number;
  reservedListingQty: number;
  sentAt: string | null;
  acceptedAt: string | null;
  approvedAt: string | null;
  committedAt: string | null;
  deliveredAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollaborationMilestone {
  id: string;
  title: string;
  description: string;
  assignedPartnerId: string;
  assignedPartnerName: string;
  dueDate: string;
  status: MilestoneStatus;
  progressPct: number;
  partnerNote: string;
  coordinatorReviewNote: string;
  evidenceIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CollaborationUpdate {
  id: string;
  authorUserId: string;
  authorName: string;
  authorRole: AccountRole;
  message: string;
  createdAt: string;
}

export interface CollaborationActivityEvent {
  id: string;
  timestamp: string;
  actorUserId: string;
  actorName: string;
  actorRole: AccountRole;
  eventType: CollaborationEventType;
  summary: string;
  contributionId?: string;
  milestoneId?: string;
}

export interface CollaborationEvidence {
  id: string;
  kind: 'file' | 'link';
  title: string;
  description: string;
  contributionId?: string;
  milestoneId?: string;
  url?: string;
  storedFilename?: string;
  originalFilename?: string;
  mimeType?: string;
  sizeBytes?: number;
  uploadedByUserId: string;
  uploadedByName: string;
  createdAt: string;
}

export interface Collaboration {
  id: string;
  code: string;
  title: string;
  projectId: string;
  projectTitle: string;
  ngoName: string;
  region: string;
  country: string;
  sourceGapId?: string;
  sourceMatchId?: string;
  sourceListingId?: string;
  problemDescription: string;
  requiredResources: string;
  targetOutcomes: string;
  expectedCompletionDate: string;
  coordinatorAccountId: string;
  coordinatorName: string;
  status: CollaborationStatus;
  progressPct: number;
  contributions: CollaborationContribution[];
  milestones: CollaborationMilestone[];
  updates: CollaborationUpdate[];
  activity: CollaborationActivityEvent[];
  evidence: CollaborationEvidence[];
  createdAt: string;
  updatedAt: string;
}

// Auth Entities
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  organization: string;
  role: AccountRole;
  partnerId?: string;
  ngoProjectIds?: string[];
}

export interface AuthAccountSummary extends AuthUser {
  claimed: boolean;
}

export interface AuthAccountRecord extends AuthUser {
  passwordHash: string | null;
  claimed: boolean;
  createdAt: string;
}

export interface AuthSessionRecord {
  id: string;
  accountId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
}

export interface AdminAuthConfig {
  passwordHash: string | null;
  claimedAt: string | null;
}

// Verification & Impact Intelligence Entities
export type VerificationStatus =
  | 'not_submitted'
  | 'submitted'
  | 'under_review'
  | 'verified'
  | 'partially_verified'
  | 'rejected'
  | 'disputed';

export type VerificationEvidenceType =
  | 'delivery_confirmation'
  | 'photograph'
  | 'supporting_document'
  | 'service_report'
  | 'reference_link';

export interface VerificationEvidence {
  id: string;
  kind: 'file' | 'link';
  evidenceType: VerificationEvidenceType;
  visibility: 'private' | 'shared';
  title: string;
  description: string;
  referenceInfo: string;
  url?: string;
  storedFilename?: string;
  originalFilename?: string;
  mimeType?: string;
  sizeBytes?: number;
  submittedByUserId: string;
  submittedByName: string;
  submittedAt: string;
}

export type VerificationAuditAction =
  | 'record_created'
  | 'evidence_submitted'
  | 'moved_to_review'
  | 'verified'
  | 'partially_verified'
  | 'rejected'
  | 'more_evidence_requested'
  | 'disputed'
  | 'dispute_resolved'
  | 'beneficiary_outcome_recorded';

export interface VerificationAuditEntry {
  id: string;
  timestamp: string;
  actorUserId: string;
  actorName: string;
  actorRole: AccountRole;
  action: VerificationAuditAction;
  fromStatus?: VerificationStatus;
  toStatus?: VerificationStatus;
  note: string;
  deliveredAmountUsd?: number;
  deliveredHours?: number;
  deliveredQuantity?: number;
}

export interface ContributionVerification {
  id: string;
  code: string;
  collaborationId: string;
  collaborationCode: string;
  contributionId: string;
  projectId: string;
  projectTitle: string;
  partnerId: string;
  partnerName: string;
  partnerOrganization: string;
  partnerRole: StakeholderRole;
  gapId?: string;
  gapTitle?: string;
  contributionType: GapType;
  committedLabel: string;
  committedAmountUsd: number;
  committedHours: number;
  committedQuantity: number;
  unit: string;
  expectedDeliveryDate: string;
  deliveredAmountUsd: number;
  deliveredHours: number;
  deliveredQuantity: number;
  actualCompletionDate: string | null;
  delayReason: string;
  externalDelayExempt: boolean;
  verifiedAmountUsd: number;
  verifiedHours: number;
  verifiedQuantity: number;
  beneficiariesSupportedVerified?: number;
  beneficiaryEvidenceNote?: string;
  status: VerificationStatus;
  evidence: VerificationEvidence[];
  rejectionReason: string;
  disputeReason: string;
  reviewNote: string;
  requestedAdditionalEvidence: boolean;
  verifiedByUserId: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  locked: boolean;
  auditLog: VerificationAuditEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PartnerReliabilityReport {
  partnerId: string;
  partnerName: string;
  organization: string;
  role: StakeholderRole;
  hasSufficientHistory: boolean;
  reliabilityScore: number | null;
  statusLabel: 'Verified Reliable' | 'Developing' | 'Needs Attention' | 'Insufficient history';
  formulaSummary: string;
  metrics: {
    totalCommittedRecords: number;
    verifiedCount: number;
    partiallyVerifiedCount: number;
    rejectedCount: number;
    disputedCount: number;
    exemptExternalDelayCount: number;
    inFlightCount: number;
    verifiedCompletionRate: number | null;
    onTimeDeliveryRate: number | null;
    fulfilmentAccuracyPct: number | null;
    previousVerifiedContributionsCount: number;
  };
  notes: string[];
}

export interface SdgImpactDistribution {
  sdgId: number;
  shortName: string;
  color: string;
  projectsCount: number;
  promisedUsd: number;
  committedUsd: number;
  deliveredUsd: number;
  verifiedUsd: number;
  openGapUsd: number;
}

export interface ImpactDashboardSummary {
  totalProjectsSupported: number;
  activeCollaborations: number;
  totalPromisedUsd: number;
  totalCommittedFundingUsd: number;
  totalVerifiedFundingUsd: number;
  totalCommittedResourceUsd: number;
  totalDeliveredResourceUsd: number;
  totalVerifiedResourceUsd: number;
  equipmentDeliveredQty: number;
  equipmentVerifiedQty: number;
  equipmentDeliveredUsd: number;
  equipmentVerifiedUsd: number;
  expertHoursCommitted: number;
  expertHoursDelivered: number;
  expertHoursVerified: number;
  logisticsCommittedCount: number;
  logisticsCompletedCount: number;
  logisticsVerifiedCount: number;
  logisticsVerifiedUsd: number;
  projectFulfilmentRatePct: number;
  committedCoverageRatePct: number;
  beneficiariesTargetTotal: number;
  beneficiariesSelfReportedTotal: number;
  beneficiariesVerifiedTotal: number | null;
  hasVerifiedBeneficiaryData: boolean;
  verificationCounts: Record<VerificationStatus, number>;
  sdgDistribution: SdgImpactDistribution[];
  recentAuditTrail: (VerificationAuditEntry & {
    verificationId: string;
    verificationCode: string;
    projectTitle: string;
    partnerName: string;
  })[];
}

export interface ProjectImpactReport {
  projectId: string;
  projectCode: string;
  projectTitle: string;
  ngoName: string;
  region: string;
  country: string;
  sdgGoals: number[];
  generatedAt: string;
  totals: {
    budgetUsd: number;
    gapsEstimatedUsd: number;
    committedUsd: number;
    deliveredUsd: number;
    verifiedUsd: number;
    remainingShortageUsd: number;
    fulfilmentPct: number;
  };
  originalGaps: {
    gapId: string;
    title: string;
    type: GapType;
    severity: GapSeverity;
    status: GapStatus;
    estimatedUsd: number;
    committedUsd: number;
    deliveredUsd: number;
    verifiedUsd: number;
    remainingShortageUsd: number;
  }[];
  participatingOrganizations: {
    partnerId: string;
    name: string;
    organization: string;
    role: StakeholderRole;
    contributionType: GapType;
    committedLabel: string;
    verifiedAmountUsd: number;
    verifiedHours: number;
    verifiedQuantity: number;
    unit: string;
    verificationStatus: VerificationStatus;
  }[];
  completedMilestones: {
    source: 'project' | 'collaboration';
    title: string;
    assignedTo: string;
    dueDate: string;
    status: string;
    hasEvidence: boolean;
  }[];
  beneficiaryOutcomes: {
    target: number;
    reportedReached: number;
    verifiedReached: number | null;
    hasVerifiedEvidence: boolean;
    evidenceNotes: {
      verificationCode: string;
      partnerName: string;
      count: number;
      note: string;
      verifiedAt: string | null;
    }[];
  };
  sdgAlignment: {
    sdgId: number;
    shortName: string;
    color: string;
    description: string;
  }[];
}

export interface AppState {
  projects: Project[];
  partners: Partner[];
  matches: MatchRecord[];
  allocations: CommittedAllocationBatch[];
  activity: ActivityEvent[];
  monthlySeries: ProgressSnapshotPoint[];
  lastBrief: ImpactBrief | null;
  transactions: TradeTransaction[];
  tradeLimits: TradeLimits;
  resourceCategories: ResourceCategory[];
  resourceListings: ResourceListing[];
  resourceAvailability: ResourceAvailability[];
  resourceRequests: ResourceRequest[];
  collaborations: Collaboration[];
  verifications: ContributionVerification[];
}

export interface PersistedState extends AppState {
  authAccounts: AuthAccountRecord[];
  authSessions: AuthSessionRecord[];
  adminConfig: AdminAuthConfig;
}

export type NavSection =
  | 'overview'
  | 'projects'
  | 'matching'
  | 'allocation'
  | 'directory'
  | 'marketplace'
  | 'collaborations'
  | 'impact'
  | 'docs';

export type PerspectiveRole = 'all' | StakeholderRole;

