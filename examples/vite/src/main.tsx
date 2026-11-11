import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { GlitchDecodeText } from "glitch-decode";
import "glitch-decode/styles.css";

const REPLY = "The reveal never runs ahead of the text you pass in, so it works with any token stream.";

function App() {
  const [text, setText] = useState("");

  useEffect(() => {
    const timer = setInterval(() => {
      setText((current) => {
        if (current.length >= REPLY.length) clearInterval(timer);
        return REPLY.slice(0, current.length + 4);
      });
    }, 60);
    return () => clearInterval(timer);
  }, []);

  return <GlitchDecodeText text={text} streamComplete={text.length >= REPLY.length} />;
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
