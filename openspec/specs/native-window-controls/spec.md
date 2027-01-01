# native-window-controls Specification

## Purpose
TBD - created by archiving change enable-native-window-controls. Update Purpose after archive.
## Requirements
### Requirement: Explicit window binding

Echo MUST keep sharing read-only until the user inspects accessible controls of the selected window.

#### Scenario: No usable controls
- **WHEN** permissions, identity or supported controls are missing
- **THEN** show a reason and preserve read-only preview without simulating global input

#### Scenario: Window changed
- **WHEN** a different window, document title or control replaces the inspected one
- **THEN** reject stale actions and require a new inspection

### Requirement: Limited native MCP access

Echo MUST expose only explicitly approved control identifiers, labels and supported actions to a native MCP grant.

#### Scenario: Selected actions
- **WHEN** an authorized client requests an approved click or fill
- **THEN** dispatch only that action through the live PiP and report its outcome without reading field values back to the client

#### Scenario: Invalid or revoked grant
- **WHEN** a client requests a different control, a different action or uses a grant after takeover
- **THEN** reject the request without controlling any application

