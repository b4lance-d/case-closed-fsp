import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { DownloadPage } from "@/pages/DownloadPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { UploadPage } from "@/pages/UploadPage";
import "./styles.css";

// Two pages, so a tiny path switch is enough:
//   /        -> upload (sender)
//   /f/:id   -> pickup (receiver); the key, if any, is in location.hash
function pageFor(path: string) {
  if (path === "/" || path === "/index.html") return <UploadPage />;
  const match = /^\/f\/([A-Za-z0-9_-]{16,64})\/?$/.exec(path);
  if (match?.[1]) return <DownloadPage id={match[1]} />;
  return <NotFoundPage />;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");
createRoot(root).render(<StrictMode>{pageFor(window.location.pathname)}</StrictMode>);
