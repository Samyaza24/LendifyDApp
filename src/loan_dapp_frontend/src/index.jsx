// Polyfills MUST run before importing any component that may pull in libs assuming Node globals.
import { Buffer } from 'buffer';
// Create explicit global variable binding for libraries that directly reference `buffer` identifier.
// eslint-disable-next-line no-var
var buffer = Buffer;
if (!window.Buffer) window.Buffer = Buffer;
if (!window.buffer) window.buffer = Buffer;
if (typeof global === 'undefined') window.global = window;
if (typeof globalThis !== 'undefined' && !globalThis.Buffer) globalThis.Buffer = Buffer;
if (!window.process) window.process = { env: {} };

import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";

const root = createRoot(document.getElementById("root"));
root.render(
    <ErrorBoundary>
        <App />
    </ErrorBoundary>
);

// Static-file caching only works (and only matters) on the deployed https site
if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
}

