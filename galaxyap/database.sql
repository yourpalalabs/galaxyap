-- ============================================================
--  Galaxy-AP — MySQL Database Schema
--  Galaxy Credit Cooperative | Davao City
--  Version: 1.0
-- ============================================================

CREATE DATABASE IF NOT EXISTS galaxyap
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE galaxyap;

-- ============================================================
--  TABLE: borrowers
--  Stores all loan/borrower accounts
-- ============================================================
CREATE TABLE IF NOT EXISTS borrowers (
  id              VARCHAR(20)    NOT NULL PRIMARY KEY,
  pn_no           VARCHAR(50)    NOT NULL UNIQUE,
  borrower_name   VARCHAR(150)   NOT NULL,
  principal_amount DECIMAL(15,2) NOT NULL,
  interest_rate   DECIMAL(6,4)   NOT NULL,         -- e.g. 1.25 = 1.25%
  date_granted    DATE           NOT NULL,
  maturity_date   DATE           NOT NULL,
  payment_interval INT           NOT NULL DEFAULT 15, -- days between payments
  total_payments  INT            NOT NULL,
  address         VARCHAR(255)   DEFAULT NULL,
  contact_no      VARCHAR(30)    DEFAULT NULL,
  notes           TEXT           DEFAULT NULL,
  status          ENUM('active','completed','defaulted') NOT NULL DEFAULT 'active',
  created_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ============================================================
--  TABLE: amortization_schedule
--  One row per payment period per borrower
-- ============================================================
CREATE TABLE IF NOT EXISTS amortization_schedule (
  id                  BIGINT        NOT NULL AUTO_INCREMENT PRIMARY KEY,
  borrower_id         VARCHAR(20)   NOT NULL,
  seq                 INT           NOT NULL,       -- 0 = opening balance, 1..n = payments
  due_date            DATE          NOT NULL,
  total_amortization  DECIMAL(15,2) DEFAULT NULL,  -- NULL for seq=0
  interest            DECIMAL(15,2) DEFAULT NULL,
  principal           DECIMAL(15,2) DEFAULT NULL,
  outstanding_balance DECIMAL(15,2) NOT NULL,
  is_paid             TINYINT(1)    NOT NULL DEFAULT 0,
  payment_date        DATE          DEFAULT NULL,
  payment_id          VARCHAR(20)   DEFAULT NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_schedule_borrower FOREIGN KEY (borrower_id)
    REFERENCES borrowers(id) ON DELETE CASCADE,
  UNIQUE KEY uq_borrower_seq (borrower_id, seq)
) ENGINE=InnoDB;

CREATE INDEX idx_schedule_due_date  ON amortization_schedule(due_date);
CREATE INDEX idx_schedule_is_paid   ON amortization_schedule(is_paid);
CREATE INDEX idx_schedule_borrower  ON amortization_schedule(borrower_id);

-- ============================================================
--  TABLE: payments
--  Transaction log of every recorded payment
-- ============================================================
CREATE TABLE IF NOT EXISTS payments (
  id              VARCHAR(20)   NOT NULL PRIMARY KEY,
  borrower_id     VARCHAR(20)   NOT NULL,
  schedule_seq    INT           NOT NULL,
  amount          DECIMAL(15,2) NOT NULL,
  payment_date    DATE          NOT NULL,
  notes           VARCHAR(255)  DEFAULT NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_borrower FOREIGN KEY (borrower_id)
    REFERENCES borrowers(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE INDEX idx_payments_borrower    ON payments(borrower_id);
CREATE INDEX idx_payments_date        ON payments(payment_date);
CREATE INDEX idx_payments_date_month  ON payments(payment_date);

-- ============================================================
--  TABLE: deleted_borrowers
--  Archive of soft-deleted borrowers
-- ============================================================
CREATE TABLE IF NOT EXISTS deleted_borrowers (
  id                  VARCHAR(20)   NOT NULL PRIMARY KEY,
  pn_no               VARCHAR(50)   NOT NULL,
  borrower_name       VARCHAR(150)  NOT NULL,
  principal_amount    DECIMAL(15,2) NOT NULL,
  interest_rate       DECIMAL(6,4)  NOT NULL,
  date_granted        DATE          NOT NULL,
  maturity_date       DATE          NOT NULL,
  payment_interval    INT           NOT NULL DEFAULT 15,
  total_payments      INT           NOT NULL,
  address             VARCHAR(255)  DEFAULT NULL,
  contact_no          VARCHAR(30)   DEFAULT NULL,
  notes               TEXT          DEFAULT NULL,
  status              VARCHAR(20)   DEFAULT 'deleted',
  original_created_at DATETIME      DEFAULT NULL,
  deleted_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  schedule_snapshot   LONGTEXT      DEFAULT NULL  -- JSON snapshot of schedule
) ENGINE=InnoDB;

-- ============================================================
--  VIEW: v_borrower_summary
--  Quick overview per borrower
-- ============================================================
CREATE OR REPLACE VIEW v_borrower_summary AS
SELECT
  b.id,
  b.pn_no,
  b.borrower_name,
  b.principal_amount,
  b.interest_rate,
  b.date_granted,
  b.maturity_date,
  b.payment_interval,
  b.total_payments,
  b.status,
  COUNT(CASE WHEN s.seq > 0 THEN 1 END)              AS total_schedule_rows,
  COUNT(CASE WHEN s.seq > 0 AND s.is_paid = 1 THEN 1 END) AS paid_rows,
  COALESCE(SUM(CASE WHEN s.seq > 0 AND s.is_paid = 0 THEN s.total_amortization END), 0) AS remaining_amortization,
  MIN(CASE WHEN s.seq > 0 AND s.is_paid = 0 THEN s.due_date END) AS next_due_date,
  MIN(CASE WHEN s.seq > 0 AND s.is_paid = 0 THEN s.total_amortization END) AS next_due_amount,
  (SELECT a2.outstanding_balance
   FROM amortization_schedule a2
   WHERE a2.borrower_id = b.id AND a2.seq > 0 AND a2.is_paid = 0
   ORDER BY a2.seq ASC LIMIT 1) AS current_outstanding
FROM borrowers b
LEFT JOIN amortization_schedule s ON s.borrower_id = b.id
GROUP BY b.id;

-- ============================================================
--  VIEW: v_monthly_collection
--  Monthly aggregation for reports
-- ============================================================
CREATE OR REPLACE VIEW v_monthly_collection AS
SELECT
  YEAR(p.payment_date)  AS yr,
  MONTH(p.payment_date) AS mo,
  COUNT(*)              AS payment_count,
  SUM(p.amount)         AS total_collected,
  SUM(s.interest)       AS total_interest,
  SUM(s.principal)      AS total_principal
FROM payments p
JOIN amortization_schedule s
  ON s.borrower_id = p.borrower_id AND s.seq = p.schedule_seq
GROUP BY YEAR(p.payment_date), MONTH(p.payment_date);

-- ============================================================
--  STORED PROCEDURE: sp_record_payment
-- ============================================================
DELIMITER $$

CREATE PROCEDURE sp_record_payment(
  IN p_pay_id      VARCHAR(20),
  IN p_borrower_id VARCHAR(20),
  IN p_seq         INT,
  IN p_amount      DECIMAL(15,2),
  IN p_pay_date    DATE,
  IN p_notes       VARCHAR(255)
)
BEGIN
  DECLARE unpaid_count INT;

  START TRANSACTION;

  -- Mark schedule row as paid
  UPDATE amortization_schedule
  SET is_paid = 1, payment_date = p_pay_date, payment_id = p_pay_id
  WHERE borrower_id = p_borrower_id AND seq = p_seq;

  -- Insert payment record
  INSERT INTO payments(id, borrower_id, schedule_seq, amount, payment_date, notes)
  VALUES(p_pay_id, p_borrower_id, p_seq, p_amount, p_pay_date, p_notes);

  -- Check if fully paid and update status
  SELECT COUNT(*) INTO unpaid_count
  FROM amortization_schedule
  WHERE borrower_id = p_borrower_id AND seq > 0 AND is_paid = 0;

  IF unpaid_count = 0 THEN
    UPDATE borrowers SET status = 'completed' WHERE id = p_borrower_id;
  END IF;

  COMMIT;
END$$

-- ============================================================
--  STORED PROCEDURE: sp_delete_borrower (soft delete)
-- ============================================================
CREATE PROCEDURE sp_delete_borrower(
  IN p_borrower_id VARCHAR(20)
)
BEGIN
  START TRANSACTION;

  -- Archive to deleted_borrowers
  INSERT INTO deleted_borrowers
    (id, pn_no, borrower_name, principal_amount, interest_rate,
     date_granted, maturity_date, payment_interval, total_payments,
     address, contact_no, notes, original_created_at)
  SELECT id, pn_no, borrower_name, principal_amount, interest_rate,
         date_granted, maturity_date, payment_interval, total_payments,
         address, contact_no, notes, created_at
  FROM borrowers WHERE id = p_borrower_id;

  -- Delete from active (cascade deletes schedule)
  DELETE FROM borrowers WHERE id = p_borrower_id;

  COMMIT;
END$$

DELIMITER ;

-- ============================================================
--  SAMPLE DATA (optional — remove if you want a clean start)
--  Uncomment the block below to insert sample data
-- ============================================================
/*
INSERT INTO borrowers VALUES (
  'L001TEST', '2025-003584-SL', 'Edgar Inoh',
  27000.00, 1.25, '2025-11-05', '2026-09-01',
  15, 20, 'Davao City', '09170000000', 'Sample entry', 'active',
  NOW(), NOW()
);
*/
