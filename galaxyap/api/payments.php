<?php
// ============================================================
//  Galaxy-AP — API: Payments
//  GET    /api/payments.php                   → all payments
//  GET    /api/payments.php?borrower_id=xxx   → for one borrower
//  POST   /api/payments.php                   → record payment
//  DELETE /api/payments.php?id=xxx            → undo payment
// ============================================================
require_once __DIR__ . '/../includes/db.php';
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET,POST,PUT,DELETE,OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(200); exit; }

$method = $_SERVER['REQUEST_METHOD'];
$db     = getDB();
ensureEnhancedPaymentSchema($db);

function calcPaymentBreakdown(array $row, string $type, float $amount): array {
    $schedInterest  = (float)($row['interest'] ?? 0);
    $schedPrincipal = (float)($row['principal'] ?? 0);
    $paidInterest   = (float)($row['paid_interest'] ?? 0);
    $paidPrincipal  = (float)($row['paid_principal'] ?? 0);

    $remInterest  = max(0, round($schedInterest - $paidInterest, 2));
    $remPrincipal = max(0, round($schedPrincipal - $paidPrincipal, 2));

    if ($remInterest <= 0 && $remPrincipal <= 0) {
        jsonError('This payment period is already fully paid');
    }

    $interestComponent = 0.00;
    $principalComponent = 0.00;

    if ($type === 'full') {
        $interestComponent = $remInterest;
        $principalComponent = $remPrincipal;
    } elseif ($type === 'interest') {
        if ($remInterest <= 0) jsonError('Interest for this period is already paid');
        if ($amount <= 0) jsonError('Enter a valid interest amount');
        $interestComponent = min($amount, $remInterest);
    } elseif ($type === 'principal') {
        if ($remPrincipal <= 0) jsonError('Principal for this period is already paid');
        if ($amount <= 0) jsonError('Enter a valid principal amount');
        $principalComponent = min($amount, $remPrincipal);
    }

    $actualAmount = round($interestComponent + $principalComponent, 2);
    if ($actualAmount <= 0) jsonError('Nothing to pay for the selected payment type');

    $newPaidInterest  = min($schedInterest, round($paidInterest + $interestComponent, 2));
    $newPaidPrincipal = min($schedPrincipal, round($paidPrincipal + $principalComponent, 2));
    $isFullyPaid = ($newPaidInterest >= $schedInterest - 0.005) && ($newPaidPrincipal >= $schedPrincipal - 0.005);

    return [
        'amount' => $actualAmount,
        'interest_component' => $interestComponent,
        'principal_component' => $principalComponent,
        'paid_interest' => $newPaidInterest,
        'paid_principal' => $newPaidPrincipal,
        'is_fully_paid' => $isFullyPaid,
        'remaining_interest' => $remInterest,
        'remaining_principal' => $remPrincipal,
    ];
}

function inferSavedComponents(array $payment, array $schedule): array {
    $type = strtolower((string)($payment['payment_type'] ?? 'full'));
    $schedInterest  = (float)($schedule['interest'] ?? 0);
    $schedPrincipal = (float)($schedule['principal'] ?? 0);
    $interestComponent = (float)($payment['interest_component'] ?? 0);
    $principalComponent = (float)($payment['principal_component'] ?? 0);

    if ($interestComponent > 0 || $principalComponent > 0) {
        return [
            'interest_component' => $interestComponent,
            'principal_component' => $principalComponent,
        ];
    }

    if ($type === 'interest') {
        return ['interest_component' => min((float)$payment['amount'], $schedInterest), 'principal_component' => 0.0];
    }
    if ($type === 'principal') {
        return ['interest_component' => 0.0, 'principal_component' => min((float)$payment['amount'], $schedPrincipal)];
    }

    return [
        'interest_component' => $schedInterest,
        'principal_component' => $schedPrincipal,
    ];
}

// ── GET ──────────────────────────────────────────────────────
if ($method === 'GET') {
    $id = $_GET['id'] ?? null;
    $borrowerId = $_GET['borrower_id'] ?? null;
    $search     = $_GET['search'] ?? '';

    if ($id) {
        $stmt = $db->prepare(
            'SELECT p.*, b.borrower_name, b.pn_no,
                    s.interest AS sched_interest,
                    s.principal AS sched_principal,
                    s.total_amortization AS sched_total
             FROM payments p
             JOIN borrowers b ON b.id = p.borrower_id
             JOIN amortization_schedule s
               ON s.borrower_id = p.borrower_id AND s.seq = p.schedule_seq
             WHERE p.id = ?'
        );
        $stmt->execute([$id]);
        $payment = $stmt->fetch();
        if (!$payment) jsonError('Payment not found', 404);
        jsonResponse($payment);
    }

        $sql = 'SELECT p.*, b.borrower_name, b.pn_no,
                                     s.interest AS sched_interest,
                                     s.principal AS sched_principal,
                                     s.total_amortization AS sched_total
            FROM payments p
            JOIN borrowers b ON b.id = p.borrower_id
            JOIN amortization_schedule s
              ON s.borrower_id = p.borrower_id AND s.seq = p.schedule_seq';
    $params = [];

    if ($borrowerId) {
        $sql .= ' WHERE p.borrower_id = ?';
        $params[] = $borrowerId;
    } elseif ($search) {
        $sql .= ' WHERE b.borrower_name LIKE ? OR b.pn_no LIKE ?';
        $params = ["%$search%", "%$search%"];
    }

    $sql .= ' ORDER BY p.payment_date DESC, p.created_at DESC';
    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    jsonResponse($stmt->fetchAll());
}

// ── POST ─────────────────────────────────────────────────────
if ($method === 'POST') {
    $data = json_decode(file_get_contents('php://input'), true);

    $borrowerId = $data['borrower_id']  ?? null;
    $seq        = (int)($data['schedule_seq'] ?? 0);
    $amount     = (float)($data['amount']     ?? 0);
    $type       = strtolower(trim($data['payment_type'] ?? 'full'));
    $payDate    = $data['payment_date'] ?? date('Y-m-d');
    $notes      = $data['notes']        ?? '';

    if (!$borrowerId || !$seq) {
        jsonError('Missing required fields: borrower_id, schedule_seq');
    }
    if (!in_array($type, ['full', 'interest', 'principal'], true)) {
        jsonError('Invalid payment type');
    }

    // Verify schedule row exists and is unpaid
    $chk = $db->prepare(
        'SELECT id, is_paid, interest, principal,
                COALESCE(paid_interest,0) AS paid_interest,
                COALESCE(paid_principal,0) AS paid_principal
         FROM amortization_schedule WHERE borrower_id=? AND seq=?'
    );
    $chk->execute([$borrowerId, $seq]);
    $row = $chk->fetch();
    if (!$row) jsonError('Schedule row not found');

    $breakdown = calcPaymentBreakdown($row, $type, $amount);

    $payId = genPaymentId();
    $db->beginTransaction();

    $upd = $db->prepare(
        'UPDATE amortization_schedule
         SET paid_interest=?, paid_principal=?, is_paid=?,
             payment_date=?, payment_id=?
         WHERE borrower_id=? AND seq=?'
    );
    $upd->execute([
        $breakdown['paid_interest'],
        $breakdown['paid_principal'],
        $breakdown['is_fully_paid'] ? 1 : 0,
        $breakdown['is_fully_paid'] ? $payDate : null,
        $breakdown['is_fully_paid'] ? $payId : null,
        $borrowerId,
        $seq,
    ]);

    $ins = $db->prepare(
        'INSERT INTO payments
           (id, borrower_id, schedule_seq, amount, payment_type, interest_component, principal_component, payment_date, notes)
         VALUES (?,?,?,?,?,?,?,?,?)'
    );
    $ins->execute([
        $payId,
        $borrowerId,
        $seq,
        $breakdown['amount'],
        $type,
        $breakdown['interest_component'],
        $breakdown['principal_component'],
        $payDate,
        $notes,
    ]);

    $left = $db->prepare(
        'SELECT COUNT(*) FROM amortization_schedule
         WHERE borrower_id=? AND seq > 0 AND is_paid = 0'
    );
    $left->execute([$borrowerId]);
    $unpaidCount = (int)$left->fetchColumn();

    if ($unpaidCount === 0) {
        $db->prepare("UPDATE borrowers SET status='completed' WHERE id=?")->execute([$borrowerId]);
    } else {
        $db->prepare("UPDATE borrowers SET status='active' WHERE id=? AND status='completed'")->execute([$borrowerId]);
    }

    $db->commit();

    jsonResponse([
        'success' => true,
        'id' => $payId,
        'amount' => $breakdown['amount'],
        'interest_component' => $breakdown['interest_component'],
        'principal_component' => $breakdown['principal_component'],
        'is_fully_paid' => $breakdown['is_fully_paid'],
    ], 201);
}

// ── PUT (edit payment) ───────────────────────────────────────
if ($method === 'PUT') {
    $data = json_decode(file_get_contents('php://input'), true);
    $id          = $data['id'] ?? null;
    $borrowerId  = $data['borrower_id'] ?? null;
    $seq         = (int)($data['schedule_seq'] ?? 0);
    $amount      = (float)($data['amount'] ?? 0);
    $type        = strtolower(trim($data['payment_type'] ?? 'full'));
    $payDate     = $data['payment_date'] ?? date('Y-m-d');
    $notes       = $data['notes'] ?? '';

    if (!$id || !$borrowerId || !$seq) jsonError('Missing required fields: id, borrower_id, schedule_seq');
    if (!in_array($type, ['full', 'interest', 'principal'], true)) jsonError('Invalid payment type');

    $stmt = $db->prepare('SELECT * FROM payments WHERE id = ?');
    $stmt->execute([$id]);
    $existing = $stmt->fetch();
    if (!$existing) jsonError('Payment not found', 404);

    $db->beginTransaction();

    // Reverse previous payment from its original schedule row.
    $oldSchedStmt = $db->prepare(
        'SELECT interest, principal,
                COALESCE(paid_interest,0) AS paid_interest,
                COALESCE(paid_principal,0) AS paid_principal
         FROM amortization_schedule WHERE borrower_id=? AND seq=?'
    );
    $oldSchedStmt->execute([$existing['borrower_id'], $existing['schedule_seq']]);
    $oldSched = $oldSchedStmt->fetch();
    if (!$oldSched) {
        $db->rollBack();
        jsonError('Schedule row not found for existing payment', 400);
    }

    $saved = inferSavedComponents($existing, $oldSched);
    $oldPaidInterest  = max(0, round(((float)$oldSched['paid_interest']) - $saved['interest_component'], 2));
    $oldPaidPrincipal = max(0, round(((float)$oldSched['paid_principal']) - $saved['principal_component'], 2));
    $oldFullyPaid = ($oldPaidInterest >= (float)$oldSched['interest'] - 0.005) && ($oldPaidPrincipal >= (float)$oldSched['principal'] - 0.005);

    $db->prepare(
        'UPDATE amortization_schedule
         SET paid_interest=?, paid_principal=?, is_paid=?, payment_date=?, payment_id=?
         WHERE borrower_id=? AND seq=?'
    )->execute([
        $oldPaidInterest,
        $oldPaidPrincipal,
        $oldFullyPaid ? 1 : 0,
        $oldFullyPaid ? $existing['payment_date'] : null,
        $oldFullyPaid ? $existing['id'] : null,
        $existing['borrower_id'],
        $existing['schedule_seq'],
    ]);

    // Apply the new payment data to the target schedule row.
    $newSchedStmt = $db->prepare(
        'SELECT id, is_paid, interest, principal,
                COALESCE(paid_interest,0) AS paid_interest,
                COALESCE(paid_principal,0) AS paid_principal
         FROM amortization_schedule WHERE borrower_id=? AND seq=?'
    );
    $newSchedStmt->execute([$borrowerId, $seq]);
    $newSched = $newSchedStmt->fetch();
    if (!$newSched) {
        $db->rollBack();
        jsonError('Target schedule row not found', 404);
    }

    $breakdown = calcPaymentBreakdown($newSched, $type, $amount);

    $db->prepare(
        'UPDATE amortization_schedule
         SET paid_interest=?, paid_principal=?, is_paid=?, payment_date=?, payment_id=?
         WHERE borrower_id=? AND seq=?'
    )->execute([
        $breakdown['paid_interest'],
        $breakdown['paid_principal'],
        $breakdown['is_fully_paid'] ? 1 : 0,
        $breakdown['is_fully_paid'] ? $payDate : null,
        $breakdown['is_fully_paid'] ? $id : null,
        $borrowerId,
        $seq,
    ]);

    $db->prepare(
        'UPDATE payments
         SET borrower_id=?, schedule_seq=?, amount=?, payment_type=?, interest_component=?, principal_component=?, payment_date=?, notes=?
         WHERE id=?'
    )->execute([
        $borrowerId,
        $seq,
        $breakdown['amount'],
        $type,
        $breakdown['interest_component'],
        $breakdown['principal_component'],
        $payDate,
        $notes,
        $id,
    ]);

    $left = $db->prepare('SELECT COUNT(*) FROM amortization_schedule WHERE borrower_id=? AND seq > 0 AND is_paid = 0');
    $left->execute([$borrowerId]);
    $unpaidCount = (int)$left->fetchColumn();
    if ($unpaidCount === 0) {
        $db->prepare("UPDATE borrowers SET status='completed' WHERE id=?")->execute([$borrowerId]);
    } else {
        $db->prepare("UPDATE borrowers SET status='active' WHERE id=? AND status='completed'")->execute([$borrowerId]);
    }

    $db->commit();

    jsonResponse([
        'success' => true,
        'id' => $id,
        'amount' => $breakdown['amount'],
        'interest_component' => $breakdown['interest_component'],
        'principal_component' => $breakdown['principal_component'],
        'is_fully_paid' => $breakdown['is_fully_paid'],
    ]);
}

// ── DELETE (undo payment) ─────────────────────────────────────
if ($method === 'DELETE') {
    $id = $_GET['id'] ?? null;
    if (!$id) jsonError('Missing payment id');

    $stmt = $db->prepare('SELECT * FROM payments WHERE id = ?');
    $stmt->execute([$id]);
    $pay = $stmt->fetch();
    if (!$pay) jsonError('Payment not found', 404);

    $db->beginTransaction();

    $schedStmt = $db->prepare(
        'SELECT interest, principal,
                COALESCE(paid_interest,0) AS paid_interest,
                COALESCE(paid_principal,0) AS paid_principal
         FROM amortization_schedule WHERE borrower_id=? AND seq=?'
    );
    $schedStmt->execute([$pay['borrower_id'], $pay['schedule_seq']]);
    $sched = $schedStmt->fetch();
    if (!$sched) {
        $db->rollBack();
        jsonError('Schedule row not found for this payment', 400);
    }

    $currPaidInterest  = (float)$sched['paid_interest'];
    $currPaidPrincipal = (float)$sched['paid_principal'];
    $schedInterest     = (float)$sched['interest'];
    $schedPrincipal    = (float)$sched['principal'];

    $undoInterest  = (float)($pay['interest_component'] ?? 0);
    $undoPrincipal = (float)($pay['principal_component'] ?? 0);

    if ($undoInterest <= 0 && $undoPrincipal <= 0) {
        $type = strtolower((string)($pay['payment_type'] ?? 'full'));
        if ($type === 'interest') {
            $undoInterest = min((float)$pay['amount'], $schedInterest);
        } elseif ($type === 'principal') {
            $undoPrincipal = min((float)$pay['amount'], $schedPrincipal);
        } else {
            $undoInterest = $schedInterest;
            $undoPrincipal = $schedPrincipal;
        }
    }

    $newPaidInterest  = max(0, round($currPaidInterest - $undoInterest, 2));
    $newPaidPrincipal = max(0, round($currPaidPrincipal - $undoPrincipal, 2));
    $isFullyPaid = ($newPaidInterest >= $schedInterest - 0.005) && ($newPaidPrincipal >= $schedPrincipal - 0.005);

    // Reverse schedule components
    $db->prepare(
        'UPDATE amortization_schedule
         SET paid_interest=?, paid_principal=?, is_paid=?,
             payment_date=?, payment_id=?
         WHERE borrower_id=? AND seq=?'
    )->execute([
        $newPaidInterest,
        $newPaidPrincipal,
        $isFullyPaid ? 1 : 0,
        $isFullyPaid ? $pay['payment_date'] : null,
        $isFullyPaid ? $pay['id'] : null,
        $pay['borrower_id'],
        $pay['schedule_seq'],
    ]);

    // Recompute borrower status after reversal
    $left = $db->prepare(
        'SELECT COUNT(*) FROM amortization_schedule
         WHERE borrower_id=? AND seq > 0 AND is_paid = 0'
    );
    $left->execute([$pay['borrower_id']]);
    $unpaidCount = (int)$left->fetchColumn();
    if ($unpaidCount > 0) {
        $db->prepare("UPDATE borrowers SET status='active' WHERE id=? AND status='completed'")->execute([$pay['borrower_id']]);
    }

    // Delete payment record
    $db->prepare('DELETE FROM payments WHERE id=?')->execute([$id]);

    $db->commit();
    jsonResponse(['success' => true]);
}
