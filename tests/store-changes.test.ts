import {afterEach,expect,it,vi} from 'vitest';
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('../src/lib/supabase',()=>({institutionalClient:()=>({rpc})}));
import {persist} from '../src/store';
import {seed} from '../src/seed';
import {applicationChanges} from '../src/application-changes';
afterEach(()=>{vi.unstubAllEnvs();rpc.mockReset()});

it('el guardado institucional utiliza la nueva operación y envía solo los cambios',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed(),next=structuredClone(previous);next.students[0].phone='88887777';
  rpc.mockResolvedValue({data:{...next,revision:previous.revision+1},error:null});
  const saved=await persist(next,previous.revision,previous);
  expect(rpc).toHaveBeenCalledExactlyOnceWith('save_application_changes',{
    next_state:applicationChanges(next,previous),expected_revision:previous.revision,
  });
  expect(saved.revision).toBe(previous.revision+1);
});

it('un error no sobrescribe el estado ni reintenta la escritura automáticamente',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed(),next=structuredClone(previous);next.students[0].phone='88887777';
  const snapshot=structuredClone(next);
  rpc.mockResolvedValue({data:null,error:{code:'57014'}});
  await expect(persist(next,previous.revision,previous)).rejects.toThrow('Sus cambios siguen en el formulario');
  expect(next).toEqual(snapshot);
  expect(rpc).toHaveBeenCalledTimes(1);
});
