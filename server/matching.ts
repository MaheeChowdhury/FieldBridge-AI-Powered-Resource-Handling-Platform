import type {
  CoalitionAllocation,
  Collaboration,
  CompatibleMarketplaceResource,
  ExcludedCandidate,
  GapMatchPlan,
  GapSeverity,
  GapType,
  MatchRecommendation,
  MatchWeights,
  MultiPartnerMatchResult,
  Partner,
  PartnerCombination,
  Project,
  ResourceAvailability,
  ResourceGap,
  ResourceListing,
  ResourceRequest,
} from '../src/types';

export interface CustomRequirementInput {
  title?: string;
  type: GapType;
  requiredQuantity?: number;
  unit?: string;
  requiredUsd?: number;
  requiredSkills?: string[];
  deadlineDate?: string;
}

export interface MultiPartnerMatchOptions {
  weights: MatchWeights;
  excludedPartnerIds?: string[];
  maxPartnersPerGap?: number;
  customRequirement?: CustomRequirementInput | null;
}

interface ParsedRequirement {
  requiredUsd: number;
  requiredQty: number;
  unit: string;
  domainTokens: string[];
  deadlineDate: string;
}

interface LivePartnerPool {
  remainingUsd: Map<string, number>;
  remainingHours: Map<string, number>;
  remainingListingQty: Map<string, number>;
  concurrentCommitmentsByPartner: Map<string, number>;
  committedGapsByPartner: Map<string, Set<string>>;
}

interface EvaluatedCandidate {
  partner: Partner;
  matchingListing: ResourceListing | null;
  matchingListingAvailability: ResourceAvailability | null;
  skillsScore: number;
  locationScore: number;
  trackRecordScore: number;
  capacityScore: number;
  compositeScore: number;
  deliveryComplexityScore: number;
  maxDeliverableUsd: number;
  maxDeliverableHours: number;
  maxDeliverableQty: number;
  unit: string;
  reasons: string[];
  limitations: string[];
  pastEvidence: string;
  concurrentCommitmentsCount: number;
  alreadyCommittedToSameGap: boolean;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'that',
  'this',
  'have',
  'been',
  'site',
  'sites',
  'pool',
  'fund',
  'grant',
  'kits',
  'unit',
  'units',
  'runs',
  'open',
  'gap',
  'project',
  'support',
  'capital',
  'working',
  'phase',
  'pack',
  'modular',
  'last',
  'mile',
  'expansion',
  'review',
  'audit',
  'specialist',
  'hours',
  'hour',
  'hrs',
  'usd',
]);

const KNOWN_REGIONS = [
  'east africa',
  'west africa',
  'south asia',
  'southeast asia',
  'latin america',
  'mena',
  'middle east',
  'north africa',
  'sub-saharan',
  'global',
];

const SEVERITY_ORDER: Record<GapSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
};

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, ' ')
    .split(/[\s/-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

function tokenSimilarity(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    if (a.startsWith(b.slice(0, 4)) && b.startsWith(a.slice(0, 4))) {
      // Avoid overly loose 4-char prefix matches for common prefixes
      if (Math.min(a.length, b.length) <= 6) {
        return a.includes(b) || b.includes(a);
      }
      return true;
    }
    return a.includes(b) || b.includes(a);
  }
  return false;
}

function countTokenOverlaps(sourceTokens: string[], targetTokens: string[]): string[] {
  const uniqueSource = Array.from(new Set(sourceTokens));
  const matches: string[] = [];
  for (const s of uniqueSource) {
    if (targetTokens.some((t) => tokenSimilarity(s, t))) {
      matches.push(s);
    }
  }
  return matches;
}

export function normalizeWeights(weights: MatchWeights): MatchWeights {
  const s = Math.max(0, Number(weights?.skills ?? 35) || 0);
  const l = Math.max(0, Number(weights?.location ?? 25) || 0);
  const t = Math.max(0, Number(weights?.trackRecord ?? 25) || 0);
  const c = Math.max(0, Number(weights?.capacity ?? 15) || 0);
  const total = s + l + t + c;
  if (total <= 0) {
    return { skills: 0.35, location: 0.25, trackRecord: 0.25, capacity: 0.15 };
  }
  return {
    skills: s / total,
    location: l / total,
    trackRecord: t / total,
    capacity: c / total,
  };
}

function formatNormalizedWeightsPct(w: MatchWeights): MatchWeights {
  return {
    skills: Math.round(w.skills * 100),
    location: Math.round(w.location * 100),
    trackRecord: Math.round(w.trackRecord * 100),
    capacity: Math.round(w.capacity * 100),
  };
}

function buildLiveCapacityPool(
  partners: Partner[],
  availabilities: ResourceAvailability[],
  collaborations: Collaboration[],
  resourceRequests: ResourceRequest[]
): LivePartnerPool {
  const remainingUsd = new Map<string, number>();
  const remainingHours = new Map<string, number>();
  const remainingListingQty = new Map<string, number>();
  const concurrentCommitmentsByPartner = new Map<string, number>();
  const committedGapsByPartner = new Map<string, Set<string>>();

  for (const p of partners) {
    remainingUsd.set(p.id, Math.max(0, Math.round(p.availableUsd || 0)));
    remainingHours.set(p.id, Math.max(0, Math.round(p.availableHours || 0)));
    concurrentCommitmentsByPartner.set(p.id, 0);
    committedGapsByPartner.set(p.id, new Set<string>());
  }

  for (const av of availabilities) {
    remainingListingQty.set(av.listingId, Math.max(0, Number(av.remainingCapacity) || 0));
  }

  for (const collab of collaborations) {
    for (const ct of collab.contributions) {
      if (['approved', 'committed', 'in_progress', 'partially_fulfilled'].includes(ct.status)) {
        concurrentCommitmentsByPartner.set(
          ct.partnerId,
          (concurrentCommitmentsByPartner.get(ct.partnerId) || 0) + 1
        );
        if (ct.gapId) {
          const set = committedGapsByPartner.get(ct.partnerId) || new Set<string>();
          set.add(ct.gapId);
          committedGapsByPartner.set(ct.partnerId, set);
        }
      }
    }
  }

  for (const req of resourceRequests) {
    if (req.status === 'approved') {
      concurrentCommitmentsByPartner.set(
        req.providerPartnerId,
        (concurrentCommitmentsByPartner.get(req.providerPartnerId) || 0) + 1
      );
      if (req.gapId) {
        const set = committedGapsByPartner.get(req.providerPartnerId) || new Set<string>();
        set.add(req.gapId);
        committedGapsByPartner.set(req.providerPartnerId, set);
      }
    }
  }

  return {
    remainingUsd,
    remainingHours,
    remainingListingQty,
    concurrentCommitmentsByPartner,
    committedGapsByPartner,
  };
}

function parseGapRequirement(project: Project, gap: ResourceGap): ParsedRequirement {
  const remainingUsd = Math.max(0, Math.round(gap.estimatedValueUsd - gap.fulfilledValueUsd));
  const label = (gap.quantityLabel || '').trim();
  const domainTokens = Array.from(
    new Set([
      ...gap.requiredSkills.flatMap((s) => tokenize(s)),
      ...tokenize(gap.title),
      ...tokenize(gap.quantityLabel),
    ])
  );

  if (gap.type === 'funding') {
    return {
      requiredUsd: remainingUsd,
      requiredQty: remainingUsd,
      unit: 'USD',
      domainTokens,
      deadlineDate: project.timelineEnd,
    };
  }

  if (gap.type === 'expertise') {
    const hrsMatch = label.match(/(\d+(?:\.\d+)?)\s*(?:specialist\s*)?(?:hours?|hrs?)/i);
    const qty = hrsMatch
      ? Math.max(1, Math.round(Number(hrsMatch[1])))
      : Math.max(1, Math.round(remainingUsd / 190));
    return {
      requiredUsd: remainingUsd,
      requiredQty: qty,
      unit: 'hours',
      domainTokens,
      deadlineDate: project.timelineEnd,
    };
  }

  // Equipment or logistics: attempt to extract numeric quantity and unit token
  const numMatch = label.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:[a-z0-9-]+\s+){0,2}([a-zA-Z]+)/);
  if (numMatch && !label.trim().startsWith('$')) {
    const parsedNum = Number(numMatch[1].replace(/,/g, ''));
    const unitCandidate = numMatch[2].toLowerCase();
    const cleanedUnit =
      unitCandidate === 'monsoon-rated' || unitCandidate === 'ruggedized' || unitCandidate === 'ip65'
        ? label.split(/\s+/).pop()?.toLowerCase() || 'units'
        : unitCandidate;
    if (Number.isFinite(parsedNum) && parsedNum > 0) {
      return {
        requiredUsd: remainingUsd,
        requiredQty: parsedNum,
        unit: cleanedUnit,
        domainTokens,
        deadlineDate: project.timelineEnd,
      };
    }
  }

  return {
    requiredUsd: remainingUsd,
    requiredQty: remainingUsd > 0 ? remainingUsd : 1,
    unit: remainingUsd > 0 ? 'USD' : 'units',
    domainTokens,
    deadlineDate: project.timelineEnd,
  };
}

function normalizeUnit(unit: string): string {
  const u = unit.trim().toLowerCase();
  if (u === 'hrs' || u === 'hr' || u === 'hour') return 'hours';
  if (u.endsWith('s') && u.length > 3 && u !== 'hours' && u !== 'tons' && u !== 'runs') {
    return u.slice(0, -1);
  }
  return u;
}

function unitsCompatible(reqUnit: string, listingUnit: string): boolean {
  const a = normalizeUnit(reqUnit);
  const b = normalizeUnit(listingUnit);
  if (!a || !b) return false;
  if (a === b) return true;
  if ((a === 'usd' && b === 'usd') || (a === 'hour' && b === 'hours') || (a === 'hours' && b === 'hour')) {
    return true;
  }
  return a.includes(b) || b.includes(a);
}

function isGeoRestrictionCompatible(restrictionText: string, project: Project): boolean {
  const lower = restrictionText.toLowerCase();
  if (!lower || lower.includes('global') || lower.includes('open') || lower.includes('all region')) {
    return true;
  }
  const pRegion = project.region.toLowerCase();
  const pCountry = project.country.toLowerCase();
  if (lower.includes(pRegion) || lower.includes(pCountry)) {
    return true;
  }
  // If restriction names explicit known regions and none match project, mark incompatible
  const namedRegions = KNOWN_REGIONS.filter((r) => lower.includes(r));
  if (namedRegions.length > 0) {
    return false;
  }
  return true;
}

function computeLocationScore(
  partner: Partner,
  project: Project,
  listing: ResourceListing | null
): { score: number; complexityPenalty: number; reason: string } {
  const pRegion = project.region.toLowerCase();
  const pCountry = project.country.toLowerCase();
  const partnerRegion = partner.region.toLowerCase();
  const partnerCountry = partner.country.toLowerCase();

  const listingRegions = [
    listing?.region?.toLowerCase() || '',
    listing?.country?.toLowerCase() || '',
    ...(listing?.logisticsDetails?.serviceRegions?.map((r) => r.toLowerCase()) || []),
    listing?.expertiseDetails?.geographicCoverage?.toLowerCase() || '',
  ].filter(Boolean);

  if (partnerCountry.includes(pCountry) || listingRegions.some((r) => r.includes(pCountry))) {
    return {
      score: 100,
      complexityPenalty: 5,
      reason: `In-country presence (${project.country}) minimizes delivery lead time.`,
    };
  }
  if (
    partnerRegion === pRegion ||
    listingRegions.some((r) => r.includes(pRegion))
  ) {
    return {
      score: 88,
      complexityPenalty: 14,
      reason: `Active regional operations in ${project.region}.`,
    };
  }
  if (listing?.expertiseDetails?.workMode === 'remote' || listing?.expertiseDetails?.workMode === 'hybrid') {
    return {
      score: 76,
      complexityPenalty: 18,
      reason: `Supports ${listing.expertiseDetails.workMode} technical delivery across regions.`,
    };
  }
  if (partnerRegion === 'global' || listingRegions.some((r) => r.includes('global'))) {
    return {
      score: 72,
      complexityPenalty: 24,
      reason: `Global deployment mandate covers ${project.region}.`,
    };
  }
  return {
    score: 38,
    complexityPenalty: 48,
    reason: `Cross-region mobilization required (${partner.region} → ${project.region}).`,
  };
}

function findBestCompatibleListing(
  partner: Partner,
  project: Project,
  gap: ResourceGap,
  req: ParsedRequirement,
  listings: ResourceListing[],
  pool: LivePartnerPool
): { listing: ResourceListing | null; availability: ResourceAvailability | null; rejectionReasons: string[] } {
  const rejectionReasons: string[] = [];
  const activeForCategory = listings.filter(
    (l) => l.partnerId === partner.id && l.categoryId === gap.type && l.status === 'active'
  );

  let best: { listing: ResourceListing; availability: ResourceAvailability; score: number } | null = null;

  for (const l of activeForCategory) {
    const rem = pool.remainingListingQty.get(l.id) ?? 0;
    if (rem <= 0) {
      rejectionReasons.push(`Listing "${l.title}" has no remaining capacity.`);
      continue;
    }

    // Funding eligibility checks
    if (gap.type === 'funding') {
      const sdgOverlap = l.sdgGoals.some((g) => project.sdgGoals.includes(g));
      if (!sdgOverlap) {
        rejectionReasons.push(`Funding listing "${l.title}" does not target project SDGs (${project.sdgGoals.join(', ')}).`);
        continue;
      }
      if (l.fundingDetails && !isGeoRestrictionCompatible(l.fundingDetails.geographicRestrictions, project)) {
        rejectionReasons.push(`Funding listing "${l.title}" restricts geography (${l.fundingDetails.geographicRestrictions}).`);
        continue;
      }
      if (l.fundingDetails && rem < l.fundingDetails.minContributionUsd && req.requiredUsd < l.fundingDetails.minContributionUsd) {
        rejectionReasons.push(`Remaining gap ($${req.requiredUsd.toLocaleString()}) is below minimum grant ($${l.fundingDetails.minContributionUsd.toLocaleString()}).`);
        continue;
      }
    }

    // Logistics region & delivery window checks
    if (gap.type === 'logistics' && l.logisticsDetails) {
      const supportsRegion =
        l.region.toLowerCase() === 'global' ||
        l.region.toLowerCase() === project.region.toLowerCase() ||
        l.logisticsDetails.serviceRegions.some(
          (r) =>
            r.toLowerCase() === 'global' ||
            r.toLowerCase().includes(project.region.toLowerCase()) ||
            r.toLowerCase().includes(project.country.toLowerCase())
        );
      if (!supportsRegion) {
        rejectionReasons.push(`Logistics listing "${l.title}" does not serve ${project.region}.`);
        continue;
      }
      if (req.deadlineDate && l.logisticsDetails.availableFrom > req.deadlineDate) {
        rejectionReasons.push(`Logistics window starts (${l.logisticsDetails.availableFrom}) after project deadline (${req.deadlineDate}).`);
        continue;
      }
    }

    // Equipment category/keyword & unit compatibility check
    if (gap.type === 'equipment') {
      const genericModifiers = new Set([
        'solar', 'power', 'powered', 'rugged', 'ruggedized', 'portable',
        'modular', 'thermal', 'industrial', 'mobile', 'field', 'remote',
        'clean', 'smart', 'digital', 'offline', 'low', 'high', 'battery',
        'point', 'care', 'system', 'systems', 'equipment', 'hardware', 'device', 'devices',
      ]);
      const listingCoreText = `${l.title} ${l.equipmentDetails?.equipmentName || ''} ${l.equipmentDetails?.unitType || ''}`;
      const listingCoreTokens = tokenize(listingCoreText);
      const listingUnit = l.equipmentDetails?.unitType || '';
      const unitMatches = unitsCompatible(req.unit, listingUnit);
      const specificOverlaps = countTokenOverlaps(req.domainTokens, listingCoreTokens).filter(
        (t) => !genericModifiers.has(t)
      );
      const unitToken = normalizeUnit(req.unit).replace(/s$/, '');
      const genericUnits = new Set(['unit', 'usd', 'lot', 'set', 'pack', 'kwh', 'mw', 'kw', 'ton', 'run']);
      const isSpecificItemUnit = unitToken.length >= 3 && !genericUnits.has(unitToken);
      const listingMentionsUnit =
        unitMatches ||
        listingCoreTokens.some((tok) => tok.replace(/s$/, '') === unitToken);

      if (isSpecificItemUnit && !listingMentionsUnit) {
        rejectionReasons.push(
          `Equipment listing "${l.title}" (${listingUnit || 'units'}) does not supply required "${req.unit}".`
        );
        continue;
      }
      if (specificOverlaps.length === 0 && !unitMatches) {
        rejectionReasons.push(
          `Equipment listing "${l.title}" does not match required equipment category.`
        );
        continue;
      }
      const allOverlaps = countTokenOverlaps(req.domainTokens, [
        ...listingCoreTokens,
        ...tokenize(l.description),
      ]);
      if (allOverlaps.length === 0) {
        rejectionReasons.push(`Equipment listing "${l.title}" does not match required equipment category.`);
        continue;
      }
    }

    // Expertise specialization check
    if (gap.type === 'expertise') {
      const listingTokens = [
        ...tokenize(l.title),
        ...tokenize(l.description),
        ...tokenize(l.expertiseDetails?.specialization || ''),
        ...partner.skills.flatMap((s) => tokenize(s)),
      ];
      const overlaps = countTokenOverlaps(req.domainTokens, listingTokens);
      if (overlaps.length === 0) {
        rejectionReasons.push(`Expertise listing "${l.title}" lacks required specialization keywords.`);
        continue;
      }
    }

    const overlapsCount = countTokenOverlaps(
      req.domainTokens,
      tokenize(`${l.title} ${l.description} ${l.equipmentDetails?.equipmentName || ''} ${l.expertiseDetails?.specialization || ''}`)
    ).length;
    const sdgCount = l.sdgGoals.filter((g) => project.sdgGoals.includes(g)).length;
    const score = overlapsCount * 10 + sdgCount * 5 + (l.region.toLowerCase() === project.region.toLowerCase() ? 8 : 0);

    if (!best || score > best.score) {
      best = {
        listing: l,
        availability: {
          id: `live-av-${l.id}`,
          listingId: l.id,
          totalCapacity: rem,
          allocatedCapacity: 0,
          remainingCapacity: rem,
          unit:
            l.categoryId === 'funding'
              ? 'USD'
              : l.categoryId === 'expertise'
              ? 'hours'
              : l.equipmentDetails?.unitType || l.logisticsDetails?.maxShipmentUnit || 'units',
          status: 'available',
          pendingRequestCount: 0,
          updatedAt: new Date().toISOString(),
        },
        score,
      };
    }
  }

  if (best) {
    return { listing: best.listing, availability: best.availability, rejectionReasons };
  }
  return { listing: null, availability: null, rejectionReasons };
}

function evaluateCandidateForGap(
  partner: Partner,
  project: Project,
  gap: ResourceGap,
  req: ParsedRequirement,
  weightsNorm: MatchWeights,
  excludedSet: Set<string>,
  listings: ResourceListing[],
  pool: LivePartnerPool
): { candidate?: EvaluatedCandidate; excluded?: ExcludedCandidate } {
  const reject = (reasons: string[]): { excluded: ExcludedCandidate } => ({
    excluded: {
      partnerId: partner.id,
      partnerName: partner.name,
      partnerRole: partner.role,
      organization: partner.organization,
      region: partner.region,
      gapId: gap.id,
      gapTitle: gap.title,
      reasons,
    },
  });

  if (excludedSet.has(partner.id)) {
    return reject(['Excluded manually by coordinator.']);
  }

  if (partner.availability === 'committed') {
    return reject(['Partner availability is currently marked as fully committed.']);
  }

  const remainingPartnerUsd = pool.remainingUsd.get(partner.id) ?? 0;
  const remainingPartnerHours = pool.remainingHours.get(partner.id) ?? 0;

  const listingCheck = findBestCompatibleListing(partner, project, gap, req, listings, pool);
  const matchingListing = listingCheck.listing;
  const matchingListingAvail = listingCheck.availability;

  // Hard category/role eligibility gates
  const partnerTokens = [
    ...partner.skills.flatMap((s) => tokenize(s)),
    ...(partner.equipmentInventory || []).flatMap((e) => tokenize(e)),
    ...tokenize(partner.summary),
  ];
  const domainMatches = countTokenOverlaps(req.domainTokens, partnerTokens);
  const sdgOverlap = partner.sdgFocus.filter((g) => project.sdgGoals.includes(g));

  if (gap.type === 'funding') {
    if (partner.role !== 'donor' && !matchingListing) {
      return reject([`Incompatible category: ${partner.role} does not provide funding grants.`]);
    }
    if (sdgOverlap.length === 0 && !matchingListing) {
      return reject([`Partner SDG focus (${partner.sdgFocus.join(', ')}) does not cover project SDGs (${project.sdgGoals.join(', ')}).`]);
    }
    if (remainingPartnerUsd <= 0) {
      return reject(['No remaining available funding capacity ($0 USD).']);
    }
    // Check if ALL active funding listings for this partner were rejected for eligibility
    const allFundingListings = listings.filter((l) => l.partnerId === partner.id && l.categoryId === 'funding' && l.status === 'active');
    if (allFundingListings.length > 0 && !matchingListing) {
      return reject(listingCheck.rejectionReasons.length > 0 ? listingCheck.rejectionReasons : ['Active funding listings are ineligible for this project.']);
    }
  } else if (gap.type === 'equipment') {
    if (partner.role !== 'provider' && !matchingListing) {
      return reject([`Incompatible category: ${partner.role} does not supply equipment.`]);
    }
    const allEquipmentListings = listings.filter(
      (l) => l.partnerId === partner.id && l.categoryId === 'equipment' && l.status === 'active'
    );
    if (allEquipmentListings.length > 0 && !matchingListing) {
      return reject(
        listingCheck.rejectionReasons.length > 0
          ? listingCheck.rejectionReasons
          : [`Active equipment listings do not match required category for "${gap.title}".`]
      );
    }
    if (!matchingListing && domainMatches.length === 0) {
      return reject(
        listingCheck.rejectionReasons.length > 0
          ? listingCheck.rejectionReasons
          : [`Equipment inventory/skills do not match required category for "${gap.title}".`]
      );
    }
    if (!matchingListing && remainingPartnerUsd <= 0) {
      return reject(['No remaining equipment capacity or active hardware listing.']);
    }
  } else if (gap.type === 'expertise') {
    if (partner.role !== 'expert' && !matchingListing) {
      return reject([`Incompatible category: ${partner.role} is not a technical expert.`]);
    }
    if (!matchingListing && domainMatches.length === 0) {
      return reject(
        listingCheck.rejectionReasons.length > 0
          ? listingCheck.rejectionReasons
          : [`Partner lacks required specialization for "${gap.title}".`]
      );
    }
    if (remainingPartnerHours <= 0) {
      return reject(['No remaining available specialist hours (0 hrs).']);
    }
  } else if (gap.type === 'logistics') {
    if (partner.role !== 'provider' && !matchingListing) {
      return reject([`Incompatible category: ${partner.role} does not provide logistics/freight.`]);
    }
    const hasLogisticsSkill = partnerTokens.some((t) =>
      ['logistics', 'freight', 'transport', 'shipping', 'supply', 'convoy', 'airlift', 'container'].includes(t)
    );
    if (!matchingListing && !hasLogisticsSkill) {
      return reject([`Provider does not offer freight or logistics services.`]);
    }
    if (!matchingListing && partner.region.toLowerCase() !== project.region.toLowerCase() && partner.region.toLowerCase() !== 'global') {
      return reject(
        listingCheck.rejectionReasons.length > 0
          ? listingCheck.rejectionReasons
          : [`Logistics provider region (${partner.region}) does not cover ${project.region}.`]
      );
    }
    const activeLogListings = listings.filter((l) => l.partnerId === partner.id && l.categoryId === 'logistics' && l.status === 'active');
    if (activeLogListings.length > 0 && !matchingListing) {
      return reject(listingCheck.rejectionReasons.length > 0 ? listingCheck.rejectionReasons : ['Active logistics listings do not cover this corridor/deadline.']);
    }
  }

  // Compute exact real-time deliverable capacity (never invent fictional capacity!)
  let maxDeliverableUsd = 0;
  let maxDeliverableHours = 0;
  let maxDeliverableQty = 0;
  let unit = req.unit;
  const limitations: string[] = [];

  if (gap.type === 'funding') {
    const listingCap = matchingListingAvail ? matchingListingAvail.remainingCapacity : Infinity;
    const maxSingle = matchingListing?.fundingDetails?.maxContributionUsd ?? Infinity;
    maxDeliverableUsd = Math.max(0, Math.floor(Math.min(remainingPartnerUsd, listingCap, maxSingle)));
    maxDeliverableQty = maxDeliverableUsd;
    unit = 'USD';
    if (matchingListing && listingCap < remainingPartnerUsd) {
      limitations.push(`Active grant listing capped at $${listingCap.toLocaleString()} remaining.`);
    }
    if (matchingListing?.fundingDetails?.fundingConditions) {
      limitations.push(`Condition: ${matchingListing.fundingDetails.fundingConditions}`);
    }
  } else if (gap.type === 'expertise') {
    const listingCap = matchingListingAvail ? matchingListingAvail.remainingCapacity : Infinity;
    maxDeliverableHours = Math.max(0, Math.floor(Math.min(remainingPartnerHours, listingCap)));
    maxDeliverableQty = maxDeliverableHours;
    unit = 'hours';
    const hourlyRate = matchingListing?.estimatedUnitValueUsd || 190;
    maxDeliverableUsd = Math.min(req.requiredUsd, Math.round(maxDeliverableHours * hourlyRate));
  } else if (gap.type === 'equipment' || gap.type === 'logistics') {
    if (matchingListing && matchingListingAvail) {
      const remQty = matchingListingAvail.remainingCapacity;
      const unitUsd = matchingListing.estimatedUnitValueUsd || (req.requiredQty > 0 ? req.requiredUsd / req.requiredQty : 0);
      if (unitsCompatible(req.unit, matchingListingAvail.unit)) {
        maxDeliverableQty = remQty;
        unit = req.unit;
        maxDeliverableUsd = unitUsd > 0 ? Math.round(remQty * unitUsd) : remainingPartnerUsd;
      } else {
        // Different unit (e.g., 40 kWh modules vs 240 kWh pack, or tons vs airlift runs) -> cap by USD value
        maxDeliverableUsd = Math.round(remQty * unitUsd);
        maxDeliverableQty = req.requiredUsd > 0
          ? Number(((Math.min(maxDeliverableUsd, req.requiredUsd) / req.requiredUsd) * req.requiredQty).toFixed(1))
          : remQty;
        unit = req.unit;
        limitations.push(`Listing unit is "${matchingListingAvail.unit}" (${remQty} left); mapped by USD equivalent.`);
      }
    } else {
      // No active listing — fall back conservatively to partner's live pool without exceeding availableUsd
      maxDeliverableUsd = Math.max(0, remainingPartnerUsd);
      if (maxDeliverableUsd <= 0) {
        return reject(['No active Marketplace listing or available USD capacity remaining.']);
      }
      maxDeliverableQty = req.requiredUsd > 0
        ? Math.max(0, Number(((Math.min(maxDeliverableUsd, req.requiredUsd) / req.requiredUsd) * req.requiredQty).toFixed(1)))
        : 1;
      unit = req.unit;
      limitations.push('No active Marketplace listing found; capacity estimated from Directory pool.');
    }
  }

  if (maxDeliverableUsd <= 0 && maxDeliverableHours <= 0 && maxDeliverableQty <= 0) {
    return reject(['Insufficient remaining capacity after active reservations.']);
  }

  // Check if partner already has a paused listing for this category (note as limitation)
  const pausedListing = listings.find(
    (l) => l.partnerId === partner.id && l.categoryId === gap.type && l.status === 'paused'
  );
  if (pausedListing && !matchingListing) {
    limitations.push(`Marketplace listing "${pausedListing.title}" is currently paused.`);
  }

  // Compute 4-Dimensional Scores (0–100)
  const skillCoverage = req.domainTokens.length > 0
    ? Math.min(1, domainMatches.length / Math.max(1, Math.min(3, req.domainTokens.length)))
    : 0.6;
  const sdgRatio = project.sdgGoals.length > 0 ? sdgOverlap.length / project.sdgGoals.length : 0.5;
  const listingSkillBonus = matchingListing ? 12 : 0;
  const skillsScore = Math.max(
    15,
    Math.min(100, Math.round(35 + skillCoverage * 40 + sdgRatio * 20 + listingSkillBonus))
  );

  const loc = computeLocationScore(partner, project, matchingListing);
  const locationScore = loc.score;

  const sameRegionPast = partner.pastContributions.some((c) => c.region.toLowerCase() === project.region.toLowerCase());
  const sameTypePast = partner.pastContributions.some((c) => c.type === gap.type);
  const sameSdgPast = partner.pastContributions.some((c) => project.sdgGoals.includes(c.sdg));
  const trackRecordScore = Math.max(
    20,
    Math.min(
      100,
      Math.round(
        partner.reliabilityPct * 0.6 +
          Math.min(25, partner.completedCollaborations * 2.5) +
          (sameRegionPast ? 6 : 0) +
          (sameTypePast ? 5 : 0) +
          (sameSdgPast ? 4 : 0)
      )
    )
  );

  const coverageRatio =
    gap.type === 'expertise'
      ? req.requiredQty > 0
        ? Math.min(1, maxDeliverableHours / req.requiredQty)
        : 1
      : req.requiredUsd > 0
      ? Math.min(1, maxDeliverableUsd / req.requiredUsd)
      : req.requiredQty > 0
      ? Math.min(1, maxDeliverableQty / req.requiredQty)
      : 1;
  const availBonus = partner.availability === 'available' ? 10 : -10;
  const speedBonus = partner.responseTimeDays <= 2 ? 10 : partner.responseTimeDays <= 4 ? 5 : 0;
  const capacityScore = Math.max(
    10,
    Math.min(100, Math.round(coverageRatio * 80 + availBonus + speedBonus))
  );

  const compositeScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        skillsScore * weightsNorm.skills +
          locationScore * weightsNorm.location +
          trackRecordScore * weightsNorm.trackRecord +
          capacityScore * weightsNorm.capacity
      )
    )
  );

  const deliveryComplexityScore = Math.max(
    5,
    Math.min(
      100,
      Math.round(loc.complexityPenalty + partner.responseTimeDays * 4 + (partner.availability === 'limited' ? 12 : 0))
    )
  );

  const reasons: string[] = [];
  if (domainMatches.length > 0) {
    reasons.push(`Matched ${domainMatches.length} required keyword${domainMatches.length === 1 ? '' : 's'}: ${domainMatches.slice(0, 4).join(', ')}.`);
  }
  if (sdgOverlap.length > 0) {
    reasons.push(`Aligned with project SDG${sdgOverlap.length === 1 ? '' : 's'} ${sdgOverlap.join(', ')}.`);
  }
  reasons.push(loc.reason);
  if (matchingListing) {
    reasons.push(`Active Marketplace listing: "${matchingListing.title}" (${matchingListingAvail?.remainingCapacity.toLocaleString()} ${matchingListingAvail?.unit} available).`);
  }
  if (sameTypePast || sameRegionPast) {
    reasons.push(`Verified past delivery (${partner.reliabilityPct}% reliability across ${partner.completedCollaborations} collaborations).`);
  }

  if (partner.availability === 'limited') {
    limitations.push('Partner availability is currently marked as limited.');
  }
  if (partner.responseTimeDays >= 5) {
    limitations.push(`Longer response time (${partner.responseTimeDays} days typical).`);
  }
  if (coverageRatio < 1) {
    limitations.push(`Partial capacity only: covers up to ${Math.round(coverageRatio * 100)}% of this gap.`);
  }

  const concurrentCount = pool.concurrentCommitmentsByPartner.get(partner.id) || 0;
  const alreadyCommittedToSameGap = pool.committedGapsByPartner.get(partner.id)?.has(gap.id) || false;
  if (alreadyCommittedToSameGap) {
    limitations.push('Already has an active approved/committed contribution on this gap.');
  } else if (concurrentCount > 0) {
    limitations.push(`Carries ${concurrentCount} active concurrent commitment${concurrentCount === 1 ? '' : 's'} across other coalitions.`);
  }

  const topPast = partner.pastContributions[0];
  const pastEvidence = topPast
    ? `${topPast.projectTitle} (${topPast.year}, SDG ${topPast.sdg}): ${topPast.valueLabel} — ${topPast.outcome}`
    : `${partner.completedCollaborations} completed collaborations at ${partner.reliabilityPct}% reliability.`;

  return {
    candidate: {
      partner,
      matchingListing,
      matchingListingAvailability: matchingListingAvail,
      skillsScore,
      locationScore,
      trackRecordScore,
      capacityScore,
      compositeScore,
      deliveryComplexityScore,
      maxDeliverableUsd,
      maxDeliverableHours,
      maxDeliverableQty,
      unit,
      reasons,
      limitations,
      pastEvidence,
      concurrentCommitmentsCount: concurrentCount,
      alreadyCommittedToSameGap,
    },
  };
}

function buildAllocationForSubset(
  subset: EvaluatedCandidate[],
  gap: ResourceGap,
  req: ParsedRequirement,
  project: Project,
  label: string,
  comboId: string
): PartnerCombination {
  // Prioritize higher composite score, then lower delivery complexity
  const ordered = [...subset].sort(
    (a, b) => b.compositeScore - a.compositeScore || a.deliveryComplexityScore - b.deliveryComplexityScore
  );

  let remUsd = req.requiredUsd;
  let remQty = req.requiredQty;
  const allocations: CoalitionAllocation[] = [];

  for (const cand of ordered) {
    if (gap.type === 'expertise') {
      if (remQty <= 0) break;
      const allocHrs = Math.min(cand.maxDeliverableHours, remQty);
      if (allocHrs <= 0) continue;
      const shareRatio = req.requiredQty > 0 ? allocHrs / req.requiredQty : 0;
      const allocUsd = Math.min(remUsd, Math.round(req.requiredUsd * shareRatio));
      remQty = Math.max(0, remQty - allocHrs);
      remUsd = Math.max(0, remUsd - allocUsd);
      allocations.push(toCoalitionAllocation(cand, gap, project, allocUsd, allocHrs, allocHrs, 'hours'));
    } else if (gap.type === 'funding') {
      if (remUsd <= 0) break;
      const allocUsd = Math.min(cand.maxDeliverableUsd, remUsd);
      if (allocUsd <= 0) continue;
      const minGrant = cand.matchingListing?.fundingDetails?.minContributionUsd ?? 0;
      // Avoid tiny below-minimum fragments if possible when another partner already covered most of the gap
      if (minGrant > 0 && allocUsd < minGrant && allocations.length > 0 && cand.maxDeliverableUsd < minGrant) {
        continue;
      }
      remUsd = Math.max(0, remUsd - allocUsd);
      remQty = remUsd;
      allocations.push(toCoalitionAllocation(cand, gap, project, allocUsd, 0, allocUsd, 'USD'));
    } else {
      // Equipment or logistics
      if (remQty <= 0 && remUsd <= 0) break;
      const allocQty = Math.min(cand.maxDeliverableQty, remQty > 0 ? remQty : cand.maxDeliverableQty);
      if (allocQty <= 0) continue;
      const unitUsd =
        cand.matchingListing?.estimatedUnitValueUsd && unitsCompatible(req.unit, cand.matchingListingAvailability?.unit || '')
          ? cand.matchingListing.estimatedUnitValueUsd
          : req.requiredQty > 0
          ? req.requiredUsd / req.requiredQty
          : 0;
      const allocUsd = Math.min(
        remUsd,
        cand.maxDeliverableUsd,
        Math.round(allocQty * unitUsd)
      );
      remQty = Math.max(0, Number((remQty - allocQty).toFixed(2)));
      remUsd = Math.max(0, remUsd - allocUsd);
      allocations.push(toCoalitionAllocation(cand, gap, project, allocUsd, 0, Number(allocQty.toFixed(2)), req.unit));
    }
  }

  const coveredUsd = Math.max(0, req.requiredUsd - remUsd);
  const coveredQty = Math.max(0, Number((req.requiredQty - remQty).toFixed(2)));

  let fulfilmentPct = 0;
  if (gap.type === 'expertise' && req.requiredQty > 0) {
    fulfilmentPct = Math.min(100, Math.round((coveredQty / req.requiredQty) * 100));
  } else if ((gap.type === 'equipment' || gap.type === 'logistics') && req.requiredQty > 0) {
    fulfilmentPct = Math.min(100, Math.round((coveredQty / req.requiredQty) * 100));
  } else if (req.requiredUsd > 0) {
    fulfilmentPct = Math.min(100, Math.round((coveredUsd / req.requiredUsd) * 100));
  }

  const isFullyCovered =
    (gap.type === 'funding' ? remUsd === 0 : remQty <= 0.01) && fulfilmentPct === 100;
  if (!isFullyCovered && fulfilmentPct >= 100) {
    fulfilmentPct = 99;
  }

  const status: 'full' | 'partial' | 'unfulfilled' = isFullyCovered
    ? 'full'
    : allocations.length === 0 || (coveredUsd === 0 && coveredQty === 0)
    ? 'unfulfilled'
    : 'partial';

  const totalWeightBase = allocations.reduce((s, a) => s + (a.allocatedUsd || a.allocatedQuantity || 1), 0) || 1;
  const weightedScore = Math.round(
    allocations.reduce(
      (s, a) => s + a.compositeScore * (a.allocatedUsd || a.allocatedQuantity || 1),
      0
    ) / totalWeightBase
  );

  // Delivery complexity rises with more partners and cross-region hops
  const avgComplexity =
    allocations.length > 0
      ? allocations.reduce((s, a) => s + a.deliveryComplexityScore, 0) / allocations.length
      : 100;
  const deliveryComplexityScore = Math.min(
    100,
    Math.round(avgComplexity + Math.max(0, allocations.length - 1) * 11)
  );

  const tradeoffNote = isFullyCovered
    ? allocations.length === 1
      ? `Single partner covers 100% with minimal coordination overhead.`
      : `${allocations.length} partners jointly fulfil 100% without exceeding any partner's available capacity.`
    : status === 'partial'
    ? `Covers ${fulfilmentPct}% (${coveredQty.toLocaleString()} ${req.unit}); ${remQty.toLocaleString()} ${req.unit} shortage remains.`
    : `No feasible coverage from selected partners.`;

  return {
    id: comboId,
    label,
    allocations,
    partnerCount: allocations.length,
    coveredUsd,
    coveredQty,
    shortageUsd: Math.max(0, remUsd),
    shortageQty: Math.max(0, remQty),
    fulfilmentPct,
    status,
    weightedScore,
    deliveryComplexityScore,
    tradeoffNote,
  };
}

function toCoalitionAllocation(
  cand: EvaluatedCandidate,
  gap: ResourceGap,
  project: Project,
  allocUsd: number,
  allocHrs: number,
  allocQty: number,
  unit: string
): CoalitionAllocation {
  const supportLabel =
    gap.type === 'funding'
      ? `$${allocUsd.toLocaleString()} funding commitment`
      : gap.type === 'expertise'
      ? `${allocHrs.toLocaleString()} specialist hours`
      : `${allocQty.toLocaleString()} ${unit}`;
  const outreachDraft = `Hello ${cand.partner.name}, Fieldbridge matched ${cand.partner.organization} (${cand.compositeScore}/100 fit) to contribute ${supportLabel} for "${gap.title}" on ${project.title}. Would you be available to review a formal collaboration proposal?`;

  return {
    partnerId: cand.partner.id,
    partnerName: cand.partner.name,
    partnerRole: cand.partner.role,
    organization: cand.partner.organization,
    region: cand.partner.region,
    country: cand.partner.country,
    gapId: gap.id,
    gapTitle: gap.title,
    gapType: gap.type,
    listingId: cand.matchingListing?.id,
    listingTitle: cand.matchingListing?.title,
    compositeScore: cand.compositeScore,
    skillsScore: cand.skillsScore,
    locationScore: cand.locationScore,
    trackRecordScore: cand.trackRecordScore,
    capacityScore: cand.capacityScore,
    deliveryComplexityScore: cand.deliveryComplexityScore,
    allocatedUsd: allocUsd,
    allocatedHours: allocHrs,
    allocatedQuantity: allocQty,
    unit,
    maxAvailableUsd: cand.maxDeliverableUsd,
    maxAvailableHours: cand.maxDeliverableHours,
    maxAvailableQuantity: cand.maxDeliverableQty,
    proposedSupport: supportLabel,
    reasons: cand.reasons,
    limitations: cand.limitations,
    pastEvidence: cand.pastEvidence,
    outreachDraft,
    responseTimeDays: cand.partner.responseTimeDays,
    concurrentCommitmentsCount: cand.concurrentCommitmentsCount,
  };
}

function generateCombinations(candidates: EvaluatedCandidate[], maxSize: number): EvaluatedCandidate[][] {
  const results: EvaluatedCandidate[][] = [];
  const cap = Math.min(candidates.length, 10); // Exact search up to top 10 eligible candidates
  const pool = candidates.slice(0, cap);

  const backtrack = (start: number, current: EvaluatedCandidate[]) => {
    if (current.length > 0) {
      results.push([...current]);
    }
    if (current.length >= maxSize) return;
    for (let i = start; i < pool.length; i++) {
      // Strictly deduplicate partner IDs within any combination
      if (current.some((c) => c.partner.id === pool[i].partner.id)) continue;
      current.push(pool[i]);
      backtrack(i + 1, current);
      current.pop();
    }
  };
  backtrack(0, []);
  return results;
}

function rankCombinations(a: PartnerCombination, b: PartnerCombination): number {
  // 1. Maximize fulfilment percentage
  if (b.fulfilmentPct !== a.fulfilmentPct) return b.fulfilmentPct - a.fulfilmentPct;
  // 2. Minimize partner count when coverage is equal
  if (a.partnerCount !== b.partnerCount) return a.partnerCount - b.partnerCount;
  // 3. Maximize allocation-weighted 4-D score (respects user weights!)
  if (b.weightedScore !== a.weightedScore) return b.weightedScore - a.weightedScore;
  // 4. Minimize delivery complexity
  return a.deliveryComplexityScore - b.deliveryComplexityScore;
}

function optimizeGap(
  project: Project,
  gap: ResourceGap,
  req: ParsedRequirement,
  eligible: EvaluatedCandidate[],
  maxPartnersPerGap: number,
  listings: ResourceListing[],
  availabilities: ResourceAvailability[]
): GapMatchPlan {
  // Sort eligible by composite score, deprioritizing already committed duplicates on same gap
  const sortedEligible = [...eligible].sort((a, b) => {
    if (a.alreadyCommittedToSameGap !== b.alreadyCommittedToSameGap) {
      return a.alreadyCommittedToSameGap ? 1 : -1;
    }
    return b.compositeScore - a.compositeScore || a.deliveryComplexityScore - b.deliveryComplexityScore;
  });

  // Compute true maximum achievable across ALL eligible partners (respecting capacity)
  const maxAllCombo = buildAllocationForSubset(
    sortedEligible,
    gap,
    req,
    project,
    'Maximum Achievable',
    `max-${gap.id}`
  );

  // Enumerate all feasible partner combinations up to maxPartnersPerGap
  const subsets = generateCombinations(sortedEligible, Math.max(1, Math.min(4, maxPartnersPerGap)));
  const built: PartnerCombination[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < subsets.length; i++) {
    const combo = buildAllocationForSubset(
      subsets[i],
      gap,
      req,
      project,
      'Candidate Combination',
      `combo-${gap.id}-${i}`
    );
    if (combo.allocations.length === 0) continue;
    const key = combo.allocations
      .map((a) => `${a.partnerId}:${a.allocatedUsd}:${a.allocatedQuantity}`)
      .sort()
      .join('|');
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    built.push(combo);
  }

  built.sort(rankCombinations);

  const primary = built[0]
    ? {
        ...built[0],
        label: built[0].status === 'full' ? 'Optimal Full Coverage' : 'Best Partial Coverage',
      }
    : null;

  // Pick up to 3 genuinely distinct alternative partner sets
  const primarySetKey = primary
    ? primary.allocations
        .map((a) => a.partnerId)
        .sort()
        .join(',')
    : '';
  const alternatives: PartnerCombination[] = [];
  const seenPartnerSets = new Set<string>(primarySetKey ? [primarySetKey] : []);

  for (const cand of built.slice(1)) {
    const setKey = cand.allocations
      .map((a) => a.partnerId)
      .sort()
      .join(',');
    if (seenPartnerSets.has(setKey)) continue;
    seenPartnerSets.add(setKey);
    const label =
      cand.status === 'full' && cand.partnerCount === 1
        ? 'Single-Partner Option'
        : cand.status === 'full'
        ? `Full Coverage Alt #${alternatives.length + 1}`
        : `Alternative #${alternatives.length + 1} (${cand.fulfilmentPct}%)`;
    alternatives.push({ ...cand, label });
    if (alternatives.length >= 3) break;
  }

  // Also include other active compatible Marketplace listings (helpful when shortages exist)
  const compatibleListings: CompatibleMarketplaceResource[] = [];
  for (const l of listings) {
    if (l.status !== 'active' || l.categoryId !== gap.type) continue;
    const av = availabilities.find((a) => a.listingId === l.id);
    if (!av || av.remainingCapacity <= 0) continue;
    if (gap.type === 'funding' && !l.sdgGoals.some((g) => project.sdgGoals.includes(g))) continue;
    if (gap.type === 'funding' && l.fundingDetails && !isGeoRestrictionCompatible(l.fundingDetails.geographicRestrictions, project)) {
      continue;
    }
    const partnerRef = eligible.find((e) => e.partner.id === l.partnerId);
    if (!partnerRef && (gap.type === 'equipment' || gap.type === 'expertise')) continue;
    compatibleListings.push({
      listingId: l.id,
      listingCode: l.code,
      title: l.title,
      partnerId: l.partnerId,
      partnerName: partnerRef?.partner.name || l.partnerId,
      categoryId: l.categoryId,
      region: l.region,
      remainingCapacity: av.remainingCapacity,
      totalCapacity: av.totalCapacity,
      unit: av.unit,
      estimatedUnitValueUsd: l.estimatedUnitValueUsd,
      availabilityStatus: av.status,
    });
  }

  return {
    gapId: gap.id,
    gapTitle: gap.title,
    gapType: gap.type,
    gapSeverity: gap.severity,
    requiredUsd: req.requiredUsd,
    requiredQty: req.requiredQty,
    unit: req.unit,
    primaryCombination: primary,
    alternatives,
    maxAchievableFulfilmentPct: maxAllCombo.fulfilmentPct,
    maxAchievableUsd: maxAllCombo.coveredUsd,
    maxAchievableQty: maxAllCombo.coveredQty,
    remainingShortageUsd: maxAllCombo.shortageUsd,
    remainingShortageQty: maxAllCombo.shortageQty,
    status: primary ? primary.status : 'unfulfilled',
    eligibleCandidateCount: eligible.length,
    compatibleListings,
  };
}

function deductAllocationFromPool(alloc: CoalitionAllocation, pool: LivePartnerPool) {
  if (alloc.gapType === 'funding') {
    pool.remainingUsd.set(
      alloc.partnerId,
      Math.max(0, (pool.remainingUsd.get(alloc.partnerId) ?? 0) - alloc.allocatedUsd)
    );
    if (alloc.listingId) {
      pool.remainingListingQty.set(
        alloc.listingId,
        Math.max(0, (pool.remainingListingQty.get(alloc.listingId) ?? 0) - alloc.allocatedUsd)
      );
    }
  } else if (alloc.gapType === 'expertise') {
    pool.remainingHours.set(
      alloc.partnerId,
      Math.max(0, (pool.remainingHours.get(alloc.partnerId) ?? 0) - alloc.allocatedHours)
    );
    if (alloc.listingId) {
      pool.remainingListingQty.set(
        alloc.listingId,
        Math.max(0, (pool.remainingListingQty.get(alloc.listingId) ?? 0) - alloc.allocatedHours)
      );
    }
  } else if (alloc.listingId) {
    pool.remainingListingQty.set(
      alloc.listingId,
      Math.max(0, (pool.remainingListingQty.get(alloc.listingId) ?? 0) - alloc.allocatedQuantity)
    );
  } else {
    pool.remainingUsd.set(
      alloc.partnerId,
      Math.max(0, (pool.remainingUsd.get(alloc.partnerId) ?? 0) - alloc.allocatedUsd)
    );
  }
}

export function runMultiPartnerMatching(
  project: Project,
  targetGap: ResourceGap | null,
  partners: Partner[],
  listings: ResourceListing[],
  availabilities: ResourceAvailability[],
  collaborations: Collaboration[],
  resourceRequests: ResourceRequest[],
  options: MultiPartnerMatchOptions
): MultiPartnerMatchResult {
  const weightsNorm = normalizeWeights(options.weights);
  const excludedSet = new Set((options.excludedPartnerIds || []).filter((id) => typeof id === 'string'));
  const maxPartnersPerGap = Math.max(1, Math.min(4, Math.round(options.maxPartnersPerGap ?? 3)));

  // Build list of target gaps (or synthetic custom requirement without touching stored state)
  let gapsToEvaluate: { gap: ResourceGap; req: ParsedRequirement }[] = [];
  if (options.customRequirement) {
    const cr = options.customRequirement;
    const reqQty = Math.max(1, Number(cr.requiredQuantity ?? cr.requiredUsd ?? 1));
    const unit = cr.unit || (cr.type === 'funding' ? 'USD' : cr.type === 'expertise' ? 'hours' : 'units');
    const reqUsd = Math.max(0, Math.round(Number(cr.requiredUsd ?? (cr.type === 'funding' ? reqQty : 0))));
    const synthGap: ResourceGap = {
      id: 'custom-req',
      title: cr.title || `Custom ${cr.type} requirement`,
      type: cr.type,
      severity: 'high',
      status: 'open',
      estimatedValueUsd: reqUsd,
      fulfilledValueUsd: 0,
      quantityLabel: `${reqQty.toLocaleString()} ${unit}`,
      requiredSkills: cr.requiredSkills || [],
      sdgTarget: '',
      rationale: 'Coordinator-specified custom resource requirement.',
      createdAt: new Date().toISOString(),
    };
    gapsToEvaluate = [
      {
        gap: synthGap,
        req: {
          requiredUsd: reqUsd,
          requiredQty: reqQty,
          unit,
          domainTokens: Array.from(
            new Set([
              ...(cr.requiredSkills || []).flatMap((s) => tokenize(s)),
              ...tokenize(synthGap.title),
            ])
          ),
          deadlineDate: cr.deadlineDate || project.timelineEnd,
        },
      },
    ];
  } else {
    const rawGaps = targetGap
      ? [targetGap]
      : project.gaps.filter((g) => g.status !== 'fulfilled');
    const orderedGaps = [...rawGaps].sort((a, b) => {
      const sDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      if (sDiff !== 0) return sDiff;
      return b.estimatedValueUsd - b.fulfilledValueUsd - (a.estimatedValueUsd - a.fulfilledValueUsd);
    });
    gapsToEvaluate = orderedGaps.map((g) => ({
      gap: g,
      req: parseGapRequirement(project, g),
    }));
  }

  // Live capacity pool — prevents double-counting the same partner across multiple gaps!
  const pool = buildLiveCapacityPool(partners, availabilities, collaborations, resourceRequests);

  const gapPlans: GapMatchPlan[] = [];
  const optimalCoalition: CoalitionAllocation[] = [];
  const excludedCandidates: ExcludedCandidate[] = [];
  const recommendationByPartnerGap = new Map<string, MatchRecommendation>();
  const warnings: string[] = [];

  for (const { gap, req } of gapsToEvaluate) {
    const eligible: EvaluatedCandidate[] = [];

    for (const partner of partners) {
      const { candidate, excluded } = evaluateCandidateForGap(
        partner,
        project,
        gap,
        req,
        weightsNorm,
        excludedSet,
        listings,
        pool
      );
      if (excluded) {
        excludedCandidates.push(excluded);
      } else if (candidate) {
        eligible.push(candidate);
        const recKey = `${partner.id}::${gap.id}`;
        if (!recommendationByPartnerGap.has(recKey)) {
          const singleCombo = buildAllocationForSubset([candidate], gap, req, project, 'Individual', `ind-${partner.id}`);
          const alloc = singleCombo.allocations[0];
          if (alloc) {
            recommendationByPartnerGap.set(recKey, {
              partnerId: partner.id,
              partnerName: partner.name,
              partnerRole: partner.role,
              organization: partner.organization,
              region: partner.region,
              targetGapId: gap.id,
              targetGapTitle: gap.title,
              compositeScore: candidate.compositeScore,
              skillsScore: candidate.skillsScore,
              locationScore: candidate.locationScore,
              trackRecordScore: candidate.trackRecordScore,
              capacityScore: candidate.capacityScore,
              proposedSupport: alloc.proposedSupport,
              estimatedCoverageUsd: alloc.allocatedUsd,
              rationale: candidate.reasons.join(' '),
              pastEvidence: candidate.pastEvidence,
              riskFlag: candidate.limitations.length > 0 ? candidate.limitations[0] : 'None',
              outreachDraft: alloc.outreachDraft,
              listingId: candidate.matchingListing?.id,
              listingTitle: candidate.matchingListing?.title,
              gapType: gap.type,
              proposedAmountUsd: alloc.allocatedUsd,
              proposedHours: alloc.allocatedHours,
              proposedQuantity: alloc.allocatedQuantity,
              unit: alloc.unit,
              maxAvailableUsd: candidate.maxDeliverableUsd,
              maxAvailableHours: candidate.maxDeliverableHours,
              maxAvailableQuantity: candidate.maxDeliverableQty,
              responseTimeDays: partner.responseTimeDays,
              deliveryComplexityScore: candidate.deliveryComplexityScore,
              reasons: candidate.reasons,
              limitations: candidate.limitations,
              concurrentCommitmentsCount: candidate.concurrentCommitmentsCount,
            });
          }
        }
      }
    }

    const plan = optimizeGap(project, gap, req, eligible, maxPartnersPerGap, listings, availabilities);
    gapPlans.push(plan);

    if (plan.primaryCombination) {
      for (const alloc of plan.primaryCombination.allocations) {
        optimalCoalition.push(alloc);
        deductAllocationFromPool(alloc, pool);
      }
      if (plan.status === 'partial') {
        warnings.push(
          `"${gap.title}" is only ${plan.primaryCombination.fulfilmentPct}% covered (${plan.primaryCombination.shortageQty.toLocaleString()} ${plan.unit} shortage remains).`
        );
      }
    } else {
      warnings.push(`No eligible partners with remaining capacity found for "${gap.title}".`);
    }
  }

  const totalRequiredUsd = gapPlans.reduce((s, p) => s + p.requiredUsd, 0);
  const totalCoveredUsd = gapPlans.reduce((s, p) => s + (p.primaryCombination?.coveredUsd ?? 0), 0);
  const totalShortageUsd = Math.max(0, totalRequiredUsd - totalCoveredUsd);
  const gapsFullyCoveredCount = gapPlans.filter((p) => p.status === 'full').length;
  const gapsPartiallyCoveredCount = gapPlans.filter((p) => p.status === 'partial').length;
  const gapsUnfulfilledCount = gapPlans.filter((p) => p.status === 'unfulfilled').length;

  let fulfilmentPct = totalRequiredUsd > 0 ? Math.min(100, Math.round((totalCoveredUsd / totalRequiredUsd) * 100)) : 0;
  if (gapsFullyCoveredCount < gapPlans.length && fulfilmentPct === 100) {
    fulfilmentPct = 99;
  }
  const overallStatus: 'full' | 'partial' | 'unfulfilled' =
    gapPlans.length > 0 && gapsFullyCoveredCount === gapPlans.length
      ? 'full'
      : totalCoveredUsd > 0 || optimalCoalition.length > 0
      ? 'partial'
      : 'unfulfilled';

  const uniquePartnerCount = new Set(optimalCoalition.map((a) => a.partnerId)).size;
  const concurrentCommitmentsDetected = optimalCoalition.filter(
    (a) => a.concurrentCommitmentsCount > 0
  ).length;

  const recommendations = Array.from(recommendationByPartnerGap.values()).sort(
    (a, b) => b.compositeScore - a.compositeScore
  );

  const algorithmSummary =
    gapPlans.length === 0
      ? `No open resource gaps found for ${project.title}.`
      : overallStatus === 'full'
      ? `Optimal multi-partner coalition covers 100% ($${totalCoveredUsd.toLocaleString()}) across ${gapPlans.length} gap${gapPlans.length === 1 ? '' : 's'} using ${uniquePartnerCount} compatible partner${uniquePartnerCount === 1 ? '' : 's'}. Filtered out ${excludedCandidates.length} ineligible candidate${excludedCandidates.length === 1 ? '' : 's'} before scoring.`
      : overallStatus === 'partial'
      ? `Partial fulfilment only: best feasible coalition covers ${fulfilmentPct}% ($${totalCoveredUsd.toLocaleString()} of $${totalRequiredUsd.toLocaleString()}) with $${totalShortageUsd.toLocaleString()} remaining shortage across ${gapsPartiallyCoveredCount + gapsUnfulfilledCount} gap${gapsPartiallyCoveredCount + gapsUnfulfilledCount === 1 ? '' : 's'}. Review shortage alerts and alternative combinations below.`
      : `No feasible partner combination currently meets the eligibility and capacity requirements for ${project.title}. Review the Filtered Out tab to see why candidates were disqualified.`;

  return {
    algorithmSummary,
    weightsNormalized: formatNormalizedWeightsPct(weightsNorm),
    projectId: project.id,
    projectTitle: project.title,
    projectSummary: {
      totalRequiredUsd,
      totalCoveredUsd,
      totalShortageUsd,
      fulfilmentPct,
      status: overallStatus,
      uniquePartnerCount,
      gapsEvaluatedCount: gapPlans.length,
      gapsFullyCoveredCount,
      gapsPartiallyCoveredCount,
      gapsUnfulfilledCount,
      concurrentCommitmentsDetected,
    },
    recommendations,
    gapPlans,
    optimalCoalition,
    excludedCandidates,
    warnings,
    aiEnhanced: false,
    evaluatedAt: new Date().toISOString(),
  };
}

export interface ServerValidationItemInput {
  partnerId: string;
  gapId?: string;
  listingId?: string;
  requestedUsd?: number;
  requestedHours?: number;
  requestedQuantity?: number;
}

export interface ValidatedMatchItem {
  partnerId: string;
  partnerName: string;
  partnerRole: Partner['role'];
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

/**
 * Re-validates every selected partner ID, eligibility rule, 4-D score, duplicate check,
 * and real-time capacity on the server. Never trusts client-submitted scores or quantities.
 */
export function validateSelectedMatchesServerSide(
  project: Project,
  items: ServerValidationItemInput[],
  partners: Partner[],
  listings: ResourceListing[],
  availabilities: ResourceAvailability[],
  collaborations: Collaboration[],
  resourceRequests: ResourceRequest[],
  weights: MatchWeights
): { ok: true; validated: ValidatedMatchItem[] } | { ok: false; status: number; error: string } {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, status: 400, error: 'Select at least one partner match.' };
  }

  const weightsNorm = normalizeWeights(weights);
  const pool = buildLiveCapacityPool(partners, availabilities, collaborations, resourceRequests);
  const seenKeys = new Set<string>();
  const validated: ValidatedMatchItem[] = [];

  for (const row of items) {
    const partnerId = typeof row.partnerId === 'string' ? row.partnerId.trim() : '';
    const partner = partners.find((p) => p.id === partnerId);
    if (!partner) {
      return { ok: false, status: 400, error: `Partner "${partnerId || 'unknown'}" does not exist in the Directory.` };
    }

    const gap = row.gapId ? project.gaps.find((g) => g.id === row.gapId) : undefined;
    if (row.gapId && !gap) {
      return { ok: false, status: 400, error: `Resource gap "${row.gapId}" does not belong to this project.` };
    }

    const dedupeKey = `${partner.id}::${gap?.id || 'general'}`;
    if (seenKeys.has(dedupeKey)) {
      return {
        ok: false,
        status: 400,
        error: `Duplicate partner selection detected for ${partner.name} on "${gap?.title || 'general support'}".`,
      };
    }
    seenKeys.add(dedupeKey);

    const effectiveGap: ResourceGap = gap || {
      id: 'general',
      title: 'General project support',
      type: partner.role === 'donor' ? 'funding' : partner.role === 'expert' ? 'expertise' : 'equipment',
      severity: 'medium',
      status: 'open',
      estimatedValueUsd: Math.max(0, project.budgetUsd - project.fundedUsd),
      fulfilledValueUsd: 0,
      quantityLabel: '',
      requiredSkills: [],
      sdgTarget: '',
      rationale: project.summary,
      createdAt: new Date().toISOString(),
    };

    const req = parseGapRequirement(project, effectiveGap);
    const evaluated = evaluateCandidateForGap(
      partner,
      project,
      effectiveGap,
      req,
      weightsNorm,
      new Set(),
      listings,
      pool
    );

    if (evaluated.excluded || !evaluated.candidate) {
      return {
        ok: false,
        status: 400,
        error: `${partner.name} is ineligible for "${effectiveGap.title}": ${evaluated.excluded?.reasons.join(' ') || 'Compatibility check failed.'}`,
      };
    }

    const cand = evaluated.candidate;

    if (effectiveGap.type === 'funding') {
      const requested = Math.round(Number(row.requestedUsd ?? Math.min(cand.maxDeliverableUsd, req.requiredUsd)));
      if (requested <= 0) {
        return { ok: false, status: 400, error: `Requested funding for ${partner.name} must be greater than $0.` };
      }
      if (requested > cand.maxDeliverableUsd) {
        return {
          ok: false,
          status: 409,
          error: `Requested $${requested.toLocaleString()} exceeds ${partner.name}'s remaining available funding ($${cand.maxDeliverableUsd.toLocaleString()}).`,
        };
      }
      const alloc = toCoalitionAllocation(cand, effectiveGap, project, requested, 0, requested, 'USD');
      deductAllocationFromPool(alloc, pool);
      validated.push({
        partnerId: partner.id,
        partnerName: partner.name,
        partnerRole: partner.role,
        organization: partner.organization,
        gapId: gap?.id,
        gapTitle: effectiveGap.title,
        gapType: effectiveGap.type,
        listingId: cand.matchingListing?.id,
        compositeScore: cand.compositeScore,
        skillsScore: cand.skillsScore,
        locationScore: cand.locationScore,
        trackRecordScore: cand.trackRecordScore,
        capacityScore: cand.capacityScore,
        allocatedUsd: requested,
        allocatedHours: 0,
        allocatedQuantity: requested,
        unit: 'USD',
        proposedSupport: alloc.proposedSupport,
        rationale: cand.reasons.join(' '),
      });
    } else if (effectiveGap.type === 'expertise') {
      const requestedHrs = Math.round(Number(row.requestedHours ?? row.requestedQuantity ?? Math.min(cand.maxDeliverableHours, req.requiredQty)));
      if (requestedHrs <= 0) {
        return { ok: false, status: 400, error: `Requested specialist hours for ${partner.name} must be greater than 0.` };
      }
      if (requestedHrs > cand.maxDeliverableHours) {
        return {
          ok: false,
          status: 409,
          error: `Requested ${requestedHrs} hrs exceeds ${partner.name}'s remaining availability (${cand.maxDeliverableHours} hrs).`,
        };
      }
      const shareRatio = req.requiredQty > 0 ? requestedHrs / req.requiredQty : 0;
      const allocUsd = Math.min(req.requiredUsd, Math.round(req.requiredUsd * shareRatio));
      const alloc = toCoalitionAllocation(cand, effectiveGap, project, allocUsd, requestedHrs, requestedHrs, 'hours');
      deductAllocationFromPool(alloc, pool);
      validated.push({
        partnerId: partner.id,
        partnerName: partner.name,
        partnerRole: partner.role,
        organization: partner.organization,
        gapId: gap?.id,
        gapTitle: effectiveGap.title,
        gapType: effectiveGap.type,
        listingId: cand.matchingListing?.id,
        compositeScore: cand.compositeScore,
        skillsScore: cand.skillsScore,
        locationScore: cand.locationScore,
        trackRecordScore: cand.trackRecordScore,
        capacityScore: cand.capacityScore,
        allocatedUsd: allocUsd,
        allocatedHours: requestedHrs,
        allocatedQuantity: requestedHrs,
        unit: 'hours',
        proposedSupport: alloc.proposedSupport,
        rationale: cand.reasons.join(' '),
      });
    } else {
      const requestedQty = Number(row.requestedQuantity ?? Math.min(cand.maxDeliverableQty, req.requiredQty));
      if (!Number.isFinite(requestedQty) || requestedQty <= 0) {
        return { ok: false, status: 400, error: `Requested quantity for ${partner.name} must be greater than 0.` };
      }
      if (requestedQty > cand.maxDeliverableQty + 0.01) {
        return {
          ok: false,
          status: 409,
          error: `Requested ${requestedQty} ${cand.unit} exceeds ${partner.name}'s remaining inventory (${cand.maxDeliverableQty} ${cand.unit}).`,
        };
      }
      const unitUsd =
        cand.matchingListing?.estimatedUnitValueUsd && unitsCompatible(req.unit, cand.matchingListingAvailability?.unit || '')
          ? cand.matchingListing.estimatedUnitValueUsd
          : req.requiredQty > 0
          ? req.requiredUsd / req.requiredQty
          : 0;
      const allocUsd = Math.min(cand.maxDeliverableUsd, Math.round(requestedQty * unitUsd));
      const alloc = toCoalitionAllocation(cand, effectiveGap, project, allocUsd, 0, requestedQty, cand.unit);
      deductAllocationFromPool(alloc, pool);
      validated.push({
        partnerId: partner.id,
        partnerName: partner.name,
        partnerRole: partner.role,
        organization: partner.organization,
        gapId: gap?.id,
        gapTitle: effectiveGap.title,
        gapType: effectiveGap.type,
        listingId: cand.matchingListing?.id,
        compositeScore: cand.compositeScore,
        skillsScore: cand.skillsScore,
        locationScore: cand.locationScore,
        trackRecordScore: cand.trackRecordScore,
        capacityScore: cand.capacityScore,
        allocatedUsd: allocUsd,
        allocatedHours: 0,
        allocatedQuantity: requestedQty,
        unit: cand.unit,
        proposedSupport: alloc.proposedSupport,
        rationale: cand.reasons.join(' '),
      });
    }
  }

  return { ok: true, validated };
}
