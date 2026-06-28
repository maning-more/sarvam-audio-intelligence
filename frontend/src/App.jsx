import { useState, useRef, useCallback } from "react";

// ── Helpers ──────────────────────────────────────────────────────────────────
function formatBytes(b) {
  if (b < 1024) return b + " B";
  if (b < 1048576) return (b / 1024).toFixed(1) + " KB";
  return (b / 1048576).toFixed(1) + " MB";
}

function Waveform() {
  return (
    <div className="waveform" aria-label="Processing audio">
      {[22, 14, 28, 18, 24, 12, 20].map((h, i) => (
        <div key={i} className="waveform-bar" style={{ height: h }} />
      ))}
    </div>
  );
}

function Spinner() {
  return <div className="spinner" />;
}

const LONG_STEPS = [
  "Initialising job",
  "Getting upload URL",
  "Uploading file",
  "Processing audio",
  "Fetching result",
];

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App() {
  // Upload
  const [audioFile, setAudioFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  // Transcription
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeMode, setTranscribeMode] = useState(null); // "short" | "long"
  const [longStep, setLongStep] = useState(-1);
  const [transcript, setTranscript] = useState("");

  // Translation
  const [isTranslating, setIsTranslating] = useState(false);
  const [translatedText, setTranslatedText] = useState("");

  // Summarization
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summary, setSummary] = useState("");

  // UI
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const showError = (msg) => {
    setError(msg);
    setTimeout(() => setError(""), 7000);
  };

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  // ── File selection ──────────────────────────────────────────────────────────
  const handleFileChange = (file) => {
    if (!file) return;
    const allowed = ["audio/", "video/"];
    if (!allowed.some((t) => file.type.startsWith(t)) && !file.name.match(/\.(wav|mp3|m4a|ogg|flac|aac|webm|mp4)$/i)) {
      showError("Please upload an audio file (.wav, .mp3, .m4a, .ogg, .flac, .aac)");
      return;
    }
    setAudioFile(file);
    setTranscript("");
    setTranslatedText("");
    setSummary("");
    setLongStep(-1);
  };

  const onDrop = useCallback((e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileChange(file);
  }, []);

  // ── SHORT transcription ─────────────────────────────────────────────────────
  const transcribeShort = async () => {
    if (!audioFile) return;
    setIsTranscribing(true);
    setTranscribeMode("short");
    setTranslatedText("");
    setSummary("");

    try {
      const form = new FormData();
      form.append("audio", audioFile);

      const res = await fetch("/api/transcribe", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Transcription failed");
      setTranscript(data.transcript || "");
    } catch (err) {
      showError(err.message);
    } finally {
      setIsTranscribing(false);
      setTranscribeMode(null);
    }
  };

  // ── LONG transcription ──────────────────────────────────────────────────────
  const transcribeLong = async () => {
    if (!audioFile) return;
    setIsTranscribing(true);
    setTranscribeMode("long");
    setLongStep(0);
    setTranslatedText("");
    setSummary("");

    // Simulate step advancement while waiting; real steps happen in backend
    let currentStep = 0;
    const stepIntervals = [3000, 4000, 8000, 15000]; // ms between step advances
    const advanceStep = (stepIndex) => {
      setTimeout(() => {
        setLongStep(stepIndex);
        if (stepIndex < LONG_STEPS.length - 2) {
          advanceStep(stepIndex + 1);
        }
      }, stepIntervals[stepIndex - 1] || 5000);
    };
    advanceStep(1);

    try {
      const form = new FormData();
      form.append("audio", audioFile);

      const res = await fetch("/api/transcribe-long", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Long transcription failed");

      setLongStep(LONG_STEPS.length - 1);
      setTranscript(data.transcript || "");
    } catch (err) {
      showError(err.message);
    } finally {
      setTimeout(() => {
        setIsTranscribing(false);
        setTranscribeMode(null);
        setLongStep(-1);
      }, 600);
    }
  };

  // ── Translation ─────────────────────────────────────────────────────────────
  const translate = async () => {
    if (!transcript.trim()) return;
    setIsTranslating(true);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: transcript }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Translation failed");
      setTranslatedText(data.translated_text || "");
    } catch (err) {
      showError(err.message);
    } finally {
      setIsTranslating(false);
    }
  };

  // ── Summarization ───────────────────────────────────────────────────────────
  const summarize = async () => {
    if (!transcript.trim()) return;
    setIsSummarizing(true);
    try {
      const res = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: transcript }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Summarization failed");
      setSummary(data.summary || "");
    } catch (err) {
      showError(err.message);
    } finally {
      setIsSummarizing(false);
    }
  };

  // ── Copy to clipboard ────────────────────────────────────────────────────────
  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied!`);
    } catch {
      showToast("Copy failed — select and copy manually.");
    }
  };

  // ── Parse summary bullets ────────────────────────────────────────────────────
  const summaryBullets = summary
    .split("\n")
    .map((l) => l.replace(/^[•\-*]\s*/, "").trim())
    .filter(Boolean);

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Header */}
      <header className="header">
        <div className="header-icon">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
            <rect x="2" y="10" width="3" height="6" rx="1.5" fill="#6C63FF" />
            <rect x="7" y="6" width="3" height="14" rx="1.5" fill="#A78BFA" />
            <rect x="12" y="3" width="3" height="20" rx="1.5" fill="#6C63FF" />
            <rect x="17" y="7" width="3" height="12" rx="1.5" fill="#A78BFA" />
            <rect x="22" y="11" width="3" height="5" rx="1.5" fill="#6C63FF" />
          </svg>
        </div>
        <h1>Sarvam Audio Intelligence</h1>
        <p>Transcribe · Translate · Summarize</p>
      </header>

      <main className="main">
        {/* Error banner */}
        {error && (
          <div className="error-banner" role="alert">
            <span>⚠ {error}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setError("")}>✕</button>
          </div>
        )}

        {/* ── CARD 1: Upload ── */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M8 1v10M4 5l4-4 4 4M2 13h12" stroke="#A78BFA" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Upload Audio
            </span>
            <span className="card-badge">WAV · MP3 · M4A · FLAC</span>
          </div>

          <div
            className={`drop-zone${dragOver ? " drag-over" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
            aria-label="Upload audio file"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.aac"
              onChange={(e) => handleFileChange(e.target.files[0])}
            />
            {audioFile ? (
              <div className="file-selected">
                <span>🎵</span>
                <span className="file-name">{audioFile.name}</span>
                <span className="file-size">{formatBytes(audioFile.size)}</span>
              </div>
            ) : (
              <>
                <span className="drop-zone-icon">🎙️</span>
                <div className="drop-zone-text">Drop audio file here, or click to browse</div>
                <div className="drop-zone-sub">Supports WAV, MP3, M4A, OGG, FLAC, AAC</div>
              </>
            )}
          </div>

          <div className="btn-row">
            <button
              className="btn btn-primary"
              disabled={!audioFile || isTranscribing}
              onClick={transcribeShort}
            >
              {isTranscribing && transcribeMode === "short" ? (
                <><Spinner /> Transcribing…</>
              ) : (
                <>⚡ Transcribe (Short &lt; 30 s)</>
              )}
            </button>

            <button
              className="btn btn-secondary"
              disabled={!audioFile || isTranscribing}
              onClick={transcribeLong}
            >
              {isTranscribing && transcribeMode === "long" ? (
                <><Spinner /> Processing…</>
              ) : (
                <>🕒 Transcribe (Long &gt; 30 Sec)</>
              )}
            </button>
          </div>

          {/* Long job progress */}
          {isTranscribing && transcribeMode === "long" && longStep >= 0 && (
            <div className="progress-steps" role="status" aria-live="polite">
              {LONG_STEPS.map((label, i) => (
                <div
                  key={i}
                  className={`progress-step${i === longStep ? " active" : ""}${i < longStep ? " done" : ""}`}
                >
                  <div className="step-dot" />
                  {i === longStep ? <Waveform /> : null}
                  <span>
                    Step {i + 1}: {label}
                    {i === longStep ? "…" : i < longStep ? " ✓" : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── CARD 2: Transcription output ── */}
        {transcript && (
          <div className="card fade-in">
            <div className="card-header">
              <span className="card-title">
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                  <path d="M2 3h11M2 6h8M2 9h10M2 12h6" stroke="#A78BFA" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                Transcription
              </span>
              <button className="btn btn-ghost btn-sm" onClick={() => copyText(transcript, "Transcript")}>
                📋 Copy
              </button>
            </div>
            <hr className="divider" />
            <div className="textarea-wrap">
              <textarea
                className="styled-textarea"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                aria-label="Transcription text — editable"
              />
              <span className="char-count">{transcript.length} chars</span>
            </div>
            <p className="info-text" style={{ marginTop: 8, marginBottom: 0 }}>
              You can edit this text before translating or summarizing.
            </p>
          </div>
        )}

        {/* ── CARD 3: Translation ── */}
        {transcript && (
          <div className="card fade-in">
            <div className="card-header">
              <span className="card-title">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M1 3h7M4.5 1v2M2 6c1 2 3 3 5 2.5M8 3l5 10M10.5 9h5" stroke="#A78BFA" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Translate to English
              </span>
            </div>
            <p className="info-text">Detects source language automatically and converts to English.</p>
            <button
              className="btn btn-primary"
              disabled={!transcript.trim() || isTranslating}
              onClick={translate}
            >
              {isTranslating ? <><Spinner /> Translating…</> : "🌐 Translate Text"}
            </button>

            {translatedText && (
              <div style={{ marginTop: 14 }}>
                <div className="card-header" style={{ marginBottom: 10 }}>
                  <span style={{ fontSize: 13, color: "var(--muted2)" }}>English translation</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => copyText(translatedText, "Translation")}>
                    📋 Copy
                  </button>
                </div>
                <div className="output-box success">{translatedText}</div>
              </div>
            )}
          </div>
        )}

        {/* ── CARD 4: Summarize ── */}
        {transcript && (
          <div className="card fade-in">
            <div className="card-header">
              <span className="card-title">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M3 4h10M3 7h7M3 10h8M3 13h5" stroke="#A78BFA" strokeWidth="1.4" strokeLinecap="round" />
                  <circle cx="13" cy="12" r="2.5" stroke="#6C63FF" strokeWidth="1.2" />
                  <path d="M15 14l1.5 1.5" stroke="#6C63FF" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
                Summarize
              </span>
            </div>
            <p className="info-text">Get 3–5 key bullet points from the transcript using Sarvam-105b.</p>
            <button
              className="btn btn-primary"
              disabled={!transcript.trim() || isSummarizing}
              onClick={summarize}
            >
              {isSummarizing ? <><Spinner /> Summarizing…</> : "✨ Summarize Transcript"}
            </button>

            {summaryBullets.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div className="card-header" style={{ marginBottom: 10 }}>
                  <span style={{ fontSize: 13, color: "var(--muted2)" }}>Key points</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => copyText(summary, "Summary")}>
                    📋 Copy
                  </button>
                </div>
                <ul className="summary-list">
                  {summaryBullets.map((point, i) => (
                    <li key={i}>
                      <span className="summary-dot">◆</span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Toast */}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
