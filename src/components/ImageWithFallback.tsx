import { useState } from 'react';
import { Stethoscope } from 'lucide-react';

interface ImageWithFallbackProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackLabel,
}: ImageWithFallbackProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#EDF4F5] via-[#F7FAFC] to-[#D9E2EC] text-[#486581] p-6 text-center ${className}`}
      >
        <div className="w-11 h-11 rounded-full bg-[#0B1F33] border border-[#0F766E]/40 flex items-center justify-center mb-3 text-[#2DD4BF]">
          <Stethoscope className="w-5 h-5" aria-hidden="true" />
        </div>
        <span className="font-display text-lg font-bold text-[#0B1F33]">
          {fallbackLabel || 'Dev Dental Clinic'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
