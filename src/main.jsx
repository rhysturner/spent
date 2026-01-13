/**
 * Spent - main React entry
 *
 * This file mounts the React application into the #root element created
 * in `index.html`. It uses React 18 `createRoot` and includes a tiny
 * development-friendly hot-module-accept handler for Vite.
 *
 * Keep this file minimal — application logic, routes, and providers live
 * in `src/App.jsx` and other modules.
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css'; // optional, create when needed

const container = document.getElementById('root');

if (!container) {
  // If the root element is missing, log a helpful message for developers.
  // In normal usage `index.html` provides the element.
  throw new Error('Root element (#root) not found. Make sure index.html includes <div id="root"></div>');
}

const root = createRoot(container);

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Enable HMR (Vite)
if (import.meta.hot) {
  import.meta.hot.accept();
}
