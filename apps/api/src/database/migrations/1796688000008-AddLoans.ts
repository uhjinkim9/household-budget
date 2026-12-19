import type {MigrationInterface, QueryRunner} from "typeorm";
export class AddLoans1796688000008 implements MigrationInterface {
    async up(runner: QueryRunner) {
        await runner.query(`CREATE TABLE loans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name varchar(100) NOT NULL, bank varchar(100) NOT NULL, owner varchar(50),
 principal_amount bigint NOT NULL CHECK(principal_amount>0),
 remaining_balance bigint NOT NULL CHECK(remaining_balance BETWEEN 0 AND principal_amount),
 interest_rate numeric(5,2) NOT NULL, rate_type text NOT NULL, interest_method text NOT NULL DEFAULT 'SIMPLE',
 repayment_type text NOT NULL, start_date date, maturity_date date NOT NULL,
 payment_day integer NOT NULL CHECK(payment_day BETWEEN 1 AND 31),
 monthly_payment bigint, early_repayment_fee_rate numeric(5,2), memo varchar(500), grace_end_date date,
 version integer NOT NULL DEFAULT 1, created_at timestamptz DEFAULT now()
 )`);
        await runner.query(
            "CREATE INDEX loans_workspace ON loans(workspace_id)",
        );
        await runner.query(`CREATE TABLE loan_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), loan_id uuid NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
 principal bigint NOT NULL CHECK(principal>=0), interest bigint NOT NULL CHECK(interest>=0),
 paid_on date NOT NULL, transaction_id uuid REFERENCES transactions(id) ON DELETE SET NULL
 )`);
        await runner.query(
            "CREATE INDEX payments_loan ON loan_payments(loan_id)",
        );
    }
    async down(runner: QueryRunner) {
        await runner.query("DROP TABLE loan_payments, loans");
    }
}
