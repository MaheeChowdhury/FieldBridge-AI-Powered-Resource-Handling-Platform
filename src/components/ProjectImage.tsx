import { useState } from 'react';
import { Globe2 } from 'lucide-react';

interface ProjectImageProps {
  src?: string;
  alt: string;
  title: string;
  subtitle?: string;
  className?: string;
  accentColor?: string;
}

export function ProjectImage({
  src,
  alt,
  title,
  subtitle,
  className = '',
  accentColor = '#0f4c5c',
}: ProjectImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const initials = title
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    return (
      <div
        className={`relative flex flex-col justify-between overflow-hidden bg-[#edf2f4] p-5 ${className}`}
        style={{
          backgroundImage: `radial-gradient(circle at 85% 18%, ${accentColor}22 0%, transparent 55%), linear-gradient(145deg, #f3f6f7 0%, #e4ecef 100%)`,
        }}
      >
        <div className="flex items-center justify-between text-[#0f4c5c]/70">
          <Globe2 className="h-5 w-5" aria-hidden="true" />
          <span className="font-mono text-xs tracking-wider uppercase opacity-75">
            {initials}
          </span>
        </div>
        <div>
          <p className="font-display text-base font-semibold leading-snug text-[#111827]">
            {title}
          </p>
          {subtitle ? (
            <p className="mt-1 text-xs text-[#475467]">{subtitle}</p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

interface PartnerAvatarProps {
  src?: string;
  name: string;
  role: string;
  sizeClass?: string;
}

export function PartnerAvatar({
  src,
  name,
  role,
  sizeClass = 'h-11 w-11',
}: PartnerAvatarProps) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .replace(/^(Dr\.|Mr\.|Ms\.)\s+/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const toneMap: Record<string, string> = {
    donor: 'bg-[#e6f0f2] text-[#0f4c5c]',
    provider: 'bg-[#eef2e6] text-[#2f5233]',
    expert: 'bg-[#f1ecf7] text-[#4b3b6e]',
    ngo: 'bg-[#f4ece6] text-[#7c3f23]',
  };

  if (!src || failed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-lg font-display text-sm font-semibold ${toneMap[role] || 'bg-slate-100 text-slate-700'} ${sizeClass}`}
        aria-hidden="true"
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Portrait of ${name}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 rounded-lg object-cover object-top ${sizeClass}`}
    />
  );
}
