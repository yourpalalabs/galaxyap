<?php
// ============================================================
//  Galaxy-AP — API: Reports & Dashboard Stats
//  GET /api/reports.php?type=dashboard
//  GET /api/reports.php?type=monthly&year=2025&month=11
//  GET /api/reports.php?type=yearly&year=2025
//  GET /api/reports.php?type=deleted
// ============================================================
require_once __DIR__ . '/../includes/db.php';
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET,POST,OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(200); exit; }

$db   = getDB();
ensureEnhancedPaymentSchema($db);
$method = $_SERVER['REQUEST_METHOD'];
$type = $_GET['type'] ?? 'dashboard';

// ── DASHBOARD STATS ──────────────────────────────────────────
if ($type === 'dashboard') {
    $today = date('Y-m-d');

    $totalLenders = (int)$db->query('SELECT COUNT(*) FROM borrowers')->fetchColumn();
    $active       = (int)$db->query("SELECT COUNT(*) FROM borrowers WHERE status='active'")->fetchColumn();
    $completed    = (int)$db->query("SELECT COUNT(*) FROM borrowers WHERE status='completed'")->fetchColumn();

    $totalPrincipal = (float)$db->query('SELECT COALESCE(SUM(principal_amount),0) FROM borrowers')->fetchColumn();
    $totalCollected = (float)$db->query('SELECT COALESCE(SUM(amount),0) FROM payments')->fetchColumn();

    // Outstanding = sum of outstanding_balance for first unpaid row per active borrower
    $outstanding = (float)$db->query(
                "SELECT COALESCE(SUM(s.outstanding_balance + s.principal - COALESCE(s.paid_principal, 0)), 0)
         FROM amortization_schedule s
         INNER JOIN (
           SELECT borrower_id, MIN(seq) AS min_seq
           FROM amortization_schedule
           WHERE seq > 0 AND is_paid = 0
           GROUP BY borrower_id
         ) first ON first.borrower_id = s.borrower_id AND first.min_seq = s.seq
         JOIN borrowers b ON b.id = s.borrower_id AND b.status = 'active'"
    )->fetchColumn();

    $overdue = (int)$db->query(
        "SELECT COUNT(*) FROM amortization_schedule
         WHERE seq > 0 AND is_paid = 0 AND due_date < '$today'"
    )->fetchColumn();

    $dueToday = (int)$db->query(
        "SELECT COUNT(*) FROM amortization_schedule
         WHERE seq > 0 AND is_paid = 0 AND due_date = '$today'"
    )->fetchColumn();

    // Recent 5 borrowers
    $recent = $db->query(
                "SELECT b.*, v.next_due_date, v.next_due_amount,
                                COALESCE((
                                    SELECT (s2.outstanding_balance + s2.principal - COALESCE(s2.paid_principal, 0))
                                    FROM amortization_schedule s2
                                    WHERE s2.borrower_id = b.id AND s2.seq > 0 AND s2.is_paid = 0
                                    ORDER BY s2.seq ASC
                                    LIMIT 1
                                ), 0) AS current_outstanding
         FROM borrowers b
         LEFT JOIN v_borrower_summary v ON v.id = b.id
         ORDER BY b.created_at DESC LIMIT 5"
    )->fetchAll();

    // Upcoming dues (next 10 days)
    $upcomingDate = date('Y-m-d', strtotime('+10 days'));
    $upcoming = $db->query(
        "SELECT s.*, b.borrower_name, b.pn_no,
            (s.total_amortization - COALESCE(s.paid_interest,0) - COALESCE(s.paid_principal,0)) AS remaining_due
         FROM amortization_schedule s
         JOIN borrowers b ON b.id = s.borrower_id
         WHERE s.seq > 0 AND s.is_paid = 0
           AND s.due_date >= DATE_SUB('$today', INTERVAL 2 DAY)
           AND s.due_date <= '$upcomingDate'
         ORDER BY s.due_date ASC LIMIT 10"
    )->fetchAll();

    jsonResponse([
        'total_lenders'    => $totalLenders,
        'active_lenders'   => $active,
        'completed_lenders'=> $completed,
        'total_principal'  => $totalPrincipal,
        'total_collected'  => $totalCollected,
        'outstanding_balance' => $outstanding,
        'overdue_count'    => $overdue,
        'due_today_count'  => $dueToday,
        'recent_borrowers' => $recent,
        'upcoming_dues'    => $upcoming,
    ]);
}

// ── MONTHLY REPORT ───────────────────────────────────────────
if ($type === 'monthly') {
    $year  = (int)($_GET['year']  ?? date('Y'));
    $month = (int)($_GET['month'] ?? date('n'));
    $prefix = sprintf('%04d-%02d', $year, $month);

    $stmt = $db->prepare(
        "SELECT p.*, b.borrower_name, b.pn_no,
                COALESCE(p.interest_component, s.interest) AS sched_interest,
                COALESCE(p.principal_component, s.principal) AS sched_principal
         FROM payments p
         JOIN borrowers b ON b.id = p.borrower_id
         JOIN amortization_schedule s ON s.borrower_id = p.borrower_id AND s.seq = p.schedule_seq
         WHERE p.payment_date LIKE ?
         ORDER BY p.payment_date ASC"
    );
    $stmt->execute(["$prefix%"]);
    $payments = $stmt->fetchAll();

    $totalCollected = array_sum(array_column($payments, 'amount'));
    $interestEarned = array_sum(array_column($payments, 'sched_interest'));

    // New loans this month
    $newLoans = $db->prepare("SELECT * FROM borrowers WHERE date_granted LIKE ?");
    $newLoans->execute(["$prefix%"]);
    $newLoansData = $newLoans->fetchAll();
    $totalNewPrincipal = array_sum(array_column($newLoansData, 'principal_amount'));

    jsonResponse([
        'year'              => $year,
        'month'             => $month,
        'total_collected'   => $totalCollected,
        'interest_earned'   => $interestEarned,
        'payment_count'     => count($payments),
        'new_loan_count'    => count($newLoansData),
        'total_new_principal' => $totalNewPrincipal,
        'payments'          => $payments,
        'new_loans'         => $newLoansData,
    ]);
}

// ── YEARLY REPORT ─────────────────────────────────────────────
if ($type === 'yearly') {
    $year = (int)($_GET['year'] ?? date('Y'));

    $stmt = $db->prepare(
        "SELECT MONTH(payment_date) AS mo,
                COUNT(*) AS payment_count,
                COALESCE(SUM(amount),0) AS total_collected,
                COALESCE(SUM(interest_component),0) AS total_interest,
                COALESCE(SUM(principal_component),0) AS total_principal
         FROM payments
         WHERE YEAR(payment_date) = ?
         GROUP BY MONTH(payment_date)
         ORDER BY mo ASC"
    );
    $stmt->execute([$year]);
    $monthRows = $stmt->fetchAll();
    $byMonth = [];
    foreach ($monthRows as $r) $byMonth[(int)$r['mo']] = $r;

    $months = [];
    for ($m = 1; $m <= 12; $m++) {
        $months[] = [
            'month'           => $m,
            'total_collected' => (float)($byMonth[$m]['total_collected'] ?? 0),
            'total_interest'  => (float)($byMonth[$m]['total_interest']  ?? 0),
            'payment_count'   => (int)($byMonth[$m]['payment_count']     ?? 0),
        ];
    }

    jsonResponse([
        'year'                => $year,
        'months'              => $months,
        'total_collected'     => array_sum(array_column($months, 'total_collected')),
        'total_interest'      => array_sum(array_column($months, 'total_interest')),
        'total_new_principal' => (float)(function() use ($db, $year) {
            $q = $db->prepare("SELECT COALESCE(SUM(principal_amount),0) FROM borrowers WHERE YEAR(date_granted)=?");
            $q->execute([$year]);
            return $q->fetchColumn();
        })(),
    ]);
}

// ── DELETED HISTORY ───────────────────────────────────────────
if ($type === 'deleted') {
    $rows = $db->query('SELECT * FROM deleted_borrowers ORDER BY deleted_at DESC')->fetchAll();
    jsonResponse($rows);
}

// ── RESTORE DELETED LENDER ──────────────────────────────────
if ($type === 'restore' && $method === 'POST') {
    $data = json_decode(file_get_contents('php://input'), true);
    $id = $data['id'] ?? null;
    if (!$id) jsonError('Missing lender id');

    $stmt = $db->prepare('SELECT * FROM deleted_borrowers WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $deleted = $stmt->fetch();
    if (!$deleted) jsonError('Deleted lender record not found', 404);

    $existsById = $db->prepare('SELECT COUNT(*) FROM borrowers WHERE id = ?');
    $existsById->execute([$id]);
    if ((int)$existsById->fetchColumn() > 0) {
        jsonError('Cannot restore: lender id already exists in active records.');
    }

    $pnNo = $deleted['pn_no'] ?? '';
    if ($pnNo !== '') {
        $existsByPn = $db->prepare('SELECT COUNT(*) FROM borrowers WHERE pn_no = ?');
        $existsByPn->execute([$pnNo]);
        if ((int)$existsByPn->fetchColumn() > 0) {
            jsonError('Cannot restore: PN number already exists in active records.');
        }
    }

    $status = in_array($deleted['status'] ?? 'active', ['active', 'completed', 'defaulted'], true)
        ? $deleted['status']
        : 'active';

    try {
        $db->beginTransaction();

        $insertBorrower = $db->prepare(
            'INSERT INTO borrowers
               (id, pn_no, borrower_name, principal_amount, interest_rate,
                date_granted, maturity_date, payment_interval, total_payments,
                address, contact_no, notes, status)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'
        );
        $insertBorrower->execute([
            $deleted['id'],
            $deleted['pn_no'],
            $deleted['borrower_name'],
            (float)$deleted['principal_amount'],
            (float)$deleted['interest_rate'],
            $deleted['date_granted'],
            $deleted['maturity_date'],
            (int)$deleted['payment_interval'],
            (int)$deleted['total_payments'],
            $deleted['address'] ?: null,
            $deleted['contact_no'] ?: null,
            $deleted['notes'] ?: null,
            $status,
        ]);

        $scheduleRows = [];
        if (!empty($deleted['schedule_snapshot'])) {
            $decoded = json_decode((string)$deleted['schedule_snapshot'], true);
            if (is_array($decoded)) {
                $scheduleRows = $decoded;
            }
        }

        if (!$scheduleRows) {
            $scheduleRows = buildSchedule([
                'id' => $deleted['id'],
                'principal_amount' => (float)$deleted['principal_amount'],
                'interest_rate' => (float)$deleted['interest_rate'],
                'total_payments' => (int)$deleted['total_payments'],
                'payment_interval' => (int)$deleted['payment_interval'],
                'date_granted' => $deleted['date_granted'],
            ]);
        }

        $insertSchedule = $db->prepare(
            'INSERT INTO amortization_schedule
               (borrower_id, seq, due_date, total_amortization, interest, principal,
                outstanding_balance, paid_interest, paid_principal, is_paid, payment_date, payment_id)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
        );

        foreach ($scheduleRows as $row) {
            $insertSchedule->execute([
                $deleted['id'],
                (int)($row['seq'] ?? 0),
                $row['due_date'] ?? $deleted['date_granted'],
                isset($row['total_amortization']) ? (float)$row['total_amortization'] : null,
                isset($row['interest']) ? (float)$row['interest'] : null,
                isset($row['principal']) ? (float)$row['principal'] : null,
                (float)($row['outstanding_balance'] ?? 0),
                (float)($row['paid_interest'] ?? 0),
                (float)($row['paid_principal'] ?? 0),
                (int)($row['is_paid'] ?? 0),
                $row['payment_date'] ?? null,
                $row['payment_id'] ?? null,
            ]);
        }

        $deleteArchive = $db->prepare('DELETE FROM deleted_borrowers WHERE id = ?');
        $deleteArchive->execute([$id]);

        $db->commit();
        jsonResponse(['success' => true, 'id' => $id]);
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        jsonError('Restore failed: ' . $e->getMessage(), 500);
    }
}

jsonError('Unsupported report request', 400);
