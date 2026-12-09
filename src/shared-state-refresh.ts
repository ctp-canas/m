import type {State} from './domain';

// A running refresh is discarded as soon as a form opens or this view changes.
export function sharedStateRefresh(options:{revision:number;readRevision:()=>Promise<number>;load:()=>Promise<State>;apply:(state:State)=>void;visible:()=>boolean;now?:()=>number}){
  let active=true,running=false,failures=0,retryAt=0;
  const now=options.now??Date.now;
  return {
    async refresh(){
      if(!active||running||!options.visible()||now()<retryAt)return;
      running=true;
      try{
        const revision=await options.readRevision();
        if(!active)return;
        if(revision<=options.revision){failures=0;retryAt=0;return;}
        const latest=await options.load();
        if(active&&latest.revision>options.revision)options.apply(latest);
        failures=0;retryAt=0;
      }catch{
        // Do not amplify a backend outage with focus/visibility/poll retries.
        retryAt=now()+Math.min(300_000,30_000*2**failures++);
      }finally{running=false}
    },
    stop(){active=false},
  };
}
