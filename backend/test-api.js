// Use native global fetch

async function runTests() {
    const baseUrl = 'http://localhost:3000';
    console.log('=== Starting NeoPass Backend Tests ===\n');

    // Test 1: User Login
    console.log('Test 1: Authenticating testuser...');
    const loginRes = await fetch(`${baseUrl}/api/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'testuser', password: 'password123' })
    });
    
    if (!loginRes.ok) {
        console.error('Login failed:', await loginRes.text());
        return;
    }
    
    const loginData = await loginRes.json();
    console.log('Login Success! Received payload:');
    console.log(JSON.stringify(loginData, null, 2));
    const accessToken = loginData.accessToken;
    const refreshToken = loginData.refreshToken;

    // Test 2: Get Account Info
    console.log('\nTest 2: Getting account info...');
    const accRes = await fetch(`${baseUrl}/api/account`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    const accData = await accRes.json();
    console.log('Account Info Response:');
    console.log(JSON.stringify(accData, null, 2));

    // Sleep for 600ms to bypass local rate limiter
    await new Promise(resolve => setTimeout(resolve, 600));

    // Test 3: Pro Text MCQ Query (Mock Mode)
    console.log('\nTest 3: Querying pro-text (MCQ)...');
    const textRes = await fetch(`${baseUrl}/api/pro-text`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            prompt: 'Question: What color is the sky? A. Red B. Green C. Blue D. Yellow',
            refreshToken: refreshToken
        })
    });
    const textData = await textRes.json();
    console.log('Pro Text Response:');
    console.log(JSON.stringify(textData, null, 2));

    // Sleep for 600ms to bypass local rate limiter
    await new Promise(resolve => setTimeout(resolve, 600));

    // Test 4: Pro Chat Stream (Mock Mode)
    console.log('\nTest 4: Querying pro-chat (Streaming)...');
    const chatRes = await fetch(`${baseUrl}/api/pro-chat`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            message: 'Hello, server!',
            context: 'Exam mode test',
            refreshToken: refreshToken
        })
    });

    if (!chatRes.ok) {
        console.error('Chat stream failed:', await chatRes.text());
        return;
    }

    console.log('Stream chunks:');
    const reader = chatRes.body;
    if (typeof reader.on === 'function') {
        // Node-fetch stream or native readable stream in Node
        await new Promise((resolve) => {
            reader.on('data', (chunk) => {
                process.stdout.write(chunk.toString());
            });
            reader.on('end', () => {
                console.log('\nStream completed.');
                resolve();
            });
        });
    } else {
        // Native browser-like readable stream
        const streamReader = reader.getReader();
        const decoder = new TextDecoder();
        while (true) {
            const { done, value } = await streamReader.read();
            if (done) break;
            process.stdout.write(decoder.decode(value));
        }
        console.log('\nStream completed.');
    }

    // Test 5: Expired User Check
    console.log('\nTest 5: Checking expireduser login...');
    const expiredRes = await fetch(`${baseUrl}/api/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'expireduser', password: 'password123' })
    });
    const expiredData = await expiredRes.json();
    console.log('Expired User Response (should fail with subscriptionExpired):');
    console.log(JSON.stringify(expiredData, null, 2));

    console.log('\n=== All tests run successfully! ===');
}

runTests().catch(console.error);
