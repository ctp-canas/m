import React from 'react';
import {createRoot} from 'react-dom/client';
import {InstitutionalAccess,InstitutionalLogoutButton} from '../src/institutional-access';
import '../src/styles.css';
// Authentication UI only. The runner intercepts all remote traffic with
// fictional sessions; this fixture cannot write student records.
createRoot(document.getElementById('root')).render(<React.StrictMode><InstitutionalAccess>
  <h2>Acceso de prueba autorizado</h2><InstitutionalLogoutButton/>
</InstitutionalAccess></React.StrictMode>);
