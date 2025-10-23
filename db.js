const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const db = new sqlite3.Database('./evoting.db');

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    email TEXT UNIQUE,
    password TEXT,
    role TEXT DEFAULT 'user'
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS voting_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE,
    title TEXT,
    description TEXT,
    active INTEGER DEFAULT 1
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    party TEXT,
    photo TEXT,
    voting_type_id INTEGER,
    FOREIGN KEY (voting_type_id) REFERENCES voting_types(id) ON DELETE CASCADE
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER,
    candidateId INTEGER,
    voteType TEXT,
    FOREIGN KEY (userId) REFERENCES users(id),
    FOREIGN KEY (candidateId) REFERENCES candidates(id) ON DELETE CASCADE
  )`);

  // Insert default admin user
  db.get("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'", (err, row) => {
    if (err) console.error(err);
    else if (row.count === 0) {
      const hashed = bcrypt.hashSync('admin123', 10);
      db.run("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)", ['Admin', 'admin@evoting.com', hashed, 'admin']);
      console.log("Admin user dimasukkan.");
    }
  });


});

module.exports = db;
