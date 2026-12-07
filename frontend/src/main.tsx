import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// Attach the current session token to protected API calls across all modules.
const nativeFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const headers = new Headers(init?.headers ?? (typeof input !== "string" && !(input instanceof URL) ? input.headers : undefined));
  const token = sessionStorage.getItem("rn_access_token");
  const isLogin = url.includes("/api/v1/auth/login");
  if (token && !isLogin) headers.set("Authorization", `Bearer ${token}`);
  const response = await nativeFetch(input, { ...init, headers });
  if (response.status === 401 && token && !url.includes("/api/v1/auth/logout") && !isLogin) {
    window.dispatchEvent(new Event("retail-nexus-auth-expired"));
  }
  return response;
}) as typeof window.fetch;

createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
