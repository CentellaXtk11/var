# Chrome Web Store Listing — BMSCE LMS Paste Enabler & Assistant

## 1. Store Listing Metadata

| Field | Content |
|---|---|
| **Extension Name** | BMSCE LMS Paste Enabler & Assistant |
| **Short Description** | Enables copy, paste, right-click, and simulated typing in BMSCE LMS (lms.bmsce.in) problem sections and online coding editors. |
| **Category** | Developer Tools / Productivity |
| **Language** | English |
| **Version** | 1.0.0 |
| **Support Website** | https://github.com/ |
| **Privacy Policy URL** | https://github.com/privacy-policy |

## 2. Detailed Description

```markdown
BMSCE LMS Paste Enabler & Assistant removes paste, copy, and right-click restrictions on the BMSCE LMS (lms.bmsce.in) problem solving and code editor sections.

Features:
- Native Paste & Copy Unblocker: Restores standard Ctrl+V / Cmd+V, Ctrl+C, Ctrl+X, and right-click context menu by neutering capture-phase blockers and inline onpaste handlers.
- Monaco & Code Editor Integration: Directly communicates with embedded Monaco Editor, CodeMirror, and Ace Editor instances to ensure code indentation and syntax highlighting are preserved.
- Simulated Human Typing ("Ghost Typer"): Types code keystroke-by-keystroke from clipboard with configurable typing speed (5ms–80ms), bypassing tests that monitor clipboard events or sudden jumps in code length.
- Tab-Switch & Blur Protection: Neutralizes document visibility and window blur event listeners to prevent false warnings when referencing materials.
- Floating In-Page Widget: Convenient draggable on-screen helper for quick one-click pasting or typing directly into the active editor.
- Global Mode: Can be enabled on any web editor beyond BMSCE LMS (e.g., Moodle, LeetCode, HackerRank).

Shortcuts:
- Alt + Shift + 1 / 2: Cut / copy selection.
- Alt + Shift + 3: Exit fullscreen.
- Alt + Shift + 4: Switch to the next tab in this window.
- Alt + V: Force paste clipboard into editor.
- Alt + T: Start simulated human typing from clipboard.
```

## 3. Permissions Justification

| Permission | Justification |
|---|---|
| `storage` | Stores user preferences such as paste unblock toggle, simulated typing speed, and floating widget visibility across browser sessions. |
| `contextMenus` | Adds a right-click context menu item ("Force Paste Clipboard" / "Simulate Human Typing") to paste directly into code editors. |
| `clipboardWrite` | Supports native cut and copy of the focused selection on shortcut activation. |
| `clipboardRead` | Allows the extension to read text from the user's clipboard upon explicit trigger (Alt+V shortcut, context menu click, or floating widget button) to paste or simulate typing into the problem section. |
| `activeTab` | Grants temporary script interaction access to the active browser tab when the user clicks the extension popup or context menu. |
| `scripting` | Enables fallback execution of paste and typing helper scripts on dynamically loaded LMS problem sections. |

## 4. Host Permissions Justification

| Host Pattern | Justification |
|---|---|
| `*://lms.bmsce.in/*` | Primary domain of BMSCE LMS where problem sections, coding IDEs, and anti-paste restrictions exist. |
| `*://*.bmsce.in/*` | Subdomains and affiliated portals within BMSCE engineering college. |
| `*://*/*` | Optional global support so users can enable paste assistance on alternative LMS and coding platforms (configurable in popup). |

## 5. Privacy & Data Use Disclosure

- **Single Purpose**: Unblock paste, copy, right-click, and provide simulated typing assistance in online coding and LMS problem sections.
- **Data Collection**: No personal information, browsing history, keystroke logs, or telemetry are collected or transmitted.
- **Data Storage**: Only local UI preferences (such as typing speed and toggle states) are stored locally using `chrome.storage.local`.
- **Third-Party Sharing**: No data is sent to external servers or third parties.

## 6. Version History

- **v1.0.0** (Current):
  - Initial release with MAIN world event neutralization.
  - Monaco Editor, CodeMirror, and textarea insertion bridges.
  - Ghost Typer (Simulated human typing engine with jitter and progress overlay).
  - Floating action widget and modern popup settings UI.
