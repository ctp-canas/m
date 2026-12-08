import type {State} from './domain';

// A running refresh is discarded as soon as a form opens or this view changes.
export function sharedStateRefresh(options:{revision:number;readRevision:()=>Promise<number>;load:()=>Promise<State>;apply:(state:State)=>void;visible:()=>boolean}){
  let active=true,running=false;
  return {
    async refresh(){
      if(!active||running||!options.visible())return;
      running=true;
      try{
        const revision=await options.readRevision();
        if(!active||revision<=options.revision)return;
        const latest=await options.load();
        if(active&&latest.revision>options.revision)options.apply(latest);
      }catch{
        // A temporary connection failure is retried on the next focus/poll.
      }finally{running=false}
    },
    stop(){active=false},
  };
}
