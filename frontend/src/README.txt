RETAIL NEXUS AI — FULL AGENT CONTROL ROOM + GLOBAL COPILOT UI

I am sorry: the previous ZIP did not include all four files listed in your instructions. This corrected package contains exactly these four files:

1. AgentWorkspace.tsx
2. agent-control-room.css
3. CopilotPanel.tsx
4. copilot.css

STEP 1 — COPY THE FOUR FILES
Copy all four files into:
C:\Projects\retail-nexus-ai\frontend\src\

If Windows asks whether to replace AgentWorkspace.tsx, choose Replace.

STEP 2 — UPDATE App.tsx IMPORTS
At the top of frontend/src/App.tsx, make sure these imports exist:
import AgentWorkspace from "./AgentWorkspace";
import CopilotPanel from "./CopilotPanel";

Do not add a second copy if they already exist.

STEP 3 — ADD COPILOT STATE
Inside function App(), alongside your other useState declarations, add:
const [copilotOpen, setCopilotOpen] = useState(false);

STEP 4 — ADD A SIDEBAR ITEM
Add this item to the existing sidebar navigation array:
["AI Copilot", "✦"],

In your navigate(section) function, add this BEFORE looking up sectionIds:
if (section === "AI Copilot") {
  setCopilotOpen(true);
  return;
}

STEP 5 — RENDER THE COPILOT
Inside the main App JSX, near the end of the main application layout (but before the closing app-shell div), add:
<CopilotPanel
  open={copilotOpen}
  onClose={() => setCopilotOpen(false)}
  onOpen={() => setCopilotOpen(true)}
  activeContext="Multi-Agent Command Centre · Current investigation"
/>

Keep the existing <AgentWorkspace /> where the Agent Control Room should appear.

STEP 6 — BUILD AND RUN
Open PowerShell:
cd C:\Projects\retail-nexus-ai\frontend
npm run build
npm run dev

IMPORTANT IMPLEMENTATION NOTES
- Existing agent API: GET /api/v1/agents/analyze?limit=100
- Existing Copilot API: POST /api/v1/copilot/ask
- Copilot request remains { question, conversation }; no new endpoint is assumed.
- The existing agent API currently returns Inventory Intelligence, Supply Chain Exception and Revenue & Margin Recovery. The other four cards are shown as planned/not connected until backend services exist.
- Agent findings are taken from the live API response. No fake agent results are inserted.
- Copilot's activeContext is displayed in the panel as context metadata. It does not change the backend request schema.
- No approval flow or real-system execution is added by this UI.
- The Copilot CSS file you already had is preserved. Your existing frontend/src/styles.css supplies the main Copilot layout styles.
