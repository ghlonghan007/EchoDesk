# chat-tasks Specification

## Purpose
TBD - created by archiving change run-chat-tasks-in-workspace. Update Purpose after archive.
## Requirements
### Requirement: Conversation task creation

The workspace MUST present an inline task activity before starting an execution.

#### Scenario: Chat command and search
- **WHEN** the user submits /task or chooses the task entry found with task or tesk
- **THEN** the chat shows the form and relevant fields without opening a PiP window or starting automation

### Requirement: Bound local execution

Each confirmed task MUST use a separate child runner with a visible progress log, pause, resume, takeover and stop controls.

#### Scenario: Execution starts
- **WHEN** the user confirms the task form
- **THEN** the right dock shows the selected environment above live step logs and remains in the current workspace

#### Scenario: Native confirmation
- **WHEN** a window is connected
- **THEN** only a control explicitly selected and confirmed by the user may receive an action

#### Scenario: Interruption
- **WHEN** the user stops or takes over
- **THEN** the runner cannot issue further actions and the conversation records the outcome

### Requirement: Task results

The workspace SHALL return a summary to the originating chat and provide local history through Tasks and execution records.

#### Scenario: Reopen a record
- **WHEN** a saved run is selected after restarting the desktop application
- **THEN** its summary and timestamped execution log are accessible without rerunning the task or restoring input values

