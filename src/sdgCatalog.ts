import type { SdgGoalMeta } from './types';

export const SDG_CATALOG: SdgGoalMeta[] = [
  {
    id: 1,
    shortName: 'No Poverty',
    title: 'SDG 1: No Poverty',
    color: '#c43e3b',
    description: 'End poverty in all its forms everywhere.',
  },
  {
    id: 2,
    shortName: 'Zero Hunger',
    title: 'SDG 2: Zero Hunger',
    color: '#b88b2e',
    description: 'End hunger, achieve food security, and promote sustainable agriculture.',
  },
  {
    id: 3,
    shortName: 'Good Health',
    title: 'SDG 3: Good Health and Well-being',
    color: '#2e8b57',
    description: 'Ensure healthy lives and promote well-being for all ages.',
  },
  {
    id: 4,
    shortName: 'Quality Education',
    title: 'SDG 4: Quality Education',
    color: '#a8333f',
    description: 'Ensure inclusive and equitable quality education.',
  },
  {
    id: 5,
    shortName: 'Gender Equality',
    title: 'SDG 5: Gender Equality',
    color: '#cf4a32',
    description: 'Achieve gender equality and empower all women and girls.',
  },
  {
    id: 6,
    shortName: 'Clean Water',
    title: 'SDG 6: Clean Water and Sanitation',
    color: '#1b88a8',
    description: 'Ensure availability and sustainable management of water and sanitation.',
  },
  {
    id: 7,
    shortName: 'Clean Energy',
    title: 'SDG 7: Affordable and Clean Energy',
    color: '#c9931a',
    description: 'Ensure access to affordable, reliable, sustainable modern energy.',
  },
  {
    id: 8,
    shortName: 'Decent Work',
    title: 'SDG 8: Decent Work and Economic Growth',
    color: '#8f2d4b',
    description: 'Promote sustained, inclusive, and sustainable economic growth.',
  },
  {
    id: 9,
    shortName: 'Infrastructure',
    title: 'SDG 9: Industry, Innovation and Infrastructure',
    color: '#cc5e2d',
    description: 'Build resilient infrastructure and foster inclusive innovation.',
  },
  {
    id: 10,
    shortName: 'Reduced Inequalities',
    title: 'SDG 10: Reduced Inequalities',
    color: '#b0306b',
    description: 'Reduce inequality within and among countries.',
  },
  {
    id: 11,
    shortName: 'Sustainable Cities',
    title: 'SDG 11: Sustainable Cities and Communities',
    color: '#c97824',
    description: 'Make cities inclusive, safe, resilient, and sustainable.',
  },
  {
    id: 12,
    shortName: 'Responsible Consumption',
    title: 'SDG 12: Responsible Consumption and Production',
    color: '#9e7427',
    description: 'Ensure sustainable consumption and production patterns.',
  },
  {
    id: 13,
    shortName: 'Climate Action',
    title: 'SDG 13: Climate Action',
    color: '#346e48',
    description: 'Take urgent action to combat climate change and its impacts.',
  },
  {
    id: 14,
    shortName: 'Life Below Water',
    title: 'SDG 14: Life Below Water',
    color: '#1c779e',
    description: 'Conserve and sustainably use oceans, seas, and marine resources.',
  },
  {
    id: 15,
    shortName: 'Life on Land',
    title: 'SDG 15: Life on Land',
    color: '#43843c',
    description: 'Protect, restore, and promote sustainable use of terrestrial ecosystems.',
  },
  {
    id: 16,
    shortName: 'Strong Institutions',
    title: 'SDG 16: Peace, Justice and Strong Institutions',
    color: '#1a5c8a',
    description: 'Promote peaceful and inclusive societies and accountable institutions.',
  },
  {
    id: 17,
    shortName: 'Partnerships',
    title: 'SDG 17: Partnerships for the Goals',
    color: '#18446b',
    description: 'Strengthen global partnerships for sustainable development.',
  },
];

export const SDG_BY_ID: Record<number, SdgGoalMeta> = Object.fromEntries(
  SDG_CATALOG.map((g) => [g.id, g])
);

export const ROLE_LABELS: Record<string, string> = {
  all: 'All Network',
  ngo: 'NGO Lead',
  donor: 'Donor',
  provider: 'Resource Provider',
  expert: 'Technical Expert',
  admin: 'Administrator',
};

export const GAP_TYPE_LABELS: Record<string, string> = {
  funding: 'Funding',
  equipment: 'Equipment',
  expertise: 'Expertise',
  logistics: 'Logistics',
};

export function formatUsd(amount: number, compact = false): string {
  if (compact) {
    if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
    if (amount >= 1_000) return `$${Math.round(amount / 1_000)}k`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatNumber(value: number, compact = false): string {
  if (compact) {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  }
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
