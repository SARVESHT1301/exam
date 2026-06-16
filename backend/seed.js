const bcrypt = require('bcryptjs');
const db = require('./db');

async function seed() {
    console.log('Seeding database...');
    const hashedPassword = await bcrypt.hash('password123', 10);
    
    const seedUsers = [
        {
            username: 'testuser',
            password: hashedPassword,
            isPro: true,
            subscriptionPlan: 'Pro Monthly',
            payment_status: 'active',
            tokensUsed: 1250,
            tokenLimit: 500000,
            requestsToday: 0,
            dailyLimit: 100,
            lastRequestDate: new Date().toISOString().split('T')[0]
        },
        {
            username: 'freeuser',
            password: hashedPassword,
            isPro: false,
            subscriptionPlan: 'Free Tier',
            payment_status: 'active',
            tokensUsed: 0,
            tokenLimit: 0,
            requestsToday: 2,
            dailyLimit: 10,
            lastRequestDate: new Date().toISOString().split('T')[0]
        },
        {
            username: 'expireduser',
            password: hashedPassword,
            isPro: true,
            subscriptionPlan: 'Pro Monthly',
            payment_status: 'expired',
            tokensUsed: 500000,
            tokenLimit: 500000,
            requestsToday: 0,
            dailyLimit: 100,
            lastRequestDate: new Date().toISOString().split('T')[0]
        }
    ];
    
    db.saveUsers(seedUsers);
    console.log('Seeding complete! Created users:');
    console.log('- testuser (Pro, active, password: password123)');
    console.log('- freeuser (Free, active, password: password123)');
    console.log('- expireduser (Pro, expired, password: password123)');
}

seed().catch(console.error);
