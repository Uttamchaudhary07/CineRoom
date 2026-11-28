import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { GoogleRoomApp } from "./app/GoogleRoomApp.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {import.meta.env.DEV ? <App /> : <GoogleRoomApp />}
  </StrictMode>,
);
