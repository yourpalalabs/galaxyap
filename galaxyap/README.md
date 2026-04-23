# Galaxy-AP — MySQL Version
## Galaxy Credit Cooperative | Davao City

---

## 📁 Project Structure

```
galaxy-ap-mysql/
├── index.html              ← Main frontend (open in browser)
├── database.sql            ← ⭐ Run this first in MySQL/phpMyAdmin
├── includes/
│   └── db.php              ← Database config & helpers
├── api/
│   ├── borrowers.php       ← REST API: borrower CRUD
│   ├── payments.php        ← REST API: payment recording
│   └── reports.php         ← REST API: dashboard & reports
├── css/
│   └── style.css           ← Glossy dark theme
└── js/
    ├── db.js               ← API client (replaces localStorage)
    ├── utils.js            ← Helpers & formatting
    ├── export.js           ← PDF & CSV download
    └── app.js              ← All page logic
```

---

## 🚀 Setup Guide

### Requirements
- **PHP 8.0+** with PDO MySQL extension
- **MySQL 8.0+** or **MariaDB 10.4+**
- A local server: **XAMPP**, **WAMP**, **Laragon**, or **MAMP**

---

### Step 1 — Import the Database

**Option A: phpMyAdmin**
1. Open `http://localhost/phpmyadmin`
2. Click **"New"** to create a database, or skip (the SQL creates it)
3. Click **"Import"** tab → Choose file → select `database.sql`
4. Click **"Go"**

**Option B: MySQL Command Line**
```bash
mysql -u root -p < database.sql
```

**Option C: MySQL Workbench**
1. Open MySQL Workbench
2. Go to **File → Run SQL Script**
3. Select `database.sql` and run it

---

### Step 2 — Configure Database Credentials

Open `includes/db.php` and update:

```php
define('DB_HOST', 'localhost');   // MySQL host
define('DB_NAME', 'galaxyap');    // Database name (auto-created by SQL)
define('DB_USER', 'root');        // ← Your MySQL username
define('DB_PASS', '');            // ← Your MySQL password
```

---

### Step 3 — Place Files in Web Server Root

**XAMPP / WAMP:**
- Copy the entire `galaxy-ap-mysql` folder to:
  - XAMPP: `C:\xampp\htdocs\galaxy-ap\`
  - WAMP:  `C:\wamp64\www\galaxy-ap\`
  - Laragon: `C:\laragon\www\galaxy-ap\`

**Then open:** `http://localhost/galaxy-ap/`

---

### Step 4 — Done! 🎉

Open your browser and go to:
```
http://localhost/galaxy-ap/
```

The dashboard will be empty and ready for you to enter your data.

---

## 🗃 Database Tables

| Table | Description |
|---|---|
| `borrowers` | All loan/borrower accounts |
| `amortization_schedule` | Payment schedule rows (one per period per borrower) |
| `payments` | Transaction log of all recorded payments |
| `deleted_borrowers` | Archive of soft-deleted borrowers |

### Views (auto-created)
| View | Description |
|---|---|
| `v_borrower_summary` | Quick stats per borrower (outstanding, next due, progress) |
| `v_monthly_collection` | Monthly aggregated collection data for reports |

### Stored Procedures
| Procedure | Description |
|---|---|
| `sp_record_payment(...)` | Atomically records a payment and updates schedule |
| `sp_delete_borrower(id)` | Soft-deletes borrower (archives before deleting) |

---

## 🔌 API Endpoints

All APIs return JSON. Base path: `/api/`

### Borrowers
| Method | URL | Description |
|---|---|---|
| GET | `/api/borrowers.php` | List all borrowers |
| GET | `/api/borrowers.php?id=XXX` | Get single borrower + full schedule |
| POST | `/api/borrowers.php` | Create new borrower |
| PUT | `/api/borrowers.php` | Update borrower |
| DELETE | `/api/borrowers.php?id=XXX` | Delete (archive) borrower |

### Payments
| Method | URL | Description |
|---|---|---|
| GET | `/api/payments.php` | List all payments |
| POST | `/api/payments.php` | Record a payment |
| DELETE | `/api/payments.php?id=XXX` | Undo/remove a payment |

### Reports
| Method | URL | Description |
|---|---|---|
| GET | `/api/reports.php?type=dashboard` | Dashboard stats |
| GET | `/api/reports.php?type=monthly&year=2025&month=11` | Monthly report |
| GET | `/api/reports.php?type=yearly&year=2025` | Yearly report |
| GET | `/api/reports.php?type=deleted` | Deleted borrowers |

---

## 📊 Amortization Logic

Uses the **flat principal** method (matching Galaxy Credit Cooperative format):
- **Principal/period** = Total Principal ÷ Total Payments
- **Interest/period**  = Outstanding Balance × Interest Rate %
- **Total Amortization** = Principal + Interest
- Outstanding balance reduces each period

---

## 🛠 Troubleshooting

**"Database connection failed"**
→ Check credentials in `includes/db.php`
→ Make sure MySQL is running (green light in XAMPP Control Panel)

**"API Error: Failed to fetch"**
→ You need to open the app through a web server (http://localhost/...)
→ Do NOT open `index.html` directly as a file (file://...)

**"Access-Control-Allow-Origin" error**
→ Same as above — must run through a local server, not file://

**Blank page after import**
→ Check browser console (F12) for errors
→ Verify all files are in the correct folders

---

*Galaxy-AP v1.0 | Galaxy Credit Cooperative, Davao City*
