import {expect,it,vi} from 'vitest';
import {sharedStateRefresh} from '../src/shared-state-refresh';
import {seed} from '../src/seed';

it('consulta solo la revisión y carga la información cuando otro usuario guardó cambios',async()=>{
  const initial=seed(),latest={...initial,revision:initial.revision+1};
  const readRevision=vi.fn().mockResolvedValue(initial.revision),load=vi.fn().mockResolvedValue(latest),apply=vi.fn();
  const sync=sharedStateRefresh({revision:initial.revision,readRevision,load,apply,visible:()=>true});
  await sync.refresh();expect(load).not.toHaveBeenCalled();
  readRevision.mockResolvedValue(latest.revision);
  await sync.refresh();expect(apply).toHaveBeenCalledExactlyOnceWith(latest);
});

it('descarta una consulta en curso al abrir un formulario y no reemplaza el borrador',async()=>{
  const initial=seed(),latest={...initial,revision:initial.revision+1};
  let finish!:(value:typeof latest)=>void;
  const apply=vi.fn(),load=vi.fn(()=>new Promise<typeof latest>(resolve=>{finish=resolve}));
  const sync=sharedStateRefresh({revision:initial.revision,readRevision:async()=>latest.revision,load,apply,visible:()=>true});
  const pending=sync.refresh();await Promise.resolve();expect(load).toHaveBeenCalledOnce();
  sync.stop();finish(latest);await pending;
  expect(apply).not.toHaveBeenCalled();await sync.refresh();expect(load).toHaveBeenCalledOnce();
});

it('evita consultas duplicadas, pestañas ocultas y se recupera de una desconexión',async()=>{
  const initial=seed(),latest={...initial,revision:initial.revision+1};
  let now=0;
  let visible=false,finish!:(value:number)=>void;
  const readRevision=vi.fn(()=>new Promise<number>(resolve=>{finish=resolve})),load=vi.fn().mockResolvedValue(latest),apply=vi.fn();
  const sync=sharedStateRefresh({revision:initial.revision,readRevision,load,apply,visible:()=>visible,now:()=>now});
  await sync.refresh();expect(readRevision).not.toHaveBeenCalled();
  visible=true;const pending=sync.refresh();await sync.refresh();expect(readRevision).toHaveBeenCalledOnce();
  finish(initial.revision);await pending;
  readRevision.mockRejectedValueOnce(Error('Sin conexión'));
  await sync.refresh();expect(apply).not.toHaveBeenCalled();
  readRevision.mockResolvedValueOnce(latest.revision);now+=30_000;await sync.refresh();expect(apply).toHaveBeenCalledOnce();
});

it('reduce los reintentos durante la saturación aunque se disparen muchos eventos de foco',async()=>{
  let now=0;const readRevision=vi.fn().mockRejectedValue(Error('Servidor saturado'));
  const sync=sharedStateRefresh({revision:1,readRevision,load:vi.fn(),apply:vi.fn(),visible:()=>true,now:()=>now});
  await sync.refresh();for(let event=0;event<10;event++)await sync.refresh();expect(readRevision).toHaveBeenCalledTimes(1);
  now=30_000;await sync.refresh();expect(readRevision).toHaveBeenCalledTimes(2);
  now=60_000;await sync.refresh();expect(readRevision).toHaveBeenCalledTimes(2);
  now=90_000;await sync.refresh();expect(readRevision).toHaveBeenCalledTimes(3);
});
