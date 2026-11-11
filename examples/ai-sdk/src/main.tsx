import { useChat } from "@ai-sdk/react";
import { GlitchDecodeText } from "glitch-decode";
import "glitch-decode/styles.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";

/** Point this at any route that streams an AI SDK UI message response, such as `/api/chat`. */
function App() {
  const { messages, sendMessage, status } = useChat();
  const [draft, setDraft] = useState("");

  return (
    <main>
      {messages.map((message) =>
        message.parts.map((part, index) =>
          part.type === "text" ? (
            <GlitchDecodeText
              key={`${message.id}-${index}`}
              text={part.text}
              resetKey={message.id}
              animate={message.role === "assistant"}
              streamComplete={part.state === "done" || status === "ready" || status === "error"}
            />
          ) : null,
        ),
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage({ text: draft });
          setDraft("");
        }}
      >
        <input value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Message" />
      </form>
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
