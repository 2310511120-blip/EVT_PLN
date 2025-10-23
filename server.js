const express = require("express");
const cors = require("cors");
const sqlite3 = require("sqlite3").verbose();
const bodyParser = require("body-parser");
const bcrypt = require("bcryptjs");
const path = require("path");
const multer = require("multer");

const app = express();
const db = new sqlite3.Database("./evoting.db");

app.use(cors());
app.use(bodyParser.json());

// Serve static files from frontend directory
app.use(express.static(path.join(__dirname, '../frontend')));

// Serve uploads directory
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Konfigurasi multer untuk upload foto
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '../uploads'));
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else {
    cb(new Error('Hanya file gambar yang diizinkan!'), false);
  }
};

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB
});

// === TABEL DASAR ===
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

  // Insert default voting types
  db.get("SELECT COUNT(*) AS count FROM voting_types", (err, row) => {
    if (err) console.error(err);
    else if (row.count === 0) {
      db.run("INSERT INTO voting_types (name, title, description) VALUES (?, ?, ?)", ['general-manager', 'General Manager', 'PT PLN UBP PRIOK']);
      db.run("INSERT INTO voting_types (name, title, description) VALUES (?, ?, ?)", ['kan -divisi', 'Ketua Divisi', 'Divisi Internal']);
      db.run("INSERT INTO voting_types (name, title, description) VALUES (?, ?, ?)", ['presiden', 'Presiden', 'Republik Indonesia']);
      console.log("Jenis voting awal dimasukkan.");
    }
  });

  // Insert default admin user
  db.get("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'", (err, row) => {
    if (err) console.error(err);
    else if (row.count === 0) {
      const hashed = bcrypt.hashSync('admin123', 10);
      db.run("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)", ['Admin', 'admin@evoting.com', hashed, 'admin']);
      console.log("Admin user dimasukkan.");
    }
  });

  db.get("SELECT COUNT(*) AS count FROM candidates", (err, row) => {
    if (err) console.error(err);
    else if (row.count === 0) {
      // Get voting type IDs
      db.get("SELECT id FROM voting_types WHERE name = 'presiden'", (err, vt) => {
        if (err) console.error(err);
        else if (vt) {
          db.run("INSERT INTO candidates (name, party, photo, voting_type_id) VALUES (?, ?, ?, ?)", ['Jokowi', 'PDI KUAT', '/uploads/Alice.png', vt.id]);
          db.run("INSERT INTO candidates (name, party, photo, voting_type_id) VALUES (?, ?, ?, ?)", ['PRABOWO', 'DEMOKRAT', '/uploads/Bob.png', vt.id]);
          db.run("INSERT INTO candidates (name, party, photo, voting_type_id) VALUES (?, ?, ?, ?)", ['GUSDUR', 'ERROR', '/uploads/Charlie.png', vt.id]);
          console.log("Kandidat awal dimasukkan.");
        }
      });
    } else {
      // Update existing candidates with new names and photos if they have old data
      db.all("SELECT * FROM candidates", (err, rows) => {
        if (err) console.error(err);
        else {
          rows.forEach(candidate => {
            let updates = {};
            if (candidate.name === 'Alice') {
              updates.name = 'Jokowi';
              updates.photo = '/uploads/Alice.png';
            } else if (candidate.name === 'Bob') {
              updates.name = 'PRABOWO';
              updates.photo = '/uploads/Bob.png';
            } else if (candidate.name === 'Charlie') {
              updates.name = 'GUSDUR';
              updates.photo = '/uploads/Charlie.png';
            }
            if (candidate.photo && candidate.photo.includes('via.placeholder.com')) {
              updates.photo = updates.photo || candidate.photo;
            }
            if (updates.name || updates.photo) {
              let query = "UPDATE candidates SET ";
              let params = [];
              if (updates.name) {
                query += "name = ?, ";
                params.push(updates.name);
              }
              if (updates.photo) {
                query += "photo = ?, ";
                params.push(updates.photo);
              }
              query = query.slice(0, -2) + " WHERE id = ?";
              params.push(candidate.id);
              db.run(query, params, (err) => {
                if (err) console.error(err);
                else console.log(`Kandidat ${candidate.name} diperbarui.`);
              });
            }
          });
        }
      });
    }
  });
});

// === REGISTER ===
app.post("/api/register", (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.json({ ok: false, msg: "All fields are required!" });
  }

  const hashedPassword = bcrypt.hashSync(password, 10);
  db.run(
    "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
    [name, email, hashedPassword],
    function (err) {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Email already registered or error." });
      }
      res.json({ ok: true, msg: "Registration successful!" });
    }
  );
});

// === LOGIN ===
app.post("/api/login", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.json({ ok: false, msg: "Email and password are required!" });
  }

  db.get("SELECT * FROM users WHERE email = ?", [email], (err, user) => {
    if (err) {
      console.error(err);
      return res.json({ ok: false, msg: "Database error." });
    }
    if (!user || !bcrypt.compareSync(password, user.password)) {
      return res.json({ ok: false, msg: "Incorrect email or password." });
    }
    res.json({ ok: true, user: { id: user.id, name: user.name, role: user.role } });
  });
});

// === CHECK VOTE ===
app.post("/api/check-vote", (req, res) => {
  const { userId, voteType } = req.body;
  if (!userId || !voteType) {
    return res.json({ ok: false, msg: "Incomplete data!" });
  }

  db.get("SELECT COUNT(*) AS count FROM votes WHERE userId = ? AND voteType = ?", [userId, voteType], (err, row) => {
    if (err) {
      console.error(err);
      return res.json({ ok: false, msg: "Database error." });
    }
    res.json({ ok: true, hasVoted: row.count > 0 });
  });
});

// === TAMBAH VOTING TYPE (ADMIN) ===
app.post("/api/admin/voting-types", (req, res) => {
  const { userId, name, title, description } = req.body;
  if (!userId || !name || !title || !description) {
    return res.json({ ok: false, msg: "Incomplete data!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Access denied." });
    }

    db.run(
      "INSERT INTO voting_types (name, title, description) VALUES (?, ?, ?)",
      [name, title, description],
      function (err) {
        if (err) {
          console.error(err);
          return res.json({ ok: false, msg: "Failed to add voting type." });
        }
        res.json({ ok: true, msg: "Voting type added successfully!" });
      }
    );
  });
});

// === UPDATE VOTING TYPE (ADMIN) ===
app.put("/api/admin/voting-types/:id", (req, res) => {
  const { id } = req.params;
  const { userId, name, title, description } = req.body;
  if (!userId || !name || !title || !description) {
    return res.json({ ok: false, msg: "Data tidak lengkap!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    db.run(
      "UPDATE voting_types SET name = ?, title = ?, description = ? WHERE id = ?",
      [name, title, description, id],
      function (err) {
        if (err) {
          console.error(err);
          return res.json({ ok: false, msg: "Gagal update voting type." });
        }
        res.json({ ok: true, msg: "Voting type berhasil diupdate!" });
      }
    );
  });
});

// === DELETE VOTING TYPE (ADMIN) ===
app.delete("/api/admin/voting-types/:id", (req, res) => {
  const { id } = req.params;
  const { userId } = req.query;
  if (!userId) {
    return res.json({ ok: false, msg: "User ID diperlukan!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    db.run("DELETE FROM voting_types WHERE id = ?", [id], function (err) {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Gagal menghapus voting type." });
      }
      res.json({ ok: true, msg: "Voting type berhasil dihapus!" });
    });
  });
});



// === DELETE KANDIDAT (ADMIN) ===
app.delete("/api/admin/candidates/:id", (req, res) => {
  const { id } = req.params;
  const { userId } = req.query;
  if (!userId) {
    return res.json({ ok: false, msg: "User ID diperlukan!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    db.run("DELETE FROM candidates WHERE id = ?", [id], function (err) {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Gagal menghapus kandidat." });
      }
      res.json({ ok: true, msg: "Kandidat berhasil dihapus!" });
    });
  });
});



// === AMBIL SEMUA JENIS VOTING ===
app.get("/api/voting-types", (req, res) => {
  db.all("SELECT * FROM voting_types", [], (err, rows) => {
    if (err) return res.json({ ok: false, msg: "Gagal memuat voting types." });
    res.json({ ok: true, votingTypes: rows });
  });
});

// === AMBIL KANDIDAT BERDASARKAN JENIS VOTING ===
app.get("/api/candidates", (req, res) => {
  const { votingType } = req.query;

  let query = `
    SELECT candidates.*, voting_types.name AS voting_type_name, voting_types.title AS voting_type_title
    FROM candidates
    LEFT JOIN voting_types ON candidates.voting_type_id = voting_types.id
  `;
  const params = [];

  if (votingType) {
    query += " WHERE voting_types.name = ?";
    params.push(votingType);
  }

  db.all(query, params, (err, rows) => {
    if (err) {
      console.error(err);
      return res.json({ ok: false, msg: "Gagal memuat kandidat." });
    }
    res.json({ ok: true, candidates: rows });
  });
});

// === SIMPAN VOTE DARI USER ===
app.post("/api/vote", (req, res) => {
  const { userId, candidateId, voteType } = req.body;
  if (!userId || !candidateId || !voteType) {
    return res.json({ ok: false, msg: "Data voting tidak lengkap!" });
  }

  db.run(
    "INSERT INTO votes (userId, candidateId, voteType) VALUES (?, ?, ?)",
    [userId, candidateId, voteType],
    function (err) {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Gagal menyimpan vote." });
      }
      res.json({ ok: true, msg: "Vote berhasil disimpan!" });
    }
  );
});

// === AMBIL HASIL VOTING (ADMIN) ===
app.get("/api/admin/results", (req, res) => {
  const { userId, votingTypeId } = req.query;
  if (!userId) {
    return res.json({ ok: false, msg: "User ID diperlukan!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    let query = `
      SELECT voting_types.title AS votingType, candidates.name AS candidate, candidates.party, COUNT(votes.id) AS total
      FROM votes
      JOIN candidates ON votes.candidateId = candidates.id
      JOIN voting_types ON candidates.voting_type_id = voting_types.id
    `;
    const params = [];

    if (votingTypeId) {
      query += " WHERE voting_types.id = ?";
      params.push(votingTypeId);
    }

    query += " GROUP BY voting_types.id, candidates.id ORDER BY voting_types.title, total DESC";

    db.all(query, params, (err, rows) => {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Gagal memuat hasil voting." });
      }
      res.json({ ok: true, results: rows });
    });
  });
});

// === AMBIL DATA USER (ADMIN) ===
app.get("/api/admin/users", (req, res) => {
  const { userId } = req.query;
  if (!userId) {
    return res.json({ ok: false, msg: "User ID diperlukan!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    db.all("SELECT id, name, email, password, role FROM users ORDER BY id", [], (err, rows) => {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Gagal memuat data user." });
      }
      res.json({ ok: true, users: rows });
    });
  });
});

// === UPDATE USER (ADMIN) ===
app.put("/api/admin/users/:id", (req, res) => {
  const { id } = req.params;
  const { userId, name, email, role, password } = req.body;
  console.log("Update user request:", { id, userId, name, email, role, password: password ? 'provided' : 'not provided' });

  if (!userId || !name || !email || !role) {
    console.log("Missing required fields");
    return res.json({ ok: false, msg: "Data tidak lengkap!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err) {
      console.error("Error checking admin role:", err);
      return res.json({ ok: false, msg: "Error database." });
    }
    if (!user || user.role !== 'admin') {
      console.log("User is not admin or not found:", user);
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    // Check if email is already used by another user
    db.get("SELECT id FROM users WHERE email = ? AND id != ?", [email, id], (err, row) => {
      if (err) {
        console.error("Error checking email uniqueness:", err);
        return res.json({ ok: false, msg: "Error database." });
      }
      if (row) {
        console.log("Email already used by another user:", row);
        return res.json({ ok: false, msg: "Email sudah digunakan oleh user lain." });
      }

      let query = "UPDATE users SET name = ?, email = ?, role = ?";
      let params = [name, email, role];

      if (password) {
        const hashedPassword = bcrypt.hashSync(password, 10);
        query += ", password = ?";
        params.push(hashedPassword);
      }

      query += " WHERE id = ?";
      params.push(id);

      console.log("Executing update query:", query, params);

      db.run(query, params, function (err) {
        if (err) {
          console.error("Error updating user:", err);
          return res.json({ ok: false, msg: "Gagal update user." });
        }
        console.log("User updated successfully, changes:", this.changes);
        res.json({ ok: true, msg: "User berhasil diupdate!" });
      });
    });
  });
});

// === DELETE USER (ADMIN) ===
app.delete("/api/admin/users/:id", (req, res) => {
  const { id } = req.params;
  const { userId } = req.query;
  if (!userId) {
    return res.json({ ok: false, msg: "User ID diperlukan!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    // Prevent admin from deleting themselves
    if (parseInt(id) === parseInt(userId)) {
      return res.json({ ok: false, msg: "Tidak dapat menghapus akun admin sendiri." });
    }

    // Delete votes first to avoid foreign key constraint
    db.run("DELETE FROM votes WHERE userId = ?", [id], function (err) {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Gagal menghapus votes terkait." });
      }

      // Now delete the user
      db.run("DELETE FROM users WHERE id = ?", [id], function (err) {
        if (err) {
          console.error(err);
          return res.json({ ok: false, msg: "Gagal menghapus user." });
        }
        res.json({ ok: true, msg: "User berhasil dihapus!" });
      });
    });
  });
});

// === UPLOAD FOTO ===
app.post('/api/upload-photo', upload.single('photo'), (req, res) => {
  if (!req.file) {
    return res.json({ ok: false, msg: 'Tidak ada file yang diupload!' });
  }
  const photoPath = `/uploads/${req.file.filename}`;
  res.json({ ok: true, photoPath: photoPath });
});

// === TAMBAH KANDIDAT (ADMIN) ===
app.post("/api/admin/candidates", upload.single('photo'), (req, res) => {
  const { name, party, voting_type_id, userId } = req.body;
  const photo = req.file ? `/uploads/${req.file.filename}` : null;

  if (!name || !party || !voting_type_id || !userId) {
    return res.json({ ok: false, msg: "Data kandidat tidak lengkap!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    db.run(
      "INSERT INTO candidates (name, party, photo, voting_type_id) VALUES (?, ?, ?, ?)",
      [name, party, photo, voting_type_id],
      function (err) {
        if (err) {
          console.error(err);
          return res.json({ ok: false, msg: "Gagal menambah kandidat." });
        }
        res.json({ ok: true, msg: "Kandidat berhasil ditambahkan!" });
      }
    );
  });
});

// === UPDATE KANDIDAT (ADMIN) ===
app.put("/api/admin/candidates/:id", upload.single('photo'), (req, res) => {
  const { id } = req.params;
  const { name, party, voting_type_id, userId } = req.body;
  const photo = req.file ? `/uploads/${req.file.filename}` : req.body.photo; // Jika tidak ada file baru, gunakan yang lama

  if (!name || !party || !voting_type_id || !userId) {
    return res.json({ ok: false, msg: "Data kandidat tidak lengkap!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    db.run(
      "UPDATE candidates SET name = ?, party = ?, photo = ?, voting_type_id = ? WHERE id = ?",
      [name, party, photo, voting_type_id, id],
      function (err) {
        if (err) {
          console.error(err);
          return res.json({ ok: false, msg: "Gagal update kandidat." });
        }
        res.json({ ok: true, msg: "Kandidat berhasil diupdate!" });
      }
    );
  });
});

// === TAMBAH VOTING TYPE DENGAN KANDIDAT (ADMIN) ===
app.post("/api/admin/voting-types-with-candidates", upload.array('photos'), (req, res) => {
  const { userId, name, title, description, candidates } = req.body;
  const photos = req.files || [];

  if (!userId || !name || !title || !description || !candidates || !Array.isArray(candidates) || candidates.length === 0) {
    return res.json({ ok: false, msg: "Data tidak lengkap!" });
  }

  // Check if user is admin
  db.get("SELECT role FROM users WHERE id = ?", [userId], (err, user) => {
    if (err || !user || user.role !== 'admin') {
      return res.json({ ok: false, msg: "Akses ditolak." });
    }

    // Start transaction
    db.run("BEGIN TRANSACTION", (err) => {
      if (err) {
        console.error(err);
        return res.json({ ok: false, msg: "Gagal memulai transaksi." });
      }

      // Insert voting type
      db.run("INSERT INTO voting_types (name, title, description) VALUES (?, ?, ?)", [name, title, description], function (err) {
        if (err) {
          console.error(err);
          db.run("ROLLBACK");
          return res.json({ ok: false, msg: "Gagal menambah voting type." });
        }

        const votingTypeId = this.lastID;

        // Insert candidates
        let inserted = 0;
        let hasError = false;
        candidates.forEach((cand, index) => {
          if (!cand.name || !cand.party) {
            db.run("ROLLBACK");
            hasError = true;
            return res.json({ ok: false, msg: "Data kandidat tidak lengkap." });
          }

          const photo = photos[index] ? `/uploads/${photos[index].filename}` : null;

          db.run("INSERT INTO candidates (name, party, photo, voting_type_id) VALUES (?, ?, ?, ?)", [cand.name, cand.party, photo, votingTypeId], (err) => {
            if (err) {
              console.error(err);
              if (!hasError) {
                db.run("ROLLBACK");
                hasError = true;
                return res.json({ ok: false, msg: "Gagal menambah kandidat." });
              }
            }

            inserted++;
            if (inserted === candidates.length && !hasError) {
              db.run("COMMIT", (err) => {
                if (err) {
                  console.error(err);
                  return res.json({ ok: false, msg: "Gagal commit transaksi." });
                }
                res.json({ ok: true, msg: "Voting type dan kandidat berhasil ditambahkan!" });
              });
            }
          });
        });
      });
    });
  });
});

const PORT = 4000;
app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
