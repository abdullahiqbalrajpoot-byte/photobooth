import React from 'react';
import { RotateCcw, Upload } from 'lucide-react';
import {
  CaptureFilter,
  CountdownDuration,
  ParticipantSide,
  SONG_LYRICS,
} from '../types';

interface PhotoStripGridProps {
  leftPhotos: (string | null)[];
  rightPhotos: (string | null)[];
  activeSide: ParticipantSide;
  /** Index 0..3 currently being captured/previewed, or null if not capturing */
  activeSlotIndex: number | null;
  /** Live countdown number (e.g. 3, 2, 1) */
  countdownValue: number | null;
  /** Whether webcam stream is active and attached to videoRef */
  cameraReady: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  /** Optional staged photo awaiting confirmation before saving */
  pendingPreview: { index: number; dataUrl: string } | null;
  /** Flash trigger counter for shutter animation */
  flashTrigger: number;
  countdownSeconds: CountdownDuration;
  filterMode: CaptureFilter;
  onCycleCountdown?: () => void;
  onToggleFilter?: () => void;
  canEditSlots: boolean;
  onUploadSlotClick?: (index: number) => void;
  onRetakeSlotClick?: (index: number) => void;
  onConfirmPending?: () => void;
  onDiscardPending?: () => void;
  showPoseGuides?: boolean;
}

/** Subtle half-pose guides across the seam so friends in 2 cities line up cleanly */
function PoseGuideOverlay({ index, side }: { index: number; side: ParticipantSide }) {
  if (index === 0) {
    // Half heart meeting at center seam
    return (
      <svg
        viewBox="0 0 100 90"
        className="slot-guide-svg"
        aria-hidden="true"
      >
        {side === 'left' ? (
          <path
            d="M 100 32 C 86 15, 62 22, 62 42 C 62 60, 86 72, 100 80"
            fill="none"
            stroke="rgba(255,255,255,0.42)"
            strokeWidth="1.6"
            strokeDasharray="3 3"
          />
        ) : (
          <path
            d="M 0 32 C 14 15, 38 22, 38 42 C 38 60, 14 72, 0 80"
            fill="none"
            stroke="rgba(255,255,255,0.42)"
            strokeWidth="1.6"
            strokeDasharray="3 3"
          />
        )}
      </svg>
    );
  }
  return null;
}

export const PhotoStripGrid: React.FC<PhotoStripGridProps> = ({
  leftPhotos,
  rightPhotos,
  activeSide,
  activeSlotIndex,
  countdownValue,
  cameraReady,
  videoRef,
  pendingPreview,
  flashTrigger,
  countdownSeconds,
  filterMode,
  onCycleCountdown,
  onToggleFilter,
  canEditSlots,
  onUploadSlotClick,
  onRetakeSlotClick,
  onConfirmPending,
  onDiscardPending,
  showPoseGuides = true,
}) => {
  const renderSlot = (side: ParticipantSide, rowIndex: number) => {
    const isMine = side === activeSide;
    const savedPhoto = side === 'left' ? leftPhotos[rowIndex] : rightPhotos[rowIndex];
    const isPendingThisSlot = isMine && pendingPreview?.index === rowIndex;
    const isCapturingThisSlot =
      isMine && activeSlotIndex === rowIndex && !isPendingThisSlot && cameraReady;

    const showControlsBadge =
      isMine &&
      (activeSlotIndex === rowIndex || (activeSlotIndex === null && rowIndex === 0 && !savedPhoto));

    const oppositeSide: ParticipantSide = activeSide === 'left' ? 'right' : 'left';
    const isOppositeHintSlot =
      side === oppositeSide &&
      activeSlotIndex === rowIndex &&
      !savedPhoto;

    return (
      <div
        key={`${side}-${rowIndex}`}
        className={`strip-slot ${isMine ? 'is-mine' : 'is-other'} ${
          isCapturingThisSlot ? 'is-live' : ''
        } ${savedPhoto ? 'has-photo' : ''}`}
      >
        {isPendingThisSlot && pendingPreview ? (
          <>
            <img
              src={pendingPreview.dataUrl}
              alt={`Pose ${rowIndex + 1} preview`}
              className="strip-slot-img"
            />
            <div className="slot-confirm-bar">
              <button
                type="button"
                className="slot-confirm-btn primary"
                onClick={onConfirmPending}
              >
                USE PHOTO
              </button>
              <button
                type="button"
                className="slot-confirm-btn"
                onClick={onDiscardPending}
              >
                RETRY
              </button>
            </div>
          </>
        ) : isCapturingThisSlot ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`strip-slot-video ${
                filterMode === 'high-contrast' ? 'filter-hc' : 'filter-normal'
              }`}
            />
            {showPoseGuides && <PoseGuideOverlay index={rowIndex} side={side} />}
            {countdownValue !== null && (
              <div className="slot-countdown" key={countdownValue}>
                {countdownValue}
              </div>
            )}
            {flashTrigger > 0 && <div key={flashTrigger} className="slot-flash" />}
          </>
        ) : savedPhoto ? (
          <>
            <img
              src={savedPhoto}
              alt={`${side === 'left' ? 'First' : 'Second'} friend pose ${rowIndex + 1}`}
              className="strip-slot-img"
            />
            {isMine && canEditSlots && activeSlotIndex === null && (
              <div className="slot-hover-actions">
                {onRetakeSlotClick && (
                  <button
                    type="button"
                    className="slot-mini-btn"
                    title={`Retake pose ${rowIndex + 1} with camera`}
                    onClick={() => onRetakeSlotClick(rowIndex)}
                  >
                    <RotateCcw size={12} />
                    <span>RETAKE</span>
                  </button>
                )}
                {onUploadSlotClick && (
                  <button
                    type="button"
                    className="slot-mini-btn"
                    title={`Replace pose ${rowIndex + 1} from device`}
                    onClick={() => onUploadSlotClick(rowIndex)}
                  >
                    <Upload size={12} />
                    <span>REPLACE</span>
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="strip-slot-empty">
            {showPoseGuides && isMine && activeSlotIndex === rowIndex && (
              <PoseGuideOverlay index={rowIndex} side={side} />
            )}

            {/* Empty-slot upload affordance when user wants manual/upload mode */}
            {isMine && canEditSlots && activeSlotIndex === null && onUploadSlotClick && (
              <button
                type="button"
                className="slot-empty-upload-trigger"
                onClick={() => onUploadSlotClick(rowIndex)}
                aria-label={`Upload photo for pose ${rowIndex + 1}`}
              >
                <span className="slot-pose-num">0{rowIndex + 1}</span>
                <span className="slot-upload-hint">
                  <Upload size={11} />
                  <span>UPLOAD</span>
                </span>
              </button>
            )}

            {/* Reference-accurate subtle controls pill in the adjacent empty slot during live capture */}
            {isOppositeHintSlot && (
              <div className="opposite-slot-hud">
                <div className="opposite-hud-top">
                  <span className="opposite-hud-pose-note">
                    {SONG_LYRICS[rowIndex]?.poseHint}
                  </span>
                  {onCycleCountdown && (
                    <button
                      type="button"
                      className="hud-pill-btn"
                      onClick={onCycleCountdown}
                      title="Change countdown timer"
                    >
                      {countdownSeconds}s
                    </button>
                  )}
                </div>
                <div className="opposite-hud-bottom">
                  {onToggleFilter && (
                    <button
                      type="button"
                      className="hud-text-btn"
                      onClick={onToggleFilter}
                      title="Toggle monochrome contrast"
                    >
                      {filterMode === 'high-contrast' ? 'contrast' : 'normal'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Fallback corner badge if opposite slot already has a photo (Person 2 capturing!) */}
        {showControlsBadge && isCapturingThisSlot && (side === 'right' || rightPhotos[rowIndex]) && (
          <div className="live-corner-hud">
            {onCycleCountdown && (
              <button
                type="button"
                className="hud-pill-btn dark"
                onClick={onCycleCountdown}
                title="Change countdown timer"
              >
                {countdownSeconds}s
              </button>
            )}
            {onToggleFilter && (
              <button
                type="button"
                className="hud-pill-btn dark"
                onClick={onToggleFilter}
                title="Toggle monochrome contrast"
              >
                {filterMode === 'high-contrast' ? 'contrast' : 'normal'}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="photo-strip-card">
      <div className="photo-strip-grid">
        {[0, 1, 2, 3].map((rowIndex) => (
          <React.Fragment key={rowIndex}>
            {renderSlot('left', rowIndex)}
            {renderSlot('right', rowIndex)}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};
