import {expect,it} from 'vitest';
import {saveErrorMessage} from '../src/store';

it('explica en español el tiempo de espera y conserva el mensaje de que los cambios siguen en el formulario',()=>{
  for(const error of [{code:'57014'},{message:'canceling statement due to statement timeout'}]){
    expect(saveErrorMessage(error)).toBe('El guardado tardó demasiado y se canceló. Sus cambios siguen en el formulario. Intente guardar nuevamente.');
  }
  expect(saveErrorMessage({message:'Los datos cambiaron en otra computadora.'})).toBe('Los datos cambiaron en otra computadora.');
  expect(saveErrorMessage(null)).toBe('No se pudo guardar. Sus cambios siguen en el formulario.');
});
