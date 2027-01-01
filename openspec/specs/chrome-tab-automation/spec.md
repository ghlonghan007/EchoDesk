# chrome-tab-automation Specification

## Purpose
TBD - created by archiving change enable-chrome-tab-automation. Update Purpose after archive.
## Requirements
### Requirement: Explicit pairing

Echo MUST keep existing casting read-only and restrict automated tabs to explicitly paired sessions.

#### Scenario: Dedicated extension

- **WHEN** a user enters a valid unexpired code in the extension on a web page
- **THEN** only that document may send frames and receive actions using the exchanged session key

#### Scenario: Unpaired or stale client

- **WHEN** a site or another client attempts to reuse a code or expired session
- **THEN** the bridge rejects the request without disclosing pending steps

### Requirement: Bound automation

The extension SHALL limit recording and playback to the selected main document and SHALL NOT synthesize host input.

#### Scenario: Record and replay

- **WHEN** a user records a field and a button on a paired page
- **THEN** Echo supports parameterized replay on the matching site and path with separate MCP consent

#### Scenario: Document changes

- **WHEN** the document reloads, changes URL or loses its connection
- **THEN** further actions and frames for that session stop and a new pairing is required

