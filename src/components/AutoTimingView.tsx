import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  FastForward,
  Film,
  Hand,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sliders,
  Square,
  Trash2,
} from 'lucide-react';
import type { AutoTimingEntry, AutoTimingHeatRecord, SportEvent, SportsDatabase } from '../types.ts';
import {
  formatSecondsToTrackTime,
  isFinalCancelledByRain,
  makeAutoTimingKey,
} from '../utils/roleHelpers.ts';

interface AutoTimingViewProps {
  db: SportsDatabase;
  operatorName: string;
  onSaveAutoTiming: (record: AutoTimingHeatRecord) => Promise<void> | void;
}

type TimingPhase = 'IDLE' | 'COUNTDOWN' | 'RECORDING' | 'REVIEW';

const DELAY_OPTIONS = [0, 3, 5, 7, 10] as const;

export const AutoTimingView: React.FC<AutoTimingViewProps> = ({
  db,
  operatorName,
  onSaveAutoTiming,
}) => {
  // 篩選所有徑項（含接力），按賽程序號排序
  const trackEvents = useMemo(() => {
    const progOrder = new Map(db.programme.map((p) => [p.eventCode, p.eventNum]));
    return db.events
      .filter((e) => e.type === 'T')
      .sort((a, b) => (progOrder.get(a.code) ?? 999) - (progOrder.get(b.code) ?? 999));
  }, [db.events, db.programme]);

  const [selectedEventCode, setSelectedEventCode] = useState<string>(trackEvents[0]?.code || '');
  const selectedEvent: SportEvent | undefined = useMemo(
    () => trackEvents.find((e) => e.code === selectedEventCode) || trackEvents[0],
    [trackEvents, selectedEventCode]
  );

  const heatsForEvent = useMemo(() => {
    if (!selectedEvent) return [1];
    const set = new Set<number>();
    for (const r of db.laneResults) {
      if (r.eventCode === selectedEvent.code) set.add(r.heatNum || 1);
    }
    const list = [...set].sort((a, b) => a - b);
    return list.length > 0 ? list : [1];
  }, [db.laneResults, selectedEvent]);

  const [selectedHeat, setSelectedHeat] = useState<number>(1);
  useEffect(() => {
    if (!heatsForEvent.includes(selectedHeat)) {
      setSelectedHeat(heatsForEvent[0] || 1);
    }
  }, [heatsForEvent, selectedHeat]);

  const heatKey = selectedEvent ? makeAutoTimingKey(selectedEvent.code, selectedHeat) : '';
  const existingRecord = heatKey ? db.autoTiming?.[heatKey] : undefined;

  // 相機與模擬狀態
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [simMode, setSimMode] = useState(false);

  // 終點線設定（0.1 ~ 0.9）與防呆選項
  const [finishLineX, setFinishLineX] = useState(0.5);
  const [draggingLine, setDraggingLine] = useState(false);
  const [delaySeconds, setDelaySeconds] = useState<number>(7);
  const [sensitivity, setSensitivity] = useState<'low' | 'medium' | 'high'>('medium');
  const [showLaneGuides, setShowLaneGuides] = useState(true);
  const [disableLaneWarning, setDisableLaneWarning] = useState(false);

  // 計時狀態
  const [phase, setPhase] = useState<TimingPhase>('IDLE');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordingStartOffsetSec, setRecordingStartOffsetSec] = useState(0);
  const [activeFlashLane, setActiveFlashLane] = useState<number | null>(null);

  // 兩套獨立時間記錄（自動偵測 + 手動拍錶）
  const [autoEntries, setAutoEntries] = useState<AutoTimingEntry[]>([]);
  const [manualEntries, setManualEntries] = useState<AutoTimingEntry[]>([]);
  const [activeSource, setActiveSource] = useState<'AUTO' | 'MANUAL_TAP'>('AUTO');

  // 錄影回放（慢鏡逐格補點）
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [reviewPlaybackRate, setReviewPlaybackRate] = useState<number>(0.25);
  const [reviewVideoTime, setReviewVideoTime] = useState<number>(0);
  const [pickLane, setPickLane] = useState<number | ''>('');

  // 送出狀態
  const [sending, setSending] = useState(false);
  const [sentNotice, setSentNotice] = useState('');

  // Refs
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const reviewVideoRef = useRef<HTMLVideoElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const gunStartPerfRef = useRef<number>(0);
  const recordingStartPerfRef = useRef<number>(0);
  const rafTimerRef = useRef<number | null>(null);
  const rafMotionRef = useRef<number | null>(null);
  const prevLaneLumaRef = useRef<number[]>(Array(8).fill(-1));
  const laneCooldownRef = useRef<number[]>(Array(8).fill(0));
  const finishLineXRef = useRef<number>(finishLineX);
  const sensitivityRef = useRef(sensitivity);
  const isRelayRef = useRef(Boolean(selectedEvent?.isRelay));

  useEffect(() => {
    finishLineXRef.current = finishLineX;
  }, [finishLineX]);
  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);
  useEffect(() => {
    isRelayRef.current = Boolean(selectedEvent?.isRelay);
  }, [selectedEvent?.isRelay]);

  // 切換組別時載入已有雲端記錄（若非計時中）
  useEffect(() => {
    if (phase !== 'IDLE' && phase !== 'REVIEW') return;
    if (existingRecord) {
      setAutoEntries(existingRecord.entries || []);
      setDisableLaneWarning(Boolean(existingRecord.disableLaneWarning));
      setActiveSource('AUTO');
    } else {
      setAutoEntries([]);
      setManualEntries([]);
    }
    setSentNotice('');
  }, [heatKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // 清理相機與 ObjectURL
  useEffect(() => {
    return () => {
      if (rafTimerRef.current) cancelAnimationFrame(rafTimerRef.current);
      if (rafMotionRef.current) cancelAnimationFrame(rafMotionRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  // 開啟 / 關閉相機
  const startCamera = useCallback(async () => {
    setCameraError('');
    setSimMode(false);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('此瀏覽器不支援相機存取，請使用 iPad Safari (HTTPS) 或啟用「模擬測試模式」。');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        `無法開啟相機：${(err as Error).message || '請允許相機權限'}。可按「模擬測試模式」先行演練。`
      );
    }
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setSimMode(false);
  }, []);

  // 開始 MediaRecorder 錄影 + 終點線動態偵測
  const beginRecordingAndDetection = useCallback(() => {
    const nowPerf = performance.now();
    const offsetSec = Math.max(0, (nowPerf - gunStartPerfRef.current) / 1000);
    recordingStartPerfRef.current = nowPerf;
    setRecordingStartOffsetSec(offsetSec);
    setPhase('RECORDING');

    // 重置偵測背景
    prevLaneLumaRef.current = Array(8).fill(-1);
    laneCooldownRef.current = Array(8).fill(0);

    // 啟動本機錄影（供賽後慢鏡補點）
    if (streamRef.current && typeof MediaRecorder !== 'undefined') {
      try {
        recordedChunksRef.current = [];
        const preferredTypes = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'];
        const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));
        const recorder = mimeType
          ? new MediaRecorder(streamRef.current, { mimeType })
          : new MediaRecorder(streamRef.current);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          if (recordedChunksRef.current.length > 0) {
            const blob = new Blob(recordedChunksRef.current, {
              type: recorder.mimeType || 'video/mp4',
            });
            const url = URL.createObjectURL(blob);
            setVideoUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return url;
            });
          }
        };
        recorder.start(250);
        mediaRecorderRef.current = recorder;
      } catch {
        // 裝置不支援 MediaRecorder 時仍照常進行即時偵測與手動拍錶
      }
    }

    // 啟動終點線 Slit-Scan 偵測迴圈
    const detectLoop = () => {
      const video = liveVideoRef.current;
      const canvas = analysisCanvasRef.current;
      if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
        const w = 160;
        const h = 120;
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const linePx = Math.max(2, Math.min(w - 3, Math.round(finishLineXRef.current * w)));
          const stripData = ctx.getImageData(linePx - 1, 0, 3, h).data;
          const threshold =
            sensitivityRef.current === 'high' ? 18 : sensitivityRef.current === 'low' ? 38 : 26;
          const nowMs = performance.now();
          const laneHeight = h / 8;

          for (let laneIdx = 0; laneIdx < 8; laneIdx++) {
            const yStart = Math.floor(laneIdx * laneHeight);
            const yEnd = Math.min(h, Math.floor((laneIdx + 1) * laneHeight));
            let sumLuma = 0;
            let count = 0;
            for (let y = yStart; y < yEnd; y++) {
              for (let x = 0; x < 3; x++) {
                const idx = (y * 3 + x) * 4;
                const luma =
                  0.299 * stripData[idx] +
                  0.587 * stripData[idx + 1] +
                  0.114 * stripData[idx + 2];
                sumLuma += luma;
                count++;
              }
            }
            const avgLuma = count > 0 ? sumLuma / count : 0;
            const prevLuma = prevLaneLumaRef.current[laneIdx];
            if (prevLuma < 0) {
              prevLaneLumaRef.current[laneIdx] = avgLuma;
            } else {
              const diff = Math.abs(avgLuma - prevLuma);
              // 緩慢追蹤光線變化，但避免迅速吞掉衝線瞬間
              prevLaneLumaRef.current[laneIdx] = prevLuma * 0.92 + avgLuma * 0.08;
              if (diff >= threshold && nowMs - laneCooldownRef.current[laneIdx] > 1400) {
                laneCooldownRef.current[laneIdx] = nowMs;
                const tSec = Math.round(((nowMs - gunStartPerfRef.current) / 1000) * 100) / 100;
                const laneNo = laneIdx + 1; // 畫面上方 = 第 1 線，下方 = 第 8 線
                setActiveFlashLane(laneNo);
                window.setTimeout(() => setActiveFlashLane((cur) => (cur === laneNo ? null : cur)), 350);
                setAutoEntries((prev) =>
                  [
                    ...prev,
                    {
                      id: `auto_${Date.now()}_${laneNo}_${Math.random().toString(36).slice(2, 5)}`,
                      timeSec: tSec,
                      timeFormatted: formatSecondsToTrackTime(tSec, isRelayRef.current),
                      estimatedLane: laneNo,
                      source: 'AUTO' as const,
                    },
                  ].sort((a, b) => a.timeSec - b.timeSec)
                );
              }
            }
          }
        }
      }
      rafMotionRef.current = requestAnimationFrame(detectLoop);
    };

    if (cameraActive) {
      rafMotionRef.current = requestAnimationFrame(detectLoop);
    }
  }, [cameraActive]);

  // 按下「起點鳴槍」
  const handleGunStart = () => {
    setSentNotice('');
    setAutoEntries([]);
    setManualEntries([]);
    setActiveSource('AUTO');
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
      setVideoUrl(null);
    }
    const nowPerf = performance.now();
    gunStartPerfRef.current = nowPerf;
    setElapsedSec(0);

    let triggeredRecording = false;
    if (delaySeconds <= 0) {
      triggeredRecording = true;
      beginRecordingAndDetection();
    } else {
      setPhase('COUNTDOWN');
    }

    const tick = () => {
      const sec = (performance.now() - gunStartPerfRef.current) / 1000;
      setElapsedSec(sec);
      if (!triggeredRecording && sec >= delaySeconds) {
        triggeredRecording = true;
        beginRecordingAndDetection();
      }
      rafTimerRef.current = requestAnimationFrame(tick);
    };
    if (rafTimerRef.current) cancelAnimationFrame(rafTimerRef.current);
    rafTimerRef.current = requestAnimationFrame(tick);
  };

  // 立即提早開始錄影（不等滿 7 秒）
  const handleForceStartRecording = () => {
    if (phase === 'COUNTDOWN') {
      beginRecordingAndDetection();
    }
  };

  // 緊急手動拍錶（計時進行中隨時可按）
  const handleManualTap = (simulatedLane?: number) => {
    if (phase !== 'COUNTDOWN' && phase !== 'RECORDING') return;
    const tSec = Math.round(((performance.now() - gunStartPerfRef.current) / 1000) * 100) / 100;
    const entry: AutoTimingEntry = {
      id: `tap_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timeSec: tSec,
      timeFormatted: formatSecondsToTrackTime(tSec, Boolean(selectedEvent?.isRelay)),
      estimatedLane: simulatedLane,
      source: simulatedLane ? 'AUTO' : 'MANUAL_TAP',
    };
    if (simulatedLane) {
      // 模擬模式下直接模擬某線道自動偵測
      setActiveFlashLane(simulatedLane);
      window.setTimeout(() => setActiveFlashLane(null), 300);
      setAutoEntries((prev) => [...prev, entry].sort((a, b) => a.timeSec - b.timeSec));
    } else {
      setManualEntries((prev) => [...prev, entry].sort((a, b) => a.timeSec - b.timeSec));
    }
  };

  // 結束本組計時
  const handleStopTiming = () => {
    if (rafTimerRef.current) {
      cancelAnimationFrame(rafTimerRef.current);
      rafTimerRef.current = null;
    }
    if (rafMotionRef.current) {
      cancelAnimationFrame(rafMotionRef.current);
      rafMotionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setPhase('REVIEW');
    // 若自動偵測為 0 筆但手動拍錶有數據，自動切到手動拍錶頁
    setAutoEntries((curAuto) => {
      setManualEntries((curMan) => {
        if (curAuto.length === 0 && curMan.length > 0) {
          setActiveSource('MANUAL_TAP');
        }
        return curMan;
      });
      return curAuto;
    });
  };

  // 重置準備下一組
  const handleResetHeat = () => {
    if (rafTimerRef.current) cancelAnimationFrame(rafTimerRef.current);
    if (rafMotionRef.current) cancelAnimationFrame(rafMotionRef.current);
    setPhase('IDLE');
    setElapsedSec(0);
    setAutoEntries([]);
    setManualEntries([]);
    setSentNotice('');
  };

  // 拖動終點線（Pointer Events 同時支援 iPad 觸控與滑鼠）
  const updateLineFromClientX = (clientX: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = (clientX - rect.left) / rect.width;
    setFinishLineX(Math.max(0.08, Math.min(0.92, ratio)));
  };

  // 慢鏡回放控制
  const stepReviewVideo = (deltaSec: number) => {
    const v = reviewVideoRef.current;
    if (!v) return;
    v.pause();
    const next = Math.max(0, Math.min(v.duration || 999, v.currentTime + deltaSec));
    v.currentTime = next;
    setReviewVideoTime(next);
  };

  const handleSetPlaybackRate = (rate: number) => {
    setReviewPlaybackRate(rate);
    if (reviewVideoRef.current) {
      reviewVideoRef.current.playbackRate = rate;
    }
  };

  // 從慢鏡影片補記一名衝線時間
  const handlePickFromVideo = () => {
    const tSec = Math.round((recordingStartOffsetSec + reviewVideoTime) * 100) / 100;
    const newEntry: AutoTimingEntry = {
      id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timeSec: tSec,
      timeFormatted: formatSecondsToTrackTime(tSec, Boolean(selectedEvent?.isRelay)),
      estimatedLane: pickLane === '' ? undefined : Number(pickLane),
      source: 'VIDEO_PICK',
    };
    if (activeSource === 'AUTO') {
      setAutoEntries((prev) => [...prev, newEntry].sort((a, b) => a.timeSec - b.timeSec));
    } else {
      setManualEntries((prev) => [...prev, newEntry].sort((a, b) => a.timeSec - b.timeSec));
    }
  };

  const activeEntries = activeSource === 'AUTO' ? autoEntries : manualEntries;
  const setActiveEntries = activeSource === 'AUTO' ? setAutoEntries : setManualEntries;

  const handleDeleteEntry = (id: string) => {
    setActiveEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const handleChangeEntryLane = (id: string, laneStr: string) => {
    const lane = laneStr === '' ? undefined : Number(laneStr);
    setActiveEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, estimatedLane: lane } : e))
    );
  };

  // 送出至 Firebase RTDB 供「徑項 (終點名次)」即時套用
  const handleSendToFinish = async () => {
    if (!selectedEvent || !heatKey) return;
    if (activeEntries.length === 0) {
      window.alert('目前未有任何衝線時間可送出。');
      return;
    }
    setSending(true);
    try {
      const sorted = [...activeEntries].sort((a, b) => a.timeSec - b.timeSec);
      await onSaveAutoTiming({
        key: heatKey,
        eventCode: selectedEvent.code,
        heatNum: selectedHeat,
        entries: sorted,
        disableLaneWarning,
        updatedAt: new Date().toISOString(),
        updatedBy: operatorName || '自動計時員',
      });
      setSentNotice(
        `✅ 已送出 ${selectedEvent.name} 第 ${selectedHeat} 組共 ${sorted.length} 筆計時數據至「徑項 (終點名次)」！`
      );
    } finally {
      setSending(false);
    }
  };

  const countdownRemain = Math.max(0, delaySeconds - elapsedSec);

  return (
    <div className="space-y-4">
      {/* 頂部項目與組別選擇欄 */}
      <div className="rounded-3xl bg-gradient-to-r from-slate-900 via-teal-900 to-teal-800 p-4 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-bold">
              <Camera className="h-3.5 w-3.5 text-amber-300" /> iPad 徑項自動計時站
            </div>
            <h2 className="mt-1 text-lg font-black">終點相機自動計時 ＋ 慢鏡補點後備</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!cameraActive ? (
              <>
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300"
                >
                  <Camera className="h-4 w-4" /> 開啟後置鏡頭
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setSimMode(true);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                    simMode
                      ? 'bg-amber-300 text-slate-950'
                      : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                >
                  模擬測試模式
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/90 px-3 py-2 text-xs font-bold text-white hover:bg-rose-500"
              >
                <CameraOff className="h-4 w-4" /> 關閉鏡頭
              </button>
            )}
          </div>
        </div>

        {/* 選擇項目 & 組別 */}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-bold text-teal-100">選擇徑賽 / 接力項目</label>
            <select
              value={selectedEvent?.code || ''}
              onChange={(e) => {
                setSelectedEventCode(e.target.value);
                setPhase('IDLE');
              }}
              className="w-full rounded-xl border border-white/20 bg-slate-950/60 px-3 py-2 text-sm font-bold text-white outline-none focus:border-amber-300"
            >
              {trackEvents.map((ev) => {
                const cancelled = isFinalCancelledByRain(ev, db.events, db.rainyPlan);
                const roundTag =
                  ev.round === 'HEAT' ? '(初)' : ev.round === 'FINAL' ? '(決)' : '(直決)';
                return (
                  <option key={ev.code} value={ev.code} className="bg-slate-900 text-white">
                    {ev.name} {roundTag} {cancelled ? '[已取消]' : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-teal-100">選擇組別 (Heat)</label>
            <div className="flex flex-wrap gap-1.5">
              {heatsForEvent.map((h) => {
                const k = selectedEvent ? makeAutoTimingKey(selectedEvent.code, h) : '';
                const hasSent = Boolean(k && db.autoTiming?.[k]?.entries?.length);
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      setSelectedHeat(h);
                      setPhase('IDLE');
                    }}
                    className={`rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                      selectedHeat === h
                        ? 'bg-amber-300 text-slate-950'
                        : hasSent
                          ? 'bg-emerald-500/30 text-emerald-100 ring-1 ring-emerald-400/50'
                          : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    第 {h} 組 {hasSent && '✓'}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {cameraError && (
          <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-rose-500/20 px-3 py-2 text-xs font-bold text-rose-100 ring-1 ring-rose-400/40">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
            {cameraError}
          </div>
        )}
      </div>

      {/* 主操作區：左／上為鏡頭與終點線，右／下為控制與時間列表 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 鏡頭視窗 + 可拖動終點線 */}
        <div className="space-y-3 lg:col-span-7">
          <div
            ref={viewportRef}
            onPointerMove={(e) => {
              if (draggingLine) updateLineFromClientX(e.clientX);
            }}
            onPointerUp={() => setDraggingLine(false)}
            onPointerLeave={() => setDraggingLine(false)}
            className="relative aspect-video w-full overflow-hidden rounded-3xl border-2 border-slate-800 bg-slate-950 shadow-lg select-none touch-none"
          >
            {/* 真實鏡頭畫面 */}
            <video
              ref={liveVideoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />

            {/* 模擬模式或未開啟鏡頭畫面 */}
            {!cameraActive && (
              <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-slate-900 to-slate-950 p-6 text-center text-slate-300">
                {simMode ? (
                  <>
                    <div className="text-xs font-bold text-amber-300">
                      模擬跑道視角（上＝第 1 線，下＝第 8 線）
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      計時開始後，可點擊下方「模擬第 1–8 線衝線」按鈕測試自動偵測與終點名次連動
                    </p>
                  </>
                ) : (
                  <>
                    <Camera className="h-10 w-10 text-teal-400 opacity-70" />
                    <div className="mt-2 text-sm font-bold text-white">請按上方「開啟後置鏡頭」</div>
                    <p className="mt-1 max-w-sm text-xs text-slate-400">
                      將 iPad 架設於終點旁（畫面上方為第 1 線、下方為第 8 線），再用手指拖動紅色終點線對齊跑道終點線。
                    </p>
                  </>
                )}
              </div>
            )}

            {/* 8 條線道區域參考線（上 = 第 1 線，下 = 第 8 線） */}
            {showLaneGuides && (
              <div className="pointer-events-none absolute inset-0 flex flex-col">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((lane) => (
                  <div
                    key={lane}
                    className={`flex flex-1 items-center justify-between border-b border-white/15 px-2 transition ${
                      activeFlashLane === lane ? 'bg-emerald-400/35' : ''
                    }`}
                  >
                    <span className="rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-black text-amber-200">
                      第 {lane} 線
                    </span>
                    <span className="rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-bold text-white/70">
                      L{lane}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* 可手動拖動的終點線 */}
            <div
              style={{ left: `${finishLineX * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setDraggingLine(true);
              }}
              className="absolute inset-y-0 z-20 -ml-5 flex w-10 cursor-ew-resize items-center justify-center"
            >
              <div className="h-full w-1 bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.95)]" />
              <div className="absolute top-2 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white shadow">
                終點線 ⇄
              </div>
            </div>

            {/* 左上角即時碼錶與狀態覆蓋 */}
            <div className="pointer-events-none absolute top-3 left-3 z-30 flex items-center gap-2">
              <div className="rounded-2xl bg-black/75 px-3.5 py-1.5 font-mono text-2xl font-black text-emerald-300 backdrop-blur-xs">
                {formatSecondsToTrackTime(elapsedSec, Boolean(selectedEvent?.isRelay))}
              </div>
              {phase === 'COUNTDOWN' && (
                <div className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-black text-slate-950 shadow">
                  ⏳ {countdownRemain.toFixed(1)}s 後自動錄影
                </div>
              )}
              {phase === 'RECORDING' && (
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-black text-white shadow">
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" />
                  REC 偵測衝線中
                </div>
              )}
            </div>

            {/* 隱藏影像分析畫布 */}
            <canvas ref={analysisCanvasRef} className="hidden" />
          </div>

          {/* 模擬模式專用快速衝線按鈕 */}
          {simMode && (phase === 'COUNTDOWN' || phase === 'RECORDING') && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3">
              <div className="mb-1.5 text-xs font-extrabold text-amber-950">
                模擬模式：點擊線道模擬該線同學衝過終點線
              </div>
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((lane) => (
                  <button
                    key={lane}
                    type="button"
                    onClick={() => handleManualTap(lane)}
                    className="rounded-xl bg-amber-400 py-2 text-xs font-black text-slate-950 hover:bg-amber-300 active:scale-95"
                  >
                    L{lane} 衝線
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 主計時控制大按鈕列 */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {phase === 'IDLE' || phase === 'REVIEW' ? (
              <button
                type="button"
                onClick={handleGunStart}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-base font-black text-white shadow-md hover:bg-emerald-700 active:scale-[0.99] sm:col-span-2"
              >
                <Play className="h-5 w-5" /> 🔫 起點鳴槍（開始計時，{delaySeconds} 秒後自動錄影）
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleManualTap()}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-amber-400 py-4 text-base font-black text-slate-950 shadow-md hover:bg-amber-300 active:scale-95"
                >
                  <Hand className="h-5 w-5" /> 👆 手動拍錶（衝線即按 · {manualEntries.length}）
                </button>
                <button
                  type="button"
                  onClick={handleStopTiming}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-600 py-4 text-base font-black text-white shadow-md hover:bg-rose-700 active:scale-95"
                >
                  <Square className="h-5 w-5" /> ⏹ 結束本組計時
                </button>
                {phase === 'COUNTDOWN' && (
                  <button
                    type="button"
                    onClick={handleForceStartRecording}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 py-2 text-xs font-extrabold text-teal-800 hover:bg-teal-100 sm:col-span-2"
                  >
                    <FastForward className="h-4 w-4" /> 跑手已接近！立即提早開始錄影與偵測
                  </button>
                )}
              </>
            )}
          </div>

          {/* 參數微調欄 */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-teal-700" />
                <span className="font-bold text-slate-700">自動錄影延遲：</span>
                {DELAY_OPTIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDelaySeconds(d)}
                    className={`rounded-lg px-2 py-1 font-bold ${
                      delaySeconds === d
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {d}秒
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700">偵測靈敏度：</span>
                {(
                  [
                    ['low', '低'],
                    ['medium', '中'],
                    ['high', '高'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSensitivity(k)}
                    className={`rounded-lg px-2 py-1 font-bold ${
                      sensitivity === k
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-2.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={showLaneGuides}
                  onChange={(e) => setShowLaneGuides(e.target.checked)}
                  className="h-4 w-4 accent-teal-600"
                />
                顯示 1–8 線道區域線
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-amber-900">
                <input
                  type="checkbox"
                  checked={disableLaneWarning}
                  onChange={(e) => setDisableLaneWarning(e.target.checked)}
                  className="h-4 w-4 accent-amber-600"
                />
                高度不足：停用線道位置警告（僅傳送純時間序列）
              </label>
            </div>
          </div>

          {/* 賽後慢鏡回放逐格補點（Photo-Finish 後備） */}
          {videoUrl && (
            <div className="rounded-2xl border-2 border-teal-300 bg-teal-50/40 p-3.5 shadow-xs">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-sm font-black text-teal-900">
                  <Film className="h-4 w-4 text-teal-700" />
                  慢鏡回放補點（處理高度不足計漏）
                </div>
                <div className="flex items-center gap-1">
                  {[0.25, 0.5, 1].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => handleSetPlaybackRate(rate)}
                      className={`rounded-lg px-2 py-1 text-xs font-bold ${
                        reviewPlaybackRate === rate
                          ? 'bg-teal-700 text-white'
                          : 'bg-white text-slate-700 ring-1 ring-slate-200'
                      }`}
                    >
                      {rate}×
                    </button>
                  ))}
                </div>
              </div>

              <video
                ref={reviewVideoRef}
                src={videoUrl}
                controls
                playsInline
                onLoadedMetadata={(e) => {
                  e.currentTarget.playbackRate = reviewPlaybackRate;
                }}
                onTimeUpdate={(e) => setReviewVideoTime(e.currentTarget.currentTime)}
                className="aspect-video w-full rounded-xl bg-black"
              />

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => stepReviewVideo(-0.1)}
                    className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                  >
                    ◀ -0.10s
                  </button>
                  <button
                    type="button"
                    onClick={() => stepReviewVideo(-0.02)}
                    className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                  >
                    ◀ -0.02s
                  </button>
                  <button
                    type="button"
                    onClick={() => stepReviewVideo(0.02)}
                    className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                  >
                    +0.02s ▶
                  </button>
                  <button
                    type="button"
                    onClick={() => stepReviewVideo(0.1)}
                    className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                  >
                    +0.10s ▶
                  </button>
                </div>

                <div className="font-mono text-sm font-black text-teal-900">
                  賽事時間：
                  {formatSecondsToTrackTime(
                    recordingStartOffsetSec + reviewVideoTime,
                    Boolean(selectedEvent?.isRelay)
                  )}
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <select
                  value={pickLane}
                  onChange={(e) => setPickLane(e.target.value === '' ? '' : Number(e.target.value))}
                  className="rounded-xl border border-teal-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-800"
                >
                  <option value="">線道（選填）</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((l) => (
                    <option key={l} value={l}>
                      第 {l} 線
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handlePickFromVideo}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-black text-white hover:bg-teal-700"
                >
                  <Plus className="h-4 w-4" /> 在此畫面補記一名衝線時間
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 右側：衝線時間清單 + 切換來源 + 送出至終點名次組 */}
        <div className="flex flex-col rounded-3xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-black text-slate-900">
              本組衝線時間序列（快 → 慢）
            </h3>
            <button
              type="button"
              onClick={handleResetHeat}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" /> 清空重測
            </button>
          </div>

          {/* 切換：自動偵測 vs 手動拍錶 */}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveSource('AUTO')}
              className={`rounded-lg py-1.5 text-xs font-extrabold transition ${
                activeSource === 'AUTO'
                  ? 'bg-white text-teal-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              🤖 自動偵測 ({autoEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSource('MANUAL_TAP')}
              className={`rounded-lg py-1.5 text-xs font-extrabold transition ${
                activeSource === 'MANUAL_TAP'
                  ? 'bg-white text-amber-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              👆 手動拍錶 ({manualEntries.length})
            </button>
          </div>

          {/* 時間列表 */}
          <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto max-h-[420px]">
            {activeEntries.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
                {phase === 'IDLE'
                  ? '尚未開始計時。請按下「起點鳴槍」開始本組計時。'
                  : '等待跑手衝過紅線，或直接按「手動拍錶」記錄時間…'}
              </div>
            ) : (
              activeEntries.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 text-xs font-black text-white">
                      {idx + 1}
                    </span>
                    <span className="font-mono text-base font-black text-slate-900">
                      {entry.timeFormatted}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        entry.source === 'AUTO'
                          ? 'bg-emerald-100 text-emerald-800'
                          : entry.source === 'VIDEO_PICK'
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {entry.source === 'AUTO'
                        ? '自動'
                        : entry.source === 'VIDEO_PICK'
                          ? '慢鏡補點'
                          : '拍錶'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={entry.estimatedLane ?? ''}
                      onChange={(e) => handleChangeEntryLane(entry.id, e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-bold text-slate-700"
                    >
                      <option value="">不限線</option>
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((l) => (
                        <option key={l} value={l}>
                          第{l}線
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleDeleteEntry(entry.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-100 hover:text-rose-600"
                      title="刪除此誤觸時間"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {sentNotice && (
            <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {sentNotice}
            </div>
          )}

          {/* 送出按鈕 */}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={sending || activeEntries.length === 0}
              onClick={handleSendToFinish}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-teal-600 py-3 text-sm font-black text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {sending ? '傳送中…' : `送出至「徑項 (終點名次)」(${activeEntries.length} 筆)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
