import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import TerminalDashboard from "./TerminalDashboard.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <TerminalDashboard />
  </StrictMode>
);
