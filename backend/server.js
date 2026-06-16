const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');
const path = require('path');
const db = require('./db');

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'neopass_jwt_super_secret_key_12345';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'neopass_jwt_refresh_super_secret_key_67890';

// Global rate limiting storage to prevent rapid spamming (2 requests per second per user IP/User)
const requestTracker = new Map();
const COOLDOWN_MS = 500; // 500ms between requests

function preventDoubleRequests(req, res, next) {
    const key = req.user ? req.user.username : req.ip;
    const lastRequestTime = requestTracker.get(key);
    const now = Date.now();

    if (lastRequestTime && (now - lastRequestTime < COOLDOWN_MS)) {
        return res.status(429).json({
            success: false,
            message: 'Please wait for your previous request to complete.',
            error: 'wait for your previous request'
        });
    }

    requestTracker.set(key, now);
    next();
}

// Authentication Middleware
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    
    try {
        // Verify Access Token
        const decoded = jwt.verify(token, JWT_SECRET);
        const users = db.getUsers();
        const user = users.find(u => u.username === decoded.username);
        
        if (!user) {
            return res.status(401).json({ success: false, message: 'User not found' });
        }
        
        req.user = user;
        
        // Proactive token refresh if access token has less than 5 minutes left
        const nowSeconds = Math.floor(Date.now() / 1000);
        if (decoded.exp && (decoded.exp - nowSeconds < 300)) {
            const newAccessToken = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '15m' });
            req.newAccessToken = newAccessToken;
        }
        
        return next();
    } catch (err) {
        // Access token expired or invalid, check if refresh token was provided in body
        const { refreshToken } = req.body || {};
        if (refreshToken) {
            try {
                const decodedRefresh = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
                const users = db.getUsers();
                const user = users.find(u => u.username === decodedRefresh.username);
                
                if (!user) {
                    return res.status(401).json({ success: false, message: 'User not found' });
                }
                
                // Issue a new access token
                const newAccessToken = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '15m' });
                req.newAccessToken = newAccessToken;
                req.user = user;
                return next();
            } catch (refreshErr) {
                return res.status(401).json({ success: false, tokenExpired: true, message: 'Invalid token' });
            }
        }
        
        return res.status(401).json({ success: false, tokenExpired: true, message: 'Invalid token' });
    }
}

// Helper to reset daily limits on a new day
function checkDailyReset(user) {
    const todayStr = new Date().toISOString().split('T')[0];
    if (user.lastRequestDate !== todayStr) {
        user.requestsToday = 0;
        user.lastRequestDate = todayStr;
        return true;
    }
    return false;
}

// Helper to save user changes to database safely
function updateUserInDb(updatedUser) {
    const users = db.getUsers();
    const index = users.findIndex(u => u.username === updatedUser.username);
    if (index !== -1) {
        users[index] = updatedUser;
        db.saveUsers(users);
    }
}

// Routes

// 1. User Registration (Development Only)
app.post('/api/register', async (req, res) => {
    const { username, password, isPro } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Username and password are required' });
    }
    
    // Validate username input format (alphanumeric, underscore, hyphen)
    if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
        return res.status(400).json({ success: false, message: 'Invalid username format' });
    }
    
    const users = db.getUsers();
    if (users.find(u => u.username.toLowerCase() === username.toLowerCase())) {
        return res.status(400).json({ success: false, message: 'Username already exists' });
    }
    
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = {
            username,
            password: hashedPassword,
            isPro: isPro === true,
            subscriptionPlan: isPro ? 'Pro Monthly' : 'Free Tier',
            payment_status: 'active',
            tokensUsed: 0,
            tokenLimit: isPro ? 500000 : 0,
            requestsToday: 0,
            dailyLimit: isPro ? 1000 : 10,
            lastRequestDate: new Date().toISOString().split('T')[0]
        };
        
        users.push(newUser);
        db.saveUsers(users);
        
        res.status(201).json({ success: true, message: 'User registered successfully' });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Registration failed' });
    }
});

// 2. User Authentication (Login)
app.post('/api/auth', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Username and password are required' });
    }
    
    const users = db.getUsers();
    const user = users.find(u => u.username.toLowerCase() === username.toLowerCase());
    
    if (!user || !(await bcrypt.compare(password, user.password))) {
        return res.status(400).json({ success: false, message: 'Invalid username or password' });
    }
    
    // Check if subscription has expired
    if (user.payment_status === 'expired') {
        return res.status(400).json({ 
            success: false, 
            subscriptionExpired: true, 
            message: 'Your subscription has expired. Please renew to continue.' 
        });
    }
    
    checkDailyReset(user);
    updateUserInDb(user);
    
    // Generate tokens
    const accessToken = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '15m' });
    const refreshToken = jwt.sign({ username: user.username }, JWT_REFRESH_SECRET, { expiresIn: '30d' });
    
    res.json({
        success: true,
        accessToken,
        refreshToken,
        isPro: user.isPro,
        account: {
            username: user.username,
            isPro: user.isPro,
            subscriptionPlan: user.subscriptionPlan,
            tokensUsed: user.tokensUsed,
            tokenLimit: user.tokenLimit,
            requestsToday: user.requestsToday,
            dailyLimit: user.dailyLimit,
            payment_status: user.payment_status
        }
    });
});

// 3. Get Account Information
app.get('/api/account', authenticateToken, (req, res) => {
    const user = req.user;
    
    // Verify subscription status
    if (user.payment_status === 'expired') {
        return res.status(403).json({
            success: false,
            subscriptionExpired: true,
            message: 'Your subscription has expired.'
        });
    }
    
    const updated = checkDailyReset(user);
    if (updated) {
        updateUserInDb(user);
    }
    
    const response = {
        success: true,
        account: {
            username: user.username,
            isPro: user.isPro,
            subscriptionPlan: user.subscriptionPlan,
            tokensUsed: user.tokensUsed,
            tokenLimit: user.tokenLimit,
            requestsToday: user.requestsToday,
            dailyLimit: user.dailyLimit,
            payment_status: user.payment_status
        }
    };
    
    // If accessToken was refreshed in middleware, attach it
    if (req.newAccessToken) {
        response.tokenRefreshed = true;
        response.accessToken = req.newAccessToken;
    }
    
    res.json(response);
});

// Mock LLM generation logic helper
function generateMockResponse(prompt, isMCQ, isMultipleChoice) {
    if (isMCQ) {
        // Try to identify choices in prompt
        const choiceMatches = prompt.match(/([A-D1-4])\.\s+([^\n]+)/g) || [];
        if (choiceMatches.length > 0) {
            if (isMultipleChoice) {
                // Return A and C as a multiple choice example
                const opt1 = choiceMatches[0] || 'A. Option A';
                const opt2 = choiceMatches[2] || 'C. Option C';
                return `${opt1.split('.')[0]}. ${opt1.split('.').slice(1).join('.').trim()}, ${opt2.split('.')[0]}. ${opt2.split('.').slice(1).join('.').trim()}`;
            } else {
                // Return option B
                const selectedOpt = choiceMatches[1] || choiceMatches[0];
                return `${selectedOpt.split('.')[0]}. ${selectedOpt.split('.').slice(1).join('.').trim()}`;
            }
        }
        return isMultipleChoice ? 'A. Option A, C. Option C' : 'B. Option B';
    }
    
    // Check if coding question
    if (prompt.toLowerCase().includes('java') || prompt.toLowerCase().includes('public class') || prompt.toLowerCase().includes('system.out')) {
        return '```java\npublic class Solution {\n    public static void main(String[] args) {\n        // Optimized solution\n        System.out.println("Hello World");\n    }\n}\n```';
    }
    
    if (prompt.toLowerCase().includes('python') || prompt.toLowerCase().includes('def ') || prompt.toLowerCase().includes('print(')) {
        return '```python\ndef solve(arr):\n    # Optimized Python solution\n    return sum(arr)\n\nprint(solve([1, 2, 3]))\n```';
    }
    
    return `This is a mock AI response from the local NeoPass backend.\nPrompt context: ${prompt.substring(0, 50)}...\nEverything looks good!`;
}

// 4. Pro Text Query (MCQs/Coding Solutions)
app.post('/api/pro-text', authenticateToken, preventDoubleRequests, async (req, res) => {
    const user = req.user;
    const { prompt } = req.body;
    
    if (!prompt) {
        return res.status(400).json({ error: 'Prompt is required', errorType: 'client' });
    }
    
    // Ensure daily reset is processed
    checkDailyReset(user);
    
    // Enforce limits
    if (user.isPro) {
        if (user.tokensUsed >= user.tokenLimit) {
            return res.status(429).json({
                error: 'Token limit exceeded. Please upgrade or wait for your limit to reset.',
                errorType: 'rateLimit',
                details: {
                    used: user.tokensUsed,
                    limit: user.tokenLimit,
                    remaining: 0
                }
            });
        }
    } else {
        if (user.requestsToday >= user.dailyLimit) {
            return res.status(429).json({
                message: 'Daily request limit exceeded. Please try again tomorrow.',
                errorType: 'rateLimit',
                nextReset: new Date(new Date().setUTCHours(24, 0, 0, 0)).getTime()
            });
        }
    }
    
    // Detect MCQ configurations
    const isMCQ = prompt.includes('SINGLE CHOICE') || prompt.includes('MULTIPLE CHOICE') || prompt.includes('MCQ');
    const isMultipleChoice = prompt.includes('MULTIPLE CHOICE');
    
    let textResponse = '';
    const apiKey = process.env.GEMINI_API_KEY;
    
    try {
        if (!apiKey || apiKey === 'MOCK') {
            // Mock Mode
            textResponse = generateMockResponse(prompt, isMCQ, isMultipleChoice);
        } else {
            // Call Google Gemini API
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }]
                })
            });
            
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                return res.status(response.status).json({
                    error: 'Gemini API call failed',
                    errorType: 'api',
                    message: errorData.error?.message || 'Upstream API error'
                });
            }
            
            const data = await response.json();
            textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        }
        
        // Track usage
        if (user.isPro) {
            const estimatedTokens = Math.ceil((prompt.length + textResponse.length) / 4) + 100;
            user.tokensUsed = Math.min(user.tokenLimit, user.tokensUsed + estimatedTokens);
        } else {
            user.requestsToday += 1;
        }
        updateUserInDb(user);
        
        const responsePayload = { text: textResponse };
        if (req.newAccessToken) {
            responsePayload.newAccessToken = req.newAccessToken;
        }
        
        res.json(responsePayload);
    } catch (error) {
        console.error('Pro Text endpoint error:', error);
        res.status(500).json({ error: 'Internal server error', errorType: 'server', message: error.message });
    }
});

// 5. Pro Chat Endpoint (Streaming support)
app.post('/api/pro-chat', authenticateToken, preventDoubleRequests, async (req, res) => {
    const user = req.user;
    const { message, context } = req.body;
    
    if (!message) {
        return res.status(400).json({ error: 'Message is required', errorType: 'client' });
    }
    
    checkDailyReset(user);
    
    // Enforce limits
    if (user.isPro) {
        if (user.tokensUsed >= user.tokenLimit) {
            return res.status(429).json({
                error: 'Token limit exceeded. Please upgrade or wait for your limit to reset.',
                errorType: 'rateLimit',
                details: {
                    used: user.tokensUsed,
                    limit: user.tokenLimit,
                    remaining: 0
                }
            });
        }
    } else {
        if (user.requestsToday >= user.dailyLimit) {
            return res.status(429).json({
                message: 'Daily request limit exceeded. Please try again tomorrow.',
                errorType: 'rateLimit',
                nextReset: new Date(new Date().setUTCHours(24, 0, 0, 0)).getTime()
            });
        }
    }
    
    // Set headers for streaming response
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Transfer-Encoding', 'chunked');
    
    if (req.newAccessToken) {
        res.setHeader('Access-Control-Expose-Headers', 'X-New-Access-Token');
        res.setHeader('X-New-Access-Token', req.newAccessToken);
    }
    
    const apiKey = process.env.GEMINI_API_KEY;
    const fullPrompt = context ? `Context: ${context}\n\nUser: ${message}` : message;
    
    try {
        if (!apiKey || apiKey === 'MOCK') {
            // Stream mock reply
            const reply = `This is a stream reply from the local NeoPass developer backend. Message: "${message}". Context provided: ${context ? 'Yes' : 'No'}. Local database is fully functional!`;
            const words = reply.split(' ');
            let i = 0;
            
            const interval = setInterval(() => {
                if (i < words.length) {
                    res.write(words[i] + ' ');
                    i++;
                } else {
                    clearInterval(interval);
                    
                    // Increment token count
                    if (user.isPro) {
                        const estimatedTokens = Math.ceil((fullPrompt.length + reply.length) / 4) + 50;
                        user.tokensUsed = Math.min(user.tokenLimit, user.tokensUsed + estimatedTokens);
                    } else {
                        user.requestsToday += 1;
                    }
                    updateUserInDb(user);
                    
                    res.end();
                }
            }, 80);
        } else {
            // Call streaming Gemini API
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:streamGenerateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: fullPrompt }] }]
                })
            });
            
            if (!response.ok) {
                res.status(response.status).end('Error streaming from Gemini API');
                return;
            }
            
            let accumulatedText = '';
            let buffer = '';
            
            const reader = response.body;
            reader.on('data', (chunk) => {
                buffer += chunk.toString();
                let boundary;
                
                while ((boundary = buffer.indexOf('}\n,')) !== -1 || (boundary = buffer.indexOf('}\r\n,')) !== -1) {
                    let index = buffer.indexOf('}\n,') !== -1 ? buffer.indexOf('}\n,') + 1 : buffer.indexOf('}\r\n,') + 1;
                    let jsonStr = buffer.substring(0, index).trim();
                    buffer = buffer.substring(index).trim();
                    if (jsonStr.startsWith(',')) jsonStr = jsonStr.substring(1).trim();
                    if (jsonStr.startsWith('[')) jsonStr = jsonStr.substring(1).trim();
                    
                    try {
                        const parsed = JSON.parse(jsonStr);
                        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
                        if (text) {
                            accumulatedText += text;
                            res.write(text);
                        }
                    } catch (e) {
                        // wait for more data
                    }
                }
            });
            
            reader.on('end', () => {
                let jsonStr = buffer.trim();
                if (jsonStr.startsWith(',')) jsonStr = jsonStr.substring(1).trim();
                if (jsonStr.endsWith(']')) jsonStr = jsonStr.substring(0, jsonStr.length - 1).trim();
                if (jsonStr) {
                    try {
                        const parsed = JSON.parse(jsonStr);
                        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
                        if (text) {
                            accumulatedText += text;
                            res.write(text);
                        }
                    } catch (e) {}
                }
                
                // Track usage
                if (user.isPro) {
                    const estimatedTokens = Math.ceil((fullPrompt.length + accumulatedText.length) / 4) + 100;
                    user.tokensUsed = Math.min(user.tokenLimit, user.tokensUsed + estimatedTokens);
                } else {
                    user.requestsToday += 1;
                }
                updateUserInDb(user);
                
                res.end();
            });
            
            reader.on('error', (err) => {
                console.error('Stream error:', err);
                res.end();
            });
        }
    } catch (error) {
        console.error('Pro Chat endpoint error:', error);
        res.end('Error occurred in local backend server');
    }
});

// Start Server
app.listen(PORT, () => {
    console.log(`=========================================`);
    console.log(`NeoPass Developer Backend Server is running!`);
    console.log(`Local address: http://localhost:${PORT}`);
    console.log(`GEMINI_API_KEY: ${process.env.GEMINI_API_KEY === 'MOCK' ? 'MOCK MODE ENABLED' : 'CONFIGURED'}`);
    console.log(`=========================================`);
});
