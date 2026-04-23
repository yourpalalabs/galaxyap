<?php
// ============================================================
//  Galaxy-AP — Database Configuration
//  Edit these values to match your MySQL server
// ============================================================

define('DB_HOST',     'localhost');
define('DB_NAME',     'galaxyap');
define('DB_USER',     'root');        // ← change to your MySQL user
define('DB_PASS',     '');            // ← change to your MySQL password
define('DB_CHARSET',  'utf8mb4');

// ============================================================
//  PDO Connection (singleton)
// ============================================================
function getDB(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET;
        $options = [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ];
        try {
            $pdo = new PDO($dsn, DB_USER, DB_PASS, $options);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(['error' => 'Database connection failed: ' . $e->getMessage()]);
            exit;
        }
    }
    return $pdo;
}

// ============================================================
//  JSON helper
// ============================================================
function jsonResponse(mixed $data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function jsonError(string $msg, int $status = 400): void {
    jsonResponse(['error' => $msg], $status);
}

// ============================================================
//  ID generators
// ============================================================
function genLenderId(): string {
    return 'L' . time() . strtoupper(substr(md5(rand()), 0, 4));
}

function genPaymentId(): string {
    return 'P' . time() . strtoupper(substr(md5(rand()), 0, 4));
}

function genPN(): string {
    return date('Y') . '-' . rand(100000, 999999) . '-SL';
}

// ============================================================
//  Schema helper for enhanced payment tracking
// ============================================================
function ensureEnhancedPaymentSchema(PDO $db): void {
    static $done = false;
    if ($done) return;
    $done = true;

    $hasColumn = function (string $table, string $column) use ($db): bool {
        $stmt = $db->prepare(
            'SELECT 1
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = ?
               AND COLUMN_NAME = ?
             LIMIT 1'
        );
        $stmt->execute([$table, $column]);
        return (bool)$stmt->fetchColumn();
    };

    if (!$hasColumn('amortization_schedule', 'paid_interest')) {
        $db->exec("ALTER TABLE amortization_schedule ADD COLUMN paid_interest DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER principal");
    }
    if (!$hasColumn('amortization_schedule', 'paid_principal')) {
        $db->exec("ALTER TABLE amortization_schedule ADD COLUMN paid_principal DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER paid_interest");
    }

    if (!$hasColumn('payments', 'payment_type')) {
        $db->exec("ALTER TABLE payments ADD COLUMN payment_type VARCHAR(20) NOT NULL DEFAULT 'full' AFTER amount");
    }
    if (!$hasColumn('payments', 'interest_component')) {
        $db->exec("ALTER TABLE payments ADD COLUMN interest_component DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER payment_type");
    }
    if (!$hasColumn('payments', 'principal_component')) {
        $db->exec("ALTER TABLE payments ADD COLUMN principal_component DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER interest_component");
    }

    // Backfill legacy full payments once so historical reports stay accurate.
    $db->exec(
        "UPDATE payments p
         JOIN amortization_schedule s
           ON s.borrower_id = p.borrower_id AND s.seq = p.schedule_seq
         SET p.interest_component = s.interest,
             p.principal_component = s.principal
         WHERE p.payment_type = 'full'
           AND p.interest_component = 0
           AND p.principal_component = 0"
    );
}

// ============================================================
//  Amortization schedule builder (fixed-payment amortization)
// ============================================================
function buildSchedule(array $lender): array {
    $schedule    = [];
    $outstanding = (float)$lender['principal_amount'];
    $rate        = (float)$lender['interest_rate'] / 100;
    $n           = (int)$lender['total_payments'];
    $interval    = (int)$lender['payment_interval'];
    $openingOutstanding = $outstanding;

    if ($n <= 0 || $outstanding <= 0) {
        return $schedule;
    }

    // Fixed amortization amount (PMT). Last row is adjusted for rounding.
    if ($rate > 0) {
        $baseAmort = round($outstanding * ($rate / (1 - pow(1 + $rate, -$n))), 2);
    } else {
        $baseAmort = round($outstanding / $n, 2);
    }

    $currentDate = new DateTime($lender['date_granted']);
    $anchorDay   = (int)$currentDate->format('d');
    $monthStep   = 0;
    if ($interval > 0 && $interval % 30 === 0) {
        $monthStep = (int)($interval / 30);
    }

    // seq=0: opening balance row
    $schedule[] = [
        'seq'                 => 0,
        'due_date'            => $lender['date_granted'],
        'total_amortization'  => null,
        'interest'            => null,
        'principal'           => null,
        'outstanding_balance' => $openingOutstanding,
        'is_paid'             => 0,
        'payment_date'        => null,
        'payment_id'          => null,
    ];

    for ($i = 1; $i <= $n; $i++) {
        // Monthly plans use true calendar months to avoid 30-day date drift.
        if ($monthStep > 0) {
            $nextDate = clone $currentDate;
            $nextDate->setDate((int)$nextDate->format('Y'), (int)$nextDate->format('m'), 1);
            $nextDate->modify("+{$monthStep} month");
            $daysInTargetMonth = (int)$nextDate->format('t');
            $nextDate->setDate((int)$nextDate->format('Y'), (int)$nextDate->format('m'), min($anchorDay, $daysInTargetMonth));
            $currentDate = $nextDate;
        } else {
            $currentDate->modify("+{$interval} days");
        }

        $interest   = round($outstanding * $rate, 2);
        $totalAmort = $baseAmort;
        $principal  = round($totalAmort - $interest, 2);

        if ($i === $n) {
            $principal  = round($outstanding, 2);
            $totalAmort = round($principal + $interest, 2);
        }

        $outstanding = round($outstanding - $principal, 2);
        if ($outstanding < 0) $outstanding = 0.00;

        $schedule[] = [
            'seq'                 => $i,
            'due_date'            => $currentDate->format('Y-m-d'),
            'total_amortization'  => $totalAmort,
            'interest'            => $interest,
            'principal'           => $principal,
            'outstanding_balance' => $outstanding,
            'is_paid'             => 0,
            'payment_date'        => null,
            'payment_id'          => null,
        ];
    }

    return $schedule;
}
