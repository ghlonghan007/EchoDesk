# pip-interface Specification

## Purpose
TBD - created by archiving change simplify-pip-interface. Update Purpose after archive.
## Requirements
### Requirement: Contextual PiP actions
The PiP SHALL keep recording, active takeover and stop controls accessible while grouping secondary actions under a menu.

#### Scenario: Selecting an environment
- **WHEN** the user opens environment selection
- **THEN** no URL field is visible until a browser requiring a URL is chosen

#### Scenario: Reviewing a program
- **WHEN** a user finishes recording steps
- **THEN** preview the steps as text and expose editable fields only after an explicit edit action

### Requirement: On-demand editing
The PiP MUST defer showing text inputs until a specific editable target is selected.

#### Scenario: Inspecting native controls
- **WHEN** the user inspects a shared window
- **THEN** show one selector, reveal a field only for a selected fill action, and require a separate selection and confirmation for agent access

#### Scenario: Editing cells
- **WHEN** a workbook is opened
- **THEN** show a text grid with at most one editor activated by the user, preserve read-only cells and allow cancellation without recording a change

