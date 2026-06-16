const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DB_DIR, 'db.json');

// Ensure db directory and file exist
function initDB() {
    if (!fs.existsSync(DB_DIR)) {
        fs.mkdirSync(DB_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
        fs.writeFileSync(DB_FILE, JSON.stringify({ users: [] }, null, 2), 'utf8');
    }
}

function getUsers() {
    initDB();
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        return JSON.parse(data).users || [];
    } catch (error) {
        console.error('Error reading DB:', error);
        return [];
    }
}

function saveUsers(users) {
    initDB();
    const tempFile = `${DB_FILE}.tmp`;
    try {
        fs.writeFileSync(tempFile, JSON.stringify({ users }, null, 2), 'utf8');
        fs.renameSync(tempFile, DB_FILE);
        return true;
    } catch (error) {
        console.error('Error saving DB:', error);
        if (fs.existsSync(tempFile)) {
            try { fs.unlinkSync(tempFile); } catch (e) {}
        }
        return false;
    }
}

module.exports = {
    getUsers,
    saveUsers
};
