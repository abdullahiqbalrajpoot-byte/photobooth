import React, { useEffect, useState } from 'react';
import { Check, Download, Share2, RotateCcw } from 'lucide-react';
import { BoothSession } from '../types';
import { renderFinalStripBlob } from '../utils/imageProcessing';
import { StarIcon } from './StarIcon';

interface DispenserRevealProps {
  session: BoothSession;
  onCreateNew: () => void;
  onRetakeMine?: () => void;
  canRetakeMine?: boolean;
}

export const DispenserReveal: React.FC<DispenserRevealProps> = ({
  session,
  onCreateNew,
  onRetakeMine,
  canRetakeMine = false,
}) => {
  const [printed, setPrinted] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setPrinted(true), 120);
    return () => window.clearTimeout(timer);
  }, []);

  const shareUrl = `${window.location.origin}/${session.id}`;

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const blob = await renderFinalStripBlob(session.leftPhotos, session.rightPhotos, {
        leftCity: session.leftCity,
        rightCity: session.rightCity,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `halflight-${session.id}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate image');
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    setError(null);
    try {
      if (navigator.share) {
        const blob = await renderFinalStripBlob(session.leftPhotos, session.rightPhotos, {
          leftCity: session.leftCity,
          rightCity: session.rightCity,
        });
        const file = new File([blob], `halflight-${session.id}.png`, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'halflight — 4 poses, 1 song, 2 cities',
            text: 'Our shared darkroom print is ready.',
            files: [file],
            url: shareUrl,
          });
          return;
        }
        await navigator.share({
          title: 'halflight — 4 poses, 1 song, 2 cities',
          text: 'Our shared darkroom print is ready.',
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback copy
      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      } catch {
        setError('Could not share automatically. Copy the link below.');
      }
    }
  };

  const cities = [session.leftCity, session.rightCity].filter(Boolean);

  return (
    <main className="editorial-stage dispenser-stage">
      {/* Left editorial column */}
      <section className="editorial-col editorial-left">
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          <span>halflight · 35mm</span>
        </div>
        <StarIcon variant="filled" size={26} className="editorial-star" />
        <h1 className="editorial-headline">
          <span>4 POSES</span>
          <span>1 SONG</span>
          <span>2 CITIES</span>
        </h1>
        <p className="editorial-copy">
          {cities.length === 2
            ? `${cities[0].toUpperCase()} × ${cities[1].toUpperCase()} — one shared print across the distance.`
            : 'Two rooms, one shared print. Your photobooth strip is ready.'}
        </p>

        <div className="editorial-actions">
          <button type="button" className="btn-primary" onClick={handleDownload} disabled={downloading}>
            <Download size={13} />
            <span>{downloading ? 'PRINTING...' : 'DOWNLOAD PRINT'}</span>
          </button>
          <button type="button" className="btn-secondary" onClick={handleShare}>
            {copied ? <Check size={13} /> : <Share2 size={13} />}
            <span>{copied ? 'LINK COPIED' : 'SHARE'}</span>
          </button>
        </div>

        <div className="editorial-secondary-row">
          <button type="button" className="text-action-btn" onClick={onCreateNew}>
            MAKE YOUR OWN
          </button>
          {canRetakeMine && onRetakeMine && (
            <button type="button" className="text-action-btn" onClick={onRetakeMine}>
              <RotateCcw size={11} />
              <span>RETAKE MY HALF</span>
            </button>
          )}
        </div>

        {error && <p className="error-note">{error}</p>}
      </section>

      {/* Center photobooth dispenser matching frames 00:14-00:16 */}
      <section className="editorial-col editorial-center">
        <div className={`dispenser-machine ${printed ? 'is-printed' : ''}`}>
          {/* Top metallic printer bar */}
          <div className="dispenser-top-housing">
            <div className="dispenser-top-left-marks">
              <span className="dispenser-led" />
              <span className="dispenser-brand-micro">halflight</span>
            </div>
            <div className="dispenser-slot-slit" />
          </div>

          {/* Rails + sliding strip */}
          <div className="dispenser-chute">
            <div className="dispenser-rail dispenser-rail-left" />
            <div className="dispenser-rail dispenser-rail-right" />

            <div className="dispenser-strip-viewport">
              <div className="dispenser-strip-runner">
                <div className="photo-strip-card dispenser-card">
                  <div className="photo-strip-grid">
                    {[0, 1, 2, 3].map((row) => (
                      <React.Fragment key={row}>
                        <div className="strip-slot has-photo">
                          {session.leftPhotos[row] ? (
                            <img
                              src={session.leftPhotos[row]!}
                              alt={`Left half pose ${row + 1}`}
                              className="strip-slot-img"
                            />
                          ) : (
                            <div className="strip-slot-empty" />
                          )}
                        </div>
                        <div className="strip-slot has-photo">
                          {session.rightPhotos[row] ? (
                            <img
                              src={session.rightPhotos[row]!}
                              alt={`Right half pose ${row + 1}`}
                              className="strip-slot-img"
                            />
                          ) : (
                            <div className="strip-slot-empty" />
                          )}
                        </div>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom curved catch tray */}
          <div className="dispenser-bottom-tray">
            <div className="dispenser-tray-lip" />
          </div>
        </div>
      </section>

      {/* Right editorial column */}
      <section className="editorial-col editorial-right">
        <div className="lyrics-block final-lyrics">
          <span>NOW ANYONE</span>
          <span>CAN JOIN</span>
          <span>THE TREND</span>
        </div>
        <p className="editorial-copy subtle-right-copy">
          Save your physical-style 2×4 strip or send a new booth link to another friend.
        </p>
        <div className="session-link-readout" title={shareUrl}>
          {shareUrl.replace(/^https?:\/\//, '')}
        </div>
      </section>
    </main>
  );
};
