import React, { useState } from 'react';
import { ImageUp, Video, Info, UploadCloud, Camera, Square } from 'lucide-react';

interface YoloDetectorTabProps {
  apiBaseUrl: string;
}

interface DetectionSummary {
  class?: string;
  confidence?: number;
  box?: number[];
  [key: string]: unknown;
}

interface ImageInferenceResult {
  model?: string;
  workflow?: string;
  output_name?: string;
  image?: string;
  annotated_image?: string;
  detections?: DetectionSummary[];
  predictions?: DetectionSummary[];
  [key: string]: unknown;
}

interface VideoInferenceResult {
  provider?: string;
  model?: string;
  video_url?: string;
  processed_frames?: number;
  inference_frames?: number;
  sample_every?: number;
  confidence_threshold?: number;
  detections?: number;
  class_counts?: Record<string, number>;
  possible_collision_frames?: number;
  truncated?: boolean;
  [key: string]: unknown;
}

export const YoloDetectorTab: React.FC<YoloDetectorTabProps> = ({ apiBaseUrl }) => {
  const base = apiBaseUrl.trim().replace(/\/+$/, '');
  const [imageResult, setImageResult] = useState<ImageInferenceResult | null>(null);
  const [videoResult, setVideoResult] = useState<VideoInferenceResult | null>(null);
  const [workflowResult, setWorkflowResult] = useState<ImageInferenceResult | null>(null);
  const [loadingTarget, setLoadingTarget] = useState<'image' | 'video' | null>(null);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [roboflowLiveEnabled, setRoboflowLiveEnabled] = useState(false);
  const [roboflowLiveError, setRoboflowLiveError] = useState<string | null>(null);
  const [simulatedLiveEnabled, setSimulatedLiveEnabled] = useState(false);
  const [simulatedLiveError, setSimulatedLiveError] = useState<string | null>(null);

  const handleMultipartUpload = async (
    e: React.FormEvent<HTMLFormElement>,
    endpoint: '/model/predict' | '/model/predict-video',
    kind: 'image' | 'video'
  ) => {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    setLoadingTarget(kind);
    try {
      const res = await fetch(`${base}${endpoint}`, {
        method: 'POST',
        body: formData,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      if (kind === 'image') setImageResult(body);
      else setVideoResult(body);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Backend unreachable (${endpoint}). Run Flask app.py or configure API Base URL.`;
      if (kind === 'image') setImageResult({ error: msg });
      else setVideoResult({ error: msg });
    } finally {
      setLoadingTarget(null);
    }
  };

  const runRoboflow = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const form = e.currentTarget.form;
    if (!form) return;
    setLoadingTarget('image');
    try {
      const res = await fetch(`${base}/model/roboflow-predict`, {
        method: 'POST', body: new FormData(form),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setWorkflowResult(body);
    } catch (err) {
      setWorkflowResult({ error: `Roboflow workflow unavailable: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setLoadingTarget(null);
    }
  };

  const runRoboflowVideo = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const form = e.currentTarget.form;
    if (!form) return;
    setLoadingTarget('video');
    try {
      const res = await fetch(`${base}/model/roboflow-predict-video`, {
        method: 'POST', body: new FormData(form),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setVideoResult(body);
    } catch (err) {
      setVideoResult({ error: `Roboflow WebRTC video failed: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setLoadingTarget(null);
    }
  };

  return (
    <div className="rg-scroll h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex items-start gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs text-sky-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
          <div>
            <strong className="font-semibold">Flask YOLOv8 Endpoint Mapping:</strong>{' '}
            Dropzones post <code className="text-sky-300">multipart/form-data</code> directly
            to <code className="text-sky-300">{base || ''}/model/predict</code> and{' '}
            <code className="text-sky-300">{base || ''}/model/predict-video</code>. To remap routes
            for a local Flask <code className="text-sky-300">app.py</code>, update the API
            Base URL popover in the top bar (e.g.{' '}
            <code className="text-sky-300">http://127.0.0.1:5000</code>).
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Image Dropzone */}
          <form
            action={`${base}/model/predict`}
            method="post"
            encType="multipart/form-data"
            onSubmit={(e) => handleMultipartUpload(e, '/model/predict', 'image')}
            className="rg-card flex flex-col justify-between rounded-2xl p-5"
          >
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
                <ImageUp className="h-4 w-4 text-sky-400" />
                <span>Crash Frame Image Inference</span>
              </div>
              <p className="mb-4 text-xs text-slate-400">
                POST <code>/model/predict</code> · <code>accept=&quot;image/*&quot;</code>
              </p>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-600 bg-[#060a13]/70 p-6 text-center hover:border-sky-400">
                <UploadCloud className="mb-2 h-7 w-7 text-sky-400" />
                <span className="text-xs font-medium text-slate-200">
                  Select traffic camera snapshot
                </span>
                <input
                  type="file"
                  name="image"
                  accept="image/*"
                  required
                  className="mt-3 text-xs text-slate-400 file:mr-3 file:rounded-md file:border-0 file:bg-sky-500/20 file:px-3 file:py-1 file:text-xs file:text-sky-300"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={loadingTarget === 'image'}
              className="mt-4 w-full rounded-lg bg-sky-600 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-60"
            >
              {loadingTarget === 'image' ? 'Processing image…' : 'Run YOLOv8 Image Predict'}
            </button>
            <button type="button" onClick={runRoboflow} disabled={loadingTarget === 'image'}
              className="mt-2 w-full rounded-lg border border-emerald-500/35 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-60">
              Run published Roboflow image workflow
            </button>

            {loadingTarget === 'image' && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full w-1/3 animate-pulse rounded-full bg-sky-400" /></div>}
            {imageResult && (
              <div className="mt-4 space-y-3">
                {typeof imageResult.error === 'string' ? <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{imageResult.error}</p> : null}
                {(imageResult.image || imageResult.annotated_image) && <img src={String(imageResult.image || imageResult.annotated_image)} alt="YOLOv8 annotated detections" className="max-h-[440px] w-full rounded-xl border border-slate-700 bg-[#060a13] object-contain" />}
                <pre className="tabular-mono max-h-40 overflow-auto rounded-lg border border-slate-800 bg-[#060a13] p-2.5 text-[11px] text-slate-300">
                  {JSON.stringify({ model: imageResult.model, confidence_threshold: imageResult.confidence_threshold, detections: imageResult.detections, possible_collisions: imageResult.possible_collisions }, null, 2)}
                </pre>
              </div>
            )}
            {workflowResult && (
              <div className="mt-4 space-y-3">
                {typeof workflowResult.error === 'string' ? <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{workflowResult.error}</p> : null}
                {workflowResult.annotated_image && <img src={workflowResult.annotated_image} alt="Roboflow annotated detections" className="max-h-[440px] w-full rounded-xl border border-emerald-900/60 bg-[#060a13] object-contain" />}
                <pre className="tabular-mono max-h-40 overflow-auto rounded-lg border border-emerald-900/60 bg-[#060a13] p-2.5 text-[11px] text-emerald-100">
                  {JSON.stringify({ workflow: workflowResult.workflow, confidence_threshold: workflowResult.confidence_threshold, detections: workflowResult.predictions, possible_collisions: workflowResult.possible_collisions }, null, 2)}
                </pre>
              </div>
            )}
          </form>

          {/* Video Dropzone */}
          <form
            action={`${base}/model/predict-video`}
            method="post"
            encType="multipart/form-data"
            onSubmit={(e) => handleMultipartUpload(e, '/model/predict-video', 'video')}
            className="rg-card flex flex-col justify-between rounded-2xl p-5"
          >
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Video className="h-4 w-4 text-violet-400" />
                <span>Corridor CCTV Video Inference</span>
              </div>
              <p className="mb-4 text-xs text-slate-400">
                POST <code>/model/predict-video</code> · <code>accept=&quot;video/*&quot;</code>
              </p>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-600 bg-[#060a13]/70 p-6 text-center hover:border-violet-400">
                <UploadCloud className="mb-2 h-7 w-7 text-violet-400" />
                <span className="text-xs font-medium text-slate-200">
                  Select dashcam or CCTV clip
                </span>
                <input
                  type="file"
                  name="video"
                  accept="video/*"
                  required
                  className="mt-3 text-xs text-slate-400 file:mr-3 file:rounded-md file:border-0 file:bg-violet-500/20 file:px-3 file:py-1 file:text-xs file:text-violet-300"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={loadingTarget === 'video'}
              className="mt-4 w-full rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
            >
              {loadingTarget === 'video' ? 'Processing video…' : 'Run YOLOv8 Video Predict'}
            </button>
            <button type="button" onClick={runRoboflowVideo} disabled={loadingTarget === 'video'}
              className="mt-2 w-full rounded-lg border border-emerald-500/35 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-60">
              Run Roboflow WebRTC Video Workflow
            </button>

            {loadingTarget === 'video' && <div className="mt-3 space-y-1.5" role="status"><div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full w-1/3 animate-pulse rounded-full bg-violet-400" /></div><p className="text-[11px] text-violet-200">Uploading and annotating video frames. Please keep this page open.</p></div>}
            {videoResult && (
              <div className="mt-4 space-y-3">
                {typeof videoResult.error === 'string' ? <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{videoResult.error}</p> : null}
                {videoResult.video_url && <video key={videoResult.video_url} controls preload="metadata" src={`${base}${videoResult.video_url}`} className="max-h-[440px] w-full rounded-xl border border-slate-700 bg-[#060a13]" />}
                {videoResult.provider && <p className="text-xs font-medium text-emerald-200">Processed with {videoResult.provider}</p>}
                <p className="text-xs text-slate-300">{videoResult.processed_frames} output frames · {videoResult.inference_frames} inferred frames · model ran every {videoResult.sample_every} frames · {videoResult.detections} detections · confidence ≥ {videoResult.confidence_threshold ?? 0.35}</p>
                {videoResult.possible_collision_frames !== undefined && <p className="text-xs text-rose-200">{videoResult.possible_collision_frames} sampled frames had overlapping boxes flagged as possible collision (heuristic only).</p>}
                {videoResult.truncated && <p className="text-xs text-amber-200">Clip reached the 6,000-frame processing limit; output is truncated.</p>}
                <pre className="tabular-mono max-h-40 overflow-auto rounded-lg border border-slate-800 bg-[#060a13] p-2.5 text-[11px] text-slate-300">{JSON.stringify(videoResult.class_counts, null, 2)}</pre>
              </div>
            )}
          </form>
        </div>

        <section className="rg-card rounded-2xl p-5">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Camera className="h-4 w-4 text-emerald-400" />
            <span>Live camera inference</span>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200">LOCAL</span>
          </div>
          <p className="mb-4 text-xs text-slate-400">
            GET <code>/model/live</code> · annotated MJPEG from the Flask machine’s webcam or RTSP source.
            Default camera is index 0; set <code>ROADGUARD_CAMERA_SOURCE</code> in the Flask terminal for another index or RTSP URL.
          </p>
          <div className="flex flex-wrap gap-2">
            {!liveEnabled ? (
              <button type="button" onClick={() => { setLiveError(null); setLiveEnabled(true); }}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500">
                <Camera className="h-4 w-4" /> Start live inference
              </button>
            ) : (
              <button type="button" onClick={() => { setLiveEnabled(false); setLiveError(null); }}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20">
                <Square className="h-3.5 w-3.5" /> Stop stream
              </button>
            )}
          </div>
          {liveError && <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{liveError}</p>}
          {liveEnabled && (
            <img key={`${base}/model/live`} src={`${base}/model/live`} alt="Live camera with YOLO detections"
              onError={() => { setLiveError('Camera unavailable. Check Flask console for OpenCV device/permission diagnostics, or use Simulated Live Feed (Demo Mode).'); setLiveEnabled(false); }}
              className="mt-4 max-h-[520px] w-full rounded-xl border border-slate-700 bg-[#060a13] object-contain" />
          )}
          <p className="mt-3 text-[11px] text-amber-200/80">This is object inference preview; it does not create or verify crash incidents.</p>
        </section>

        <section className="rg-card rounded-2xl border border-amber-500/25 p-5">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Video className="h-4 w-4 text-amber-300" />
            <span>Simulated Live Feed (Demo Mode)</span>
            <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200">REPLAY · NOT LIVE CCTV</span>
          </div>
          <p className="mb-4 text-xs text-slate-400">Loops local sample traffic footage through the same YOLOv8 model and streams annotated frames. The bundled fallback is a Virginia 511 clip, not Tamil Nadu footage; add a clean local sample at <code>data/demo_corridor.mp4</code> to use another clip. Use this if Flask cannot access a physical webcam. No crash incident is created.</p>
          {!simulatedLiveEnabled ? (
            <button type="button" onClick={() => { setSimulatedLiveError(null); setSimulatedLiveEnabled(true); }} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-500">
              <Video className="h-4 w-4" /> Start simulated feed
            </button>
          ) : (
            <button type="button" onClick={() => { setSimulatedLiveEnabled(false); setSimulatedLiveError(null); }} className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20">
              <Square className="h-3.5 w-3.5" /> Stop simulated feed
            </button>
          )}
          {simulatedLiveError && <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{simulatedLiveError}</p>}
          {simulatedLiveEnabled && <img key={`${base}/model/simulated-live`} src={`${base}/model/simulated-live`} alt="Simulated replay with YOLOv8 annotations" onError={() => { setSimulatedLiveError('Simulated feed unavailable. Check Flask output and confirm that a corridor video file is present.'); setSimulatedLiveEnabled(false); }} className="mt-4 max-h-[520px] w-full rounded-xl border border-amber-500/30 bg-[#060a13] object-contain" />}
        </section>

        <section className="rg-card rounded-2xl p-5">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Camera className="h-4 w-4 text-emerald-400" />
            <span>Roboflow WebRTC webcam</span>
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200">CLOUD · OPTIONAL SDK</span>
          </div>
          <p className="mb-4 text-xs text-slate-400">Streams webcam frames to the saved Roboflow workflow. Requires <code>ROBOFLOW_API_KEY</code> and the Python WebRTC extras installed in the Flask virtual environment.</p>
          {!roboflowLiveEnabled ? (
            <button type="button" onClick={() => { setRoboflowLiveError(null); setRoboflowLiveEnabled(true); }}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500">
              <Camera className="h-4 w-4" /> Start Roboflow webcam inference
            </button>
          ) : (
            <button type="button" onClick={() => { setRoboflowLiveEnabled(false); setRoboflowLiveError(null); }}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20">
              <Square className="h-3.5 w-3.5" /> Stop Roboflow stream
            </button>
          )}
          {roboflowLiveError && <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{roboflowLiveError}</p>}
          {roboflowLiveEnabled && <img key={`${base}/model/roboflow-live`} src={`${base}/model/roboflow-live`} alt="Live webcam frames annotated by Roboflow" onError={() => { setRoboflowLiveError('Roboflow stream did not start. Check Flask output, the API key, the optional WebRTC dependencies, and webcam availability.'); setRoboflowLiveEnabled(false); }} className="mt-4 max-h-[520px] w-full rounded-xl border border-slate-700 bg-[#060a13] object-contain" />}
        </section>
      </div>
    </div>
  );
};
