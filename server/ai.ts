import { GoogleGenAI } from '@google/genai';
import type {
  AllocationPlan,
  AppState,
  GapType,
  ImpactBrief,
  MatchRecommendation,
  MatchWeights,
  Partner,
  Project,
  ResourceAvailability,
  ResourceGap,
  ResourceListing,
} from '../src/types';

const MODEL_NAME = 'gemini-helium';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.'
    );
    (err as Error & { status?: number }).status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function runWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('overloaded');
      if (!isTransient || attempt === maxRetries) {
        break;
      }
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

function parseJsonSafe<T>(raw: string | undefined, fallbackMsg: string): T {
  const text = (raw || '').trim();
  if (!text) {
    throw new Error(fallbackMsg);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    const match = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (match) {
      return JSON.parse(match[0]) as T;
    }
    throw new Error(fallbackMsg);
  }
}

export interface IdentifiedGapDraft {
  title: string;
  type: GapType;
  severity: 'critical' | 'high' | 'medium';
  estimatedValueUsd: number;
  quantityLabel: string;
  requiredSkills: string[];
  sdgTarget: string;
  rationale: string;
}

export async function identifyProjectGaps(project: Project): Promise<{
  diagnosisSummary: string;
  gaps: IdentifiedGapDraft[];
}> {
  const ai = getAiClient();
  const prompt = JSON.stringify({
    title: project.title,
    ngoName: project.ngoName,
    region: project.region,
    country: project.country,
    summary: project.summary,
    sdgGoals: project.sdgGoals,
    budgetUsd: project.budgetUsd,
    fundedUsd: project.fundedUsd,
    progressPct: project.progressPct,
    beneficiariesTarget: project.beneficiariesTarget,
    timeline: `${project.timelineStart} to ${project.timelineEnd}`,
    existingResources: project.existingResources,
    currentGaps: project.gaps.map((g) => ({
      title: g.title,
      type: g.type,
      status: g.status,
      estimatedValueUsd: g.estimatedValueUsd,
    })),
  });

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are the Fieldbridge Gap Identification Engine for UN SDG humanitarian projects. Analyze the project details, budget shortfall, timeline, existing resources, and already-logged gaps. Identify 3 distinct, non-duplicate, actionable resource gaps spanning funding, equipment, expertise, or logistics that would block or slow SDG impact. Use realistic USD estimates proportional to the remaining unfunded budget. Keep rationales sharp and concrete (1–2 sentences).',
      input: `Analyze this ongoing SDG project and return missing resource gaps:\n${prompt}`,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            diagnosisSummary: { type: 'string' },
            gaps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  type: { type: 'string', enum: ['funding', 'equipment', 'expertise', 'logistics'] },
                  severity: { type: 'string', enum: ['critical', 'high', 'medium'] },
                  estimatedValueUsd: { type: 'integer' },
                  quantityLabel: { type: 'string' },
                  requiredSkills: { type: 'array', items: { type: 'string' } },
                  sdgTarget: { type: 'string' },
                  rationale: { type: 'string' },
                },
                required: [
                  'title',
                  'type',
                  'severity',
                  'estimatedValueUsd',
                  'quantityLabel',
                  'requiredSkills',
                  'sdgTarget',
                  'rationale',
                ],
              },
            },
          },
          required: ['diagnosisSummary', 'gaps'],
        },
      },
    })
  );

  return parseJsonSafe<{ diagnosisSummary: string; gaps: IdentifiedGapDraft[] }>(
    interaction.output_text,
    'The gap analysis engine returned an empty or malformed response.'
  );
}

export async function runSmartMatching(
  project: Project,
  gap: ResourceGap | null,
  partners: Partner[],
  weights: MatchWeights,
  listings: ResourceListing[] = [],
  availabilities: ResourceAvailability[] = []
): Promise<{
  algorithmSummary: string;
  recommendations: MatchRecommendation[];
}> {
  const ai = getAiClient();

  const totalW = weights.skills + weights.location + weights.trackRecord + weights.capacity || 100;
  const normalizedWeights = {
    skills: Number((weights.skills / totalW).toFixed(2)),
    location: Number((weights.location / totalW).toFixed(2)),
    trackRecord: Number((weights.trackRecord / totalW).toFixed(2)),
    capacity: Number((weights.capacity / totalW).toFixed(2)),
  };

  const payload = {
    project: {
      id: project.id,
      title: project.title,
      ngoName: project.ngoName,
      region: project.region,
      country: project.country,
      sdgGoals: project.sdgGoals,
      budgetUsd: project.budgetUsd,
      fundedUsd: project.fundedUsd,
      summary: project.summary,
    },
    targetGap: gap
      ? {
          id: gap.id,
          title: gap.title,
          type: gap.type,
          severity: gap.severity,
          estimatedValueUsd: gap.estimatedValueUsd - gap.fulfilledValueUsd,
          quantityLabel: gap.quantityLabel,
          requiredSkills: gap.requiredSkills,
          sdgTarget: gap.sdgTarget,
          rationale: gap.rationale,
        }
      : project.gaps
          .filter((g) => g.status !== 'fulfilled')
          .map((g) => ({
            id: g.id,
            title: g.title,
            type: g.type,
            severity: g.severity,
            remainingUsd: g.estimatedValueUsd - g.fulfilledValueUsd,
            requiredSkills: g.requiredSkills,
          })),
    matchingWeights: normalizedWeights,
    candidatePartners: partners.map((p) => {
      const partnerOffers = listings
        .filter((l) => l.partnerId === p.id && l.status === 'active')
        .map((l) => {
          const av = availabilities.find((a) => a.listingId === l.id);
          return {
            listingId: l.id,
            title: l.title,
            category: l.categoryId,
            region: l.region,
            sdgGoals: l.sdgGoals,
            remainingCapacity: av?.remainingCapacity ?? 0,
            unit: av?.unit ?? '',
            availabilityStatus: av?.status ?? 'unavailable',
          };
        })
        .filter((o) => o.availabilityStatus !== 'unavailable');
      return {
        id: p.id,
        name: p.name,
        organization: p.organization,
        role: p.role,
        region: p.region,
        country: p.country,
        skills: p.skills,
        sdgFocus: p.sdgFocus,
        availableUsd: p.availableUsd,
        availableHours: p.availableHours,
        availability: p.availability,
        reliabilityPct: p.reliabilityPct,
        completedCollaborations: p.completedCollaborations,
        equipmentInventory: p.equipmentInventory ?? [],
        activeMarketplaceListings: partnerOffers,
        pastContributions: p.pastContributions,
      };
    }),
  };

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are the Fieldbridge Smart Matching Engine. Score and rank the TOP 4 most suitable candidate partners (donors, resource providers, or technical experts) for the specified SDG project or resource gap using the exact supplied matchingWeights (skills, location, trackRecord, capacity). For every partner, compute realistic integer scores 0–100 for skillsScore, locationScore, trackRecordScore, and capacityScore, and ensure compositeScore equals the weighted sum rounded to the nearest integer. Reference exact partner IDs, exact gap IDs, and concrete evidence from the partner\'s real pastContributions, inventory, and region. Also include a short practical outreachDraft (2 sentences) ready to send to the partner. Never invent partner IDs not in candidatePartners.',
      input: `Evaluate and rank the best matches for this project/gap:\n${JSON.stringify(payload)}`,
      generation_config: { thinking_level: 'medium' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            algorithmSummary: { type: 'string' },
            recommendations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  partnerId: { type: 'string' },
                  partnerName: { type: 'string' },
                  partnerRole: { type: 'string', enum: ['ngo', 'donor', 'provider', 'expert'] },
                  organization: { type: 'string' },
                  region: { type: 'string' },
                  targetGapId: { type: 'string' },
                  targetGapTitle: { type: 'string' },
                  compositeScore: { type: 'integer' },
                  skillsScore: { type: 'integer' },
                  locationScore: { type: 'integer' },
                  trackRecordScore: { type: 'integer' },
                  capacityScore: { type: 'integer' },
                  proposedSupport: { type: 'string' },
                  estimatedCoverageUsd: { type: 'integer' },
                  rationale: { type: 'string' },
                  pastEvidence: { type: 'string' },
                  riskFlag: { type: 'string' },
                  outreachDraft: { type: 'string' },
                },
                required: [
                  'partnerId',
                  'partnerName',
                  'partnerRole',
                  'organization',
                  'region',
                  'targetGapTitle',
                  'compositeScore',
                  'skillsScore',
                  'locationScore',
                  'trackRecordScore',
                  'capacityScore',
                  'proposedSupport',
                  'estimatedCoverageUsd',
                  'rationale',
                  'pastEvidence',
                  'riskFlag',
                  'outreachDraft',
                ],
              },
            },
          },
          required: ['algorithmSummary', 'recommendations'],
        },
      },
    })
  );

  const parsed = parseJsonSafe<{
    algorithmSummary: string;
    recommendations: MatchRecommendation[];
  }>(
    interaction.output_text,
    'The smart matching engine returned an empty or malformed response.'
  );

  const validPartnerIds = new Set(partners.map((p) => p.id));
  parsed.recommendations = parsed.recommendations
    .filter((r) => validPartnerIds.has(r.partnerId))
    .map((r) => {
      const recomputed = Math.round(
        r.skillsScore * normalizedWeights.skills +
          r.locationScore * normalizedWeights.location +
          r.trackRecordScore * normalizedWeights.trackRecord +
          r.capacityScore * normalizedWeights.capacity
      );
      return {
        ...r,
        compositeScore: Math.max(0, Math.min(100, recomputed)),
      };
    })
    .sort((a, b) => b.compositeScore - a.compositeScore);

  return parsed;
}

export async function generateAutoAllocationPlan(
  projects: Project[],
  partners: Partner[],
  focusSdg: number | null
): Promise<AllocationPlan> {
  const ai = getAiClient();

  const openGaps = projects.flatMap((proj) =>
    proj.gaps
      .filter((g) => g.status !== 'fulfilled' && g.estimatedValueUsd > g.fulfilledValueUsd)
      .filter((g) => (focusSdg ? proj.sdgGoals.includes(focusSdg) : true))
      .map((g) => ({
        projectId: proj.id,
        projectTitle: proj.title,
        region: proj.region,
        sdgGoals: proj.sdgGoals,
        beneficiariesRemaining: Math.max(0, proj.beneficiariesTarget - proj.beneficiariesReached),
        gapId: g.id,
        gapTitle: g.title,
        gapType: g.type,
        gapSeverity: g.severity,
        remainingUsd: g.estimatedValueUsd - g.fulfilledValueUsd,
        requiredSkills: g.requiredSkills,
      }))
  );

  const availablePartners = partners
    .filter((p) => p.availableUsd > 0 || p.availableHours > 0)
    .map((p) => ({
      partnerId: p.id,
      partnerName: p.name,
      partnerRole: p.role,
      region: p.region,
      skills: p.skills,
      sdgFocus: p.sdgFocus,
      availableUsd: p.availableUsd,
      availableHours: p.availableHours,
      reliabilityPct: p.reliabilityPct,
      equipmentInventory: p.equipmentInventory ?? [],
    }));

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are the Fieldbridge Automated Resource Allocation Optimizer. Given open SDG project resource gaps and available partner capital/equipment/expert-hour pools, produce an optimal, constraint-respecting allocation plan (up to 6 transfers). STRICT CONSTRAINTS: (1) Only use exact projectId, gapId, and partnerId values provided. (2) For each partner, total allocatedUsd across all items must NOT exceed their availableUsd, and total allocatedHours must NOT exceed their availableHours. (3) Match donor/provider/expert roles to appropriate gap types (donors -> funding, providers -> equipment/logistics, experts -> expertise). (4) Prioritize critical severity gaps, SDG focus alignment, regional proximity, and high beneficiary impact per unit. (5) For expertise items, allocatedHours > 0 and allocatedUsd should reflect estimated value within expert availability (usually 0 for pro-bono cash pool tracking). Explain fairness and list any remaining bottlenecks.',
      input: JSON.stringify({ focusSdg, openGaps, availablePartners }),
      generation_config: { thinking_level: 'medium' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            strategySummary: { type: 'string' },
            fairnessNotes: { type: 'string' },
            estimatedAdditionalBeneficiaries: { type: 'integer' },
            remainingBottlenecks: { type: 'array', items: { type: 'string' } },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  projectId: { type: 'string' },
                  projectTitle: { type: 'string' },
                  gapId: { type: 'string' },
                  gapTitle: { type: 'string' },
                  gapType: { type: 'string', enum: ['funding', 'equipment', 'expertise', 'logistics'] },
                  gapSeverity: { type: 'string', enum: ['critical', 'high', 'medium'] },
                  partnerId: { type: 'string' },
                  partnerName: { type: 'string' },
                  partnerRole: { type: 'string', enum: ['ngo', 'donor', 'provider', 'expert'] },
                  allocationType: { type: 'string', enum: ['funding', 'equipment', 'expertise', 'logistics'] },
                  allocatedUsd: { type: 'integer' },
                  allocatedHours: { type: 'integer' },
                  resourceSummary: { type: 'string' },
                  sdgGoals: { type: 'array', items: { type: 'integer' } },
                  impactEfficiencyScore: { type: 'integer' },
                  rationale: { type: 'string' },
                },
                required: [
                  'projectId',
                  'projectTitle',
                  'gapId',
                  'gapTitle',
                  'gapType',
                  'gapSeverity',
                  'partnerId',
                  'partnerName',
                  'partnerRole',
                  'allocationType',
                  'allocatedUsd',
                  'allocatedHours',
                  'resourceSummary',
                  'sdgGoals',
                  'impactEfficiencyScore',
                  'rationale',
                ],
              },
            },
          },
          required: [
            'strategySummary',
            'fairnessNotes',
            'estimatedAdditionalBeneficiaries',
            'remainingBottlenecks',
            'items',
          ],
        },
      },
    })
  );

  const raw = parseJsonSafe<Omit<AllocationPlan, 'id' | 'generatedAt' | 'focusSdg' | 'totalAllocatedUsd' | 'totalAllocatedHours' | 'gapsAddressedCount'>>(
    interaction.output_text,
    'The resource allocation optimizer returned an empty or malformed response.'
  );

  const partnerMap = new Map(partners.map((p) => [p.id, p]));
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const usdUsed = new Map<string, number>();
  const hrsUsed = new Map<string, number>();

  const sanitizedItems = raw.items
    .filter((item) => partnerMap.has(item.partnerId) && projectMap.has(item.projectId))
    .map((item, idx) => {
      const partner = partnerMap.get(item.partnerId)!;
      const proj = projectMap.get(item.projectId)!;
      const gap = proj.gaps.find((g) => g.id === item.gapId);

      const usedU = usdUsed.get(partner.id) || 0;
      const maxU = Math.max(0, partner.availableUsd - usedU);
      const safeUsd = partner.role === 'expert' ? 0 : Math.min(Math.max(0, item.allocatedUsd), maxU, gap ? gap.estimatedValueUsd - gap.fulfilledValueUsd : maxU);
      usdUsed.set(partner.id, usedU + safeUsd);

      const usedH = hrsUsed.get(partner.id) || 0;
      const maxH = Math.max(0, partner.availableHours - usedH);
      const safeHrs = Math.min(Math.max(0, item.allocatedHours), maxH);
      hrsUsed.set(partner.id, usedH + safeHrs);

      return {
        ...item,
        id: `prop-${Date.now()}-${idx}`,
        projectTitle: proj.title,
        gapTitle: gap?.title || item.gapTitle,
        gapType: gap?.type || item.gapType,
        gapSeverity: gap?.severity || item.gapSeverity,
        partnerName: partner.name,
        partnerRole: partner.role,
        allocatedUsd: safeUsd,
        allocatedHours: safeHrs,
        sdgGoals: proj.sdgGoals,
      };
    })
    .filter((item) => item.allocatedUsd > 0 || item.allocatedHours > 0);

  return {
    id: `plan-${Date.now()}`,
    generatedAt: new Date().toISOString(),
    strategySummary: raw.strategySummary,
    focusSdg,
    totalAllocatedUsd: sanitizedItems.reduce((s, i) => s + i.allocatedUsd, 0),
    totalAllocatedHours: sanitizedItems.reduce((s, i) => s + i.allocatedHours, 0),
    gapsAddressedCount: new Set(sanitizedItems.map((i) => i.gapId)).size,
    estimatedAdditionalBeneficiaries: raw.estimatedAdditionalBeneficiaries,
    fairnessNotes: raw.fairnessNotes,
    remainingBottlenecks: raw.remainingBottlenecks,
    items: sanitizedItems,
  };
}

export async function generateImpactBrief(state: AppState): Promise<ImpactBrief> {
  const ai = getAiClient();

  const totalBudget = state.projects.reduce((s, p) => s + p.budgetUsd, 0);
  const totalFunded = state.projects.reduce((s, p) => s + p.fundedUsd, 0);
  const verifications = state.verifications || [];

  const totalCommittedUsd = verifications.reduce((s, v) => s + v.committedAmountUsd, 0);
  const totalDeliveredUsd = verifications.reduce((s, v) => s + v.deliveredAmountUsd, 0);
  const totalVerifiedUsd = verifications.reduce((s, v) => s + v.verifiedAmountUsd, 0);
  const verifiedFundingUsd = verifications
    .filter((v) => v.contributionType === 'funding')
    .reduce((s, v) => s + v.verifiedAmountUsd, 0);
  const committedFundingUsd = verifications
    .filter((v) => v.contributionType === 'funding')
    .reduce((s, v) => s + v.committedAmountUsd, 0);
  const verifiedExpertHours = verifications
    .filter((v) => v.contributionType === 'expertise')
    .reduce((s, v) => s + v.verifiedHours, 0);

  const verifiedBenRecords = verifications.filter(
    (v) =>
      (v.status === 'verified' || v.status === 'partially_verified') &&
      typeof v.beneficiariesSupportedVerified === 'number' &&
      v.beneficiariesSupportedVerified > 0 &&
      v.evidence.length > 0
  );
  const verifiedBeneficiaries =
    verifiedBenRecords.length > 0
      ? verifiedBenRecords.reduce((s, v) => s + (v.beneficiariesSupportedVerified || 0), 0)
      : null;

  const openGaps = state.projects.flatMap((p) =>
    p.gaps.filter((g) => g.status !== 'fulfilled').map((g) => ({
      project: p.title,
      region: p.region,
      sdgs: p.sdgGoals,
      type: g.type,
      severity: g.severity,
      remainingUsd: Math.max(0, g.estimatedValueUsd - g.fulfilledValueUsd),
    }))
  );

  const summaryInput = {
    totalProjects: state.projects.length,
    atRiskCount: state.projects.filter((p) => p.status === 'at_risk').length,
    totalBudgetUsd: totalBudget,
    totalFundedUsd: totalFunded,
    fundingCoveragePct: totalBudget > 0 ? Math.round((totalFunded / totalBudget) * 100) : 0,
    plannedBeneficiariesTarget: state.projects.reduce((s, p) => s + p.beneficiariesTarget, 0),
    selfReportedBeneficiariesReached: state.projects.reduce((s, p) => s + p.beneficiariesReached, 0),
    independentlyVerifiedBeneficiaries: verifiedBeneficiaries,
    verificationSummary: {
      totalRecords: verifications.length,
      verifiedCount: verifications.filter((v) => v.status === 'verified').length,
      partiallyVerifiedCount: verifications.filter((v) => v.status === 'partially_verified').length,
      underReviewOrSubmittedCount: verifications.filter((v) => v.status === 'submitted' || v.status === 'under_review').length,
      notSubmittedCount: verifications.filter((v) => v.status === 'not_submitted').length,
      rejectedOrDisputedCount: verifications.filter((v) => v.status === 'rejected' || v.status === 'disputed').length,
      committedUsd: totalCommittedUsd,
      deliveredUsd: totalDeliveredUsd,
      verifiedUsd: totalVerifiedUsd,
      committedFundingUsd,
      verifiedFundingUsd,
      verifiedExpertHours,
      verifiedItems: verifications
        .filter((v) => v.status === 'verified' || v.status === 'partially_verified')
        .map((v) => ({
          code: v.code,
          project: v.projectTitle,
          partner: v.partnerName,
          type: v.contributionType,
          status: v.status,
          verifiedUsd: v.verifiedAmountUsd,
          verifiedHours: v.verifiedHours,
          verifiedQty: v.verifiedQuantity,
          unit: v.unit,
          verifiedBeneficiaries: v.beneficiariesSupportedVerified || null,
        })),
      committedAwaitingVerification: verifications
        .filter((v) => v.status === 'not_submitted' || v.status === 'submitted' || v.status === 'under_review')
        .map((v) => ({
          code: v.code,
          project: v.projectTitle,
          partner: v.partnerName,
          type: v.contributionType,
          status: v.status,
          committedUsd: v.committedAmountUsd,
        })),
    },
    completedProjectMilestones: state.projects.flatMap((p) =>
      p.milestones.filter((m) => m.completed).map((m) => `${p.code}: ${m.title}`)
    ).slice(0, 8),
    openGaps,
  };

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      system_instruction:
        'You are an executive SDG operations and verification analyst writing a factual, evidence-grounded briefing. STRICT RULES: (1) NEVER invent beneficiaries, outcomes, dollar amounts, or impact statistics. Use ONLY the exact numbers in the JSON input. (2) Clearly distinguish plannedOutcomes (targets and open gaps), committedContributions (approved/committed resources awaiting verification), completedActivities (milestones marked complete or delivered awaiting review), and verifiedOutcomes (ONLY records with status verified or partially_verified and attached evidence). (3) If independentlyVerifiedBeneficiaries is null, state explicitly that verified beneficiary counts are not yet available—do NOT present self-reported or target beneficiaries as verified.',
      input: `Produce an evidence-grounded executive impact brief from this live network & verification snapshot:\n${JSON.stringify(summaryInput)}`,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            summary: { type: 'string' },
            bottleneckSdgs: { type: 'array', items: { type: 'string' } },
            strengths: { type: 'array', items: { type: 'string' } },
            plannedOutcomes: { type: 'array', items: { type: 'string' } },
            committedContributions: { type: 'array', items: { type: 'string' } },
            completedActivities: { type: 'array', items: { type: 'string' } },
            verifiedOutcomes: { type: 'array', items: { type: 'string' } },
            verificationDataNotice: { type: 'string' },
            recommendedActions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  priority: { type: 'string', enum: ['high', 'medium'] },
                  action: { type: 'string' },
                  expectedImpact: { type: 'string' },
                },
                required: ['priority', 'action', 'expectedImpact'],
              },
            },
          },
          required: [
            'headline',
            'summary',
            'bottleneckSdgs',
            'strengths',
            'plannedOutcomes',
            'committedContributions',
            'completedActivities',
            'verifiedOutcomes',
            'verificationDataNotice',
            'recommendedActions',
          ],
        },
      },
    })
  );

  const parsed = parseJsonSafe<Omit<ImpactBrief, 'generatedAt'>>(
    interaction.output_text,
    'The executive brief generator returned an empty or malformed response.'
  );

  return {
    generatedAt: new Date().toISOString(),
    ...parsed,
  };
}
