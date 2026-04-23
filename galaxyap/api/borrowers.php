<?php
// ============================================================
//  Galaxy-AP — API: Borrowers
//  Endpoints:
//    GET    /api/borrowers.php          → list all
//    GET    /api/borrowers.php?id=xxx   → single borrower + schedule
//    POST   /api/borrowers.php          → create
//    PUT    /api/borrowers.php          → update
//    DELETE /api/borrowers.php?id=xxx   → soft-delete
// ============================================================
require_once __DIR__ . '/../includes/db.php';
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET,POST,PUT,DELETE,OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
header('Content-Type: application/json; charset=utf-8');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(200); exit; }

$method = $_SERVER['REQUEST_METHOD'];
$db     = getDB();
ensureEnhancedPaymentSchema($db);

// ── GET ──────────────────────────────────────────────────────
if ($method === 'GET') {
    $id = $_GET['id'] ?? null;

    if ($id) {
        // Single borrower + full schedule
        $stmt = $db->prepare('SELECT * FROM borrowers WHERE id = ?');
        $stmt->execute([$id]);
        $borrower = $stmt->fetch();
        if (!$borrower) jsonError('Borrower not found', 404);

        $stmt2 = $db->prepare(
            'SELECT * FROM amortization_schedule WHERE borrower_id = ? ORDER BY seq ASC'
        );
        $stmt2->execute([$id]);
        $borrower['schedule'] = $stmt2->fetchAll();
        jsonResponse($borrower);
    }

    // List all borrowers with summary
    $search = $_GET['search'] ?? '';
    $sql = 'SELECT b.*,
                   v.total_schedule_rows,
                   v.paid_rows,
                   v.next_due_date,
                   v.next_due_amount,
                                     COALESCE((
                                         SELECT (s2.outstanding_balance + s2.principal - COALESCE(s2.paid_principal, 0))
                                         FROM amortization_schedule s2
                                         WHERE s2.borrower_id = b.id AND s2.seq > 0 AND s2.is_paid = 0
                                         ORDER BY s2.seq ASC
                                         LIMIT 1
                                     ), 0) AS current_outstanding
            FROM borrowers b
            LEFT JOIN v_borrower_summary v ON v.id = b.id';
    $params = [];
    if ($search) {
        $sql .= ' WHERE b.borrower_name LIKE ? OR b.pn_no LIKE ?';
        $params = ["%$search%", "%$search%"];
    }
    $sql .= ' ORDER BY b.created_at DESC';
    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    jsonResponse($stmt->fetchAll());
}

// ── POST ─────────────────────────────────────────────────────
if ($method === 'POST') {
    $data = json_decode(file_get_contents('php://input'), true);

    // Validate required fields
    $required = ['borrower_name','principal_amount','interest_rate','date_granted','maturity_date','total_payments'];
    foreach ($required as $f) {
        if (empty($data[$f])) jsonError("Missing required field: $f");
    }

    $id = genLenderId();
    $pn = !empty($data['pn_no']) ? trim($data['pn_no']) : genPN();

    // Insert borrower
    $stmt = $db->prepare(
        'INSERT INTO borrowers
           (id, pn_no, borrower_name, principal_amount, interest_rate,
            date_granted, maturity_date, payment_interval, total_payments,
            address, contact_no, notes, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,\'active\')'
    );
    $stmt->execute([
        $id,
        $pn,
        trim($data['borrower_name']),
        (float)$data['principal_amount'],
        (float)$data['interest_rate'],
        $data['date_granted'],
        $data['maturity_date'],
        (int)($data['payment_interval'] ?? 30),
        (int)$data['total_payments'],
        $data['address']    ?? null,
        $data['contact_no'] ?? null,
        $data['notes']      ?? null,
    ]);

    // Build + insert schedule
    $data['id'] = $id;
    $schedule = buildSchedule(array_merge($data, ['id' => $id]));
    $ins = $db->prepare(
        'INSERT INTO amortization_schedule
           (borrower_id, seq, due_date, total_amortization, interest, principal, outstanding_balance)
         VALUES (?,?,?,?,?,?,?)'
    );
    foreach ($schedule as $row) {
        $ins->execute([
            $id,
            $row['seq'],
            $row['due_date'],
            $row['total_amortization'],
            $row['interest'],
            $row['principal'],
            $row['outstanding_balance'],
        ]);
    }

    // Return full borrower
    $stmt2 = $db->prepare('SELECT * FROM borrowers WHERE id = ?');
    $stmt2->execute([$id]);
    $borrower = $stmt2->fetch();
    $borrower['schedule'] = $schedule;
    jsonResponse($borrower, 201);
}

// ── PUT ──────────────────────────────────────────────────────
if ($method === 'PUT') {
    $data = json_decode(file_get_contents('php://input'), true);
    $id   = $data['id'] ?? null;
    if (!$id) jsonError('Missing borrower id');

    $stmt = $db->prepare('SELECT * FROM borrowers WHERE id = ?');
    $stmt->execute([$id]);
    $existing = $stmt->fetch();
    if (!$existing) jsonError('Borrower not found', 404);

    $db->prepare(
        'UPDATE borrowers SET
           borrower_name=?, principal_amount=?, interest_rate=?,
           date_granted=?, maturity_date=?, payment_interval=?,
           total_payments=?, address=?, contact_no=?, notes=?,
           pn_no=?
         WHERE id=?'
    )->execute([
        trim($data['borrower_name']    ?? $existing['borrower_name']),
        (float)($data['principal_amount'] ?? $existing['principal_amount']),
        (float)($data['interest_rate']    ?? $existing['interest_rate']),
        $data['date_granted']   ?? $existing['date_granted'],
        $data['maturity_date']  ?? $existing['maturity_date'],
        (int)($data['payment_interval'] ?? $existing['payment_interval']),
        (int)($data['total_payments']   ?? $existing['total_payments']),
        $data['address']    ?? $existing['address'],
        $data['contact_no'] ?? $existing['contact_no'],
        $data['notes']      ?? $existing['notes'],
        $data['pn_no']      ?? $existing['pn_no'],
        $id,
    ]);

    // Rebuild schedule only if financial data changed
    $financialChanged =
        (float)($data['principal_amount'] ?? 0) !== (float)$existing['principal_amount'] ||
        (float)($data['interest_rate']    ?? 0) !== (float)$existing['interest_rate']    ||
        (int)($data['payment_interval']   ?? 0) !== (int)$existing['payment_interval']   ||
        (int)($data['total_payments']     ?? 0) !== (int)$existing['total_payments'];

    $forceRebuild = !empty($data['force_rebuild_schedule']);
    $canForceRebuild = false;
    if ($forceRebuild) {
        $paidCheck = $db->prepare(
            'SELECT COUNT(*)
             FROM amortization_schedule
             WHERE borrower_id = ?
               AND seq > 0
               AND (
                   is_paid = 1
                   OR COALESCE(paid_interest, 0) > 0
                   OR COALESCE(paid_principal, 0) > 0
               )'
        );
        $paidCheck->execute([$id]);
        $hasRecordedPayments = (int)$paidCheck->fetchColumn() > 0;
        $canForceRebuild = !$hasRecordedPayments;
    }

    $didRebuild = false;
    if ($financialChanged || $canForceRebuild) {
        $db->prepare('DELETE FROM amortization_schedule WHERE borrower_id = ?')->execute([$id]);
        $refreshed = $db->prepare('SELECT * FROM borrowers WHERE id = ?');
        $refreshed->execute([$id]);
        $newData = $refreshed->fetch();
        $schedule = buildSchedule($newData);
        $ins = $db->prepare(
            'INSERT INTO amortization_schedule
               (borrower_id, seq, due_date, total_amortization, interest, principal, outstanding_balance)
             VALUES (?,?,?,?,?,?,?)'
        );
        foreach ($schedule as $row) {
            $ins->execute([$id, $row['seq'], $row['due_date'], $row['total_amortization'], $row['interest'], $row['principal'], $row['outstanding_balance']]);
        }
        $didRebuild = true;
    }

    jsonResponse([
        'success' => true,
        'id' => $id,
        'schedule_rebuilt' => $didRebuild,
        'rebuild_skipped_reason' => ($forceRebuild && !$financialChanged && !$canForceRebuild)
            ? 'Schedule has recorded payments and cannot be auto-rebuilt safely.'
            : null,
    ]);
}

// ── DELETE ───────────────────────────────────────────────────
if ($method === 'DELETE') {
    $id = $_GET['id'] ?? null;
    if (!$id) jsonError('Missing borrower id');

    $hasDeleteProcedure = false;
    $procCheck = $db->prepare(
        'SELECT 1
         FROM INFORMATION_SCHEMA.ROUTINES
         WHERE ROUTINE_SCHEMA = DATABASE()
           AND ROUTINE_TYPE = "PROCEDURE"
           AND ROUTINE_NAME = "sp_delete_borrower"
         LIMIT 1'
    );
    $procCheck->execute();
    $hasDeleteProcedure = (bool)$procCheck->fetchColumn();

    if ($hasDeleteProcedure) {
        $stmt = $db->prepare('CALL sp_delete_borrower(?)');
        $stmt->execute([$id]);
        jsonResponse(['success' => true]);
    }

    // Fallback for databases created without the stored procedure.
    $db->beginTransaction();
    try {
        $archive = $db->prepare(
            'INSERT INTO deleted_borrowers
                (id, pn_no, borrower_name, principal_amount, interest_rate,
                 date_granted, maturity_date, payment_interval, total_payments,
                 address, contact_no, notes, original_created_at)
             SELECT id, pn_no, borrower_name, principal_amount, interest_rate,
                    date_granted, maturity_date, payment_interval, total_payments,
                    address, contact_no, notes, created_at
             FROM borrowers
             WHERE id = ?'
        );
        $archive->execute([$id]);

        if ($archive->rowCount() === 0) {
            $db->rollBack();
            jsonError('Borrower not found', 404);
        }

        $delete = $db->prepare('DELETE FROM borrowers WHERE id = ?');
        $delete->execute([$id]);

        $db->commit();
        jsonResponse(['success' => true]);
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        jsonError('Delete failed: ' . $e->getMessage(), 500);
    }
}
