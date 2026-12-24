# Setup prompt

Paste this into Codex or Cursor after the CarterWare Keyfleet folder is on the computer:

```text
Set up CarterWare Keyfleet on this computer.

1. Find the CarterWare Keyfleet folder. If you cannot find it, ask me where I saved it.
2. Run the installer from that folder. On Mac or Linux run `sh install.sh`. On Windows run `powershell -ExecutionPolicy Bypass -File install.ps1`.
3. Do not ask me to paste API keys into this chat. Tell me to open http://127.0.0.1:43147 and add my tokens there, including a FableAI key or any other provider.
4. Tell me to restart Codex or Cursor.
5. After the restart, when I say to code something through Keyfleet, call fleet_handoff with the full request and let Keyfleet dispatch the sub-agents on my saved keys.
```
