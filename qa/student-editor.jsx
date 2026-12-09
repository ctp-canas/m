import React from 'react';
import {createRoot} from 'react-dom/client';
import {StudentEditor} from '../src/App';
import {seed} from '../src/seed';
import {rows} from '../src/domain';
import '../src/styles.css';

// Isolated UI fixture: fictitious records, no authentication or database writes.
const db=seed();
const existing=rows(db,2027).find(row=>row.enrollment.status==='Inactivo');
if(!existing)throw Error('Falta el expediente ficticio para la prueba.');
createRoot(document.getElementById('root')).render(<StudentEditor existing={existing} db={db} year={2027}
  onClose={()=>{document.body.dataset.closed='true'}}
  onSave={async(student,enrollment)=>{document.body.dataset.saved='true';document.body.dataset.birthdate=student.birthdate;document.body.dataset.policyExpiry=enrollment.policyExpiry}}/>);
