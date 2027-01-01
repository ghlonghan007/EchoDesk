# agent-flow Specification

## Purpose
TBD - created by archiving change show-agent-tool-calls. Update Purpose after archive.
## Requirements
### Requirement: Collapsible tool activity

The workspace SHALL group the observed steps for each run in a collapsed disclosure, separately from its final answer.

#### Scenario: Inspect a call
- **WHEN** the user expands a run and a tool call
- **THEN** the call displays its identifier, tool name, safe input summary, status and start time, plus duration and return summary when available

#### Scenario: Repeat a tool
- **WHEN** a program repeats a tool and step name
- **THEN** each invocation retains its own identity and outcome

#### Scenario: Inspect a saved run
- **WHEN** a user opens execution records and selects a call
- **THEN** the timeline can seek to that step without dispatching an operation or revealing a later confirmation

### Requirement: Limited local trace

The call trace MUST exclude raw tool arguments and responses, form values, control selectors and pairing tokens.

#### Scenario: Legacy record
- **WHEN** a record contains only text events
- **THEN** the user can inspect the original steps without synthetic tool details

