import { useState } from 'react';
import { Heart } from 'lucide-react';

interface MediaImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}

export function MediaImage({ src, alt, className = '', fallbackTitle }: MediaImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#2B1640] via-[#1C0F2D] to-[#120A1E] text-[#F472B6] ${className}`}
        role="img"
        aria-label={alt}
      >
        <Heart className="w-8 h-8 opacity-75" />
        {fallbackTitle && <span className="text-xs text-[#D7C6E8] px-4 text-center">{fallbackTitle}</span>}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
