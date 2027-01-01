# task-replay Specification

## Purpose
TBD - created by archiving change replay-task-records. Update Purpose after archive.
## Requirements
### Requirement: Synchronized read-only playback

The workspace SHALL present the task conversation, recorded view and execution log on one timeline in execution records.

#### Scenario: Seek and play
- **WHEN** the user starts, pauses, changes speed, seeks the timeline or selects a message or log entry
- **THEN** all three panes reflect the same point and no task command is sent

#### Scenario: Change records
- **WHEN** the user switches records or leaves the page
- **THEN** the prior playback stops and releases its preview resources

### Requirement: Local frame retention

The workspace MUST require opt-in for capturing non-demo task views and support deleting captured views separately from the log.

#### Scenario: Reopen after restart
- **WHEN** a user reopens a run with saved snapshots
- **THEN** the matching table or window snapshots appear with the corresponding steps

#### Scenario: Missing or removed media
- **WHEN** a selected run has no saved frames
- **THEN** the screen identifies the missing media and the conversation and log remain playable

