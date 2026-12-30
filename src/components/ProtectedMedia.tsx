import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { isProtectedProxyUrl, hasExposedStorageToken } from '../utils/mediaUrl';

interface ProtectedImageProps {
  src: string;
  alt: string;
  className?: string;
}

/**
 * Renders images safely without ever placing Firebase Storage download tokens in the DOM.
 * Requests to /api/secret-media/... attach the verified Firebase ID token via Authorization header,
 * convert the response bytes into a scoped in-memory Object URL, and revoke it on unmount.
 */
export function ProtectedImage({ src, alt, className = '' }: ProtectedImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setFailed(false);

    if (!src) {
      setResolvedSrc('');
      return;
    }

    // Never render a raw Firebase Storage download-token URL directly
    if (hasExposedStorageToken(src)) {
      setResolvedSrc('');
      setFailed(true);
      return;
    }

    if (!isProtectedProxyUrl(src)) {
      setResolvedSrc(src);
      return;
    }

    setResolvedSrc('');
    apiFetch(src, { method: 'GET' })
      .then(async (res) => {
        if (!res.ok) throw new Error('denied');
        const blob = await res.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed) {
    return (
      <div className={`flex items-center justify-center bg-[#180F28] text-[#B8A5CC] ${className}`}>
        <Lock className="w-5 h-5 text-[#F472B6]" />
      </div>
    );
  }

  if (!resolvedSrc) {
    return <div className={`animate-pulse bg-[#221638] ${className}`} aria-hidden="true" />;
  }

  return <img src={resolvedSrc} alt={alt} referrerPolicy="no-referrer" className={className} />;
}
