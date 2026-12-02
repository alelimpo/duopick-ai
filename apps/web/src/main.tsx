// Segnaposto: l'app vera è costruita dal thread Frontend.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <h1>DuoPick AI</h1>
  </StrictMode>,
);
