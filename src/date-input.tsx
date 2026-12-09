import {useEffect,useId,useRef,type InputHTMLAttributes} from 'react';

export function isISODate(value:string){
  if(value.startsWith('0000')||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T12:00:00Z');
  return !Number.isNaN(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
export function dateInputDisplay(value:string){
  return isISODate(value)?`${value.slice(8,10)}/${value.slice(5,7)}/${value.slice(0,4)}`:value;
}
export function parseDayFirstDate(value:string){
  const match=value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(!match)return null;
  const iso=`${match[3]}-${match[2]}-${match[1]}`;
  return isISODate(iso)?iso:null;
}
export function dateInputDraft(raw:string){
  const digits=raw.replace(/\D/g,'').slice(0,8);
  return [digits.slice(0,2),digits.slice(2,4),digits.slice(4)].filter(Boolean).join('/');
}
type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'type'|'value'|'onChange'|'min'|'max'>&{
  value:string;onChange:(value:string)=>void;min?:string;max?:string;
};
export function DateInput({value,onChange,min,max,...props}:Props){
  const id=useId(),ref=useRef<HTMLInputElement>(null);
  const valid=!value||isISODate(value);
  const rangeError=valid&&value&&((min&&isISODate(min)&&value<min)||(max&&isISODate(max)&&value>max));
  const error=!valid?'Ingrese una fecha válida con el formato dd/mm/aaaa.':rangeError?'La fecha está fuera del intervalo permitido.':'';
  useEffect(()=>{ref.current?.setCustomValidity(error)},[error]);
  return <><input {...props} ref={ref} type="text" inputMode="numeric" lang="es-CR" placeholder="dd/mm/aaaa"
    maxLength={10} value={dateInputDisplay(value)} aria-invalid={Boolean(error)}
    aria-describedby={[props['aria-describedby'],id].filter(Boolean).join(' ')}
    onChange={event=>{
      const draft=dateInputDraft(event.currentTarget.value);
      // Keep incomplete/invalid text in the form so it cannot silently save an
      // old date or erase a registered date while the user is still typing.
      onChange(parseDayFirstDate(draft)??draft);
    }}/><small id={id} className={error?'red-text':undefined}>{error||'Formato: dd/mm/aaaa'}</small></>;
}
