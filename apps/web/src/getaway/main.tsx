import '@fontsource-variable/inter';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import './getaway.css';
import { Getaway } from './Getaway';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Getaway />
  </StrictMode>
);
