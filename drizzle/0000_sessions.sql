CREATE TABLE sessions (code TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL, peer TEXT, offer TEXT, answer TEXT, pin TEXT);
