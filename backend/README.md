# NeoPass Developer Backend

A lightweight Node.js Express server to handle authentication, subscription checks, and proxy requests for the NeoPass Chrome Extension.

## 🚀 Getting Started

### 1. Install Dependencies
Make sure you have [Node.js](https://nodejs.org) installed, then run:
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` (already done by default) and update settings if needed:
```bash
cp .env.example .env
```
- Set `GEMINI_API_KEY` to your real Google Gemini API Key.
- Or keep `GEMINI_API_KEY=MOCK` to run in offline/zero-config **Mock Mode** for simulated replies.

### 3. Seed Database
Seed the local file-based database with test users:
```bash
npm run seed
```
This initializes `backend/data/db.json` with the following test credentials:
- **Pro Account**: `testuser` (password: `password123`) - 500,000 token limit.
- **Free Tier**: `freeuser` (password: `password123`) - 10 daily request limit.
- **Expired Account**: `expireduser` (password: `password123`) - Expired subscription.

### 4. Run Server
Start the local server on `http://localhost:3000`:
```bash
npm run dev
```

---

## 🛠️ API Endpoints

- `POST /api/auth`: Login credentials verification, returns JWT access token and refresh token.
- `GET /api/account`: Gets subscription status, token counts, and auto-refreshes JWT access tokens.
- `POST /api/pro-text`: Resolves questions (MCQ/Coding) using either Gemini API or Mock fallbacks.
- `POST /api/pro-chat`: Chat bot assistant endpoint with chunked text streaming support.
- `POST /api/register`: Registers a new user with custom pro settings.

---

## 🧪 Testing with curl

### Authenticate
```bash
curl -X POST http://localhost:3000/api/auth \
  -H "Content-Type: application/json" \
  -d "{\"username\": \"testuser\", \"password\": \"password123\"}"
```

### Query Text (Mock Mode)
```bash
curl -X POST http://localhost:3000/api/pro-text \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d "{\"prompt\": \"Select option: A. Red B. Green C. Blue\"}"
```
