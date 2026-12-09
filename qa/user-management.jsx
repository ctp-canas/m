import React from 'react';
import {createRoot} from 'react-dom/client';
import {UserManagement} from '../src/user-management';
import '../src/styles.css';
// Isolated fixture. All accounts/actions are fictitious and stay in memory.
const administrator={id:'00000000-0000-4000-8000-000000000001',identification:'QAADMIN01',name:'Administrador ficticio',email:'admin@example.invalid',permissions:['*'],active:true,mustChangePassword:false};
const operator={id:'00000000-0000-4000-8000-000000000002',identification:'QASTAFF01',name:'Operador ficticio',email:'staff@example.invalid',permissions:['students.read'],active:true,mustChangePassword:false};
let users=[administrator,operator];
const staff=new URLSearchParams(location.search).has('staff');
createRoot(document.getElementById('root')).render(<UserManagement account={staff?operator:administrator} manage={async body=>{
  if(body.action==='delete'){
    if(body.id!==operator.id||body.confirmation!==operator.identification)throw Error('Confirmación incorrecta en la prueba');
    users=users.filter(user=>user.id!==body.id);document.body.dataset.deleted='true';
  }
  return {users,ok:true};
}}/>);
