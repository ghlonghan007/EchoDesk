## ADDED Requirements

### Requirement: Explicit local scope

The lab MUST restrict generated events to its own test window and return only synthetic content.

#### Scenario: Smoke test
- **WHEN** only one user is available
- **THEN** report local input and rendering results separately and leave multi-user isolation unverified

### Requirement: Validate independent sessions

The lab MUST require distinct user and graphical session identities and verify foreground ownership before reporting background success.

#### Scenario: Missing or stale evidence
- **WHEN** the session is inactive, stale, unauthenticated or belongs to the same user
- **THEN** no dual-user success can be reported

#### Scenario: Background exercise
- **WHEN** the secondary test app runs while the original user is on console
- **THEN** verify repeated input receipts and changing test frames and separately report any observed cursor or foreground application changes

### Requirement: Separate Chrome control experiment

A complementary probe MUST limit Accessibility actions and window recording to its own local test fixture in a fresh Chrome instance and distinguish startup focus from background execution.

#### Scenario: Application-level input and screen capture
- **WHEN** the dedicated test window has a matching title and process ID, and the test process is authorized for Accessibility and screen capture
- **THEN** issue five background form submissions, verify the page responses and frame changes, and encode only that window using Echo's MP4 implementation

#### Scenario: Unavailable second account
- **WHEN** Chrome automation succeeds in one graphical session
- **THEN** the dual-account result remains unverified
