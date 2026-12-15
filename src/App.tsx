import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BoothSession,
  CaptureFilter,
  CountdownDuration,
  ParticipantSide,
  SONG_LYRICS,
} from './types';
import {
  captureVideoFrame,
  processUploadedImageFile,
} from './utils/imageProcessing';
import { boothAudio } from './utils/audioPlayer';
import {
  connectSessionSocket,
  createSession,
  fetchSession,
  getSavedTabRole,
  hasLocalHostToken,
  joinSession,
  rememberHostSession,
  resetHalfPhotos,
  setSavedTabRole,
  uploadSlotPhoto,
} from './utils/sessionClient';
import { StarIcon } from './components/StarIcon';
import { PhotoStripGrid } from './components/PhotoStripGrid';
import { DispenserReveal } from './components/DispenserReveal';

function parseSessionIdFromPath(): string | null {
  const clean = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  if (/^[a-z0-9]{6,24}$/.test(clean)) return clean;
  return null;
}

export const App: React.FC = () => {
  const [sessionId, setSessionId] = useState<string | null>(() => parseSessionIdFromPath());
  const [session, setSession] = useState<BoothSession | null>(null);
  const [mySide, setMySide] = useState<ParticipantSide>('left');
  const [loading, setLoading] = useState<boolean>(Boolean(parseSessionIdFromPath()));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  // Capture / camera / upload states
  const [captureMode, setCaptureMode] = useState<'idle' | 'camera' | 'upload'>('idle');
  const [activeSlotIndex, setActiveSlotIndex] = useState<number | null>(null);
  const [countdownValue, setCountdownValue] = useState<number | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<CountdownDuration>(2);
  const [filterMode, setFilterMode] = useState<CaptureFilter>('normal');
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [flashTrigger, setFlashTrigger] = useState<number>(0);
  const [pendingPreview, setPendingPreview] = useState<{ index: number; dataUrl: string } | null>(null);
  const [singleRetakeIndex, setSingleRetakeIndex] = useState<number | null>(null);

  // Audio & UI state
  const [muted, setMuted] = useState<boolean>(false);
  const [lyricIndex, setLyricIndex] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [cityDraft, setCityDraft] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [creating, setCreating] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetSlotRef = useRef<number | null>(null);
  const cancelSequenceRef = useRef<boolean>(false);

  const stopCamera = useCallback(() => {
    cancelSequenceRef.current = true;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setActiveSlotIndex(null);
    setCountdownValue(null);
  }, []);

  // Cleanup camera & audio on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      boothAudio.stop();
    };
  }, [stopCamera]);

  // Attach MediaStream whenever video element mounts
  useEffect(() => {
    if (cameraReady && streamRef.current && videoRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
    }
  }, [cameraReady, activeSlotIndex, pendingPreview]);

  // Load existing session when URL has /:sessionId
  useEffect(() => {
    if (!sessionId) {
      setSession(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    fetchSession(sessionId)
      .then(async (fetched) => {
        if (cancelled) return;
        const tabRole = getSavedTabRole(sessionId);
        let resolvedSide: ParticipantSide;

        if (tabRole) {
          resolvedSide = tabRole;
        } else if (
          hasLocalHostToken(sessionId) &&
          fetched.presence.leftOnline === 0 &&
          !fetched.leftCompleted
        ) {
          resolvedSide = 'left';
        } else if (fetched.leftCompleted && !fetched.rightCompleted) {
          resolvedSide = 'right';
        } else if (hasLocalHostToken(sessionId) && fetched.presence.leftOnline === 0) {
          resolvedSide = 'left';
        } else {
          resolvedSide = 'right';
        }

        setSavedTabRole(sessionId, resolvedSide);
        setMySide(resolvedSide);
        setSession(fetched);

        if (resolvedSide === 'right' && !fetched.friendJoined) {
          const updated = await joinSession(sessionId, 'right');
          if (!cancelled) setSession(updated);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Session not found.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Real-time WebSocket subscription
  useEffect(() => {
    if (!sessionId || !session) return;
    const disconnect = connectSessionSocket(sessionId, mySide, {
      onSession: (nextSession) => {
        setSession(nextSession);
      },
      onStatusChange: (connected) => {
        setWsConnected(connected);
      },
    });
    return disconnect;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, mySide, Boolean(session)]);

  // Browser back/forward navigation support
  useEffect(() => {
    const onPopState = () => {
      stopCamera();
      boothAudio.stop();
      setCaptureMode('idle');
      setPendingPreview(null);
      setSessionId(parseSessionIdFromPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [stopCamera]);

  const myPhotos = useMemo(() => {
    if (!session) return [null, null, null, null];
    return mySide === 'left' ? session.leftPhotos : session.rightPhotos;
  }, [session, mySide]);

  const myCompleted = useMemo(() => {
    if (!session) return false;
    return mySide === 'left' ? session.leftCompleted : session.rightCompleted;
  }, [session, mySide]);

  const bothCompleted = Boolean(session?.leftCompleted && session?.rightCompleted);

  // Stop audio when entering completed print view
  useEffect(() => {
    if (bothCompleted) {
      stopCamera();
      setCaptureMode('idle');
      boothAudio.stop();
    }
  }, [bothCompleted, stopCamera]);

  const startCameraStream = async (): Promise<boolean> => {
    setActionError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setActionError('Camera API is unavailable in this browser. You can upload photos instead.');
      return false;
    }
    try {
      if (!streamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        streamRef.current = stream;
      }
      setCameraReady(true);
      return true;
    } catch {
      setActionError(
        'Camera permission was denied or no webcam was found. Use "Upload Photos" instead.'
      );
      return false;
    }
  };

  const runPoseCountdown = async (
    targetSessionId: string,
    side: ParticipantSide,
    slotIndices: number[],
    requireConfirm: boolean
  ) => {
    cancelSequenceRef.current = false;
    setCaptureMode('camera');
    boothAudio.start();

    const ok = await startCameraStream();
    if (!ok) {
      setCaptureMode('upload');
      return;
    }

    // Brief settle so video dimensions populate
    await new Promise((r) => window.setTimeout(r, 250));

    for (const idx of slotIndices) {
      if (cancelSequenceRef.current) return;
      setActiveSlotIndex(idx);
      setLyricIndex(idx);

      for (let sec = countdownSeconds; sec >= 1; sec--) {
        if (cancelSequenceRef.current) return;
        setCountdownValue(sec);
        await new Promise((r) => window.setTimeout(r, 950));
      }

      if (cancelSequenceRef.current) return;
      setCountdownValue(null);
      setFlashTrigger((n) => n + 1);

      if (!videoRef.current) return;
      const dataUrl = captureVideoFrame(videoRef.current, filterMode, true);

      if (requireConfirm) {
        setPendingPreview({ index: idx, dataUrl });
        return;
      }

      const updated = await uploadSlotPhoto(targetSessionId, side, idx, dataUrl);
      setSession(updated);
      await new Promise((r) => window.setTimeout(r, 420));
    }

    stopCamera();
    setCaptureMode('idle');
  };

  const handleStartNewSession = async (mode: 'camera' | 'upload') => {
    if (creating) return;
    setCreating(true);
    setActionError(null);
    try {
      const { session: created, hostToken } = await createSession(cityDraft.trim());
      rememberHostSession(created.id, hostToken);
      window.history.pushState({}, '', `/${created.id}`);
      setSessionId(created.id);
      setMySide('left');
      setSession(created);
      setLoading(false);

      if (mode === 'camera') {
        void runPoseCountdown(created.id, 'left', [0, 1, 2, 3], false);
      } else {
        setCaptureMode('upload');
        boothAudio.start();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to start session.');
    } finally {
      setCreating(false);
    }
  };

  const handleFriendStart = async (mode: 'camera' | 'upload') => {
    if (!session) return;
    setActionError(null);
    if (cityDraft.trim()) {
      const updated = await joinSession(session.id, mySide, cityDraft.trim()).catch(() => null);
      if (updated) setSession(updated);
    }
    const missing = [0, 1, 2, 3].filter((i) => !myPhotos[i]);
    const indices = missing.length > 0 ? missing : [0, 1, 2, 3];
    if (mode === 'camera') {
      void runPoseCountdown(session.id, mySide, indices, false);
    } else {
      setCaptureMode('upload');
      boothAudio.start();
    }
  };

  const handleRetakeSingleSlot = (index: number) => {
    if (!session) return;
    setSingleRetakeIndex(index);
    setPendingPreview(null);
    void runPoseCountdown(session.id, mySide, [index], true);
  };

  const handleRetakeAll = async () => {
    if (!session) return;
    stopCamera();
    setPendingPreview(null);
    try {
      const cleared = await resetHalfPhotos(session.id, mySide);
      setSession(cleared);
      setCaptureMode('idle');
      setLyricIndex(0);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not reset photos.');
    }
  };

  const handleTriggerUploadForSlot = (index: number) => {
    uploadTargetSlotRef.current = index;
    setActionError(null);
    if (fileInputRef.current) {
      fileInputRef.current.multiple = false;
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleTriggerBatchUpload = () => {
    uploadTargetSlotRef.current = null;
    setActionError(null);
    if (fileInputRef.current) {
      fileInputRef.current.multiple = true;
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !session) return;
    setActionError(null);

    try {
      const targetIndex = uploadTargetSlotRef.current;
      if (targetIndex !== null) {
        const dataUrl = await processUploadedImageFile(files[0], filterMode);
        setLyricIndex(targetIndex);
        setPendingPreview({ index: targetIndex, dataUrl });
        return;
      }

      // Batch fill empty slots in order
      const emptyIndices = [0, 1, 2, 3].filter((i) => !myPhotos[i]);
      const targets = emptyIndices.length > 0 ? emptyIndices : [0, 1, 2, 3];
      const count = Math.min(files.length, targets.length);
      for (let i = 0; i < count; i++) {
        const slotIdx = targets[i];
        const dataUrl = await processUploadedImageFile(files[i], filterMode);
        setLyricIndex(slotIdx);
        const updated = await uploadSlotPhoto(session.id, mySide, slotIdx, dataUrl);
        setSession(updated);
      }
      setCaptureMode('idle');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Invalid image selected.');
    }
  };

  const handleConfirmPending = async () => {
    if (!pendingPreview || !session) return;
    try {
      const updated = await uploadSlotPhoto(
        session.id,
        mySide,
        pendingPreview.index,
        pendingPreview.dataUrl
      );
      setSession(updated);
      setPendingPreview(null);
      setSingleRetakeIndex(null);
      stopCamera();
      setCaptureMode('idle');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save photo.');
    }
  };

  const handleDiscardPending = () => {
    if (singleRetakeIndex !== null && session) {
      const idx = singleRetakeIndex;
      setPendingPreview(null);
      void runPoseCountdown(session.id, mySide, [idx], true);
      return;
    }
    setPendingPreview(null);
    if (uploadTargetSlotRef.current !== null) {
      handleTriggerUploadForSlot(uploadTargetSlotRef.current);
    }
  };

  const handleCopyShareLink = async () => {
    if (!session) return;
    const url = `${window.location.origin}/${session.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setActionError(`Copy manually: ${url}`);
    }
  };

  const handleCycleCountdown = () => {
    setCountdownSeconds((prev) => (prev === 2 ? 3 : prev === 3 ? 5 : 2));
  };

  const handleToggleFilter = () => {
    setFilterMode((prev) => (prev === 'normal' ? 'high-contrast' : 'normal'));
  };

  const handleToggleAudio = () => {
    if (!boothAudio.isPlaying()) {
      boothAudio.start();
      boothAudio.setMuted(false);
      setMuted(false);
    } else {
      setMuted(boothAudio.toggleMute());
    }
  };

  const handleCreateNew = () => {
    stopCamera();
    boothAudio.stop();
    setPendingPreview(null);
    setCaptureMode('idle');
    setSession(null);
    setSessionId(null);
    setLoadError(null);
    setActionError(null);
    window.history.pushState({}, '', '/');
  };

  const handleSwitchTestRole = async () => {
    if (!session) return;
    stopCamera();
    setPendingPreview(null);
    setCaptureMode('idle');
    const nextSide: ParticipantSide = mySide === 'left' ? 'right' : 'left';
    setSavedTabRole(session.id, nextSide);
    setMySide(nextSide);
    if (nextSide === 'right' && !session.friendJoined) {
      const updated = await joinSession(session.id, 'right');
      setSession(updated);
    }
  };

  // Hidden shared file input for upload/replace
  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/jpeg,image/png,image/webp,image/gif"
      style={{ display: 'none' }}
      onChange={handleFilesSelected}
    />
  );

  // Loading state
  if (loading) {
    return (
      <main className="editorial-stage">
        <section className="editorial-col editorial-left">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            <span>halflight · 35mm</span>
          </div>
          <StarIcon variant="outline" size={28} className="editorial-star is-waiting" />
          <h1 className="editorial-headline">
            <span>LOADING</span>
            <span>SESSION</span>
          </h1>
        </section>
        <section className="editorial-col editorial-center">
          <PhotoStripGrid
            leftPhotos={[null, null, null, null]}
            rightPhotos={[null, null, null, null]}
            activeSide="left"
            activeSlotIndex={null}
            countdownValue={null}
            cameraReady={false}
            videoRef={videoRef}
            pendingPreview={null}
            flashTrigger={0}
            countdownSeconds={countdownSeconds}
            filterMode={filterMode}
            canEditSlots={false}
          />
        </section>
        <section className="editorial-col editorial-right" />
      </main>
    );
  }

  // Error / not found session
  if (sessionId && loadError) {
    return (
      <main className="editorial-stage">
        <section className="editorial-col editorial-left">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            <span>halflight · 35mm</span>
          </div>
          <StarIcon variant="outline" size={28} className="editorial-star" />
          <h1 className="editorial-headline">
            <span>BOOTH NOT</span>
            <span>FOUND</span>
          </h1>
          <p className="editorial-copy">{loadError}</p>
          <div className="editorial-actions">
            <button type="button" className="btn-primary" onClick={handleCreateNew}>
              START A NEW BOOTH
            </button>
          </div>
        </section>
        <section className="editorial-col editorial-center">
          <PhotoStripGrid
            leftPhotos={[null, null, null, null]}
            rightPhotos={[null, null, null, null]}
            activeSide="left"
            activeSlotIndex={null}
            countdownValue={null}
            cameraReady={false}
            videoRef={videoRef}
            pendingPreview={null}
            flashTrigger={0}
            countdownSeconds={countdownSeconds}
            filterMode={filterMode}
            canEditSlots={false}
          />
        </section>
        <section className="editorial-col editorial-right" />
      </main>
    );
  }

  // Final Screen: Both Halves Complete -> Photobooth Dispenser Reveal
  if (session && bothCompleted) {
    const canRetakeMine = mySide === 'left' || mySide === 'right';
    return (
      <>
        {hiddenFileInput}
        <DispenserReveal
          session={session}
          onCreateNew={handleCreateNew}
          canRetakeMine={canRetakeMine}
          onRetakeMine={handleRetakeAll}
        />
        {hasLocalHostToken(session.id) && (
          <div className="subtle-role-bar">
            <span>Viewing: {mySide === 'left' ? 'Creator' : 'Friend'}</span>
            <button type="button" onClick={handleSwitchTestRole}>
              Switch
            </button>
          </div>
        )}
      </>
    );
  }

  // Opening Screen (No session created yet)
  if (!session) {
    const currentStanza = SONG_LYRICS[0];
    return (
      <>
        {hiddenFileInput}
        <main className="editorial-stage">
          <section className="editorial-col editorial-left">
            <div className="eyebrow">
            <span className="eyebrow-dot" />
            <span>halflight · 35mm</span>
          </div>
            <StarIcon variant="filled" size={28} className="editorial-star" />
            <h1 className="editorial-headline">
              <span>4 POSES</span>
              <span>1 SONG</span>
              <span>2 CITIES</span>
            </h1>
            <p className="editorial-copy">
              Take four monochrome poses from your room, then send the link so your friend can
              finish the other half from theirs.
            </p>

            <div className="city-input-wrap">
              <input
                type="text"
                className="city-input"
                placeholder="Your city (optional)"
                maxLength={24}
                value={cityDraft}
                onChange={(e) => setCityDraft(e.target.value)}
              />
            </div>

            <div className="editorial-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => handleStartNewSession('camera')}
                disabled={creating}
              >
                <Camera size={13} />
                <span>{creating ? 'STARTING...' : 'START PHOTOBOOTH'}</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => handleStartNewSession('upload')}
                disabled={creating}
              >
                <Upload size={13} />
                <span>UPLOAD PHOTOS</span>
              </button>
            </div>

            {actionError && <p className="error-note">{actionError}</p>}
          </section>

          <section className="editorial-col editorial-center">
            <PhotoStripGrid
              leftPhotos={[null, null, null, null]}
              rightPhotos={[null, null, null, null]}
              activeSide="left"
              activeSlotIndex={null}
              countdownValue={null}
              cameraReady={false}
              videoRef={videoRef}
              pendingPreview={null}
              flashTrigger={0}
              countdownSeconds={countdownSeconds}
              filterMode={filterMode}
              onCycleCountdown={handleCycleCountdown}
              onToggleFilter={handleToggleFilter}
              canEditSlots={false}
            />
          </section>

          <section className="editorial-col editorial-right">
            <div className="lyrics-header-row">
              <span className="song-meta-label">1 SONG · 4 POSES</span>
              <button
                type="button"
                className="audio-toggle-btn"
                onClick={handleToggleAudio}
                title={muted ? 'Unmute music' : 'Play / mute music'}
              >
                {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              </button>
            </div>
            <div className="lyrics-block">
              {currentStanza.lines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </div>
            <div className="pose-progress-pills">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`pose-dot ${i === 0 ? 'is-active' : ''}`} />
              ))}
            </div>
          </section>
        </main>
      </>
    );
  }

  // Active Session Views (Share Waiting Room OR Capturing/Uploading Half)
  const shareUrl = `${window.location.origin}/${session.id}`;
  const isWaitingForFriend = mySide === 'left' && myCompleted && !session.rightCompleted;
  const friendPhotosCount = session.rightPhotos.filter(Boolean).length;
  const myPhotosCount = myPhotos.filter(Boolean).length;

  const displayedLyricIndex =
    activeSlotIndex !== null
      ? activeSlotIndex
      : pendingPreview !== null
        ? pendingPreview.index
        : lyricIndex;
  const currentStanza = SONG_LYRICS[displayedLyricIndex] || SONG_LYRICS[0];

  return (
    <>
      {hiddenFileInput}
      <main className="editorial-stage">
        {/* LEFT COLUMN */}
        <section className="editorial-col editorial-left">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            <span>halflight · 35mm</span>
          </div>

          {isWaitingForFriend ? (
            <>
              <StarIcon variant="filled" size={28} className="editorial-star" />
              <h1 className="editorial-headline">
                <span>YOUR HALF</span>
                <span>IS READY</span>
              </h1>
              <p className="editorial-copy">
                Send this link to your friend. They&apos;ll see the pose you left them and finish
                each photo from their room.
              </p>

              <div className="editorial-actions">
                <button type="button" className="btn-primary" onClick={handleCopyShareLink}>
                  {copiedLink ? <Check size={13} /> : null}
                  <span>{copiedLink ? 'COPIED LINK' : 'SEND THE LINK'}</span>
                </button>
                <button type="button" className="btn-secondary" onClick={handleRetakeAll}>
                  <RotateCcw size={12} />
                  <span>RETAKE</span>
                </button>
              </div>

              <div
                className="session-link-readout"
                onClick={handleCopyShareLink}
                title="Click to copy invitation link"
              >
                {shareUrl.replace(/^https?:\/\//, '')}
              </div>

              <div className="live-status-row">
                <span
                  className={`status-dot ${
                    session.presence.rightOnline > 0 || session.friendJoined ? 'is-online' : ''
                  }`}
                />
                <span>
                  {session.presence.rightOnline > 0
                    ? `Friend is in the booth (${friendPhotosCount}/4)`
                    : session.friendJoined
                      ? `Friend joined (${friendPhotosCount}/4 poses)`
                      : wsConnected
                        ? 'Waiting for your friend to open the link...'
                        : 'Connecting live sync...'}
                </span>
              </div>
            </>
          ) : mySide === 'right' ? (
            <>
              <StarIcon variant="outline" size={28} className="editorial-star is-waiting" />
              <h1 className="editorial-headline">
                <span>YOUR HALF</span>
                <span>IS WAITING</span>
              </h1>
              <p className="editorial-copy">
                {activeSlotIndex !== null
                  ? 'Match the pose on the left across the center seam.'
                  : 'Your friend left four poses for you. Record yours with the camera or upload photos from your device.'}
              </p>

              {activeSlotIndex === null && !myCompleted && (
                <>
                  <div className="city-input-wrap">
                    <input
                      type="text"
                      className="city-input"
                      placeholder="Your city (optional)"
                      maxLength={24}
                      value={cityDraft}
                      onChange={(e) => setCityDraft(e.target.value)}
                    />
                  </div>
                  <div className="editorial-actions">
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => handleFriendStart('camera')}
                    >
                      <Camera size={13} />
                      <span>{myPhotosCount > 0 ? 'RESUME CAMERA' : 'TAKE YOUR HALF'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleTriggerBatchUpload}
                    >
                      <Upload size={13} />
                      <span>UPLOAD PHOTOS</span>
                    </button>
                  </div>
                </>
              )}

              {activeSlotIndex !== null && (
                <div className="editorial-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      stopCamera();
                      setCaptureMode('upload');
                    }}
                  >
                    CANCEL
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <StarIcon variant="filled" size={28} className="editorial-star" />
              <h1 className="editorial-headline">
                <span>4 POSES</span>
                <span>1 SONG</span>
                <span>2 CITIES</span>
              </h1>

              {activeSlotIndex === null && !myCompleted && (
                <>
                  <p className="editorial-copy">
                    {captureMode === 'upload'
                      ? 'Click any left slot to upload a photo, or upload up to four at once. Hover a photo to replace or retake.'
                      : 'Take all four poses with the countdown camera or upload photos from your device.'}
                  </p>
                  <div className="editorial-actions">
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        const missing = [0, 1, 2, 3].filter((i) => !myPhotos[i]);
                        void runPoseCountdown(
                          session.id,
                          mySide,
                          missing.length ? missing : [0, 1, 2, 3],
                          false
                        );
                      }}
                    >
                      <Camera size={13} />
                      <span>{myPhotosCount > 0 ? 'FINISH WITH CAMERA' : 'START CAMERA'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleTriggerBatchUpload}
                    >
                      <Upload size={13} />
                      <span>UPLOAD PHOTOS</span>
                    </button>
                  </div>
                  {myPhotosCount > 0 && (
                    <div className="editorial-secondary-row">
                      <button type="button" className="text-action-btn" onClick={handleRetakeAll}>
                        <RotateCcw size={11} />
                        <span>CLEAR &amp; RETAKE</span>
                      </button>
                    </div>
                  )}
                </>
              )}

              {activeSlotIndex !== null && (
                <div className="editorial-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      stopCamera();
                      setCaptureMode('upload');
                    }}
                  >
                    STOP CAMERA
                  </button>
                </div>
              )}
            </>
          )}

          {actionError && <p className="error-note">{actionError}</p>}
        </section>

        {/* CENTER COLUMN: 2x4 PHOTO STRIP */}
        <section className="editorial-col editorial-center">
          <PhotoStripGrid
            leftPhotos={session.leftPhotos}
            rightPhotos={session.rightPhotos}
            activeSide={mySide}
            activeSlotIndex={activeSlotIndex}
            countdownValue={countdownValue}
            cameraReady={cameraReady}
            videoRef={videoRef}
            pendingPreview={pendingPreview}
            flashTrigger={flashTrigger}
            countdownSeconds={countdownSeconds}
            filterMode={filterMode}
            onCycleCountdown={handleCycleCountdown}
            onToggleFilter={handleToggleFilter}
            canEditSlots={!bothCompleted}
            onUploadSlotClick={handleTriggerUploadForSlot}
            onRetakeSlotClick={handleRetakeSingleSlot}
            onConfirmPending={handleConfirmPending}
            onDiscardPending={handleDiscardPending}
          />
        </section>

        {/* RIGHT COLUMN: SYNCED LYRICS OR LIVE FRIEND STATUS */}
        <section className="editorial-col editorial-right">
          {isWaitingForFriend ? (
            <div className="friend-progress-card">
              <div className="friend-progress-title">LIVE SESSION</div>
              <p className="friend-progress-sub">
                {session.rightPhotos.some(Boolean)
                  ? `Your friend has completed ${friendPhotosCount} of 4 poses. This page will automatically print your final strip when they finish.`
                  : 'Keep this tab open or close it anytime — your photos are saved and will reveal automatically once your friend completes their half.'}
              </p>
              <div className="pose-progress-pills">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`pose-dot ${session.rightPhotos[i] ? 'is-done' : ''}`}
                  />
                ))}
              </div>
              <div className="capture-controls-toolbar">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleCreateNew}
                >
                  NEW SESSION
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="lyrics-header-row">
                <span className="song-meta-label">
                  POSE {displayedLyricIndex + 1} OF 4
                </span>
                <button
                  type="button"
                  className="audio-toggle-btn"
                  onClick={handleToggleAudio}
                  title={muted ? 'Unmute music' : 'Play / mute music'}
                >
                  {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
              </div>
              <div className="lyrics-block" key={displayedLyricIndex}>
                {currentStanza.lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </div>
              <div className="pose-progress-pills">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`pose-dot ${
                      myPhotos[i]
                        ? 'is-done'
                        : activeSlotIndex === i
                          ? 'is-active'
                          : ''
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      </main>

      {hasLocalHostToken(session.id) && (
        <div className="subtle-role-bar">
          <span>Role: {mySide === 'left' ? 'Creator' : 'Friend'}</span>
          <button type="button" onClick={handleSwitchTestRole}>
            Switch to {mySide === 'left' ? 'Friend' : 'Creator'}
          </button>
        </div>
      )}
    </>
  );
};

export default App;
