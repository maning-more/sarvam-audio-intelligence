# Sarvam Audio Intelligence

A single-page app to transcribe, translate, and summarize audio using the Sarvam AI API.

## Features
- **Short transcription** — files under ~3 minutes (sync API)
- **Long transcription** — files over 3 minutes (async job with polling)
- **Translation** — any Indian language → English (auto-detect)
- **Summarization** — 3–5 bullet points via Sarvam-105b

---

## Setup — Step by Step

### 1. Prerequisites
- Node.js v18 or higher: https://nodejs.org
- A Sarvam AI API key: https://dashboard.sarvam.ai

### 2. Open the project in VS Code
```
File → Open Folder → select "sarvam-audio-intelligence"
```

### 3. Add your API key
Open `backend/.env` and replace `your_api_key_here`:
```
SARVAM_API_KEY=your_actual_key_here
PORT=3001
```

### 4. Install dependencies

Open the VS Code terminal (Ctrl+` or View → Terminal) and run:

```bash
# Install root dependencies
npm install

# Install backend dependencies
cd backend
npm install
cd ..

# Install frontend dependencies
cd frontend
npm install
cd ..
```

### 5. Run the app

**Option A — run both together from root:**
```bash
npm run dev
```

**Option B — run in two separate terminals:**

Terminal 1 (backend):
```bash
cd backend
npm run dev
```

Terminal 2 (frontend):
```bash
cd frontend
npm run dev
```

### 6. Open in browser
```
http://localhost:5173
```

---

## Project Structure

```
sarvam-audio-intelligence/
├── backend/
│   ├── server.js          ← Express API server (port 3001)
│   ├── .env               ← Your API key goes here
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── App.jsx        ← Main React component
│   │   ├── App.css        ← All styles
│   │   └── main.jsx       ← Entry point
│   ├── index.html
│   ├── vite.config.js     ← Proxies /api → localhost:3001
│   └── package.json
└── package.json           ← Root (runs both servers)
```

## API Endpoints (backend)

| Method | Path | Description |
|--------|------|-------------|
| POST | /api/transcribe | Short audio < 3 min |
| POST | /api/transcribe-long | Long audio > 3 min (async job) |
| POST | /api/translate | Any language → English |
| POST | /api/summarize | Bullet-point summary |

## Tips
- Use **Short** for recordings under 3 minutes (faster)
- Use **Long** for lectures, meetings, long recordings (takes 1–5 min)
- You can edit the transcription text before translating or summarizing
- Supported formats: WAV, MP3, M4A, OGG, FLAC, AAC
