require("dotenv").config();


const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fetch = require("node-fetch");
const FormData = require("form-data");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3001;
const SARVAM_API_KEY = process.env.SARVAM_API_KEY;

app.use(cors());
app.use(express.json({ limit: "50mb" }));
// Split text into chunks of ~800 chars at sentence boundaries
function chunkText(text, maxChars = 800) {
  const sentences = text.match(/[^।\.!\?]+[।\.!\?]+/g) || [text];
  const chunks = [];
  let current = "";

  for (const sentence of sentences) {
    if ((current + sentence).length > maxChars) {
      if (current) chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.length ? chunks : [text];
}

// Translate long text by chunking
async function translateToEnglish(text, apiKey) {
  const chunks = chunkText(text, 800);
  console.log("Number of chunks:", chunks.length);

chunks.forEach((chunk, index) => {
    console.log(`Chunk ${index + 1}: ${chunk.length} characters`);
});
  const translated = [];

  for (const chunk of chunks) {
    const res = await fetch("https://api.sarvam.ai/translate", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: chunk,
        source_language_code: "auto",
        target_language_code: "en-IN",
        speaker_gender: "Female",
        mode: "formal",
        enable_preprocessing: true,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      translated.push(data?.translated_text || data?.output || chunk);
    } else {
      console.warn("Chunk translation failed:", data);
      translated.push(chunk); // fallback: keep original chunk
    }
  }

  return translated.join(" ");
}

// Multer: store uploaded files in memory (max 200MB)
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 },
});

// ─── Health check ────────────────────────────────────────────────────────────
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

// ─── SHORT TRANSCRIPTION ─────────────────────────────────────────────────────
app.post("/api/transcribe", upload.single("audio"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No audio file uploaded." });

    const form = new FormData();
    form.append("file", req.file.buffer, {
      filename: req.file.originalname || "audio.wav",
      contentType: req.file.mimetype || "audio/wav",
    });
    form.append("model", "saaras:v3");
    form.append("mode", "transcribe");


    const response = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: {
        "api-subscription-key": SARVAM_API_KEY,
        ...form.getHeaders(),
      },
      body: form,
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Sarvam STT error:", data);
      return res.status(response.status).json({ error: data?.message || "Transcription failed." });
    }

    const transcript = data?.transcript || data?.text || data?.result || "";
    res.json({ transcript });
  } catch (err) {
    console.error("Transcribe error:", err);
    res.status(500).json({ error: err.message || "Internal server error." });
  }
});

// ─── LONG TRANSCRIPTION (async job) ──────────────────────────────────────────
app.post("/api/transcribe-long", upload.single("audio"), async (req, res) => {
  console.log("POST /api/transcribe called");
  try {
    if (!req.file) return res.status(400).json({ error: "No audio file uploaded." });

    const filename = req.file.originalname || "audio.wav";
    const headers = { "api-subscription-key": SARVAM_API_KEY, "Content-Type": "application/json" };

    // Step 1: Initialise job
    console.log("[Long STT] Step 1: Initialising job...");
    const initRes = await fetch("https://api.sarvam.ai/speech-to-text/job/v1", {
      method: "POST",
      headers,
      body: JSON.stringify({
        job_parameters: {
          model: "saaras:v3",
          language_code: "unknown",
          mode: "transcribe",
          with_timestamps: false,
          with_diarization: false,
        },
      })
    });
    const initData = await initRes.json();
    if (!initRes.ok) {
      console.error("Init error:", initData);
      return res.status(initRes.status).json({ error: initData?.message || "Failed to initialise job." });
    }
    const job_id = initData?.job_id || initData?.id;
    if (!job_id) return res.status(500).json({ error: "No job_id returned from Sarvam." });
    console.log("[Long STT] Job ID:", job_id);

    // Step 2: Get upload URL
    console.log("[Long STT] Step 2: Getting upload URL...");
    const uploadLinkRes = await fetch("https://api.sarvam.ai/speech-to-text/job/v1/upload-files", {
      method: "POST",
      headers,
      body: JSON.stringify({ job_id, files: [filename] }),
    });
    const uploadLinkData = await uploadLinkRes.json();
    if (!uploadLinkRes.ok) {
      console.error("Upload link error:", uploadLinkData);
      return res.status(uploadLinkRes.status).json({ error: uploadLinkData?.message || "Failed to get upload URL." });
    }

    const uploadUrls = uploadLinkData.upload_urls;

    if (!uploadUrls || Object.keys(uploadUrls).length === 0) {
      return res.status(500).json({ error: "No upload URLs returned." });
    }

    const uploadUrl = uploadUrls[filename].file_url;

    // Step 3: Upload file to pre-signed URL
    console.log("[Long STT] Step 3: Uploading file...");
    const uploadRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "x-ms-blob-type": "BlockBlob", "Content-Type": req.file.mimetype || "audio/wav" },
      body: req.file.buffer,
    });
    if (!uploadRes.ok) {
      const txt = await uploadRes.text();
      console.error("Upload error:", txt);
      return res.status(500).json({ error: "Failed to upload file to storage." });
    }

    // Step 4: Start job
    console.log("[Long STT] Step 4: Starting job...");
    const startRes = await fetch(`https://api.sarvam.ai/speech-to-text/job/v1/${job_id}/start`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    const startData = await startRes.json();
    if (!startRes.ok) {
      console.error("Start error:", startData);
      return res.status(startRes.status).json({ error: startData?.message || "Failed to start job." });
    }

    // Step 5: Poll status
    console.log("[Long STT] Step 5: Polling status...");
    const MAX_WAIT = 900000; // 9 min
    const INTERVAL = 6000;
    const start = Date.now();

    let status = "processing";
    while (Date.now() - start < MAX_WAIT) {
      await new Promise((r) => setTimeout(r, INTERVAL));
      const statusRes = await fetch(`https://api.sarvam.ai/speech-to-text/job/v1/${job_id}/status`, {
        method: "GET",
        headers: { "api-subscription-key": SARVAM_API_KEY },
      });
      const statusData = await statusRes.json();
      console.log(JSON.stringify(statusData, null, 2));
      status = (
        statusData.job_state ||
        statusData.status ||
        statusData.state ||
        "unknown"
      ).toLowerCase();
      console.log("[Long STT] Poll status:", status);
      if (status === "completed" || status === "success") break;
      if (status === "failed" || status === "error") {
        return res.status(500).json({ error: "Sarvam job failed during processing." });
      }
    }

    if (status !== "completed" && status !== "success") {
      return res.status(504).json({ error: "Job timed out. Try again or use a shorter file." });
    }

    // Step 6: Get download links
    console.log("[Long STT] Step 6: Getting download links...");
    const dlRes = await fetch("https://api.sarvam.ai/speech-to-text/job/v1/download-files", {
      method: "POST",
      headers,
      body: JSON.stringify({ job_id, files: ["0.json"] }),
    });
    const dlData = await dlRes.json();
    if (!dlRes.ok) {
      console.error("Download link error:", dlData);
      return res.status(dlRes.status).json({ error: dlData?.message || "Failed to get download URL." });
    }

    const downloadUrls = dlData.download_urls;

if (!downloadUrls || Object.keys(downloadUrls).length === 0) {
  return res.status(500).json({ error: "No download URLs returned." });
}

const downloadUrl = downloadUrls["0.json"].file_url;

    // Step 7: Fetch result
    console.log("[Long STT] Step 7: Fetching result...");
    const resultRes = await fetch(downloadUrl);
    const resultData = await resultRes.json();

    // Extract transcript from result JSON
    let transcript = "";
    if (typeof resultData === "string") {
      transcript = resultData;
    } else if (resultData?.transcript) {
      transcript = resultData.transcript;
    } else if (resultData?.text) {
      transcript = resultData.text;
    } else if (Array.isArray(resultData?.segments)) {
      transcript = resultData.segments.map((s) => s.text || s.transcript || "").join(" ");
    } else if (Array.isArray(resultData)) {
      transcript = resultData.map((s) => s.text || s.transcript || "").join(" ");
    } else {
      transcript = JSON.stringify(resultData);
    }

    res.json({ transcript: transcript.trim() });
  } catch (err) {
    console.error("Long transcribe error:", err);
    res.status(500).json({ error: err.message || "Internal server error." });
  }
});

// // ─── TRANSLATE ────────────────────────────────────────────────────────────────
// app.post("/api/translate", async (req, res) => {
//   try {
//     const { text } = req.body;
//     if (!text) return res.status(400).json({ error: "No text provided." });

//     const response = await fetch("https://api.sarvam.ai/translate", {
//       method: "POST",
//       headers: {
//         "api-subscription-key": SARVAM_API_KEY,
//         "Content-Type": "application/json",
//       },
//       body: JSON.stringify({
//         input: text,
//         source_language_code: "auto",
//         target_language_code: "en-IN",
//         speaker_gender: "Female",
//         mode: "formal",
//         enable_preprocessing: true,
//       }),
//     });

//     const data = await response.json();
//     if (!response.ok) {
//       console.error("Translate error:", data);
//       return res.status(response.status).json({ error: data?.message || "Translation failed." });
//     }

//     const translated_text = data?.translated_text || data?.output || data?.translation || "";
//     res.json({ translated_text });
//   } catch (err) {
//     console.error("Translate error:", err);
//     res.status(500).json({ error: err.message || "Internal server error." });
//   }
// });

// ─── TRANSLATE ────────────────────────────────────────────────────────────────
app.post("/api/translate", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "No text provided." });

    const translated_text = await translateToEnglish(text, SARVAM_API_KEY);
    res.json({ translated_text });
  } catch (err) {
    console.error("Translate error:", err);
    res.status(500).json({ error: err.message || "Internal server error." });
  }
});

// ─── SUMMARIZE ────────────────────────────────────────────────────────────────
app.post("/api/summarize", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "No text provided." });

    // Step 1: Translate full text using chunking
    const englishText = await translateToEnglish(text, SARVAM_API_KEY);

    // Step 2: Summarize (unchanged)
    const response = await fetch("https://api.sarvam.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SARVAM_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "sarvam-30b",
        messages: [
          {
            role: "system",
            content: "You are an assistant that summarizes call transcripts into clear, concise English notes. Extract key points, action items, and decisions. Always respond in English.",
          },
          {
            role: "user",
            content: `Summarize the following call transcript in English:\n\n${englishText}`,
          },
        ],
        max_tokens: 1024,
        temperature: 0.3,
        reasoning_effort: null,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data?.message || data?.error?.message || "Summarization failed." });
    }

    const summary = data?.choices?.[0]?.message?.content || "";
    res.json({ summary });
  } catch (err) {
    console.error("Summarize error:", err);
    res.status(500).json({ error: err.message || "Internal server error." });
  }
});
app.listen(PORT, () => {
  console.log(`✅ Sarvam backend running on http://localhost:${PORT}`);
  if (!SARVAM_API_KEY || SARVAM_API_KEY === "your_api_key_here") {
    console.warn("⚠️  SARVAM_API_KEY not set — add it to backend/.env");
  }
});
