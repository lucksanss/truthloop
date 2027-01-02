import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './lib/auth';
import '@fontsource-variable/inter';
import '@fontsource-variable/playfair-display';
import './index.css';
import './themes.css';
import { applyStoredLook } from './lib/theme';

applyStoredLook();

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter></StrictMode>,
);
