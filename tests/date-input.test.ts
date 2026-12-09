import {expect,it} from 'vitest';
import {dateInputDisplay,dateInputDraft,isISODate,parseDayFirstDate} from '../src/date-input';

it('presenta las fechas existentes sin invertir día y mes ni modificar la fecha interna',()=>{
  expect(dateInputDisplay('2011-04-20')).toBe('20/04/2011');
  expect(dateInputDisplay('2026-02-09')).toBe('09/02/2026');
  expect(dateInputDisplay('20/04/2011')).toBe('20/04/2011');
  expect(dateInputDisplay('')).toBe('');
});
it('interpreta entradas ambiguas siempre como día/mes/año y admite años bisiestos',()=>{
  expect(parseDayFirstDate('03/04/2011')).toBe('2011-04-03');
  expect(parseDayFirstDate('29/02/2012')).toBe('2012-02-29');
  expect(parseDayFirstDate('29/02/2011')).toBeNull();
  expect(parseDayFirstDate('31/04/2026')).toBeNull();
  expect(parseDayFirstDate('00/12/2026')).toBeNull();
  expect(parseDayFirstDate('01/01/0000')).toBeNull();
  expect(parseDayFirstDate('04/03/11')).toBeNull();
  expect(parseDayFirstDate('2026-12-09')).toBeNull();
  expect(isISODate('2026-02-31')).toBe(false);
});
it('permite digitar, pegar y borrar el texto sin conservar silenciosamente una fecha antigua',()=>{
  expect(dateInputDraft('20042011')).toBe('20/04/2011');
  expect(dateInputDraft('20/04/2011')).toBe('20/04/2011');
  expect(dateInputDraft('2004')).toBe('20/04');
  expect(dateInputDraft('2')).toBe('2');
  expect(dateInputDraft('')).toBe('');
});
