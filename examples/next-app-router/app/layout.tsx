import type { ReactNode } from "react";
import "glitch-decode/styles.css";

export const metadata = { title: "glitch-decode with Next.js" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ background: "#141414", color: "#e4e4e4", font: "18px/1.6 system-ui", maxWidth: "40rem", margin: "3rem auto" }}>
        {children}
      </body>
    </html>
  );
}
