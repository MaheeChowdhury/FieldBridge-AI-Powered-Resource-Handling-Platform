import type {
  AvailabilityStatus,
  EngagementModel,
  EquipmentCondition,
  EquipmentDetails,
  ExpertiseDetails,
  FundingDetails,
  HydratedResourceListing,
  HydratedResourceRequest,
  LogisticsDetails,
  PersistedState,
  ResourceAvailability,
  ResourceCategory,
  ResourceCategoryId,
  ResourceListing,
  ResourceListingStatus,
  ResourceRequest,
  WorkMode,
} from '../src/types';

export const VALID_CATEGORY_IDS: ResourceCategoryId[] = [
  'funding',
  'equipment',
  'expertise',
  'logistics',
];

export const VALID_LISTING_STATUSES: ResourceListingStatus[] = [
  'draft',
  'active',
  'paused',
  'deactivated',
];

export const VALID_EQUIPMENT_CONDITIONS: EquipmentCondition[] = [
  'new',
  'refurbished',
  'good',
];

export const VALID_ENGAGEMENT_MODELS: EngagementModel[] = ['hourly', 'total'];
export const VALID_WORK_MODES: WorkMode[] = ['remote', 'onsite', 'hybrid'];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== 'string' || !ISO_DATE_RE.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

function asNonEmptyString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asPositiveNumber(val: unknown): number | null {
  if (typeof val === 'string' && val.trim() === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function asNonNegativeNumber(val: unknown): number | null {
  if (typeof val === 'string' && val.trim() === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

export function normalizeSdgGoals(val: unknown): number[] | null {
  if (!Array.isArray(val) || val.length === 0) return null;
  const unique = Array.from(
    new Set(
      val
        .map((x) => Number(x))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 17)
    )
  ).slice(0, 6);
  return unique.length > 0 ? unique : null;
}

export interface ValidatedListingPayload {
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
}

export function validateListingPayload(
  body: Record<string, unknown>,
  existing?: ResourceListing
): { ok: true; data: ValidatedListingPayload } | { ok: false; error: string } {
  const categoryId = (body.categoryId ?? existing?.categoryId) as ResourceCategoryId;
  if (!VALID_CATEGORY_IDS.includes(categoryId)) {
    return { ok: false, error: 'Category must be one of: funding, equipment, expertise, logistics.' };
  }

  const title = asNonEmptyString(body.title ?? existing?.title);
  if (!title || title.length < 3 || title.length > 140) {
    return { ok: false, error: 'Listing title must be between 3 and 140 characters.' };
  }

  const description = asNonEmptyString(body.description ?? existing?.description);
  if (!description || description.length < 10 || description.length > 2000) {
    return { ok: false, error: 'Description must be between 10 and 2000 characters.' };
  }

  const sdgGoals = normalizeSdgGoals(body.sdgGoals ?? existing?.sdgGoals);
  if (!sdgGoals) {
    return { ok: false, error: 'Select at least one valid UN SDG goal (1–17).' };
  }

  const region = asNonEmptyString(body.region ?? existing?.region);
  if (!region) {
    return { ok: false, error: 'Geographic region is required.' };
  }

  const country = asNonEmptyString(body.country ?? existing?.country) ?? region;

  const requestedStatus = (body.status ?? existing?.status ?? 'active') as ResourceListingStatus;
  if (!VALID_LISTING_STATUSES.includes(requestedStatus)) {
    return { ok: false, error: 'Invalid listing status.' };
  }

  if (categoryId === 'funding') {
    const raw = (body.fundingDetails ?? existing?.fundingDetails ?? {}) as Record<string, unknown>;
    const totalAmountUsd = asPositiveNumber(raw.totalAmountUsd);
    const minContributionUsd = asPositiveNumber(raw.minContributionUsd);
    const maxContributionUsd = asPositiveNumber(raw.maxContributionUsd);
    if (totalAmountUsd === null) {
      return { ok: false, error: 'Available funding amount (USD) must be a positive number.' };
    }
    if (minContributionUsd === null || maxContributionUsd === null) {
      return { ok: false, error: 'Minimum and maximum contribution amounts must be positive numbers.' };
    }
    if (minContributionUsd > maxContributionUsd) {
      return { ok: false, error: 'Minimum contribution cannot exceed maximum contribution.' };
    }
    if (maxContributionUsd > totalAmountUsd) {
      return { ok: false, error: 'Maximum contribution cannot exceed total available funding.' };
    }
    const geographicRestrictions =
      asNonEmptyString(raw.geographicRestrictions) ?? 'No additional restrictions';
    const fundingConditions = asNonEmptyString(raw.fundingConditions);
    if (!fundingConditions) {
      return { ok: false, error: 'Funding conditions or disbursement terms are required.' };
    }

    return {
      ok: true,
      data: {
        categoryId,
        title,
        description,
        sdgGoals,
        region,
        country,
        status: requestedStatus,
        estimatedUnitValueUsd: 1,
        fundingDetails: {
          totalAmountUsd: Math.round(totalAmountUsd),
          minContributionUsd: Math.round(minContributionUsd),
          maxContributionUsd: Math.round(maxContributionUsd),
          geographicRestrictions,
          fundingConditions,
        },
      },
    };
  }

  if (categoryId === 'equipment') {
    const raw = (body.equipmentDetails ?? existing?.equipmentDetails ?? {}) as Record<string, unknown>;
    const equipmentName = asNonEmptyString(raw.equipmentName ?? title);
    if (!equipmentName) {
      return { ok: false, error: 'Equipment name is required.' };
    }
    const totalQuantity = asPositiveNumber(raw.totalQuantity);
    if (totalQuantity === null || !Number.isInteger(totalQuantity)) {
      return { ok: false, error: 'Total available equipment quantity must be a positive whole number.' };
    }
    const unitType = asNonEmptyString(raw.unitType);
    if (!unitType) {
      return { ok: false, error: 'Equipment unit type is required (e.g., units, kits, skids, pallets).' };
    }
    const condition = (raw.condition ?? 'new') as EquipmentCondition;
    if (!VALID_EQUIPMENT_CONDITIONS.includes(condition)) {
      return { ok: false, error: 'Equipment condition must be new, refurbished, or good.' };
    }
    const location = asNonEmptyString(raw.location);
    if (!location) {
      return { ok: false, error: 'Equipment storage location is required.' };
    }
    const deliveryAvailable = Boolean(raw.deliveryAvailable);
    const estUnit = asNonNegativeNumber(body.estimatedUnitValueUsd ?? existing?.estimatedUnitValueUsd);

    return {
      ok: true,
      data: {
        categoryId,
        title,
        description,
        sdgGoals,
        region,
        country,
        status: requestedStatus,
        estimatedUnitValueUsd: Math.round(estUnit ?? 0),
        equipmentDetails: {
          equipmentName,
          totalQuantity,
          unitType,
          condition,
          location,
          deliveryAvailable,
        },
      },
    };
  }

  if (categoryId === 'expertise') {
    const raw = (body.expertiseDetails ?? existing?.expertiseDetails ?? {}) as Record<string, unknown>;
    const specialization = asNonEmptyString(raw.specialization);
    if (!specialization) {
      return { ok: false, error: 'Technical specialization is required.' };
    }
    const totalHours = asPositiveNumber(raw.totalHours);
    if (totalHours === null || !Number.isInteger(totalHours)) {
      return { ok: false, error: 'Available hours must be a positive whole number.' };
    }
    const engagementModel = (raw.engagementModel ?? 'hourly') as EngagementModel;
    if (!VALID_ENGAGEMENT_MODELS.includes(engagementModel)) {
      return { ok: false, error: 'Engagement availability must be hourly or total.' };
    }
    const experienceSummary = asNonEmptyString(raw.experienceSummary);
    if (!experienceSummary) {
      return { ok: false, error: 'Relevant experience summary is required.' };
    }
    const workMode = (raw.workMode ?? 'hybrid') as WorkMode;
    if (!VALID_WORK_MODES.includes(workMode)) {
      return { ok: false, error: 'Availability mode must be remote, onsite, or hybrid.' };
    }
    const geographicCoverage = asNonEmptyString(raw.geographicCoverage);
    if (!geographicCoverage) {
      return { ok: false, error: 'Geographic coverage is required.' };
    }
    const estUnit = asNonNegativeNumber(body.estimatedUnitValueUsd ?? existing?.estimatedUnitValueUsd);

    return {
      ok: true,
      data: {
        categoryId,
        title,
        description,
        sdgGoals,
        region,
        country,
        status: requestedStatus,
        estimatedUnitValueUsd: Math.round(estUnit ?? 180),
        expertiseDetails: {
          specialization,
          totalHours,
          engagementModel,
          experienceSummary,
          workMode,
          geographicCoverage,
        },
      },
    };
  }

  // Logistics
  const raw = (body.logisticsDetails ?? existing?.logisticsDetails ?? {}) as Record<string, unknown>;
  const transportType = asNonEmptyString(raw.transportType);
  if (!transportType) {
    return { ok: false, error: 'Vehicle or transport type is required.' };
  }
  const capacityLabel = asNonEmptyString(raw.capacityLabel);
  if (!capacityLabel) {
    return { ok: false, error: 'Transportation capacity description is required.' };
  }
  const maxShipmentCapacity = asPositiveNumber(raw.maxShipmentCapacity);
  if (maxShipmentCapacity === null) {
    return { ok: false, error: 'Maximum shipment capacity must be a positive number.' };
  }
  const maxShipmentUnit = asNonEmptyString(raw.maxShipmentUnit) ?? 'tons';
  const routes = asNonEmptyString(raw.routes);
  if (!routes) {
    return { ok: false, error: 'Available routes are required.' };
  }
  const serviceRegions = Array.isArray(raw.serviceRegions)
    ? raw.serviceRegions.map((s) => String(s).trim()).filter(Boolean)
    : [];
  if (serviceRegions.length === 0) {
    return { ok: false, error: 'Provide at least one logistics service region.' };
  }
  if (!isValidIsoDate(raw.availableFrom) || !isValidIsoDate(raw.availableUntil)) {
    return { ok: false, error: 'Valid available-from and available-until dates (YYYY-MM-DD) are required.' };
  }
  if (raw.availableFrom > raw.availableUntil) {
    return { ok: false, error: 'Available-from date cannot be after available-until date.' };
  }
  const estUnit = asNonNegativeNumber(body.estimatedUnitValueUsd ?? existing?.estimatedUnitValueUsd);

  return {
    ok: true,
    data: {
      categoryId,
      title,
      description,
      sdgGoals,
      region,
      country,
      status: requestedStatus,
      estimatedUnitValueUsd: Math.round(estUnit ?? 0),
      logisticsDetails: {
        transportType,
        capacityLabel,
        maxShipmentCapacity: Number(maxShipmentCapacity),
        maxShipmentUnit,
        routes,
        serviceRegions,
        availableFrom: raw.availableFrom,
        availableUntil: raw.availableUntil,
      },
    },
  };
}

export function getListingTotalAndUnit(listing: ResourceListing): {
  totalCapacity: number;
  unit: string;
} {
  switch (listing.categoryId) {
    case 'funding':
      return {
        totalCapacity: listing.fundingDetails?.totalAmountUsd ?? 0,
        unit: 'USD',
      };
    case 'equipment':
      return {
        totalCapacity: listing.equipmentDetails?.totalQuantity ?? 0,
        unit: listing.equipmentDetails?.unitType ?? 'units',
      };
    case 'expertise':
      return {
        totalCapacity: listing.expertiseDetails?.totalHours ?? 0,
        unit: 'hours',
      };
    case 'logistics':
      return {
        totalCapacity: listing.logisticsDetails?.maxShipmentCapacity ?? 0,
        unit: listing.logisticsDetails?.maxShipmentUnit ?? 'tons',
      };
  }
}

export function computeAvailabilityStatus(
  listingStatus: ResourceListingStatus,
  totalCapacity: number,
  remainingCapacity: number
): AvailabilityStatus {
  if (listingStatus !== 'active' || remainingCapacity <= 0 || totalCapacity <= 0) {
    return 'unavailable';
  }
  if (remainingCapacity / totalCapacity < 0.3) {
    return 'limited';
  }
  return 'available';
}

export function recomputeAvailabilityRecord(
  listing: ResourceListing,
  availability: ResourceAvailability,
  requests: ResourceRequest[]
): ResourceAvailability {
  const { totalCapacity, unit } = getListingTotalAndUnit(listing);
  const pendingCount = requests.filter(
    (r) => r.listingId === listing.id && r.status === 'pending'
  ).length;
  const allocatedCapacity = Math.min(totalCapacity, Math.max(0, availability.allocatedCapacity));
  const remainingCapacity = Math.max(0, Number((totalCapacity - allocatedCapacity).toFixed(2)));
  availability.totalCapacity = totalCapacity;
  availability.allocatedCapacity = allocatedCapacity;
  availability.remainingCapacity = remainingCapacity;
  availability.unit = unit;
  availability.pendingRequestCount = pendingCount;
  availability.status = computeAvailabilityStatus(listing.status, totalCapacity, remainingCapacity);
  availability.updatedAt = new Date().toISOString();
  return availability;
}

export function estimateRequestValueUsd(listing: ResourceListing, requestedAmount: number): number {
  if (listing.categoryId === 'funding') {
    return Math.round(requestedAmount);
  }
  return Math.round(Math.max(0, requestedAmount * (listing.estimatedUnitValueUsd || 0)));
}

export function hydrateListing(
  listing: ResourceListing,
  store: PersistedState
): HydratedResourceListing | null {
  const provider = store.partners.find((p) => p.id === listing.partnerId);
  const category = store.resourceCategories.find((c) => c.id === listing.categoryId);
  const availability = store.resourceAvailability.find((a) => a.listingId === listing.id);
  if (!provider || !category || !availability) return null;

  return {
    ...listing,
    category,
    availability: { ...availability },
    provider,
  };
}

export function hydrateRequest(
  request: ResourceRequest,
  store: PersistedState
): HydratedResourceRequest {
  const listing = store.resourceListings.find((l) => l.id === request.listingId);
  const provider = store.partners.find((p) => p.id === request.providerPartnerId);
  const availability = store.resourceAvailability.find((a) => a.listingId === request.listingId);
  const project = store.projects.find((p) => p.id === request.projectId);
  const gap = request.gapId ? project?.gaps.find((g) => g.id === request.gapId) : undefined;

  return {
    ...request,
    listingTitle: listing?.title ?? 'Removed listing',
    listingCode: listing?.code ?? 'N/A',
    categoryId: listing?.categoryId ?? 'equipment',
    providerName: provider?.name ?? 'Unknown provider',
    providerOrganization: provider?.organization ?? '',
    projectTitle: project?.title ?? 'Unknown project',
    gapTitle: gap?.title ?? 'General project need',
    listingRemainingCapacity: availability?.remainingCapacity ?? 0,
    listingStatus: listing?.status ?? 'deactivated',
  };
}

export function getCategoryList(store: PersistedState): ResourceCategory[] {
  return store.resourceCategories;
}
