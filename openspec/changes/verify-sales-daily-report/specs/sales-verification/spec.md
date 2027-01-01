## ADDED Requirements

### Requirement: Confirmed task scope

The workspace SHALL validate a proposed report scope and obtain confirmation before reading business files or executing tools.

#### Scenario: Missing input
- **WHEN** date, region, source, rule or comparison total is missing or ambiguous
- **THEN** the form asks only for the missing or conflicting input and no execution starts

### Requirement: Evidence-backed verification

The runner MUST use a matching authorized rule and integer minor units, retaining references to the applied clause and contributing rows.

#### Scenario: Difference
- **WHEN** the applicable rule deducts same-day refunds, sales are 120 and 80, one eligible refund is 20, and the ERP total is 200
- **THEN** the net amount is 180, the difference is -20 and the result requires review with references to the rule and source rows

#### Scenario: Insufficient evidence
- **WHEN** a rule is ambiguous, a transaction is duplicated or a refund cannot be matched
- **THEN** the result identifies the blocking issue and cannot be marked verified

### Requirement: Controlled delivery

The workspace MUST separate read-only replay from authorized execution and prevent duplicate delivery.

#### Scenario: Resume after uncertain delivery
- **WHEN** a previous export has no confirmed receipt
- **THEN** the runner checks for an existing result and requires reconciliation before attempting another write

#### Scenario: Historical record
- **WHEN** a user replays the run or its tool trace
- **THEN** no export, external action or workflow restart occurs
