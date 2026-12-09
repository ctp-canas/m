import {useEffect} from 'react';
import type {State} from './domain';
import {loadUpdates,loadRevision} from './store';
import {sharedStateRefresh} from './shared-state-refresh';

export function useSharedState(state:State|null,paused:boolean,apply:(state:State)=>void){
  useEffect(()=>{
    if(!state||paused)return;
    const sync=sharedStateRefresh({revision:state.syncRevision??state.revision,readRevision:loadRevision,load:()=>loadUpdates(state),apply,visible:()=>document.visibilityState==='visible'});
    const refresh=()=>void sync.refresh();
    const interval=window.setInterval(refresh,20_000);
    window.addEventListener('focus',refresh);
    window.addEventListener('online',refresh);
    document.addEventListener('visibilitychange',refresh);
    refresh();
    return()=>{
      sync.stop();window.clearInterval(interval);
      window.removeEventListener('focus',refresh);
      window.removeEventListener('online',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[state?.revision,state?.syncRevision,paused,apply]);
}
